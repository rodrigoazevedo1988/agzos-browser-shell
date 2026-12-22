import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type Page } from "@playwright/test";

// 5.6.3: som de digitação também nas páginas (campo, iframe about:blank e contenteditable). A
// página só avisa que uma tecla desceu; a casca toca. Pré-requisito: `bun run desktop:build`.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const HTML = `<!doctype html><title>digitar</title><input id="campo"><div id="rico" contenteditable>x</div>
<button id="botao">b</button><iframe id="vazio"></iframe>
<script>document.getElementById("vazio").contentDocument.body.innerHTML = '<textarea id="dentro"></textarea>';</script>`;

test("som de digitação nas páginas, e silêncio fora de campos ou desligado", async () => {
  test.setTimeout(90_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-typing-"));
  const server = http.createServer((_request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8");
    response.end(HTML);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await window.evaluate(() => {
      const counter = window as unknown as { played: number };
      const original = AudioBufferSourceNode.prototype.start;
      counter.played = 0;
      AudioBufferSourceNode.prototype.start = function (...args) {
        counter.played += 1;
        return original.apply(this, args);
      };
    });
    const played = () => window.evaluate(() => (window as unknown as { played: number }).played);
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    await omnibox.fill(url);
    await omnibox.press("Enter");
    let page: Page | undefined;
    await expect
      .poll(() => Boolean((page = app.windows().find((item) => item.url() === url))))
      .toBe(true);
    const tab = page!;
    await tab.locator("#campo").waitFor();
    // O iframe about:blank é armado pela página na próxima volta (1 s).
    await tab.waitForTimeout(1300);

    const type = async (action: () => Promise<void>) => {
      const before = await played();
      await action();
      await tab.waitForTimeout(250);
      return (await played()) - before;
    };
    const keys = () => tab.keyboard.type("abc", { delay: 60 });
    await tab.locator("#campo").click();
    expect(await type(keys)).toBe(3);
    await tab.locator("#rico").click();
    expect(await type(keys)).toBe(3);
    await tab.frameLocator("#vazio").locator("#dentro").click();
    expect(await type(keys)).toBe(3);

    // Fora de um campo, atalho e evento forjado pela página: silêncio.
    await tab.locator("#botao").focus();
    expect(await type(keys)).toBe(0);
    await tab.locator("#campo").click();
    expect(await type(() => tab.keyboard.press("Control+a"))).toBe(0);
    expect(
      await type(() =>
        tab.evaluate(() => {
          document
            .getElementById("campo")!
            .dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
        }),
      ),
    ).toBe(0);

    // Desligado nas Configurações, a página aberta para de tocar na hora.
    await window.getByRole("button", { name: "Nova aba", exact: true }).first().click();
    await omnibox.fill("agzos://configuracoes");
    await omnibox.press("Enter");
    await window
      .getByRole("navigation", { name: "Seções das configurações" })
      .getByRole("button", { name: "Aparência" })
      .click();
    await window.getByRole("switch", { name: "Som do teclado" }).click();
    await window.waitForTimeout(300);
    expect(await type(() => tab.locator("#campo").pressSequentially("abc", { delay: 60 }))).toBe(0);
  } finally {
    await app.close().catch(() => {});
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
