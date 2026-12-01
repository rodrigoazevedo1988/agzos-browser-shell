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

// 5.3.0: cadeias de comandos e gestos novos (rocker, roda com o direito, Alt + arrastar)
// com eventos de mouse de verdade na página. Pré-requisito: `bun run desktop:build`; no
// Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
let server: http.Server;
let origin = "";

// A página inteira é um link: um clique esquerdo que vazasse do rocker iria para /saida.
const page = (name: string) => `<!doctype html><html><head><meta charset="utf-8">
<title>Página ${name}</title></head>
<body style="margin:0"><a id="all" href="/saida" style="display:block;width:100vw;height:100vh">${name}</a>
<script>addEventListener("contextmenu", () => { document.title = "MENU ${name}"; });</script>
</body></html>`;

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const url = request.url ?? "/";
    const name = /^\/(a|b|saida)$/.exec(url)?.[1];
    if (!name) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(page(name.toUpperCase()));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function launch(extraEnv: Record<string, string> = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-chains-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile, ...extraEnv },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window };
}

const tabs = (window: Page) => window.locator(".browser-tab");
const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

/** Eventos de mouse de verdade na página (passam pelo page-preload). */
async function mouseInTab(app: ElectronApplication, url: string, events: object[]) {
  await app.evaluate(
    ({ webContents }, [target, list]) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      for (const event of list as Electron.InputEvent[]) contents.sendInputEvent(event as never);
    },
    [url, events] as const,
  );
}

async function keyInTab(
  app: ElectronApplication,
  url: string,
  keyCode: string,
  modifiers: string[],
) {
  await app.evaluate(
    ({ webContents }, [target, key, mods]) => {
      const contents = webContents.getAllWebContents().find((item) => item.getURL() === target)!;
      contents.focus();
      for (const type of ["keyDown", "keyUp"] as const) {
        contents.sendInputEvent({
          type,
          keyCode: key as string,
          modifiers: mods as ("control" | "shift" | "alt")[],
        });
      }
    },
    [url, keyCode, modifiers] as const,
  );
}

const activeIndex = (window: Page) =>
  tabs(window).evaluateAll((items) => items.findIndex((item) => item.classList.contains("active")));

async function openGestures(window: Page) {
  await go(window, "agzos://configuracoes");
  await window
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Atalhos e gestos" })
    .click();
}

test("5.3.0: cadeias por atalho na página e por gesto; rocker, roda com o direito e Alt + arrastar", async () => {
  const { app, window } = await launch();
  const a = `${origin}/a`;
  const b = `${origin}/b`;
  try {
    // Configurações na primeira guia: cadeia com atalho e gestos novos ligados.
    await openGestures(window);
    await window.getByRole("button", { name: "Nova cadeia" }).click();
    const form = window.getByRole("form", { name: "Nova cadeia" });
    await form.getByLabel("Nome da cadeia").fill("Copiar guia");
    await form.getByLabel("Comando para adicionar").selectOption({ label: "Duplicar" });
    await form.getByRole("button", { name: "Atalho da cadeia" }).click();
    await window.keyboard.press("Control+Alt+2");
    await form.getByRole("button", { name: "Salvar" }).click();
    await expect(window.getByRole("list", { name: "Cadeias de comandos" })).toContainText(
      "Copiar guia",
    );
    for (const name of [
      "Segurar o direito + clicar o esquerdo",
      "Segurar o esquerdo + clicar o direito",
      "Botão direito + roda para baixo",
      "Botão direito + roda para cima",
      "Alt + arrastar desenha os gestos",
    ]) {
      await window.getByRole("switch", { name, exact: true }).click();
      await expect(window.getByRole("switch", { name, exact: true })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    }
    await window
      .getByLabel("Ação de Botão direito + arrastar ↓", { exact: true })
      .selectOption({ label: "⚡ Copiar guia" });

    // Segunda guia com histórico A → B.
    await window.keyboard.press("Control+t");
    await expect(tabs(window)).toHaveCount(2);
    await go(window, a);
    await expect(tabs(window).nth(1)).toContainText("Página A");
    await go(window, b);
    await expect(tabs(window).nth(1)).toContainText("Página B");
    // A configuração dos gestos chega às páginas pelo main.
    await expect
      .poll(() =>
        app.evaluate(({ webContents }, url) => {
          const contents = webContents.getAllWebContents().find((item) => item.getURL() === url);
          return contents?.executeJavaScript("1") ?? null;
        }, b),
      )
      .toBe(1);

    // Rocker: direito segurado + clique esquerdo = voltar (o clique não abre o link).
    await mouseInTab(app, b, [
      { type: "mouseDown", x: 300, y: 300, button: "right", clickCount: 1 },
      {
        type: "mouseDown",
        x: 300,
        y: 300,
        button: "left",
        clickCount: 1,
        modifiers: ["rightButtonDown"],
      },
      {
        type: "mouseUp",
        x: 300,
        y: 300,
        button: "left",
        clickCount: 1,
        modifiers: ["rightButtonDown"],
      },
      { type: "mouseUp", x: 300, y: 300, button: "right", clickCount: 1 },
    ]);
    await expect(omnibox(window)).toHaveValue(a);

    // Rocker: esquerdo segurado + clique direito = avançar (sem menu, sem abrir o link).
    await mouseInTab(app, a, [
      { type: "mouseDown", x: 300, y: 300, button: "left", clickCount: 1 },
      {
        type: "mouseDown",
        x: 300,
        y: 300,
        button: "right",
        clickCount: 1,
        modifiers: ["leftButtonDown"],
      },
      {
        type: "mouseUp",
        x: 300,
        y: 300,
        button: "right",
        clickCount: 1,
        modifiers: ["leftButtonDown"],
      },
      { type: "mouseUp", x: 300, y: 300, button: "left", clickCount: 1 },
    ]);
    await expect(omnibox(window)).toHaveValue(b);
    await window.waitForTimeout(300);
    await expect(omnibox(window)).toHaveValue(b);
    await expect(tabs(window).nth(1)).toContainText("Página B");

    // Alt + arrastar para a esquerda = voltar (como o traço com o botão direito).
    await mouseInTab(app, b, [
      { type: "mouseDown", x: 400, y: 300, button: "left", clickCount: 1, modifiers: ["alt"] },
      ...[360, 320, 280, 240, 200].map((x) => ({
        type: "mouseMove",
        x,
        y: 302,
        modifiers: ["alt", "leftButtonDown"],
      })),
      { type: "mouseUp", x: 200, y: 302, button: "left", clickCount: 1, modifiers: ["alt"] },
    ]);
    await expect(omnibox(window)).toHaveValue(a);

    // Atalho da cadeia com o foco na página (o main repassa o combo) → guia duplicada.
    await keyInTab(app, a, "2", ["control", "alt"]);
    await expect(tabs(window)).toHaveCount(3);

    // Traço ↓ com o botão direito → a mesma cadeia (ação do gesto).
    const url = await omnibox(window).inputValue();
    await mouseInTab(app, url, [
      { type: "mouseDown", x: 300, y: 200, button: "right", clickCount: 1 },
      ...[240, 280, 320, 360].map((y) => ({
        type: "mouseMove",
        x: 302,
        y,
        modifiers: ["rightButtonDown"],
      })),
      { type: "mouseUp", x: 302, y: 360, button: "right", clickCount: 1 },
    ]);
    await expect(tabs(window)).toHaveCount(4);

    // Roda com o direito segurado troca de guia (e o menu de contexto não abre).
    const before = await activeIndex(window);
    const current = await omnibox(window).inputValue();
    await mouseInTab(app, current, [
      { type: "mouseDown", x: 300, y: 300, button: "right", clickCount: 1 },
      {
        type: "mouseWheel",
        x: 300,
        y: 300,
        deltaX: 0,
        deltaY: -120,
        modifiers: ["rightButtonDown"],
        canScroll: true,
      },
      { type: "mouseUp", x: 300, y: 300, button: "right", clickCount: 1 },
    ]);
    await expect.poll(() => activeIndex(window)).not.toBe(before);
  } finally {
    await app.close();
  }
});

test("5.3.0: clique direito parado ainda abre o menu da página; flag desligada esconde as cadeias", async () => {
  const { app, window } = await launch({ AGZOS_FLAGS: "command_chains=0" });
  const a = `${origin}/a`;
  try {
    await openGestures(window);
    await expect(window.getByText(/cadeias de comandos estão desligadas/i)).toBeVisible();
    await window
      .getByRole("switch", { name: "Segurar o direito + clicar o esquerdo", exact: true })
      .click();
    await go(window, a);
    await expect(tabs(window).first()).toContainText("Página A");
    // Sem arrastar: o preload segura o menu e o main repete o clique; a página o recebe.
    await mouseInTab(app, a, [
      { type: "mouseDown", x: 300, y: 300, button: "right", clickCount: 1 },
      { type: "mouseUp", x: 300, y: 300, button: "right", clickCount: 1 },
    ]);
    await expect(tabs(window).first()).toContainText("MENU A");
    await expect(omnibox(window)).toHaveValue(a);
  } finally {
    await app.close();
  }
});
