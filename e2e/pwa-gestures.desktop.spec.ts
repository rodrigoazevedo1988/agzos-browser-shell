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

// 5.5.0 (bloco P): gestos de touchpad no PWA instalado, nos dois jeitos em que ele roda:
// - janela do app aberta pelo navegador (Windows e Linux; Mac sem clone);
// - modo app do macOS (clone com o marcador agzos-pwa.json; aqui por AGZOS_TEST_PWA_HOST).
// Os eventos de roda entram por webContents.sendInputEvent (o mesmo caminho do Chromium
// que o trackpad usa). O Electron não repassa phase/momentumPhase no sendInputEvent (cada
// evento vira um "began" + "ended" sem delta); por isso a sequência imita os deltas de um
// trackpad real: começa pequena, tem ruído diagonal e eventos sem delta e decai no fim. Os
// caminhos do sistema (swipe do macOS, app-command do Windows) são emitidos na janela.
// Pré-requisito: `bun run desktop:build`; no Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let server: http.Server;
let origin = "";
let crossOrigin = "";
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGO4YqIARwzEcQDsgxKBAWEG3AAAAABJRU5ErkJggg==",
  "base64",
);

const html = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
  `<link rel="manifest" href="/pwa/manifest.json"></head>` +
  `<body style="margin:0;height:100vh">${body}</body></html>`;

const FULL = "position:fixed;inset:0;width:100%;height:100%;border:0";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const url = (request.url ?? "/").split("?")[0]!;
    const send = (type: string, body: string | Buffer) => {
      response.writeHead(200, { "content-type": type });
      response.end(body);
    };
    if (url === "/pwa/manifest.json") {
      send(
        "application/manifest+json",
        JSON.stringify({
          name: "Gestos PWA",
          start_url: "/pwa/",
          scope: "/pwa/",
          display: "standalone",
          icons: [{ src: "/pwa/icon.png", sizes: "192x192", type: "image/png" }],
        }),
      );
      return;
    }
    if (url === "/pwa/icon.png") return send("image/png", TINY_PNG);
    // App cuja tela é um iframe about:blank escrito com document.write (como o HTML do
    // Apps Script): sem preload próprio, quem arma o iframe é o quadro de cima.
    if (url === "/pwa/blank") {
      return send(
        "text/html; charset=utf-8",
        html(
          "Gestos blank",
          `<iframe id="f" style="${FULL}"></iframe><script>
            const d = document.getElementById("f").contentDocument;
            d.open();
            d.write('<body style="margin:0;height:100vh">dentro</body>');
            d.close();
          </script>`,
        ),
      );
    }
    // App embrulhado num iframe de outro site (processo próprio, preload próprio).
    if (url === "/pwa/cross") {
      return send(
        "text/html; charset=utf-8",
        html("Gestos cross", `<iframe style="${FULL}" src="${crossOrigin}/inner"></iframe>`),
      );
    }
    if (url === "/inner") {
      return send("text/html; charset=utf-8", html("Interno", "<p>interno</p>"));
    }
    const name = /^\/pwa\/(\w*)$/.exec(url)?.[1];
    if (name === undefined) {
      response.writeHead(404);
      response.end();
      return;
    }
    send("text/html; charset=utf-8", html(`Gestos ${name || "inicio"}`, `<h1>${name}</h1>`));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
  // localhost é outro site para o Chromium: o iframe vira um processo à parte (OOPIF).
  crossOrigin = `http://localhost:${port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

/** Roda uma função no main com a janela do app e a página (WebContentsView) dele. */
function inPwa<T>(app: ElectronApplication, source: string, arg: unknown = null): Promise<T> {
  return app.evaluate(
    async ({ BrowserWindow }, [code, value]) => {
      const win = BrowserWindow.getAllWindows().find((item) =>
        item.webContents.getURL().startsWith("data:text/html"),
      );
      const view = win?.contentView.children[0] as Electron.WebContentsView | undefined;
      if (!win || !view) return null;
      const run = new Function("win", "page", "arg", `return (${code})(win, page, arg);`);
      return run(win, view.webContents, value);
    },
    [source, arg] as const,
  ) as Promise<T>;
}

const pageUrl = (app: ElectronApplication) =>
  inPwa<string | null>(app, "(win, page) => page.getURL()");
const zoomLevel = (app: ElectronApplication) =>
  inPwa<number>(app, "(win, page) => page.getZoomLevel()");

/**
 * Deslizar de dois dedos como um trackpad manda: acelera, tem ruído diagonal e eventos
 * sem delta (que o Chromium entrega à página como wheel 0,0), desacelera (inércia).
 * `sign` é o do deltaX que a página vê: -1 = dedos para a direita (voltar). O
 * sendInputEvent inverte o sinal (como a roda do sistema), daí o `-sign` abaixo.
 */
function trackpadSwipe(sign: 1 | -1) {
  const steps: Array<[number, number]> = [
    [0, 0],
    [2, 1],
    [3, 2], // diagonal: até a 5.4 zerava a soma
    [6, 1],
    [11, 2],
    [17, 3],
    [0, 0],
    [22, 2],
    [30, 1],
    [8, 6], // diagonal no meio
    [24, 2],
    [18, 1],
    [13, 1],
    [9, 1],
    [6, 0],
    // Inércia (momentumPhase no trackpad): continua depois que os dedos saem.
    [0, 0],
    [14, 1],
    [11, 0],
    [9, 1],
    [7, 0],
    [5, 0],
    [4, 1],
    [2, 1],
  ];
  return steps.map(([dx, dy]) => ({
    type: "mouseWheel",
    x: 400,
    y: 300,
    deltaX: -sign * dx,
    deltaY: -dy,
    hasPreciseScrollingDeltas: true,
    canScroll: true,
  }));
}

/**
 * Pinça do trackpad: Ctrl + roda com deltas fracionários (o Chromium gera assim). `sign`
 * do deltaY que a página vê: -1 = aproximar.
 */
function trackpadPinch(sign: 1 | -1) {
  return Array.from({ length: 10 }, () => ({
    type: "mouseWheel",
    x: 400,
    y: 300,
    deltaX: 0,
    deltaY: -sign * 7.25,
    modifiers: ["control"],
    hasPreciseScrollingDeltas: true,
    canScroll: true,
  }));
}

async function sendEvents(app: ElectronApplication, events: object[]) {
  await inPwa(
    app,
    `async (win, page, list) => {
      for (const event of list) {
        page.sendInputEvent(event);
        await new Promise((resolve) => setTimeout(resolve, 8));
      }
    }`,
    events,
  );
  // Fim do movimento (pausa maior que SWIPE_GAP_MS) antes do próximo gesto.
  await new Promise((resolve) => setTimeout(resolve, 450));
}

async function load(app: ElectronApplication, url: string) {
  await inPwa(app, "(win, page, url) => page.loadURL(url).catch(() => {})", url);
  await expect.poll(() => pageUrl(app)).toBe(url);
  await expect.poll(() => inPwa<boolean>(app, "(win, page) => page.isLoading()")).toBe(false);
}

/** Histórico do app: a → b → c (fica em c). */
async function history(app: ElectronApplication, pages: string[]) {
  for (const page of pages) await load(app, `${origin}${page}`);
}

/** Roteiro comum aos dois modos (janela no navegador e modo app do macOS). */
async function gestureScript(app: ElectronApplication) {
  await history(app, ["/pwa/a", "/pwa/b", "/pwa/c"]);

  // Dois dedos para a direita: volta; para a esquerda: avança.
  await sendEvents(app, trackpadSwipe(-1));
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/b`);
  await sendEvents(app, trackpadSwipe(1));
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/c`);

  // O mesmo gesto por dois caminhos (página + swipe do macOS) volta uma página só.
  await inPwa(app, "(win) => win.emit('swipe', {}, 'right')");
  await sendEvents(app, trackpadSwipe(-1));
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/b`);
  await new Promise((resolve) => setTimeout(resolve, 800));
  expect(await pageUrl(app)).toBe(`${origin}/pwa/b`);

  // app-command do Windows (botão lateral, driver de touchpad): volta e avança.
  await new Promise((resolve) => setTimeout(resolve, 700));
  await inPwa(app, "(win) => win.emit('app-command', {}, 'browser-backward')");
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/a`);
  await inPwa(app, "(win) => win.emit('app-command', {}, 'browser-forward')");
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/b`);
  // swipe do macOS sozinho (três dedos): avança.
  await new Promise((resolve) => setTimeout(resolve, 700));
  await inPwa(app, "(win) => win.emit('swipe', {}, 'left')");
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/c`);

  // Pinça: aproxima e afasta o zoom do app.
  const before = await zoomLevel(app);
  await sendEvents(app, trackpadPinch(-1));
  await expect.poll(() => zoomLevel(app)).toBeGreaterThan(before);
  const zoomed = await zoomLevel(app);
  await sendEvents(app, trackpadPinch(1));
  await expect.poll(() => zoomLevel(app)).toBeLessThan(zoomed);

  // App cuja tela é um iframe about:blank (Apps Script): a roda vai para o iframe.
  await history(app, ["/pwa/blank"]);
  // O quadro de cima arma o iframe sem preload em até 1 s.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await sendEvents(app, trackpadSwipe(-1));
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/c`);

  // App embrulhado num iframe de outro site (OOPIF, preload próprio): deslizar e pinça.
  await history(app, ["/pwa/cross"]);
  await new Promise((resolve) => setTimeout(resolve, 800));
  // (ir para cross depois de voltar a c corta o avanço: o histórico é … c → cross)
  await sendEvents(app, trackpadSwipe(-1));
  await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/c`);
  await history(app, ["/pwa/cross"]);
  await new Promise((resolve) => setTimeout(resolve, 800));
  const cross = await zoomLevel(app);
  await sendEvents(app, trackpadPinch(-1));
  await expect.poll(() => zoomLevel(app)).toBeGreaterThan(cross);
}

test("5.5.0: PWA aberto pelo navegador (Windows): deslizar, pinça, app-command e iframes", async () => {
  test.setTimeout(120_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-pwag-"));
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-home-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: {
      ...process.env,
      AGZOS_USER_DATA: profile,
      AGZOS_TEST_PWA_CONFIRM: "1",
      AGZOS_TEST_HOME: home,
    },
  });
  try {
    const window: Page = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    await omnibox.fill(`${origin}/pwa/`);
    await omnibox.press("Enter");
    const install = window.getByRole("button", { name: "Instalar o app" });
    await expect(install).toBeVisible({ timeout: 20_000 });
    await install.click();
    await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/`);
    await gestureScript(app);
  } finally {
    await app.close();
  }
});

test("5.5.0: PWA no modo app do macOS (clone): deslizar, pinça, swipe e iframes", async () => {
  test.setTimeout(120_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-pwah-"));
  const marker = path.join(profile, "agzos-pwa.json");
  fs.writeFileSync(
    marker,
    JSON.stringify({
      schema: 1,
      id: "abcdef0123456789",
      name: "Gestos PWA",
      startUrl: `${origin}/pwa/`,
      scope: `${origin}/pwa/`,
      origin,
      version: "teste",
      agzosApp: null,
      userData: profile,
    }),
  );
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile, AGZOS_TEST_PWA_HOST: marker },
  });
  try {
    await app.firstWindow();
    await expect.poll(() => pageUrl(app)).toBe(`${origin}/pwa/`);
    await gestureScript(app);
  } finally {
    await app.close();
  }
});
