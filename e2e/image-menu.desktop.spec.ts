import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

// 5.5 (bloco I): menu de contexto de imagem (PNG, JPEG, WebP, SVG, outra origem, data: e
// blob:) e o visualizador/anotador, com aviso na página e linha no gerenciador de downloads.
// Pré-requisito: `bun run desktop:build`; no Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = new Map<string, { type: string; body: Buffer }>();
let serverA: http.Server;
let serverB: http.Server;
let originA = "";
let originB = "";

function serve() {
  return http.createServer((request, response) => {
    const file = files.get(request.url ?? "");
    if (!file) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": file.type });
    response.end(file.body);
  });
}

test.beforeAll(async () => {
  serverA = serve();
  serverB = serve();
  await new Promise<void>((resolve) => serverA.listen(0, "127.0.0.1", resolve));
  await new Promise<void>((resolve) => serverB.listen(0, "127.0.0.1", resolve));
  originA = `http://127.0.0.1:${(serverA.address() as AddressInfo).port}`;
  // Outra origem: mesmo processo, outro host.
  originB = `http://localhost:${(serverB.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => serverA.close(() => resolve()));
  await new Promise<void>((resolve) => serverB.close(() => resolve()));
});

type Toast = { text: string; tone: string; id: string; action: string };

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-img-"));
  const saveDir = path.join(profile, "salvos");
  fs.mkdirSync(saveDir);
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile, AGZOS_TEST_HOME: profile },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  // Diálogo "Salvar como" de mentira: grava em <perfil>/salvos com o nome sugerido.
  await app.evaluate(({ dialog, shell }, dir) => {
    const host = globalThis as unknown as { __saved: string[]; __revealed: string[] };
    host.__saved = [];
    host.__revealed = [];
    dialog.showSaveDialog = (async (...args: unknown[]) => {
      const options = args.at(-1) as { defaultPath: string };
      const file = `${dir}/${options.defaultPath.split(/[\\/]/).pop()}`;
      host.__saved.push(file);
      return { canceled: false, filePath: file };
    }) as typeof dialog.showSaveDialog;
    shell.showItemInFolder = (file: string) => void host.__revealed.push(file);
  }, saveDir);
  return { app, window, saveDir };
}

async function makeImages(window: Page) {
  const made = await window.evaluate(async () => {
    const canvas = new OffscreenCanvas(60, 40);
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#e33";
    g.fillRect(0, 0, 60, 40);
    g.fillStyle = "#33e";
    g.fillRect(0, 0, 30, 20);
    const out: Record<string, number[]> = {};
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      const blob = await canvas.convertToBlob({ type });
      out[type] = [...new Uint8Array(await blob.arrayBuffer())];
    }
    return out;
  });
  const png = Buffer.from(made["image/png"]!);
  files.set("/a.png", { type: "image/png", body: png });
  files.set("/b.jpg", { type: "image/jpeg", body: Buffer.from(made["image/jpeg"]!) });
  files.set("/c.webp", { type: "image/webp", body: Buffer.from(made["image/webp"]!) });
  files.set("/d.svg", {
    type: "image/svg+xml",
    body: Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40" fill="blue"/></svg>',
    ),
  });
  const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
  const cell = (id: string, src: string) =>
    `<img id="${id}" ${src ? `src="${src}"` : ""} width="60" height="40" style="display:block;margin:4px">`;
  files.set("/pagina", {
    type: "text/html; charset=utf-8",
    body: Buffer.from(`<!doctype html><title>Imagens</title><body style="margin:0">
${cell("png", "/a.png")}${cell("jpg", "/b.jpg")}${cell("webp", "/c.webp")}${cell("svg", "/d.svg")}
${cell("cross", `${originB}/a.png`)}${cell("data", dataUrl)}${cell("blob", "")}
<script>fetch("/a.png").then(r => r.blob()).then(b => { document.getElementById("blob").src = URL.createObjectURL(b); });</script>`),
  });
  return png;
}

async function open(window: Page, url: string, title: RegExp | string) {
  const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
  await omnibox.fill(url);
  await omnibox.press("Enter");
  await expect(window.locator(".browser-tab.active, .browser-tab[aria-selected=true]").first())
    .toContainText(title, { timeout: 20_000 })
    .catch(async () => {
      await expect(window.locator(".browser-tab").first()).toContainText(title, {
        timeout: 10_000,
      });
    });
}

async function inTab<T>(app: ElectronApplication, url: string, code: string): Promise<T> {
  return app.evaluate(
    ({ webContents }, [target, source]) =>
      webContents
        .getAllWebContents()
        .find((contents) => contents.getURL() === target)!
        .executeJavaScript(source!),
    [url, code] as const,
  ) as Promise<T>;
}

/** Guarda os avisos que o main manda para a guia (o shadow root do aviso é fechado). */
async function watchToasts(app: ElectronApplication, url: string) {
  await app.evaluate(({ webContents }, target) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
    const host = globalThis as unknown as { __toasts: unknown[] };
    host.__toasts = [];
    const original = contents.send.bind(contents);
    contents.send = (channel: string, ...args: unknown[]) => {
      if (channel === "agzos:page-toast") host.__toasts.push(args[0]);
      original(channel, ...args);
    };
  }, url);
}

const toasts = (app: ElectronApplication) =>
  app.evaluate(() => (globalThis as unknown as { __toasts: Toast[] }).__toasts);

async function lastToast(app: ElectronApplication, count: number) {
  await expect.poll(async () => (await toasts(app)).length, { timeout: 15_000 }).toBe(count);
  return (await toasts(app)).at(-1)!;
}

/** Clique direito de verdade na imagem; devolve os rótulos do menu nativo (sem abri-lo). */
async function contextMenu(app: ElectronApplication, url: string, selector: string) {
  const rect = await inTab<{ x: number; y: number }>(
    app,
    url,
    `(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: Math.round(r.left + 10), y: Math.round(r.top + 10) }; })()`,
  );
  await app.evaluate(({ Menu }) => {
    const host = globalThis as unknown as { __agzosMenu?: Electron.Menu | null };
    host.__agzosMenu = null;
    Menu.prototype.popup = function popup(this: Electron.Menu) {
      host.__agzosMenu = this;
    };
  });
  await app.evaluate(
    ({ webContents }, [target, x, y]) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      const base = { x: x as number, y: y as number, button: "right" as const, clickCount: 1 };
      contents.sendInputEvent({ type: "mouseDown", ...base });
      contents.sendInputEvent({ type: "mouseUp", ...base });
    },
    [url, rect.x, rect.y] as const,
  );
  await expect
    .poll(() =>
      app.evaluate(() => Boolean((globalThis as unknown as { __agzosMenu?: unknown }).__agzosMenu)),
    )
    .toBe(true);
  return app.evaluate(() =>
    (globalThis as unknown as { __agzosMenu: Electron.Menu }).__agzosMenu.items
      .map((item) => item.label)
      .filter(Boolean),
  );
}

async function clickMenuItem(app: ElectronApplication, label: string) {
  await app.evaluate((_electron, wanted) => {
    const menu = (globalThis as unknown as { __agzosMenu: Electron.Menu }).__agzosMenu;
    const item = menu.items.find((entry) => entry.label === wanted)!;
    (item.click as unknown as () => void)();
  }, label);
}

const clipboardHasImage = (app: ElectronApplication) =>
  app.evaluate(({ clipboard }) => clipboard.has("image/png"));

const isPng = (file: string) =>
  fs.existsSync(file) && fs.readFileSync(file).subarray(0, 4).toString("latin1") === "\x89PNG";

async function downloadRows(window: Page) {
  return window.evaluate(() =>
    (
      window as unknown as {
        agzosDesktop: { downloadsList(): Promise<{ filename: string; state: string }[]> };
      }
    ).agzosDesktop.downloadsList(),
  );
}

async function key(
  app: ElectronApplication,
  url: string,
  keyCode: string,
  modifiers: string[] = [],
) {
  await app.evaluate(
    ({ webContents }, [target, code, mods]) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      contents.focus();
      const base = { keyCode: code as string, modifiers: mods as ("shift" | "control")[] };
      contents.sendInputEvent({ type: "keyDown", ...base });
      if (!(mods as string[]).includes("control"))
        contents.sendInputEvent({ type: "char", ...base });
      contents.sendInputEvent({ type: "keyUp", ...base });
    },
    [url, keyCode, modifiers] as const,
  );
}

const viewerState = (app: ElectronApplication, url: string) =>
  inTab<{
    mode: string;
    tool: string;
    zoom: number;
    rot: number;
    fx: number;
    fy: number;
    bg: string;
    shapes: number;
  }>(app, url, `JSON.parse(document.querySelector("[data-agzos-viewer]").dataset.state)`);

test("menu de imagem: itens por origem, copiar, salvar, editar e avisos", async () => {
  test.setTimeout(240_000);
  const { app, window, saveDir } = await launch();
  try {
    await makeImages(window);
    const page = `${originA}/pagina`;
    await open(window, page, "Imagens");
    await expect
      .poll(() =>
        inTab<boolean>(
          app,
          page,
          `document.getElementById("blob").complete && document.getElementById("blob").naturalWidth > 0`,
        ),
      )
      .toBe(true);
    await watchToasts(app, page);
    let count = 0;

    const full = [
      "Abrir imagem em nova guia",
      "Salvar imagem como…",
      "Salvar imagem já carregada…",
      "Copiar imagem",
      "Copiar endereço da imagem",
      "Editar no Agzos Imagem",
    ];
    for (const id of ["png", "jpg", "webp", "svg", "cross"]) {
      const labels = await contextMenu(app, page, `#${id}`);
      for (const label of full) expect(labels, id).toContain(label);
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await clickMenuItem(app, "Copiar imagem");
      const toast = await lastToast(app, ++count);
      expect(toast, id).toMatchObject({ text: "Imagem copiada", tone: "ok" });
      expect(await clipboardHasImage(app), id).toBe(true);
    }
    for (const id of ["data", "blob"]) {
      const labels = await contextMenu(app, page, `#${id}`);
      expect(labels, id).toEqual(
        expect.arrayContaining(["Salvar imagem como…", "Copiar imagem", "Editar no Agzos Imagem"]),
      );
      expect(labels, id).not.toContain("Abrir imagem em nova guia");
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await clickMenuItem(app, "Copiar imagem");
      expect((await lastToast(app, ++count)).text, id).toBe("Imagem copiada");
      expect(await clipboardHasImage(app), id).toBe(true);
    }
    // O aviso aparece na própria página (shadow root fechado; só o marcador é visível).
    expect(
      await inTab<string>(
        app,
        page,
        `document.querySelector("[data-agzos-toast]")?.dataset.agzosToast ?? ""`,
      ),
    ).toBe("ok");

    // Copiar endereço.
    await contextMenu(app, page, "#png");
    await clickMenuItem(app, "Copiar endereço da imagem");
    expect((await lastToast(app, ++count)).text).toBe("Endereço da imagem copiado");
    expect(await app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`${originA}/a.png`);

    // Salvar como (site): diálogo, download pelo gerenciador e aviso com "Mostrar na pasta".
    await contextMenu(app, page, "#png");
    await clickMenuItem(app, "Salvar imagem como…");
    const saved = await lastToast(app, ++count);
    expect(saved).toMatchObject({
      text: "Imagem salva em salvos: a.png",
      action: "Mostrar na pasta",
    });
    expect(saved.id).toMatch(/^[0-9a-f]{24}$/);
    expect(isPng(path.join(saveDir, "a.png"))).toBe(true);

    // data: e blob: gravam os bytes da página e entram na lista de downloads.
    for (const id of ["data", "blob"]) {
      fs.rmSync(path.join(saveDir, "imagem.png"), { force: true });
      await contextMenu(app, page, `#${id}`);
      await clickMenuItem(app, "Salvar imagem como…");
      const toast = await lastToast(app, ++count);
      expect(toast.text, id).toBe("Imagem salva em salvos: imagem.png");
      expect(isPng(path.join(saveDir, "imagem.png")), id).toBe(true);
    }

    // Já carregada (sem baixar de novo), da outra origem.
    await contextMenu(app, page, "#jpg");
    await clickMenuItem(app, "Salvar imagem já carregada…");
    expect((await lastToast(app, ++count)).text).toBe("Imagem salva em salvos: b.jpg");
    expect(fs.readFileSync(path.join(saveDir, "b.jpg")).subarray(0, 3)).toEqual(
      Buffer.from([0xff, 0xd8, 0xff]),
    );

    const rows = await downloadRows(window);
    const names = rows.filter((row) => row.state === "completed").map((row) => row.filename);
    expect(names).toEqual(expect.arrayContaining(["a.png", "imagem.png", "b.jpg"]));

    // Editar: WebP abre no Agzos Imagem; SVG avisa o motivo.
    await contextMenu(app, page, "#webp");
    await clickMenuItem(app, "Editar no Agzos Imagem");
    await expect(window.locator(".browser-tab")).toHaveCount(2, { timeout: 15_000 });
    await expect(window.locator(".browser-tab").last()).toContainText("Imagem");
    await open(window, page, "Imagens");
    await watchToasts(app, page);
    count = 0;
    await contextMenu(app, page, "#svg");
    await clickMenuItem(app, "Editar no Agzos Imagem");
    const refused = await lastToast(app, ++count);
    expect(refused.tone).toBe("error");
    expect(refused.text).toMatch(/PNG, JPEG, WebP e GIF/);
  } finally {
    await app.close();
  }
});

test("visualizador e anotador: atalhos, estado, texto, desfazer, exportar, copiar e salvar", async () => {
  test.setTimeout(240_000);
  const { app, window, saveDir } = await launch();
  try {
    await makeImages(window);
    const image = `${originA}/a.png`;
    await open(window, image, "a.png");
    await expect
      .poll(() =>
        inTab<boolean>(
          app,
          image,
          `Boolean(document.querySelector("[data-agzos-viewer]")?.dataset.state)`,
        ),
      )
      .toBe(true);
    await watchToasts(app, image);

    // Girar, espelhar, fundo e zoom pelos atalhos; o estado ativo acompanha.
    await key(app, image, "r");
    await expect.poll(async () => (await viewerState(app, image)).rot).toBe(90);
    await key(app, image, "R", ["shift"]);
    await expect.poll(async () => (await viewerState(app, image)).rot).toBe(0);
    await key(app, image, "h");
    await expect.poll(async () => (await viewerState(app, image)).fx).toBe(-1);
    await key(app, image, "b");
    await expect.poll(async () => (await viewerState(app, image)).bg).toBe("light");
    await key(app, image, "1");
    await expect.poll(async () => (await viewerState(app, image)).zoom).toBe(100);
    await key(app, image, "+");
    await expect.poll(async () => (await viewerState(app, image)).zoom).toBe(125);

    // Anotar: Texto sem window.prompt (campo na imagem; Enter confirma), desfazer e limpar.
    await key(app, image, "c");
    await expect.poll(async () => (await viewerState(app, image)).mode).toBe("canvas");
    await key(app, image, "t");
    await expect.poll(async () => (await viewerState(app, image)).tool).toBe("text");
    await app.evaluate(({ webContents }, target) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      const base = { x: 300, y: 300, button: "left" as const, clickCount: 1 };
      contents.sendInputEvent({ type: "mouseDown", ...base });
      contents.sendInputEvent({ type: "mouseUp", ...base });
    }, image);
    await app.evaluate(async ({ webContents }, target) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      await new Promise((resolve) => setTimeout(resolve, 200));
      await contents.insertText("Olá");
      contents.sendInputEvent({ type: "keyDown", keyCode: "Return" });
      contents.sendInputEvent({ type: "char", keyCode: "\r" });
      contents.sendInputEvent({ type: "keyUp", keyCode: "Return" });
    }, image);
    await expect.poll(async () => (await viewerState(app, image)).shapes).toBe(1);
    await key(app, image, "p");
    await expect.poll(async () => (await viewerState(app, image)).tool).toBe("pen");
    await app.evaluate(({ webContents }, target) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      contents.sendInputEvent({ type: "mouseDown", x: 200, y: 200, button: "left", clickCount: 1 });
      contents.sendInputEvent({ type: "mouseMove", x: 240, y: 230, button: "left" });
      contents.sendInputEvent({ type: "mouseUp", x: 240, y: 230, button: "left", clickCount: 1 });
    }, image);
    await expect.poll(async () => (await viewerState(app, image)).shapes).toBe(2);
    await key(app, image, "Z", ["control"]);
    await expect.poll(async () => (await viewerState(app, image)).shapes).toBe(1);

    // Exportar e copiar: Tab até o botão (sem atalho próprio) e Enter.
    const focusAndPress = async (label: string) => {
      const order = [
        "out",
        "fit",
        "in",
        "actual",
        "rotl",
        "rotr",
        "fliph",
        "flipv",
        "adjust",
        "bg",
        "info",
        "canvas",
        "copy",
        "save",
        "edit",
        "full",
        "reset",
        // Barra de anotações (com uma anotação: Desfazer e Limpar habilitados).
        "pen",
        "marker",
        "rect",
        "arrow",
        "text",
        "color",
        "width",
        "undo",
        "clear",
        "export",
      ];
      // Clique num canto vazio da imagem: o foco volta ao começo da página.
      await app.evaluate(({ webContents }, target) => {
        const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
        const base = { x: 6, y: 300, button: "left" as const, clickCount: 1 };
        contents.sendInputEvent({ type: "mouseDown", ...base });
        contents.sendInputEvent({ type: "mouseUp", ...base });
      }, image);
      for (let i = 0; i <= order.indexOf(label); i++) await key(app, image, "Tab");
      await key(app, image, "Return");
    };
    let count = 0;
    await focusAndPress("export");
    const exported = await lastToast(app, ++count);
    expect(exported).toMatchObject({
      text: "Imagem exportada em salvos: a-editada.png",
      action: "Mostrar na pasta",
    });
    expect(isPng(path.join(saveDir, "a-editada.png"))).toBe(true);
    await key(app, image, "Escape");
    await expect.poll(async () => (await viewerState(app, image)).mode).toBe("view");

    // Dica do app (não o title nativo): aparece no foco pelo teclado (e ao parar o mouse).
    await app.evaluate(({ webContents }, target) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      const base = { x: 6, y: 300, button: "left" as const, clickCount: 1 };
      contents.sendInputEvent({ type: "mouseDown", ...base });
      contents.sendInputEvent({ type: "mouseUp", ...base });
    }, image);
    await key(app, image, "Tab");
    await expect
      .poll(() =>
        inTab<string>(
          app,
          image,
          `document.querySelector("[data-agzos-viewer]").dataset.tip ?? ""`,
        ),
      )
      .toBe("Diminuir o zoom (−)");

    // Salvar (S): o arquivo original, com aviso e "Mostrar na pasta".
    await key(app, image, "s");
    const saved = await lastToast(app, ++count);
    expect(saved).toMatchObject({
      text: "Imagem salva em salvos: a.png",
      action: "Mostrar na pasta",
    });
    expect(isPng(path.join(saveDir, "a.png"))).toBe(true);

    await app.evaluate(({ clipboard }) => clipboard.clear());
    await focusAndPress("copy");
    expect((await lastToast(app, ++count)).text).toBe("Imagem copiada");
    expect(await clipboardHasImage(app)).toBe(true);

    // Editar (E): a imagem do site abre no Agzos Imagem numa guia nova.
    await key(app, image, "e");
    await expect(window.locator(".browser-tab")).toHaveCount(2, { timeout: 15_000 });
    expect(fs.readdirSync(saveDir)).toContain("a.png");
  } finally {
    await app.close();
  }
});
