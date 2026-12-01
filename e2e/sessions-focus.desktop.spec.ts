import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type Page } from "@playwright/test";

// 5.3: Sessões salvas (salvar e reabrir numa janela nova, guias sob demanda) e Foco (ciclo
// curto do Pomodoro sincronizado entre janelas e o modo pausa pausando a mídia das guias).
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const PAGES: Record<string, string> = {
  "/a": "<!doctype html><title>Página A</title><h1>a</h1>",
  "/video": `<!doctype html><title>Vídeo</title>
    <canvas id="c" width="160" height="90" hidden></canvas>
    <video id="v" autoplay loop muted playsinline width="160" height="90"></video>
    <script>const c = document.getElementById("c"), x = c.getContext("2d"); let t = 0;
    setInterval(() => { x.fillStyle = "hsl(" + (t++ % 360) + ",80%,50%)"; x.fillRect(0, 0, 160, 90); }, 40);
    const v = document.getElementById("v"); v.srcObject = c.captureStream(25); v.play();</script>`,
};

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(PAGES[req.url ?? "/"] ?? PAGES["/a"]);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");
const tabs = (window: Page) => window.locator(".browser-tab");

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

test("5.3: salva a sessão, reabre numa janela nova sob demanda e roda um ciclo curto do Foco", async () => {
  test.setTimeout(90_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-d2-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    const shellUrl = window.url();

    await go(window, `${origin}/a`);
    await expect(tabs(window).first()).toContainText("Página A");
    await window.keyboard.press("Control+t");
    await go(window, `${origin}/video`);
    await expect(tabs(window)).toHaveCount(2);
    await expect(window.locator(".browser-tab.active")).toContainText("Vídeo");

    // Menu ⋯ na camada acima da página → Sessões salvas.
    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    let layer: Page | undefined;
    await expect
      .poll(() => {
        layer = app.windows().find((page) => page.url().endsWith("/overlay.html"));
        return Boolean(layer);
      })
      .toBe(true);
    await layer!.getByRole("menuitem", { name: "Sessões salvas" }).click();
    await expect(omnibox(window)).toHaveValue("agzos://sessoes");
    const sessions = window.locator(".sessions-page");
    await sessions.getByLabel("Nome da sessão").fill("Desktop");
    await sessions.getByRole("button", { name: "Salvar sessão" }).click();
    const item = sessions.locator(".sessions-item");
    await expect(item).toContainText("Desktop");
    await expect(item).toContainText("3 guias");

    // Abrir em nova janela: as três guias voltam, mas só a ativa (esta página) carrega.
    const count = (url: string) =>
      app.evaluate(
        ({ webContents }, target) =>
          webContents.getAllWebContents().filter((contents) => contents.getURL() === target).length,
        url,
      );
    await item.getByRole("button", { name: "Abrir em nova janela" }).click();
    let second: Page | undefined;
    await expect
      .poll(() => {
        second = app.windows().find((page) => page !== window && page.url() === shellUrl);
        return Boolean(second);
      })
      .toBe(true);
    await second!.locator('.browser-stage[data-ready="true"]').waitFor();
    await expect(tabs(second!)).toHaveCount(3);
    await expect(omnibox(second!)).toHaveValue("agzos://sessoes");
    await expect.poll(() => count(`${origin}/a`)).toBe(1);
    // A guia carrega só quando é aberta.
    await tabs(second!).filter({ hasText: "Página A" }).click();
    await expect.poll(() => count(`${origin}/a`)).toBe(2);

    // Foco: tempos curtos gravados pela segunda janela chegam à primeira (sincronização).
    await second!.evaluate(() =>
      (
        window as unknown as {
          agzosDesktop: { stateSave(sections: Record<string, unknown>): Promise<unknown> };
        }
      ).agzosDesktop.stateSave({
        focus: { settings: { focusSec: 3, shortSec: 3, longSec: 4, sound: false } },
      }),
    );
    await window.bringToFront();
    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    await layer!.getByRole("menuitem", { name: /^Foco/ }).click();
    const panel = window.getByRole("complementary", { name: "Foco" });
    await expect(panel.getByLabel("Tempo restante")).toHaveText("00:03");
    await panel.getByRole("button", { name: "Iniciar", exact: true }).click();
    await expect(window.locator(".focus-indicator")).toBeVisible();
    // A outra janela mostra o mesmo relógio (o estado vai pela seção "focus").
    await expect(second!.locator(".focus-indicator")).toBeVisible();
    await expect(panel.locator(".focus-phase")).toContainText("Pausa curta", { timeout: 8_000 });
    await expect(panel.locator(".focus-phase")).toContainText("1 foco concluído");
    await expect(window.locator(".focus-indicator")).toHaveCount(0);

    // Modo pausa: pausa o vídeo (guia de outra janela também) e cobre a tela até voltar.
    const videoPaused = () =>
      app.evaluate(
        ({ webContents }, target) =>
          webContents
            .getAllWebContents()
            .find((contents) => contents.getURL() === target)!
            .executeJavaScript("document.getElementById('v').paused"),
        `${origin}/video`,
      );
    await expect.poll(videoPaused).toBe(false);
    await panel.getByRole("button", { name: "Modo pausa" }).click();
    const pause = window.getByRole("dialog", { name: "Modo pausa" });
    await expect(pause).toBeVisible();
    await expect.poll(videoPaused).toBe(true);
    await window.keyboard.press("Escape");
    await expect(pause).toHaveCount(0);
    // A guia continua aberta (nada foi destruído).
    await expect(tabs(window)).toHaveCount(3);
  } finally {
    await app.close();
  }
});
