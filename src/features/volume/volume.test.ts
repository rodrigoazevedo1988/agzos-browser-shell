import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { commandById, labelOf, type CommandContext } from "@/features/browser/commands";
import { FEATURE_SHORTCUTS, defaultFeaturePrefs } from "@/features/browser/feature-prefs";
import { TAB_MENU } from "@/features/browser/menus";
import { initialState } from "@/features/browser/store/state";

import {
  VOLUME_QUICK,
  clampVolume,
  stepVolume,
  volumeBadge,
  volumeLabel,
  volumeLimitNote,
} from "./bridge";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

type Report = { level: number; media: number; boosted: number; limited: number; playing: number };
type Controller = { set(level: number): Promise<Report>; report(): Report };

const rules = require(path.join(root, "electron/volume-rules.cjs")) as {
  QUICK_LEVELS: number[];
  cleanLevel(value: unknown): number | null;
  siteOfUrl(url: unknown): string | null;
  parseSites(value: unknown): Record<string, number>;
  withSite(sites: unknown, host: string, level: number | null): Record<string, number>;
  stateAfterNavigate(
    state: { level: number; site: string | null } | null,
    host: string | null,
    sites: unknown,
  ): { level: number; site: string | null };
  cleanReport(value: unknown): Record<string, number> | null;
};
const page = require(path.join(root, "electron/volume-page.cjs")) as {
  VOLUME_WORLD: number;
  VOLUME_KEY: string;
  volumeController(win: unknown, key: string): Controller;
  volumeSource(level: number): string;
};
const service = require(path.join(root, "electron/volume.cjs")) as {
  createVolumeService(options: Record<string, unknown>): {
    attach(contents: unknown): void;
    apply(contents: unknown): Promise<unknown>;
    setLevel(contents: unknown, level: unknown): Promise<unknown>;
    remember(contents: unknown, on: boolean): boolean;
    info(contents: unknown): Record<string, unknown> | null;
    playingContents(): unknown[];
    levelOfKey(key: string): number;
    forget(key: string): void;
    take(key: string): unknown;
    put(key: string, state: unknown): void;
  };
};

// --- DOM falso, só o que o controlador usa ---

type Listener = (event: { target: unknown }) => void;

class FakeNode {
  nodeType = 1;
  isConnected = true;
  children: FakeNode[] = [];
  shadowRoot: FakeNode | null = null;
  private listeners = new Map<string, Listener[]>();
  constructor(
    public localName: string,
    public ownerDocument: FakeDoc,
    public attrs: Record<string, string> = {},
  ) {}
  getAttribute(name: string) {
    return this.attrs[name] ?? null;
  }
  append(...nodes: FakeNode[]) {
    this.children.push(...nodes);
    return this;
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  emit(type: string) {
    for (const fn of this.listeners.get(type) ?? []) fn({ target: this });
  }
  descendants(): FakeNode[] {
    return this.children.flatMap((child) => [child, ...child.descendants()]);
  }
  querySelectorAll(selector: string) {
    const names = selector.split(",").map((part) => part.trim());
    return this.descendants().filter(
      (node) => names.includes("*") || names.includes(node.localName),
    );
  }
  querySelector(selector: string) {
    if (selector !== "source[src]") return null;
    return this.children.find((node) => node.localName === "source" && node.attrs["src"]) ?? null;
  }
}

class FakeMedia extends FakeNode {
  paused = false;
  crossOrigin: string | null = null;
  srcObject: unknown = null;
  currentSrc = "";
  connected = false;
  private value = 1;
  get volume() {
    return this.value;
  }
  set volume(next: number) {
    this.value = next;
    // Como no navegador: o volumechange chega depois, numa tarefa.
    queueMicrotask(() => this.emit("volumechange"));
  }
}

class FakeAudio {
  static next: "running" | "suspended" = "running";
  state: string = FakeAudio.next;
  destination = { kind: "destination" };
  gains: { gain: { value: number } }[] = [];
  resume() {
    return Promise.resolve();
  }
  createMediaElementSource(media: FakeMedia) {
    if (media.connected) throw new Error("InvalidStateError");
    media.connected = true;
    return { connect: vi.fn() };
  }
  createGain() {
    const gain = { gain: { value: 1 }, connect: vi.fn() };
    this.gains.push(gain);
    return gain;
  }
}

type FakeDoc = {
  nodeType: number;
  baseURI: string;
  documentElement: FakeNode;
  defaultView: FakeWin;
  addEventListener: (type: string, fn: Listener) => void;
  querySelectorAll: (selector: string) => FakeNode[];
};
type FakeWin = {
  document: FakeDoc;
  location: { origin: string };
  MutationObserver: unknown;
  AudioContext: unknown;
  [key: string]: unknown;
};

function fakeWindow(origin = "https://site.test") {
  const win = {
    location: { origin },
    MutationObserver: class {
      observe() {}
    },
    AudioContext: FakeAudio,
  } as unknown as FakeWin;
  const doc = {
    nodeType: 9,
    baseURI: `${origin}/pagina`,
    defaultView: win,
    addEventListener: () => {},
  } as unknown as FakeDoc;
  const html = new FakeNode("html", doc);
  doc.documentElement = html;
  doc.querySelectorAll = (selector: string) => [
    ...(selector === "*" ? [html] : []),
    ...html.querySelectorAll(selector),
  ];
  win.document = doc;
  const media = (tag: "video" | "audio", src: string, attrs: Record<string, string> = {}) => {
    const element = new FakeMedia(tag, doc, { src, ...attrs });
    element.currentSrc = new URL(src, doc.baseURI).href;
    html.append(element);
    return element;
  };
  return { win, doc, html, media };
}

describe("5.5 volume: regras puras (electron/volume-rules.cjs)", () => {
  it("nível de 0 a 600, inteiro; o resto é inválido", () => {
    expect(rules.cleanLevel(250.4)).toBe(250);
    expect(rules.cleanLevel(-20)).toBe(0);
    expect(rules.cleanLevel(9000)).toBe(600);
    expect(rules.cleanLevel("300")).toBeNull();
    expect(rules.cleanLevel(Number.NaN)).toBeNull();
    expect(rules.QUICK_LEVELS).toEqual([...VOLUME_QUICK]);
  });

  it("site é o host de http(s), sem www", () => {
    expect(rules.siteOfUrl("https://www.YouTube.com/watch?v=1")).toBe("youtube.com");
    expect(rules.siteOfUrl("http://127.0.0.1:8080/a")).toBe("127.0.0.1");
    expect(rules.siteOfUrl("agzos://configuracoes")).toBeNull();
    expect(rules.siteOfUrl("file:///tmp/a.mp3")).toBeNull();
    expect(rules.siteOfUrl(42)).toBeNull();
  });

  it("sites lembrados: só host válido e nível diferente de 100", () => {
    expect(rules.parseSites({ "a.com": 300, "b.com": 100, "../x": 200, "c.com": "9" })).toEqual({
      "a.com": 300,
    });
    expect(rules.parseSites(null)).toEqual({});
    expect(rules.withSite({ "a.com": 300 }, "b.com", 50)).toEqual({ "a.com": 300, "b.com": 50 });
    expect(rules.withSite({ "a.com": 300 }, "a.com", null)).toEqual({});
    expect(rules.withSite({ "a.com": 300 }, "a.com", 100)).toEqual({});
  });

  it("ao navegar: site lembrado manda; sair dele volta a 100; nível da guia continua", () => {
    const sites = { "musica.test": 250 };
    expect(rules.stateAfterNavigate(null, "musica.test", sites)).toEqual({
      level: 250,
      site: "musica.test",
    });
    expect(
      rules.stateAfterNavigate({ level: 250, site: "musica.test" }, "outro.test", sites),
    ).toEqual({ level: 100, site: null });
    expect(rules.stateAfterNavigate({ level: 400, site: null }, "outro.test", sites)).toEqual({
      level: 400,
      site: null,
    });
    expect(rules.stateAfterNavigate(null, null, sites)).toEqual({ level: 100, site: null });
  });

  it("relatório da página vira só números", () => {
    expect(
      rules.cleanReport({ media: 2.2, boosted: "x", limited: -1, playing: 1, extra: 5 }),
    ).toEqual({ media: 2, boosted: 0, limited: 0, playing: 1 });
    expect(rules.cleanReport("oi")).toBeNull();
  });
});

describe("5.5 volume: script da página (mundo isolado 4141)", () => {
  it("mesma origem passa pelo GainNode com o ganho pedido", async () => {
    const { win, media } = fakeWindow();
    const video = media("video", "/video.mp4");
    const controller = page.volumeController(win, page.VOLUME_KEY);
    const report = await controller.set(250);
    expect(report).toMatchObject({ level: 250, media: 1, boosted: 1, limited: 0 });
    expect(video.connected).toBe(true);
    expect(video.volume).toBe(1);
    // O controlador fica no window do mundo isolado e não é recriado.
    expect(page.volumeController(win, page.VOLUME_KEY)).toBe(controller);
    await controller.set(40);
    const audio = (win as unknown as { document: FakeDoc }).document;
    expect(audio).toBeTruthy();
  });

  it("outra origem sem CORS não entra no grafo (ficaria muda): fica no volume da mídia", async () => {
    const { win, media } = fakeWindow();
    const music = media("audio", "https://cdn.outro.test/musica.mp3");
    const controller = page.volumeController(win, page.VOLUME_KEY);
    let report = await controller.set(300);
    expect(music.connected).toBe(false);
    expect(music.volume).toBe(1);
    expect(report).toMatchObject({ boosted: 0, limited: 1 });
    // Abaixo de 100 % o volume da própria mídia resolve.
    report = await controller.set(50);
    expect(music.volume).toBe(0.5);
    expect(report.limited).toBe(0);
    // De volta a 100 %: o volume original volta.
    await controller.set(100);
    expect(music.volume).toBe(1);
  });

  it("outra origem com crossorigin (CORS) e blob da própria origem entram no grafo", async () => {
    const { win, media } = fakeWindow();
    const cors = media("video", "https://cdn.outro.test/v.mp4");
    cors.crossOrigin = "anonymous";
    const blob = media("video", "blob:https://site.test/3f1c");
    const foreignBlob = media("video", "blob:https://outro.test/9a");
    const report = await page.volumeController(win, page.VOLUME_KEY).set(200);
    expect(cors.connected).toBe(true);
    expect(blob.connected).toBe(true);
    expect(foreignBlob.connected).toBe(false);
    expect(report).toMatchObject({ media: 3, boosted: 2, limited: 1 });
  });

  it("contexto que não começa a tocar: não liga nada (nunca deixa o site mudo)", async () => {
    FakeAudio.next = "suspended";
    try {
      const { win, media } = fakeWindow();
      const video = media("video", "/v.mp4");
      const report = await page.volumeController(win, page.VOLUME_KEY).set(400);
      expect(video.connected).toBe(false);
      expect(report).toMatchObject({ boosted: 0, limited: 1 });
    } finally {
      FakeAudio.next = "running";
    }
  });

  it("elemento que o site já ligou a um grafo dele: cai no volume da mídia", async () => {
    const { win, media } = fakeWindow();
    const video = media("video", "/v.mp4");
    video.connected = true;
    const report = await page.volumeController(win, page.VOLUME_KEY).set(60);
    expect(video.volume).toBe(0.6);
    expect(report.boosted).toBe(0);
  });

  it("o site mudando o volume vira a nova base (sem brigar)", async () => {
    const { win, media } = fakeWindow();
    const music = media("audio", "https://cdn.outro.test/m.mp3");
    const controller = page.volumeController(win, page.VOLUME_KEY);
    await controller.set(50);
    await Promise.resolve();
    expect(music.volume).toBe(0.5);
    // O player do site baixa para 0,8 (o que ele vê): a guia continua em 50 % disso.
    music.volume = 0.8;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(music.volume).toBeCloseTo(0.4);
    await controller.set(100);
    expect(music.volume).toBeCloseTo(0.8);
  });

  it("acha mídia em iframe da mesma origem e em shadow root aberto", async () => {
    const { win, html, media } = fakeWindow();
    media("video", "/a.mp4");
    const inner = fakeWindow();
    const innerVideo = inner.media("video", "/b.mp4");
    const frame = new FakeNode("iframe", win.document) as FakeNode & { contentDocument: unknown };
    frame.contentDocument = inner.doc;
    const host = new FakeNode("player-x", win.document);
    const shadow = new FakeNode("#shadow", win.document);
    const shadowAudio = new FakeMedia("audio", win.document, { src: "/c.mp3" });
    shadowAudio.currentSrc = "https://site.test/c.mp3";
    shadow.append(shadowAudio);
    host.shadowRoot = shadow;
    html.append(frame, host);
    const report = await page.volumeController(win, page.VOLUME_KEY).set(150);
    expect(innerVideo.connected).toBe(true);
    expect(shadowAudio.connected).toBe(true);
    expect(report.boosted).toBe(3);
  });

  it("o texto injetado só chama o controlador com o nível limpo", () => {
    expect(page.VOLUME_WORLD).toBe(4141);
    expect(page.volumeSource(999)).toMatch(/\.set\(600\)$/);
    expect(page.volumeSource(Number.NaN)).toMatch(/\.set\(100\)$/);
    expect(page.volumeSource(42)).toContain(JSON.stringify(page.VOLUME_KEY));
  });
});

describe("5.5 volume: estado por guia no main (electron/volume.cjs)", () => {
  function fakeContents(url: string, id = 7) {
    const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
    return {
      id,
      url,
      muted: false,
      audible: false,
      destroyed: false,
      isDestroyed() {
        return this.destroyed;
      },
      getURL() {
        return this.url;
      },
      isAudioMuted() {
        return this.muted;
      },
      isCurrentlyAudible() {
        return this.audible;
      },
      on(type: string, fn: (...args: unknown[]) => void) {
        handlers.set(type, [...(handlers.get(type) ?? []), fn]);
      },
      once(type: string, fn: (...args: unknown[]) => void) {
        this.on(type, fn);
      },
      fire(type: string, ...args: unknown[]) {
        for (const fn of handlers.get(type) ?? []) fn({}, ...args);
      },
    };
  }

  function setup(options: { enabled?: boolean; private?: boolean; sites?: unknown } = {}) {
    const meta = new Map<string, unknown>([["volumeSites", options.sites ?? {}]]);
    const run = vi.fn(async (_contents: unknown, code: string) => {
      const level = Number(/\.set\((\d+)\)$/.exec(code)?.[1] ?? 100);
      return { level, media: 1, boosted: level > 100 ? 1 : 0, limited: 0, playing: 1 };
    });
    const notify = vi.fn();
    let key = "t1:1";
    const volume = service.createVolumeService({
      enabled: () => options.enabled ?? true,
      keyOf: () => key,
      isPrivate: () => options.private ?? false,
      getMeta: (name: string) => meta.get(name) ?? null,
      setMeta: (name: string, value: unknown) => meta.set(name, value),
      notify,
      run,
    });
    return { volume, run, notify, meta, setKey: (next: string) => (key = next) };
  }

  it("100 % sem script instalado não injeta nada", async () => {
    const { volume, run } = setup();
    const contents = fakeContents("https://a.test/");
    volume.attach(contents);
    contents.fire("did-navigate", "https://a.test/");
    contents.fire("dom-ready");
    await volume.apply(contents);
    expect(run).not.toHaveBeenCalled();
  });

  it("mudar o nível aplica com gesto e reaplica a cada documento (recarregar)", async () => {
    const { volume, run } = setup();
    const contents = fakeContents("https://a.test/");
    volume.attach(contents);
    await volume.setLevel(contents, 350);
    expect(run).toHaveBeenLastCalledWith(contents, expect.stringMatching(/\.set\(350\)$/), true);
    expect(volume.info(contents)).toMatchObject({ level: 350, boosted: 1, remembered: false });
    contents.fire("did-navigate", "https://a.test/");
    contents.fire("dom-ready");
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run).toHaveBeenLastCalledWith(contents, expect.stringMatching(/\.set\(350\)$/), false);
  });

  it("guia que volta da hibernação (webContents novo, mesma chave) mantém o nível", async () => {
    const { volume, run } = setup();
    const first = fakeContents("https://a.test/", 1);
    volume.attach(first);
    await volume.setLevel(first, 200);
    first.destroyed = true;
    const restored = fakeContents("https://a.test/", 2);
    volume.attach(restored);
    restored.fire("did-navigate", "https://a.test/");
    restored.fire("dom-ready");
    await vi.waitFor(() =>
      expect(run).toHaveBeenLastCalledWith(restored, expect.stringMatching(/\.set\(200\)$/), false),
    );
  });

  it("lembrar no site grava a meta; guia anônima nunca grava", async () => {
    const { volume, meta } = setup();
    const contents = fakeContents("https://www.radio.test/ao-vivo");
    volume.attach(contents);
    await volume.setLevel(contents, 180);
    expect(volume.remember(contents, true)).toBe(true);
    expect(meta.get("volumeSites")).toEqual({ "radio.test": 180 });
    await volume.setLevel(contents, 220);
    expect(meta.get("volumeSites")).toEqual({ "radio.test": 220 });
    expect(volume.remember(contents, false)).toBe(true);
    expect(meta.get("volumeSites")).toEqual({});

    const priv = setup({ private: true });
    const tab = fakeContents("https://radio.test/");
    priv.volume.attach(tab);
    await priv.volume.setLevel(tab, 300);
    expect(priv.volume.remember(tab, true)).toBe(false);
    expect(priv.meta.get("volumeSites")).toEqual({});
    expect(priv.volume.info(tab)).toMatchObject({ canRemember: false });
  });

  it("site lembrado vale ao abrir a guia nele", async () => {
    const { volume, run } = setup({ sites: { "radio.test": 250 } });
    const contents = fakeContents("about:blank");
    volume.attach(contents);
    contents.fire("did-navigate", "https://radio.test/");
    contents.fire("dom-ready");
    await vi.waitFor(() =>
      expect(run).toHaveBeenCalledWith(contents, expect.stringMatching(/\.set\(250\)$/), false),
    );
    expect(volume.info(contents)).toMatchObject({ level: 250, remembered: true });
  });

  it("flag desligada: nada roda", async () => {
    const { volume, run } = setup({ enabled: false });
    const contents = fakeContents("https://a.test/");
    volume.attach(contents);
    expect(await volume.setLevel(contents, 300)).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });

  it("lista do que toca, mover a guia de janela e esquecer ao fechar", async () => {
    const { volume, setKey } = setup();
    const contents = fakeContents("https://a.test/");
    volume.attach(contents);
    contents.fire("media-started-playing");
    expect(volume.playingContents()).toEqual([contents]);
    await volume.setLevel(contents, 500);
    const state = volume.take("t1:1");
    expect(volume.levelOfKey("t1:1")).toBe(100);
    volume.put("t2:4", state);
    setKey("t2:4");
    expect(volume.levelOfKey("t2:4")).toBe(500);
    volume.forget("t2:4");
    expect(volume.levelOfKey("t2:4")).toBe(100);
  });
});

describe("5.5 volume: casca e integração", () => {
  it("rótulos e indicador", () => {
    expect(clampVolume(612)).toBe(600);
    expect(volumeLabel(250)).toBe("250 %");
    expect(volumeBadge(100)).toBeNull();
    expect(volumeBadge(undefined)).toBeNull();
    expect(volumeBadge(300)).toBe("300%");
    expect(stepVolume(595, 1)).toBe(600);
    expect(volumeLimitNote({ level: 300, limited: 1, boosted: 0 })).toMatch(/CORS/);
    expect(volumeLimitNote({ level: 80, limited: 1, boosted: 0 })).toBeNull();
  });

  it("atalho configurável e item no menu da guia", () => {
    expect(FEATURE_SHORTCUTS.find((item) => item.id === "volume.panel")?.fallback).toBe(
      "alt+shift+v",
    );
    expect(defaultFeaturePrefs.shortcuts["volume.panel"]).toBe("alt+shift+v");
    expect(TAB_MENU.flat()).toContain("tab.volume");
    const toggleVolume = vi.fn();
    const ctx = {
      state: initialState,
      dispatch: vi.fn(),
      desktop: {},
      ui: { volumeEnabled: () => true, toggleVolume },
    } as unknown as CommandContext;
    const command = commandById("volume.panel")!;
    expect(labelOf(command, ctx, 1)).toMatch(/Volume/);
    command.run(ctx, 1, "keyboard");
    expect(toggleVolume).toHaveBeenCalledWith(null);
  });

  it("main: mundo isolado 4141, nunca o mundo da página; arquivos no build", () => {
    const main = read("electron/main.cjs");
    const volumeMain = read("electron/volume.cjs");
    const pageScript = read("electron/volume-page.cjs");
    expect(volumeMain).toContain("executeJavaScriptInIsolatedWorld(VOLUME_WORLD");
    expect(`${volumeMain}${pageScript}`).not.toMatch(/\.executeJavaScript\(/);
    expect(pageScript).not.toMatch(/innerHTML|createElement\("script"\)/);
    // Guias (wireView) e PWAs.
    expect(main.match(/^\s+wireVolume\(contents\);/gm)).toHaveLength(2);
    expect(main).toContain('ipcMain.handle("volume:set"');
    const build = read("scripts/build-all.sh");
    for (const file of ["volume.cjs", "volume-rules.cjs", "volume-page.cjs"]) {
      expect(build).toContain(` ${file}`);
    }
    const overlay = read("electron/chrome-overlay.cjs");
    expect(overlay).toContain('"volume"');
  });
});
