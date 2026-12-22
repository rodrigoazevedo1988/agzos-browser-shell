import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";

// 5.6.2: site com login HTTP (Basic) abre o diálogo de usuário e senha.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const good = `Basic ${Buffer.from("admin:segredo").toString("base64")}`;

let server: http.Server;
let url = "";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    if (request.headers.authorization === good) {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Painel liberado</title><h1>Ok</h1>");
      return;
    }
    response.writeHead(401, {
      "content-type": "text/html",
      "www-authenticate": 'Basic realm="Painel de teste"',
    });
    response.end("<!doctype html><title>Sem acesso</title>401");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function loginDialog(app: ElectronApplication) {
  const find = () =>
    app.windows().find((page) => !page.isClosed() && page.url().startsWith("data:text/html"));
  await expect.poll(() => Boolean(find())).toBe(true);
  const dialog = find()!;
  await expect(dialog.locator("#where")).toContainText("127.0.0.1");
  return dialog;
}

test("5.6.2: login HTTP (cancelar, senha errada, senha certa)", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-http-auth-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: work },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    const tab = window.locator(".browser-tab").first();

    await omnibox.fill(url);
    await omnibox.press("Enter");
    let dialog = await loginDialog(app);
    await expect(dialog.getByText("Painel de teste")).toBeVisible();
    let closed = dialog.waitForEvent("close");
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await closed;
    await expect(tab).toContainText("Sem acesso");

    await omnibox.fill(`${url}?de-novo`);
    await omnibox.press("Enter");
    dialog = await loginDialog(app);
    await dialog.getByLabel("Usuário").fill("admin");
    await dialog.getByLabel("Senha").fill("errada");
    closed = dialog.waitForEvent("close");
    // O Enter fecha o diálogo antes de o Playwright soltar a tecla; o close abaixo confirma.
    await dialog
      .getByLabel("Senha")
      .press("Enter")
      .catch(() => {});
    await closed;

    dialog = await loginDialog(app);
    await expect(dialog.getByRole("alert")).toContainText("incorretos");
    await dialog.screenshot({ path: test.info().outputPath("login-http.png") });
    await dialog.getByLabel("Usuário").fill("admin");
    await dialog.getByLabel("Senha").fill("segredo");
    await dialog.getByRole("button", { name: "Fazer login" }).click();
    await expect(tab).toContainText("Painel liberado");
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
