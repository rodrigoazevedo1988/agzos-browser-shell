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

// 5.4 bloco U: barra de status (link sob o cursor, zoom, sem cobrir a página), ocultar a
// interface (página na janela inteira, também em tiling) e personalizar a barra.
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const PAGES: Record<string, string> = {
  "/a": `<!doctype html><title>Página A</title><body style="margin:0">
    <a id="link" href="/destino-do-link" style="display:block;width:400px;height:200px;background:#cde">link</a>`,
  "/b": "<!doctype html><title>Página B</title><h1>b</h1>",
};

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGES[req.url ?? "/"] ?? PAGES["/b"]);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

/** Bounds das views de página (guias) da janela, pela URL. */
async function pageViews(app: ElectronApplication, needle: string) {
  return app.evaluate(({ BrowserWindow }, text) => {
    const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())!;
    return window.contentView.children
      .map((child) => {
        const contents = (child as { webContents?: Electron.WebContents }).webContents;
        if (!contents || contents.isDestroyed() || !contents.getURL().includes(text)) return null;
        return (child as Electron.WebContentsView).getBounds();
      })
      .filter((item): item is Electron.Rectangle => item !== null && item.width > 0);
  }, needle);
}

async function overlay(app: ElectronApplication) {
  let layer: Page | undefined;
  await expect
    .poll(() => {
      layer = app.windows().find((page) => page.url().endsWith("/overlay.html"));
      return Boolean(layer);
    })
    .toBe(true);
  return layer!;
}

async function menuItem(app: ElectronApplication, window: Page, name: RegExp) {
  await window.getByRole("button", { name: "Menu do Agzos" }).click();
  const layer = await overlay(app);
  await layer.getByRole("menuitem", { name }).click();
}

/** O main manda o ponteiro à casca (o cursor real do xvfb não se move com o Playwright). */
async function pointer(app: ElectronApplication, point: { x: number; y: number } | null) {
  await app.evaluate(({ BrowserWindow }, value) => {
    const window = BrowserWindow.getAllWindows().find((item) => !item.isDestroyed())!;
    window.webContents.send("agzos:ui-pointer", value);
  }, point);
}

test("5.4: barra de status, ocultar a interface e personalizar a barra", async () => {
  test.setTimeout(120_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-u-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await go(window, `${origin}/a`);
    await expect(window.locator(".browser-tab.active")).toContainText("Página A");

    // --- Barra de status pelo menu ⋯ (camada acima da página) ---
    await menuItem(app, window, /^Mostrar a barra de status/);
    const bar = window.locator(".status-bar");
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("1 guia");
    await expect(bar.locator(".status-load")).toHaveText("Pronto");
    // A página encolhe: a view termina acima da barra.
    const barBox = (await bar.boundingBox())!;
    await expect
      .poll(async () => {
        const [view] = await pageViews(app, `${origin}/a`);
        return view ? view.y + view.height <= Math.round(barBox.y) + 1 : false;
      })
      .toBe(true);

    // Link sob o cursor (update-target-url do Chromium; só o texto do endereço).
    const page = app.windows().find((item) => item.url() === `${origin}/a`)!;
    await page.hover("#link");
    await expect(bar.locator(".status-link")).toHaveText(`${origin}/destino-do-link`);
    await page.mouse.move(600, 400);
    await expect(bar.locator(".status-link")).toHaveText("");

    // Slider de zoom: degrau a degrau, vale para o host (o main só aceita degraus).
    await bar.getByRole("button", { name: "Aumentar zoom" }).click();
    await expect(bar.locator(".status-zoom-value")).toHaveText("110%");
    await bar.getByLabel("Zoom da guia").fill("9");
    await expect(bar.locator(".status-zoom-value")).toHaveText("125%");
    expect(
      await app.evaluate(
        ({ webContents }, url) =>
          webContents
            .getAllWebContents()
            .find((item) => item.getURL() === url)!
            .getZoomFactor(),
        `${origin}/a`,
      ),
    ).toBeCloseTo(1.25);
    await bar.getByRole("button", { name: /^Zoom 125%/ }).click();
    await expect(bar.locator(".status-zoom-value")).toHaveText("100%");

    // --- Ocultar a interface (Ctrl+F11): a página ocupa a janela inteira ---
    const toolbar = window.locator(".toolbar");
    const contentSize = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getContentSize());
    // Foco fora da barra de endereço (com ele, a barra de cima fica presa à vista).
    await bar.locator(".status-tabs").click();
    await window.keyboard.press("Control+F11");
    await expect(toolbar).toBeHidden();
    await expect(bar).toBeHidden();
    await expect
      .poll(async () => {
        const [view] = await pageViews(app, `${origin}/a`);
        const [width, height] = await contentSize();
        // Sem barras em volta (o Agzos AI aberto fica à direita): do topo até embaixo.
        return view
          ? view.y <= 1 && view.y + view.height >= height! - 1 && view.x <= 1 && width! > 0
          : false;
      })
      .toBe(true);
    // O ponteiro na borda de cima traz a barra; fora dela, some.
    await pointer(app, { x: 500, y: 1 });
    await expect(toolbar).toBeVisible();
    await pointer(app, { x: 500, y: 600 });
    await expect(toolbar).toBeHidden();
    // Borda de baixo: a barra de status.
    const [, height] = await contentSize();
    await pointer(app, { x: 500, y: height! - 1 });
    await expect(bar).toBeVisible();
    await pointer(app, { x: 500, y: 300 });
    await expect(bar).toBeHidden();
    // Ctrl+L mostra a barra com o foco no endereço; o próximo comando sai dela.
    await window.keyboard.press("Control+l");
    await expect(toolbar).toBeVisible();
    await expect(omnibox(window)).toBeFocused();
    await window.keyboard.press("Control+F11");
    await expect(toolbar).toBeVisible();

    // Tiling com a interface oculta: os dois panes vão até as bordas de cima e de baixo.
    await window.keyboard.press("Control+Alt+Shift+S");
    await go(window, `${origin}/b`);
    await expect(window.locator(".split-view")).toBeVisible();
    await bar.locator(".status-tabs").click();
    await window.keyboard.press("Control+F11");
    await expect(toolbar).toBeHidden();
    await expect
      .poll(async () => {
        const views = [
          ...(await pageViews(app, `${origin}/a`)),
          ...(await pageViews(app, `${origin}/b`)),
        ];
        const [, full] = await contentSize();
        return (
          views.length === 2 &&
          views.every((view) => view.y < 60 && view.y + view.height >= full! - 2)
        );
      })
      .toBe(true);
    await window.keyboard.press("Control+F11");
    await expect(toolbar).toBeVisible();

    // --- Personalizar a barra: tirar o Agzos AI e voltar ao padrão ---
    await menuItem(app, window, /^Personalizar barra de ferramentas/);
    const editor = window.getByRole("region", { name: "Personalizar barra de ferramentas" });
    await expect(editor).toBeVisible();
    // A faixa do editor entra no fluxo: nenhuma view fica por cima dela.
    const editorBox = (await editor.boundingBox())!;
    await expect
      .poll(async () =>
        (await pageViews(app, origin)).every(
          (view) => view.y >= Math.round(editorBox.y + editorBox.height) - 1,
        ),
      )
      .toBe(true);
    await window.locator('[data-tb-item="ai"]').hover();
    await window.getByRole("button", { name: "Remover Agzos AI" }).click();
    await editor.getByRole("button", { name: "Concluir" }).click();
    await expect(window.getByRole("button", { name: "Alternar Agzos AI" })).toHaveCount(0);
    await menuItem(app, window, /^Personalizar barra de ferramentas/);
    await editor.getByRole("button", { name: "Restaurar padrão" }).click();
    await editor.getByRole("button", { name: "Concluir" }).click();
    await expect(window.getByRole("button", { name: "Alternar Agzos AI" })).toHaveCount(1);
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
