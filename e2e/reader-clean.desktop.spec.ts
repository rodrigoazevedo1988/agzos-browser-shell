import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";

// 5.5 (bloco R, flag reader_clean): leitura limpa em páginas que imitam portais de notícia
// (e2e/fixtures/reader-clean, servidas localmente; nada vem da internet). Modo leitura sem
// anúncios/"leia também", texto recolhido por CSS e articleBody do JSON-LD, aviso de
// restrito a assinantes, leitura automática por site e página limpa (CSS + mundo 4140).
// Pré-requisito: `bun run desktop:build`; no Linux sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtures = path.join(root, "e2e/fixtures/reader-clean");

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((request, response) => {
    const name = (request.url ?? "/").split("?")[0]!.replace(/^\/(img\/)?/, "");
    const file = path.join(fixtures, path.basename(name));
    if (!name || !fs.existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    const type = file.endsWith(".svg") ? "image/svg+xml" : "text/html; charset=utf-8";
    response.writeHead(200, { "content-type": type });
    response.end(fs.readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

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

const displays = (selectors: string[]) =>
  `(${JSON.stringify(selectors)}).map((s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).display : "missing"; })`;

test("5.5: leitura limpa, leitura automática por site e página limpa", async () => {
  test.setTimeout(180_000);
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-reader-clean-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: work },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor({ timeout: 60_000 });
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    const go = async (url: string, title: string) => {
      await omnibox.fill(url);
      await omnibox.press("Enter");
      await expect(window.locator(".browser-tab").first()).toContainText(title, {
        timeout: 20_000,
      });
    };
    const readerButton = window.getByRole("button", { name: "Modo leitura", exact: true });
    const reader = window.getByRole("region", { name: "Modo leitura" });
    const exit = () => reader.getByRole("button", { name: "Sair do modo leitura" }).click();

    // 1. Portal "g": artigo inteiro, sem publicidade, "leia também", recomendação,
    // compartilhar, player flutuante, aviso de cookies nem menu do site.
    const g = `${origin}/portal-g.html`;
    await go(g, "Obras da avenida central");
    await expect(readerButton).toBeVisible({ timeout: 15_000 });
    await expect(window.getByRole("button", { name: "Página limpa" })).toBeVisible();
    await readerButton.click();
    await expect(reader.getByRole("heading", { level: 1 })).toHaveText(
      "Obras da avenida central terminam em dezembro",
    );
    for (const text of [
      "Parágrafo 1 do artigo",
      "Parágrafo 5 do artigo",
      "Como fica o trânsito",
      "Vamos entregar a obra antes do Natal",
      "Máquinas trabalham na avenida central",
      "Maria Repórter",
      "2 de dezembro de 2026",
    ]) {
      await expect(reader).toContainText(text);
    }
    await expect(reader.locator("figure img")).toHaveCount(1);
    for (const text of [
      "Publicidade",
      "Chamada de outra notícia",
      "LEIA TAMBÉM",
      "Notícia recomendada",
      "Conteúdo patrocinado",
      "Compartilhar",
      "Vídeo em destaque",
      "Usamos cookies",
      "Menu do portal",
      "Mais lidas",
    ]) {
      await expect(reader).not.toContainText(text);
    }
    await expect(reader.getByRole("note")).toHaveCount(0);

    // Liga "sempre em leitura neste site" e sai.
    const auto = reader.getByRole("button", { name: "Sempre em leitura neste site" });
    await expect(auto).toHaveAttribute("aria-pressed", "false");
    await auto.click();
    await expect(auto).toHaveAttribute("aria-pressed", "true");
    await exit();
    await expect(reader).toHaveCount(0);

    // 2. Portal "e" (mesmo site): abre sozinho em leitura, com o texto que o site recolheu
    // por CSS ("Continuar lendo") e sem a newsletter que cobria a tela.
    await go(`${origin}/portal-e.html`, "Inflação desacelera");
    await expect(reader).toBeVisible({ timeout: 15_000 });
    await expect(reader).toContainText("Parágrafo 6 do artigo");
    await expect(reader).toContainText("Parágrafo final do artigo recolhido pelo site");
    await expect(reader).toContainText("Expectativa para 2027");
    await expect(reader).toContainText("João Analista");
    for (const text of [
      "Receba nossa newsletter",
      "Anúncio",
      "Comentários dos leitores",
      "Coluna lateral",
    ]) {
      await expect(reader).not.toContainText(text);
    }
    // Sair não reabre nesta URL.
    await exit();
    await window.waitForTimeout(3000);
    await expect(reader).toHaveCount(0);

    // 3. Portal "j": o DOM só tem o começo; o articleBody do JSON-LD traz o resto.
    await go(`${origin}/portal-j.html`, "Seleção vence");
    await expect(reader).toBeVisible({ timeout: 15_000 });
    await expect(reader).toContainText("Trecho JSON 12 do artigo");
    await expect(reader).toContainText("Ana Esportes");
    await expect(reader.getByRole("note")).toHaveCount(0);
    await exit();

    // 4. Portal "p": barreira de verdade. Mostra o que chegou e avisa; nada é burlado.
    await go(`${origin}/portal-p.html`, "Análise exclusiva");
    await expect(reader).toBeVisible({ timeout: 15_000 });
    await expect(reader).toContainText("Abertura 3 do artigo");
    await expect(reader.getByRole("note")).toContainText(
      "Conteúdo restrito a assinantes neste site",
    );
    await expect(reader).not.toContainText("Conteúdo exclusivo para assinantes");
    // Desliga a leitura automática do site.
    await reader.getByRole("button", { name: "Sempre em leitura neste site" }).click();
    await expect(
      reader.getByRole("button", { name: "Sempre em leitura neste site" }),
    ).toHaveAttribute("aria-pressed", "false");
    await exit();

    // 5. Página limpa no portal "g": anúncios e distrações somem, o artigo fica.
    await go(g, "Obras da avenida central");
    await window.waitForTimeout(2500);
    await expect(reader).toHaveCount(0);
    const clean = window.getByRole("button", { name: "Página limpa" });
    await expect(clean).toHaveAttribute("aria-pressed", "false");
    const noise = [
      ".OUTBRAIN",
      "#cookie-banner",
      ".content-ads",
      ".bstn-related",
      ".share-bar",
      ".video-player--sticky",
      ".mais-lidas",
    ];
    const content = [".content-text", "figure.content-media", ".content-blockquote"];
    await expect
      .poll(() => inTab<string[]>(app, g, displays(noise)))
      .toEqual(noise.map(() => "block"));
    await clean.click();
    await expect(clean).toHaveAttribute("aria-pressed", "true");
    await expect
      .poll(() => inTab<string[]>(app, g, displays(noise)))
      .toEqual(noise.map(() => "none"));
    expect(await inTab<string[]>(app, g, displays(content))).toEqual(["block", "block", "block"]);
    // O mundo da página não vê o estado do mundo isolado 4140.
    expect(await inTab<boolean>(app, g, "'__agzosClean' in window")).toBe(false);

    // Lembrado por site: o portal "e" já abre limpo (newsletter e rolagem destravada), e a
    // barreira do portal "p" fica como está.
    const e = `${origin}/portal-e.html`;
    await go(e, "Inflação desacelera");
    await expect
      .poll(() =>
        inTab<[string, boolean]>(
          app,
          e,
          `[getComputedStyle(document.querySelector(".newsletter-modal")).display, document.documentElement.hasAttribute("data-agzos-clean-unlock")]`,
        ),
      )
      .toEqual(["none", true]);
    const p = `${origin}/portal-p.html`;
    await go(p, "Análise exclusiva");
    await expect(window.getByRole("button", { name: "Página limpa" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await window.waitForTimeout(1500);
    expect(await inTab<string[]>(app, p, displays([".paywall"]))).toEqual(["block"]);

    // Desligar devolve a página como era.
    await go(g, "Obras da avenida central");
    await window.getByRole("button", { name: "Página limpa" }).click();
    await expect(window.getByRole("button", { name: "Página limpa" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect
      .poll(() => inTab<string[]>(app, g, displays(noise)))
      .toEqual(noise.map(() => "block"));
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
