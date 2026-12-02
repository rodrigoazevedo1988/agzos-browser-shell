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

// 5.4.0 (bloco A): "Ocultar avisos de cookies". Lista local (sem internet): o banner some
// pelo CSS da lista, o script do CMP é barrado na rede, tudo só com a opção ligada, mesmo
// com o escudo de anúncios desligado; o cadeado desliga por site. Pré-requisito:
// `bun run desktop:build`; no Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const ROUTES: Record<string, [string, string]> = {
  "/filtros/anuncios.txt": ["text/plain", "/anuncios/banner.js\n"],
  "/filtros/privacidade.txt": ["text/plain", "/pixel/rastreio.gif\n"],
  "/filtros/cookies.txt": ["text/plain", "##.aviso-cookies\n/cmp/consent.js$script\n"],
  "/cmp/consent.js": ["text/javascript", "window.cmpCarregou = true;"],
  "/com-aviso": [
    "text/html",
    `<!doctype html><title>Com aviso</title><h1>Notícia</h1>
     <div class="aviso-cookies">Aceite os cookies</div>
     <script src="/cmp/consent.js"></script>`,
  ],
};

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const route = ROUTES[(request.url ?? "/").split("?")[0]!];
    if (!route) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": `${route[0]}; charset=utf-8` });
    response.end(route[1]);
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

const pageState = `({ cmp: Boolean(window.cmpCarregou),
  aviso: getComputedStyle(document.querySelector(".aviso-cookies")).display })`;

test("5.4.0: ocultar avisos de cookies (global, por site, com o escudo desligado)", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-cookies-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: {
      ...process.env,
      AGZOS_USER_DATA: work,
      AGZOS_FILTER_LISTS: JSON.stringify({
        ads: [`${origin}/filtros/anuncios.txt`],
        privacy: [`${origin}/filtros/privacidade.txt`],
        cookies: [`${origin}/filtros/cookies.txt`],
      }),
    },
  });
  const url = `${origin}/com-aviso`;
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    await omnibox.fill(url);
    await omnibox.press("Enter");
    await expect(window.locator(".browser-tab").first()).toContainText("Com aviso");
    // Opção nasce desligada: o aviso aparece e o CMP carrega.
    await expect.poll(() => inTab(app, url, pageState)).toEqual({ cmp: true, aviso: "block" });

    // Configurações › Privacidade: liga e desliga o escudo de anúncios.
    await expect(async () => {
      await window.keyboard.press("Control+,");
      await expect(window.locator(".settings-page")).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await window
      .getByRole("navigation", { name: "Seções das configurações" })
      .getByRole("button", { name: "Privacidade e segurança" })
      .click();
    const settings = window.locator(".settings-main");
    await settings.getByRole("switch", { name: "Bloquear anúncios e rastreadores" }).click();
    const toggle = settings
      .getByTestId("cookie-notices-settings")
      .getByRole("switch", { name: "Ocultar avisos de cookies" });
    await expect(toggle).toHaveAttribute("aria-checked", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    // Volta para a página: com o motor de cookies compilado, aviso oculto e CMP barrado.
    await window.locator(".browser-tab").first().click();
    await expect(async () => {
      await window.getByRole("button", { name: "Recarregar" }).click();
      await expect
        .poll(() => inTab(app, url, pageState), { timeout: 3000 })
        .toEqual({ cmp: false, aviso: "none" });
    }).toPass({ timeout: 30_000 });

    // Cadeado → "Mostrar aqui": o site entra nas exceções e o aviso volta.
    await window.getByRole("button", { name: "Informações do site" }).click();
    const panel = (await overlayPage(app)).getByRole("complementary", {
      name: "Informações do site",
    });
    const row = panel.getByTestId("site-cookie-notices");
    await expect(row).toContainText("Avisos de cookies ocultos neste site");
    await row.getByRole("button", { name: "Mostrar aqui" }).click();
    await expect.poll(() => inTab(app, url, pageState)).toEqual({ cmp: true, aviso: "block" });
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
