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

// 5.3.0 (bloco B): submenus do ⋯ na camada dos painéis — Histórico (guias e janelas
// fechadas com título/contagem reais, sites por período) e Senhas e preenchimento
// automático. Pré-requisito: `bun run desktop:build`; no Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MOD = process.platform === "darwin" ? "Meta" : "Control";
let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const name = (request.url ?? "/").slice(1).replace(/[^a-z0-9-]/gi, "") || "inicio";
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(
      `<!doctype html><html><head><meta charset="utf-8"><title>Página ${name.toUpperCase()}</title></head><body><h1>${name}</h1></body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-menu-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window };
}

const tabs = (page: Page) => page.locator(".tabs .browser-tab");
const shells = (app: ElectronApplication) =>
  app.windows().filter((page) => page.url().includes("/dist/index.html"));

async function go(window: Page, url: string) {
  const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
  await omnibox.fill(url);
  await omnibox.press("Enter");
}

async function overlayPage(app: ElectronApplication) {
  let found: Page | undefined;
  await expect
    .poll(() => {
      found = app.windows().find((page) => page.url().endsWith("/overlay.html"));
      return Boolean(found);
    })
    .toBe(true);
  return found!;
}

test("5.3.0: ⋯ › Histórico mostra guias e janelas fechadas e os sites de hoje; Senhas abre o Agzos Key", async () => {
  const { app, window } = await launch();
  try {
    await go(window, `${origin}/alfa`);
    await expect(tabs(window).first()).toContainText("Página ALFA");
    await window.keyboard.press(`${MOD}+t`);
    await go(window, `${origin}/beta`);
    await expect(tabs(window).last()).toContainText("Página BETA");
    await window.keyboard.press(`${MOD}+w`);
    await expect(tabs(window)).toHaveCount(1);

    // Uma segunda janela com duas guias, fechada: entra como "Janela · 2 guias".
    await window.keyboard.press(`${MOD}+n`);
    await expect.poll(() => shells(app).length, { timeout: 15_000 }).toBe(2);
    const second = shells(app).find((page) => page !== window)!;
    await second.locator('.browser-stage[data-ready="true"]').waitFor();
    await go(second, `${origin}/gama`);
    await expect(tabs(second).first()).toContainText("Página GAMA");
    await second.keyboard.press(`${MOD}+t`);
    await go(second, `${origin}/delta`);
    await expect(tabs(second).last()).toContainText("Página DELTA");
    // A sessão da janela chega ao main (gravação com atraso de até 1 s).
    await second.waitForTimeout(1500);
    // Fecha a janela mais nova (a segunda), como pelo X.
    await app.evaluate(({ BrowserWindow }) => {
      const wins = BrowserWindow.getAllWindows()
        .filter((win) => win.webContents.getURL().includes("/dist/index.html"))
        .sort((a, b) => b.id - a.id);
      if (wins.length > 1) wins[0]!.close();
    });
    await expect.poll(() => shells(app).length, { timeout: 15_000 }).toBe(1);

    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    const layer = await overlayPage(app);
    const menu = layer.getByRole("menu", { name: "Menu do Agzos" });
    await menu.getByRole("menuitem", { name: "Histórico" }).hover();
    const history = layer.getByRole("menu", { name: "Histórico", exact: true });
    await expect(history).toBeVisible();
    await expect(menu).toBeVisible();
    const closed = history.getByRole("group", { name: "Guias fechadas recentemente" });
    await expect(closed.getByRole("menuitem", { name: /Janela · 2 guias/ })).toBeVisible();
    await expect(closed.getByRole("menuitem", { name: /Página BETA/ })).toBeVisible();
    await expect(closed.getByText("1 guia", { exact: true })).toHaveCount(0);
    await expect(
      history.getByRole("group", { name: "Hoje" }).getByRole("menuitem").first(),
    ).toBeVisible();

    // Reabrir a guia escolhida.
    await closed.getByRole("menuitem", { name: /Página BETA/ }).click();
    await expect(tabs(window)).toHaveCount(2);
    await expect(tabs(window).last()).toContainText("Página BETA");

    // Teclado: → abre o submenu de Senhas; Enter em "Agzos Key" abre o cofre.
    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    const again = await overlayPage(app);
    const parent = again
      .getByRole("menu", { name: "Menu do Agzos" })
      .getByRole("menuitem", { name: "Senhas e preenchimento automático" });
    await parent.focus();
    await again.keyboard.press("ArrowRight");
    const keyMenu = again.getByRole("menu", { name: "Senhas e preenchimento automático" });
    await expect(keyMenu.getByRole("menuitem", { name: "Agzos Key" })).toBeFocused();
    await expect(keyMenu.getByRole("menuitem", { name: "Métodos de pagamento" })).toBeVisible();
    await again.keyboard.press("ArrowLeft");
    await expect(keyMenu).toHaveCount(0);
    await again.keyboard.press("ArrowRight");
    await again.keyboard.press("Enter");
    const keyLayer = await overlayPage(app);
    await expect(keyLayer.getByRole("complementary", { name: "Agzos Key" })).toBeVisible();
  } finally {
    await app.close();
  }
});
