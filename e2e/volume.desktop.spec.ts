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

// 5.5 (bloco V): volume por guia de 0 % a 600 %. Página local com <audio> da mesma origem
// e <video> de outra origem sem CORS: a primeira passa pelo GainNode (mundo isolado 4141),
// a segunda fica no volume da mídia (até 100 %) e continua tocando, nunca muda.
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

/** WAV curto (tom de 440 Hz), tocado em loop. */
function toneWav(seconds = 1, rate = 8000) {
  const samples = seconds * rate;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write("WAVEfmt ", 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i += 1) {
    buffer.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 12000), 44 + i * 2);
  }
  return buffer;
}

const WAV = toneWav();
let mainServer: http.Server;
let otherServer: http.Server;
let origin = "";
let other = "";

function serve(handler: (url: string, res: http.ServerResponse) => void) {
  const server = http.createServer((req, res) => handler(req.url ?? "/", res));
  return new Promise<{ server: http.Server; origin: string }>((resolve) =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      }),
    ),
  );
}

test.beforeAll(async () => {
  // Outra porta = outra origem; sem Access-Control-Allow-Origin.
  ({ server: otherServer, origin: other } = await serve((_url, res) => {
    res.writeHead(200, { "content-type": "audio/wav", "content-length": WAV.length });
    res.end(WAV);
  }));
  ({ server: mainServer, origin } = await serve((url, res) => {
    if (url.startsWith("/tone.wav")) {
      res.writeHead(200, { "content-type": "audio/wav", "content-length": WAV.length });
      res.end(WAV);
      return;
    }
    const cross = url.startsWith("/cross");
    const same = url.startsWith("/same") || url.startsWith("/both");
    const foreign = cross || url.startsWith("/both");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>Som</title><h1>som</h1>
      ${same ? `<audio id="same" src="/tone.wav" loop></audio>` : ""}
      ${foreign ? `<video id="cross" src="${other}/tone.wav" loop width="80" height="40"></video>` : ""}
      <script>for (const m of document.querySelectorAll("audio, video")) m.play().catch(() => {});</script>`);
  }));
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => mainServer.close(() => resolve()));
  await new Promise<void>((resolve) => otherServer.close(() => resolve()));
});

const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

/** Relatório do controlador no mundo isolado 4141 da guia com `url` (null sem controlador). */
function report(app: ElectronApplication, url: string) {
  return app.evaluate(async ({ webContents }, target) => {
    const contents = webContents.getAllWebContents().find((item) => item.getURL() === target);
    if (!contents) return null;
    return contents.executeJavaScriptInIsolatedWorld(4141, [
      { code: "window.__agzosVolume4141 ? window.__agzosVolume4141.report() : null" },
    ]);
  }, url);
}

/** Lê a página (só leitura, pelo teste). */
function inPage<T>(app: ElectronApplication, url: string, code: string) {
  return app.evaluate(
    ({ webContents }, [target, source]) =>
      webContents
        .getAllWebContents()
        .find((item) => item.getURL() === target)
        ?.executeJavaScript(source!)
        .catch(() => null) as Promise<T | null> | undefined,
    [url, code] as const,
  );
}

async function layerOf(app: ElectronApplication) {
  let layer: Page | undefined;
  await expect
    .poll(() => {
      layer = app.windows().find((page) => page.url().endsWith("/overlay.html"));
      return Boolean(layer);
    })
    .toBe(true);
  return layer!;
}

test("5.5: volume por guia com reforço até 600 % e queda para o volume da mídia sem CORS", async () => {
  test.setTimeout(120_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-vol-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();

    // 1) Mesma origem + outra origem sem CORS na mesma página.
    const both = `${origin}/both`;
    await go(window, both);
    await expect(window.locator(".browser-tab.active")).toContainText("Som");
    await expect
      .poll(() => inPage<boolean>(app, both, "!document.getElementById('cross').paused"), {
        timeout: 15_000,
      })
      .toBe(true);

    // Botão da barra (a guia toca som) abre o painel na camada.
    const button = window.getByRole("button", { name: "Volume da guia", exact: true });
    await expect(button).toBeVisible({ timeout: 15_000 });
    await button.click();
    const layer = await layerOf(app);
    const panel = layer.getByRole("complementary", { name: "Volume da guia" });
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "300%", exact: true }).click();

    await expect
      .poll(() => report(app, both), { timeout: 10_000 })
      .toMatchObject({
        level: 300,
        media: 2,
        boosted: 1,
        limited: 1,
      });
    // A mídia de outra origem não entrou no grafo: segue no volume dela e tocando.
    expect(await inPage<number>(app, both, "document.getElementById('cross').volume")).toBe(1);
    expect(await inPage<boolean>(app, both, "document.getElementById('cross').muted")).toBe(false);
    await expect(panel.locator(".volume-note")).toContainText("CORS");
    await expect(panel.getByLabel("Volume atual")).toHaveText("300 %");
    // Indicador na guia.
    await expect(window.locator(".browser-tab.active .tab-volume-level")).toHaveText("300%");

    // Abaixo de 100 %: a de outra origem cai pelo volume da mídia.
    await panel.getByRole("button", { name: "50%", exact: true }).click();
    await expect
      .poll(() => inPage<number>(app, both, "document.getElementById('cross').volume"))
      .toBeCloseTo(0.5);
    await expect.poll(() => report(app, both)).toMatchObject({ level: 50, limited: 0 });
    await expect(window.locator(".browser-tab.active .tab-volume-level")).toHaveText("50%");

    // Barra vertical recolhida: o número some (fica na dica) e o selo fica no canto do
    // favicon, dentro da guia, sem cair por cima do ícone.
    const tabMenu = (action: string) =>
      app.evaluate(({ BrowserWindow }, name) => {
        BrowserWindow.getAllWindows()
          .filter((win) => win.webContents.getURL().includes("/dist/index.html"))
          .forEach((win) => win.webContents.send("agzos:tabmenu-action", { action: name }));
      }, action);
    await tabMenu("tabs.vertical");
    const rail = window.locator(".tabs-rail");
    await window.getByRole("button", { name: "Alternar barra de guias" }).click();
    await expect(rail).toHaveClass(/collapsed/);
    await window.mouse.move(700, 400);
    const railTab = rail.locator(".browser-tab.active");
    await expect(railTab.locator(".tab-volume-level")).toBeHidden();
    await expect(railTab.locator(".tab-volume")).toHaveAttribute("title", /50%/);
    // Mede depois da animação de recolher (a largura da guia anima).
    await expect
      .poll(async () => {
        const tabBox = await railTab.boundingBox();
        const seal = await railTab.locator(".tab-audio").boundingBox();
        if (!tabBox || !seal) return false;
        return (
          seal.width <= 16 &&
          seal.x + seal.width <= tabBox.x + tabBox.width + 0.5 &&
          seal.y + seal.height <= tabBox.y + tabBox.height + 0.5
        );
      })
      .toBe(true);
    await window.getByRole("button", { name: "Alternar barra de guias" }).click();
    await tabMenu("tabs.horizontal");
    await expect(rail).toHaveCount(0);

    // 2) Recarregar: o nível da guia volta sozinho no documento novo.
    await panel.getByRole("button", { name: "200%", exact: true }).click();
    await expect.poll(() => report(app, both)).toMatchObject({ level: 200 });
    await panel.getByRole("button", { name: "Fechar" }).click();
    await window.keyboard.press("Control+r");
    await expect
      .poll(() => report(app, both), { timeout: 15_000 })
      .toMatchObject({ level: 200, boosted: 1, limited: 1 });

    // 3) Só a de outra origem: continua tocando no volume dela (não foi para o grafo mudo).
    const cross = `${origin}/cross`;
    await go(window, cross);
    await expect
      .poll(() => inPage<boolean>(app, cross, "!document.getElementById('cross').paused"), {
        timeout: 15_000,
      })
      .toBe(true);
    // Mesma guia, outro documento: o nível da guia (200 %) continua.
    await expect
      .poll(() => report(app, cross), { timeout: 10_000 })
      .toMatchObject({
        level: 200,
        boosted: 0,
        limited: 1,
      });
    expect(await inPage<number>(app, cross, "document.getElementById('cross').volume")).toBe(1);
    // O ícone de som da guia (com o indicador) abre o mesmo painel: 600 %.
    await window.locator(".browser-tab.active .tab-volume").click();
    const fromTab = layer.getByRole("complementary", { name: "Volume da guia" });
    await fromTab.getByRole("button", { name: "600%", exact: true }).click();
    await expect
      .poll(() => report(app, cross))
      .toMatchObject({ level: 600, boosted: 0, limited: 1 });
    expect(await inPage<number>(app, cross, "document.getElementById('cross').volume")).toBe(1);
    expect(await inPage<boolean>(app, cross, "document.getElementById('cross').paused")).toBe(
      false,
    );
    await expect(window.locator(".browser-tab.active .tab-volume-level")).toHaveText("600%");
    await fromTab.getByRole("button", { name: "200%", exact: true }).click();
    await expect.poll(() => report(app, cross)).toMatchObject({ level: 200 });
    await fromTab.getByRole("button", { name: "Fechar" }).click();

    // 4) Atalho configurável (Alt+Shift+V) abre o painel; lembrar no site grava a meta.
    // Sem Ctrl/⌘ o atalho não tira a tecla de um campo de texto: tira o foco da barra.
    await window.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await window.keyboard.press("Alt+Shift+V");
    const again = layer.getByRole("complementary", { name: "Volume da guia" });
    await expect(again).toBeVisible();
    const muted = () =>
      app.evaluate(
        ({ webContents }, target) =>
          webContents
            .getAllWebContents()
            .find((item) => item.getURL() === target)
            ?.isAudioMuted() ?? null,
        cross,
      );
    await again.getByRole("button", { name: "Silenciar a guia" }).click();
    await expect.poll(muted).toBe(true);
    await again.getByRole("button", { name: "Ativar o som da guia" }).click();
    await expect.poll(muted).toBe(false);
    await again.getByRole("checkbox").click();
    await expect(again.getByRole("checkbox")).toBeChecked();
    await again.getByRole("button", { name: "Fechar" }).click();
    // Guia nova no mesmo site: o nível lembrado vale.
    await window.keyboard.press("Control+t");
    const same = `${origin}/same`;
    await go(window, same);
    await expect
      .poll(() => report(app, same), { timeout: 15_000 })
      .toMatchObject({
        level: 200,
        boosted: 1,
      });
  } finally {
    await app.close();
  }
});
