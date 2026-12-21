import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type Page } from "@playwright/test";

// 5.4: Feeds (ícone de assinar na barra, leitura no main com ETag, HTML do item sem script)
// e Agenda (assinatura .ics por URL e lembrete com aviso único). Servidor de feed falso local.
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let server: http.Server;
let origin = "";
let feedVersion = 1;
const feedRequests: { ifNoneMatch: string | undefined }[] = [];

const rss = (version: number) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>Blog Falso</title>
  <link>${origin}/blog</link>
  ${
    version > 1
      ? `<item><title>Post dois</title><link>${origin}/p/2</link><guid>p2</guid>
         <pubDate>Wed, 11 Jun 2025 10:00:00 GMT</pubDate><description>Segundo</description></item>`
      : ""
  }
  <item>
    <title>Post um</title>
    <link>${origin}/p/1</link>
    <guid>p1</guid>
    <pubDate>Tue, 10 Jun 2025 10:00:00 GMT</pubDate>
    <content:encoded><![CDATA[<p id="conteudo">Olá <a href="/p/1#mais">leia mais</a></p><script>document.title="pwned"</script><img src="x" onerror="document.title='pwned'">]]></content:encoded>
  </item>
</channel>
</rss>`;

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url === "/feed.xml") {
      const etag = `"v${feedVersion}"`;
      feedRequests.push({ ifNoneMatch: req.headers["if-none-match"] as string | undefined });
      if (req.headers["if-none-match"] === etag) {
        res.writeHead(304, { etag });
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8", etag });
      res.end(rss(feedVersion));
      return;
    }
    if (url === "/cal.ics") {
      const day = new Date();
      const pad = (value: number) => String(value).padStart(2, "0");
      const date = `${day.getFullYear()}${pad(day.getMonth() + 1)}${pad(day.getDate())}`;
      res.writeHead(200, { "content-type": "text/calendar; charset=utf-8" });
      res.end(
        `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:remoto-1\r\nDTSTART;VALUE=DATE:${date}\r\nSUMMARY:Evento remoto\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
      );
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><head><title>Blog Falso</title>
      <link rel="alternate" type="application/rss+xml" title="Blog Falso" href="/feed.xml">
      </head><body><h1>blog</h1></body></html>`);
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

test("5.4: assina o feed pela barra, lê sem script, atualiza com ETag e assina uma agenda .ics", async () => {
  test.setTimeout(120_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-f54-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();

    // A página anuncia o feed: o ícone aparece na barra de endereço.
    await go(window, `${origin}/blog`);
    const subscribe = window.getByRole("button", { name: "Assinar o feed desta página" });
    await expect(subscribe).toBeVisible({ timeout: 15_000 });
    await subscribe.click();
    await expect(window.getByText("Assinado: Blog Falso. Veja em Feeds.")).toBeVisible();
    const openFeeds = window.getByRole("button", { name: "Abrir os Feeds" });
    await expect(openFeeds).toBeVisible();
    await openFeeds.click();
    await expect(omnibox(window)).toHaveValue("agzos://feeds");

    const feeds = window.locator(".feeds-page");
    const nav = feeds.getByRole("navigation", { name: "Feeds assinados" });
    await expect(nav).toContainText("Blog Falso");
    const first = feeds.locator(".feeds-item", { hasText: "Post um" });
    await expect(first).toHaveClass(/unread/);
    await first.click();
    const reader = feeds.getByRole("article", { name: "Leitura" });
    await expect(reader.locator(".feed-content")).toContainText("Olá leia mais");
    // O link relativo virou absoluto http(s); script e onerror não chegam ao DOM.
    await expect(reader.locator(".feed-content a")).toHaveAttribute("href", `${origin}/p/1#mais`);
    expect(await reader.locator(".feed-content script").count()).toBe(0);
    expect(await reader.locator(".feed-content [onerror]").count()).toBe(0);
    expect(await window.title()).not.toBe("pwned");
    await expect(first).not.toHaveClass(/unread/);

    // Atualizar: primeiro pedido condicional dá 304; depois o feed muda e o item novo entra.
    const before = feedRequests.length;
    await feeds.getByRole("button", { name: "Atualizar" }).click();
    await expect.poll(() => feedRequests.length).toBeGreaterThan(before);
    expect(feedRequests.at(-1)!.ifNoneMatch).toBe('"v1"');
    feedVersion = 2;
    await feeds.getByRole("button", { name: "Atualizar" }).click();
    await expect(feeds.locator(".feeds-item", { hasText: "Post dois" })).toBeVisible();
    await expect(nav.getByRole("button", { name: /Blog Falso/ })).toContainText("1");

    // 5.6.1: pesquisa sem acento e sem caixa, contagem, vazio e limpar.
    const search = feeds.getByLabel("Pesquisar nos feeds");
    await search.fill("SEGÚNDO post");
    await expect(feeds.locator(".feeds-item")).toHaveCount(1);
    await expect(feeds.locator(".feeds-item")).toContainText("Post dois");
    await window.screenshot({ path: test.info().outputPath("feeds-pesquisa.png") });
    await search.fill("nada disso");
    await expect(feeds.getByText(/Nada encontrado para "nada disso"/)).toBeVisible();
    await feeds.getByRole("button", { name: "Limpar a pesquisa" }).click();
    await expect(feeds.locator(".feeds-item")).toHaveCount(2);

    // O contrato do painel da página inicial (summary.ts) lê os mesmos itens pelo main.
    const items = await window.evaluate(() =>
      (
        window as unknown as {
          agzosDesktop: { feedsItems(): Promise<{ items: { title: string }[] }> };
        }
      ).agzosDesktop.feedsItems(),
    );
    expect(items.items.map((item) => item.title)).toEqual(["Post dois", "Post um"]);

    // Agenda: assina um .ics por URL (só leitura) e o lembrete sai uma vez só.
    await go(window, "agzos://agenda");
    const agenda = window.locator(".agenda-page");
    await agenda.getByRole("button", { name: "Assinar por URL" }).click();
    await agenda.getByLabel("Endereço do calendário (.ics)").fill(`${origin}/cal.ics`);
    await agenda.getByLabel("Nome do calendário").fill("Remoto");
    await agenda.getByRole("button", { name: "Assinar", exact: true }).click();
    await expect(window.getByText("Calendário assinado (1 eventos).")).toBeVisible();
    await expect(agenda.locator(".agenda-chip.remote", { hasText: "Evento remoto" })).toBeVisible();
    const notify = () =>
      window.evaluate(() =>
        (
          window as unknown as {
            agzosDesktop: {
              calendarNotify(payload: object): Promise<{ first: boolean }>;
            };
          }
        ).agzosDesktop.calendarNotify({ key: "ev-x@1", title: "Teste", body: "agora" }),
      );
    expect(await notify()).toEqual({ first: true });
    expect(await notify()).toEqual({ first: false });
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
