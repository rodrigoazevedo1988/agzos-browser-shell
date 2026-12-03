import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const chrome = require(path.join(root, "electron/pwa-chrome.cjs")) as {
  PINCH_ZOOM_STEP: number;
  pageGesture: (
    gesture: string,
    config?: Record<string, boolean> | null,
    extra?: { direction?: number },
  ) => { action: string; delta?: number } | null;
};

describe("5.4.0: gestos de trackpad nos PWAs", () => {
  it("deslizar e botões laterais andam no histórico da página do app", () => {
    expect(chrome.pageGesture("swipe-right")).toEqual({ action: "back" });
    expect(chrome.pageGesture("swipe-left")).toEqual({ action: "forward" });
    expect(chrome.pageGesture("mouse-back")).toEqual({ action: "back" });
    expect(chrome.pageGesture("mouse-forward")).toEqual({ action: "forward" });
  });

  it("pinça muda o zoom do app no passo de Ctrl +/−", () => {
    expect(chrome.PINCH_ZOOM_STEP).toBe(0.5);
    expect(chrome.pageGesture("pinch", {}, { direction: 1 })).toEqual({
      action: "zoom",
      delta: 0.5,
    });
    expect(chrome.pageGesture("pinch", {}, { direction: -1 })).toEqual({
      action: "zoom",
      delta: -0.5,
    });
    // Direção inválida vale como aproximar (o mesmo que o main faz nas guias).
    expect(chrome.pageGesture("pinch", {}, { direction: 7 })?.delta).toBe(0.5);
  });

  it("respeita o liga/desliga dos gestos e ignora os que são do navegador", () => {
    expect(chrome.pageGesture("swipe-right", { swipe: false })).toBeNull();
    // Deslizar invertido em Configurações vale também no app.
    expect(chrome.pageGesture("swipe-right", { swipeInverted: true })).toEqual({
      action: "forward",
    });
    expect(chrome.pageGesture("swipe-left", { swipeInverted: true })).toEqual({ action: "back" });
    expect(chrome.pageGesture("pinch", { pinch: false })).toBeNull();
    expect(chrome.pageGesture("mouse-back", { mouse: false })).toBeNull();
    for (const gesture of ["draw-left", "rocker-left", "wheel-up", "tab-close", ""]) {
      expect(chrome.pageGesture(gesture), gesture).toBeNull();
    }
  });

  it("a página do PWA carrega o page-preload como superfície pwa", () => {
    const main = read("electron/main.cjs");
    const open = main.slice(main.indexOf("function openPwaWindowHere("));
    const view = open.slice(open.indexOf("new WebContentsView("), open.indexOf("addChildView"));
    expect(view).toContain("preload: PAGE_PRELOAD");
    expect(view).toContain('additionalArguments: ["--agzos-surface=pwa"]');
    expect(open).toContain("pwaPageGestures.set(contents, runPageGesture)");
    // macOS: deslizar de três dedos chega na janela.
    expect(open).toMatch(/win\.on\("swipe"/);
  });

  it("modo app do macOS (pwaHost) também registra os canais dos gestos", () => {
    const main = read("electron/main.cjs");
    const host = main.slice(main.indexOf("function startPwaHost()"));
    expect(host.slice(0, host.indexOf("\n}\n"))).toContain("registerGestureIpc();");
    const ipc = main.slice(main.indexOf("function registerGestureIpc()"));
    expect(ipc.slice(0, ipc.indexOf("\n}\n"))).toContain("pwaPageGestures.get(event.sender)");
  });

  it("no PWA o preload não segura o menu de contexto nem o Agzos Key", () => {
    const preload = read("electron/page-preload.cjs");
    expect(preload).toContain('const PWA = ARGV.includes("--agzos-surface=pwa");');
    expect(preload).toContain("const PANEL = PWA ||");
    expect(preload).toMatch(/PWA_OFF = \{\s*draw: false,\s*rockerLeft: false/);
  });
});

const gates = require(path.join(root, "electron/pwa-chrome.cjs")) as {
  GESTURE_DEDUPE_MS: number;
  createGestureGate: (
    now?: () => number,
    windowMs?: number,
  ) => (result: { action: string; delta?: number } | null, source?: string) => boolean;
  systemGesture: (kind: string, value: unknown) => string | null;
};

describe("5.5.0: gestos do PWA por mais de um caminho", () => {
  it("swipe do macOS e app-command do Windows viram os gestos da página", () => {
    expect(gates.systemGesture("swipe", "right")).toBe("swipe-right");
    expect(gates.systemGesture("swipe", "left")).toBe("swipe-left");
    expect(gates.systemGesture("swipe", "up")).toBeNull();
    expect(gates.systemGesture("app-command", "browser-backward")).toBe("mouse-back");
    expect(gates.systemGesture("app-command", "browser-forward")).toBe("mouse-forward");
    expect(gates.systemGesture("app-command", "media-play-pause")).toBeNull();
    expect(gates.systemGesture("outro", "right")).toBeNull();
    // Pela regra da página: dedos para a direita voltam; botão de avançar avança.
    expect(chrome.pageGesture(gates.systemGesture("swipe", "right")!)).toEqual({
      action: "back",
    });
    expect(chrome.pageGesture(gates.systemGesture("app-command", "browser-forward")!)).toEqual({
      action: "forward",
    });
  });

  it("o mesmo voltar por dois caminhos navega uma vez; cliques seguidos valem", () => {
    let now = 1000;
    const gate = gates.createGestureGate(() => now);
    expect(gates.GESTURE_DEDUPE_MS).toBe(600);
    // Botão lateral: a página (mouseup 3) e o sistema (app-command) no mesmo clique.
    expect(gate({ action: "back" }, "page")).toBe(true);
    now += 120;
    expect(gate({ action: "back" }, "app-command")).toBe(false);
    // Outro clique no mesmo botão, logo depois: volta de novo.
    now += 100;
    expect(gate({ action: "back" }, "page")).toBe(true);
    // Avançar não é barrado por um voltar recente.
    now += 50;
    expect(gate({ action: "forward" }, "swipe")).toBe(true);
    // Passada a janela, o outro caminho volta a valer.
    now += 700;
    expect(gate({ action: "forward" }, "page")).toBe(true);
    // Zoom da pinça sempre passa; resultado vazio nunca.
    expect(gate({ action: "zoom", delta: 0.5 }, "page")).toBe(true);
    expect(gate({ action: "zoom", delta: 0.5 }, "page")).toBe(true);
    expect(gate(null, "page")).toBe(false);
  });

  it("a janela do app ouve swipe e app-command, e a página tem o preload nos iframes", () => {
    const main = read("electron/main.cjs");
    const open = main.slice(main.indexOf("function openPwaWindowHere("));
    const view = open.slice(open.indexOf("new WebContentsView("), open.indexOf("addChildView"));
    expect(view).toContain("nodeIntegrationInSubFrames: true");
    expect(open).toContain(
      'win.on("app-command", (_event, command) => systemGesture("app-command", command))',
    );
    expect(open).toContain('win.on("swipe", (_event, direction) => systemGesture("swipe"');
    expect(open).toContain("!gestureGate(result, source)");
    // Teclas Voltar/Avançar (VK_BROWSER_BACK/FORWARD) também navegam a página do app.
    expect(open).toContain('key === "browserback"');
    expect(open).toContain('key === "browserforward"');
  });

  it("o preload detecta roda e pinça em todo quadro e arma iframes sem preload", () => {
    const preload = read("electron/page-preload.cjs");
    expect(preload).toContain("installGestures(TOP);");
    expect(preload).toContain("function installGestures(top)");
    expect(preload).toContain('const GESTURE_MARK = "__agzosGestureWatch";');
    expect(preload).toMatch(/armFrames\(document, 0\)/);
    // Gestos desenhados, rocker e roda com o direito continuam só no quadro de cima.
    const body = preload.slice(preload.indexOf("function installGestures(top)"));
    expect(body.indexOf("if (!top) return;")).toBeGreaterThan(0);
    expect(body.indexOf("if (!top) return;")).toBeLessThan(body.indexOf("let stroke = null;"));
    // Mesmas constantes do módulo da casca.
    expect(preload).toContain("const SWIPE_RATIO = 1.5;");
    expect(preload).toContain("const SWIPE_VERTICAL = 4;");
  });
});
