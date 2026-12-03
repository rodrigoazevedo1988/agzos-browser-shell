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

// 5.5 (bloco C): editor de cookies nativo (flag cookie_editor). Servidor local: lê,
// edita, cria, apaga, exporta/importa e confere que a guia anônima não vê nem grava
// cookies da sessão normal. Pré-requisito: `bun run desktop:build`; no Linux sem tela,
// sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const route = (request.url ?? "/").split("?")[0];
    const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
    if (route === "/com-cookie") headers["set-cookie"] = "inicial=1; Path=/";
    response.writeHead(200, headers);
    response.end(`<!doctype html><title>Cookies ${route}</title><h1>Cookies</h1>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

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

async function pageCookies(app: ElectronApplication, url: string): Promise<string> {
  return app.evaluate(
    ({ webContents }, target) =>
      webContents
        .getAllWebContents()
        .find((contents) => contents.getURL() === target)!
        .executeJavaScript("document.cookie"),
    url,
  );
}

async function openEditor(app: ElectronApplication, window: Page) {
  await window.getByRole("button", { name: "Informações do site" }).click();
  const layer = await overlayPage(app);
  const site = layer.getByRole("complementary", { name: "Informações do site" });
  await site.getByTestId("site-cookies").getByRole("button", { name: "Gerenciar cookies" }).click();
  const panel = layer.getByRole("complementary", { name: "Editor de cookies" });
  await expect(panel).toBeVisible();
  return panel;
}

async function go(window: Page, url: string) {
  const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
  await omnibox.fill(url);
  await omnibox.press("Enter");
}

test("5.5: editor de cookies (ler, editar, criar, apagar, exportar, importar, anônima)", async () => {
  test.setTimeout(120_000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-cookie-editor-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: work },
  });
  const url = `${origin}/com-cookie`;
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await go(window, url);
    await expect(window.locator(".browser-tab").first()).toContainText("Cookies /com-cookie");
    await expect.poll(() => pageCookies(app, url)).toBe("inicial=1");

    // Ler: o cookie que o servidor mandou, na sessão normal.
    const panel = await openEditor(app, window);
    await expect(panel).toContainText("127.0.0.1 · Sessão normal");
    const list = panel.getByRole("list", { name: "Cookies do site" });
    await expect(list.locator("[data-cookie='inicial']")).toContainText("1");

    // Editar o valor.
    await panel.getByRole("button", { name: "Editar inicial" }).click();
    await panel.getByLabel("Valor").fill("2");
    await panel.getByRole("button", { name: "Salvar" }).click();
    await expect(panel.getByRole("status")).toContainText("Cookie salvo.");
    await expect.poll(() => pageCookies(app, url)).toBe("inicial=2");

    // Criar um cookie novo; domínio de outro site é recusado.
    await panel.getByRole("button", { name: "Novo cookie" }).click();
    await panel.getByLabel("Nome").fill("novo");
    await panel.getByLabel("Valor").fill("x");
    await panel.getByLabel("Domínio").fill("outrosite.com");
    await panel.getByRole("button", { name: "Criar" }).click();
    await expect(panel.getByRole("alert")).toContainText("127.0.0.1");
    await panel.getByLabel("Domínio").fill("127.0.0.1");
    await panel.getByRole("button", { name: "Criar" }).click();
    await expect(panel.getByRole("status")).toContainText("Cookie criado.");
    await expect.poll(() => pageCookies(app, url)).toContain("novo=x");

    // Apagar um.
    await panel.getByRole("button", { name: "Apagar novo" }).click();
    await expect(list.locator("[data-cookie='novo']")).toHaveCount(0);
    await expect.poll(() => pageCookies(app, url)).toBe("inicial=2");

    // Exportar JSON (Cookie-Editor) para a área de transferência.
    await panel.getByRole("button", { name: "Exportar" }).click();
    await panel.getByRole("menuitem", { name: "Copiar JSON (Cookie-Editor)" }).click();
    await expect(panel.getByRole("status")).toContainText("1 cookie copiado (JSON).");
    const exported = JSON.parse(await app.evaluate(({ clipboard }) => clipboard.readText()));
    expect(exported).toEqual([
      expect.objectContaining({ name: "inicial", value: "2", domain: "127.0.0.1", hostOnly: true }),
    ]);

    // Importar cookies.txt colado: o do outro domínio fica de fora.
    await panel.getByRole("button", { name: "Importar" }).click();
    await panel
      .getByLabel("Texto para importar")
      .fill(
        [
          "# Netscape HTTP Cookie File",
          "127.0.0.1\tFALSE\t/\tFALSE\t0\timportado\tsim",
          ".outrosite.com\tTRUE\t/\tFALSE\t0\tintruso\tnao",
        ].join("\n"),
      );
    await panel.getByRole("button", { name: "Importar", exact: true }).click();
    await expect(panel.getByRole("status")).toContainText("1 cookie importado; 1 ficou de fora");
    await expect.poll(() => pageCookies(app, url)).toContain("importado=sim");

    // Guia anônima: não vê os cookies da sessão normal e o que cria fica só nela.
    await panel.getByRole("button", { name: "Fechar cookies" }).click();
    await window.keyboard.press("Control+Shift+N");
    const privateUrl = `${origin}/sem-cookie`;
    await go(window, privateUrl);
    await expect.poll(() => pageCookies(app, privateUrl).catch(() => null)).toBe("");
    const privatePanel = await openEditor(app, window);
    await expect(privatePanel).toContainText("Guia anônima");
    await expect(privatePanel).toContainText("Nenhum cookie neste site.");
    await privatePanel.getByRole("button", { name: "Novo cookie" }).click();
    await privatePanel.getByLabel("Nome").fill("anonimo");
    await privatePanel.getByLabel("Valor").fill("1");
    await privatePanel.getByRole("button", { name: "Criar" }).click();
    await expect(privatePanel.getByRole("status")).toContainText("Cookie criado.");
    await expect.poll(() => pageCookies(app, privateUrl)).toBe("anonimo=1");
    const normal = await app.evaluate(async ({ session }) =>
      (await session.defaultSession.cookies.get({})).map((cookie) => cookie.name).sort(),
    );
    expect(normal).toEqual(["importado", "inicial"]);

    // Apagar todos (na anônima): a sessão normal continua com os dela.
    await privatePanel.getByRole("button", { name: "Apagar todos" }).click();
    await privatePanel.getByRole("button", { name: /Confirmar: apagar 1/ }).click();
    await expect(privatePanel.getByRole("status")).toContainText("1 cookie apagado.");
    await expect.poll(() => pageCookies(app, privateUrl)).toBe("");
    await expect.poll(() => pageCookies(app, url)).toBe("inicial=2; importado=sim");
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
