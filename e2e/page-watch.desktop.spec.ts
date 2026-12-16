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

// 5.5.6: monitor de páginas sem RSS (flag page_watch). Servidor local falso: /blog tem DOM
// estático, /lista só desenha os cartões por script (a rota leve vê 0 itens e cai no
// navegador escondido). Pré-requisito: `bun run desktop:build`; no Linux sem tela, xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let server: http.Server;
let origin = "";
let blogCount = 4;
let listCount = 3;
let galleryMax = 150;
let galleryV = 1;

const articles = (count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      `<article><h2><a href="/post/${i + 1}">Post número ${i + 1}</a></h2><p>Resumo ${i + 1}</p></article>`,
  ).join("\n");

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const url = req.url ?? "/";
    if (url.startsWith("/blog")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(
        `<!doctype html><html><head><title>Blog Estático</title></head><body><main><h1>Blog</h1>${articles(blogCount)}</main></body></html>`,
      );
      return;
    }
    if (url.startsWith("/lista") || url.startsWith("/lenta")) {
      // /lenta demora 3,2 s para responder (guia ainda sem a primeira navegação confirmada).
      const delay = url.startsWith("/lenta") ? 3200 : 0;
      setTimeout(() => {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><html><head><title>Lista JS</title>
        <style>body{margin:0;font:16px sans-serif}.card{display:block;width:260px;height:80px;margin:8px;border:1px solid #888}</style></head>
        <body><div id="app"></div><script>
        const n = ${listCount};
        const app = document.getElementById("app");
        for (let i = 1; i <= n; i++) {
          const a = document.createElement("a");
          a.className = "card";
          a.href = "/item/" + i;
          const img = document.createElement("img");
          img.src = "/img/" + i + ".png";
          img.width = 40; img.height = 40;
          const span = document.createElement("span");
          span.textContent = "Cartão " + i;
          a.append(img, span);
          app.append(a);
        }
        </script></body></html>`);
      }, delay);
      return;
    }
    if (url.startsWith("/galeria")) {
      // 5.5.7: ids em ordem crescente no script (sem título nem imagem); os cartões dos 100
      // mais novos são desenhados por JS, o mais novo primeiro.
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><head><title>Galeria Inventada</title>
        <style>body{margin:0;font:16px sans-serif}.card{display:block;width:260px;height:60px;margin:6px}.pic{width:100%;height:100%}</style></head>
        <body><div id="app"></div><script>
        window.GALERIA = { ids: [${Array.from({ length: galleryMax }, (_, i) => i + 1).join(",")}] };
        </script><script>
        const app = document.getElementById("app");
        const all = window.GALERIA.ids;
        for (const id of all.slice(-100).reverse()) {
          const a = document.createElement("a");
          a.className = "card";
          a.href = "/g/" + id;
          const pic = document.createElement("div");
          pic.className = "pic";
          pic.style.backgroundImage = "url(/img/" + id + ".png?v=${galleryV})";
          a.append(pic);
          app.append(a);
        }
        </script></body></html>`);
      return;
    }
    if (url.startsWith("/img/")) {
      // PNG 1x1: a miniatura quebrada some da lista (onError), então a imagem precisa existir.
      res.writeHead(200, { "content-type": "image/png" });
      res.end(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
          "base64",
        ),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(
  () =>
    new Promise<void>((resolve) => {
      server.closeAllConnections?.();
      server.close(() => resolve());
    }),
);

const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

type Bridge = {
  pageWatchTestStats(): Promise<{ notices: { title: string; body: string }[] } | null>;
  stateLoad(): Promise<{ sections: Record<string, unknown> }>;
};

const notices = (window: Page) =>
  window.evaluate(async () => {
    const stats = await (
      window as unknown as { agzosDesktop: Bridge }
    ).agzosDesktop.pageWatchTestStats();
    return stats?.notices.length ?? -1;
  });

const subscriptions = (window: Page) =>
  window.evaluate(async () => {
    const state = await (window as unknown as { agzosDesktop: Bridge }).agzosDesktop.stateLoad();
    const feeds = state.sections.feeds as { subscriptions: Record<string, unknown>[] } | undefined;
    return feeds?.subscriptions ?? [];
  });

async function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-pw-"));
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile, AGZOS_TEST_HOME: profile },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window, profile };
}

async function openWatch(window: Page, url: string) {
  await go(window, "agzos://feeds");
  const feeds = window.locator(".feeds-page");
  await feeds.getByLabel("Endereço do feed").fill(url);
  await feeds.getByRole("button", { name: "Assinar", exact: true }).first().click();
  const panel = window.getByRole("region", { name: "Monitorar esta página" });
  await expect(panel).toBeVisible({ timeout: 30_000 });
  return { feeds, panel };
}

test("monitorar página estática: assina, vê item novo e recebe um aviso", async () => {
  test.setTimeout(120_000);
  const { app, window, profile } = await launch();
  try {
    blogCount = 4;
    const { feeds, panel } = await openWatch(window, `${origin}/blog`);
    await expect(panel.locator(".feeds-watch-card")).toHaveCount(4, { timeout: 30_000 });
    await panel.getByRole("button", { name: "Assinar", exact: true }).click();
    await expect(window.getByText(/^Monitorando:/)).toBeVisible();
    const nav = feeds.getByRole("navigation", { name: "Feeds assinados" });
    await expect(feeds.locator(".feeds-item")).toHaveCount(4);
    expect(await notices(window)).toBe(0);

    blogCount = 5;
    await feeds.getByRole("button", { name: "Checar agora" }).click();
    await expect(feeds.locator(".feeds-item")).toHaveCount(5, { timeout: 30_000 });
    await expect(nav.getByRole("button", { name: /Não lidos/ })).toContainText("1");
    await expect(feeds.locator(".feeds-item", { hasText: "Post número 5" })).toHaveClass(/unread/);
    expect(await notices(window)).toBe(1);

    // Mesma checagem sem mudança: nenhum aviso novo.
    // Chama a checagem pela ponte e espera ela terminar (sem corrida com o botão da tela).
    const checked = await window.evaluate(
      (url) =>
        (
          window as unknown as {
            agzosDesktop: { pageWatchCheck(url: string): Promise<{ ok: boolean }> };
          }
        ).agzosDesktop.pageWatchCheck(url),
      `${origin}/blog`,
    );
    expect(checked.ok).toBe(true);
    await expect.poll(() => notices(window), { timeout: 3000 }).toBe(1);
    await window.waitForTimeout(1000);
    expect(await notices(window)).toBe(1);
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

test("página só-JS cai no navegador escondido", async () => {
  test.setTimeout(120_000);
  const { app, window, profile } = await launch();
  try {
    listCount = 3;
    const { feeds, panel } = await openWatch(window, `${origin}/lista`);
    await expect(panel.locator(".feeds-watch-card")).toHaveCount(3, { timeout: 40_000 });
    await panel.getByRole("button", { name: "Assinar", exact: true }).click();
    await expect(window.getByText(/^Monitorando:/)).toBeVisible();
    await feeds.getByRole("button", { name: "Checar agora" }).click();
    await expect(feeds.getByText("Última checagem: navegador")).toBeVisible({ timeout: 40_000 });
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

async function tabContentsId(app: ElectronApplication, url: string) {
  return app.evaluate(
    ({ webContents }, target) =>
      webContents.getAllWebContents().find((item) => item.getURL() === target)?.id ?? -1,
    url,
  );
}

test("ensinar: escolhe os cartões na página e guarda o seletor", async () => {
  test.setTimeout(150_000);
  const { app, window, profile } = await launch();
  try {
    listCount = 3;
    const { feeds, panel } = await openWatch(window, `${origin}/lista`);
    await expect(panel.locator(".feeds-watch-card")).toHaveCount(3, { timeout: 40_000 });
    await panel.getByRole("button", { name: "Escolher itens na página" }).click();

    await expect
      .poll(() => tabContentsId(app, `${origin}/lista`), { timeout: 20_000 })
      .toBeGreaterThan(0);
    const id = await tabContentsId(app, `${origin}/lista`);
    // A mira vive num shadow root fechado: usa o CDP (pierce) para achar a barra e o botão.
    const dbg = <T>(fn: string, args: unknown[] = []) =>
      app.evaluate(
        async ({ webContents }, [target, source, rest]) => {
          const contents = webContents.fromId(target as number)!;
          if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
          const run = new Function("contents", "args", `return (async()=>{${source as string}})()`);
          return run(contents, rest);
        },
        [id, fn, args] as [number, string, unknown[]],
      ) as Promise<T>;

    // Espera a barra aparecer.
    const barText = () =>
      dbg<string>(`
        const doc = await contents.debugger.sendCommand("DOM.getDocument", { depth: -1, pierce: true });
        const text = [];
        const walk = (n) => { if (n.nodeType === 3) text.push(n.nodeValue); for (const c of [...(n.children||[]), ...(n.shadowRoots||[])]) walk(c); };
        walk(doc.root);
        return text.join("|");
      `);
    await expect.poll(barText, { timeout: 20_000 }).toContain("Clique num item da lista");

    // Recarregar a guia antes de escolher: o main re-arma o modo ensinar.
    await app.evaluate(async ({ webContents }, target) => {
      const contents = webContents.fromId(target)!;
      const loaded = new Promise<void>((resolve) =>
        contents.once("did-finish-load", () => resolve()),
      );
      contents.reload();
      await loaded;
    }, id);
    await expect.poll(barText, { timeout: 20_000 }).toContain("Clique num item da lista");

    // Clica no primeiro cartão (coordenadas da página).
    await app.evaluate(({ webContents }, target) => {
      const contents = webContents.fromId(target)!;
      contents.sendInputEvent({ type: "mouseMove", x: 60, y: 40 });
      contents.sendInputEvent({ type: "mouseDown", x: 60, y: 40, button: "left", clickCount: 1 });
      contents.sendInputEvent({ type: "mouseUp", x: 60, y: 40, button: "left", clickCount: 1 });
    }, id);
    await expect.poll(barText, { timeout: 10_000 }).toContain("3 itens encontrados");

    // Clica em "Salvar" (centro da caixa do botão).
    await dbg(`
      const doc = await contents.debugger.sendCommand("DOM.getDocument", { depth: -1, pierce: true });
      let found = null;
      const walk = (n) => {
        if (n.nodeName === "BUTTON" && (n.children||[]).some((c) => c.nodeValue === "Salvar")) found = n;
        for (const c of [...(n.children||[]), ...(n.shadowRoots||[])]) walk(c);
      };
      walk(doc.root);
      const box = await contents.debugger.sendCommand("DOM.getBoxModel", { nodeId: found.nodeId });
      const q = box.model.content;
      const x = Math.round((q[0] + q[2]) / 2), y = Math.round((q[1] + q[5]) / 2);
      contents.sendInputEvent({ type: "mouseMove", x, y });
      contents.sendInputEvent({ type: "mouseDown", x, y, button: "left", clickCount: 1 });
      contents.sendInputEvent({ type: "mouseUp", x, y, button: "left", clickCount: 1 });
      return true;
    `);

    // Volta para Feeds: o rascunho tem o seletor e a prévia refeita; assina.
    await go(window, "agzos://feeds");
    const back = window.getByRole("region", { name: "Monitorar esta página" });
    await expect(back.getByText("3 itens encontrados")).toBeVisible({ timeout: 20_000 });
    await expect(back.locator(".feeds-watch-card")).toHaveCount(3, { timeout: 40_000 });
    await back.getByRole("button", { name: "Assinar", exact: true }).click();
    await expect(window.getByText(/^Monitorando:/)).toBeVisible();
    await expect(feeds.locator(".feeds-item")).toHaveCount(3);
    const subs = await subscriptions(window);
    const watch = subs.find((s) => s.watch) as { watch: { selector?: string } } | undefined;
    // O seletor termina no cartão escolhido (pode vir ancorado no pai, ex. "#app > a.card").
    await app.evaluate(({ webContents }, target) => {
      const contents = webContents.fromId(target);
      if (contents && !contents.isDestroyed() && contents.debugger.isAttached())
        contents.debugger.detach();
    }, id);
    expect(watch?.watch.selector).toMatch(/(^|> )a\.card$/);
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

test("ensinar: navegar para outra origem cancela e não arma o seletor lá", async () => {
  test.setTimeout(120_000);
  const { app, window, profile } = await launch();
  try {
    listCount = 3;
    const { panel } = await openWatch(window, `${origin}/lista`);
    await expect(panel.locator(".feeds-watch-card")).toHaveCount(3, { timeout: 40_000 });
    await panel.getByRole("button", { name: "Escolher itens na página" }).click();
    await expect
      .poll(() => tabContentsId(app, `${origin}/lista`), { timeout: 20_000 })
      .toBeGreaterThan(0);
    const id = await tabContentsId(app, `${origin}/lista`);
    // Espera o main armar (re-arme só existe depois do primeiro teach).
    await window.waitForTimeout(5000);
    const other = origin.replace("127.0.0.1", "localhost");
    await app.evaluate(
      async ({ webContents }, [target, url]) => {
        const contents = webContents.fromId(target as number)!;
        const loaded = new Promise<void>((resolve) =>
          contents.once("did-finish-load", () => resolve()),
        );
        void contents.loadURL(url as string);
        await loaded;
      },
      [id, `${other}/lista`] as [number, string],
    );
    await expect(window.getByText("Escolha de itens cancelada.")).toBeVisible({ timeout: 15_000 });
    const picker = await app.evaluate(
      ({ webContents }, target) =>
        webContents
          .fromId(target)!
          .executeJavaScriptInIsolatedWorld(4142, [
            { code: "typeof window.__agzosPageWatchTeach" },
          ]),
      id,
    );
    expect(picker).toBe("undefined");
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

test("ensinar: site lento (primeira carga depois de armar) não cancela", async () => {
  test.setTimeout(150_000);
  const { app, window, profile } = await launch();
  try {
    listCount = 3;
    const { panel } = await openWatch(window, `${origin}/lenta`);
    await expect(panel.locator(".feeds-watch-card")).toHaveCount(3, { timeout: 60_000 });
    await panel.getByRole("button", { name: "Escolher itens na página" }).click();
    await expect
      .poll(() => tabContentsId(app, `${origin}/lenta`), { timeout: 30_000 })
      .toBeGreaterThan(0);
    const id = await tabContentsId(app, `${origin}/lenta`);
    const hasPicker = () =>
      app.evaluate(
        ({ webContents }, target) =>
          webContents
            .fromId(target)!
            .executeJavaScriptInIsolatedWorld(4142, [
              { code: "typeof window.__agzosPageWatchTeach" },
            ]),
        id,
      );
    await expect.poll(hasPicker, { timeout: 30_000 }).toBe("function");
    await expect(window.getByText("Escolha de itens cancelada.")).toHaveCount(0);
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});

test("galeria com ids no script: itens mais novos com miniatura, painel e item novo", async () => {
  test.setTimeout(150_000);
  const { app, window, profile } = await launch();
  try {
    galleryMax = 150;
    const { feeds, panel } = await openWatch(window, `${origin}/galeria-render`);
    await expect(panel.locator(".feeds-watch-card").first()).toBeVisible({ timeout: 40_000 });
    await panel.getByRole("button", { name: "Assinar", exact: true }).click();
    await expect(window.getByText(/^Monitorando:/)).toBeVisible();
    await feeds.getByRole("button", { name: "Checar agora" }).click();

    const first = feeds.locator(".feeds-item").first();
    await expect(first.locator(".feeds-item-thumb")).toHaveAttribute(
      "src",
      /\/img\/150\.png\?v=1$/,
      {
        timeout: 40_000,
      },
    );
    await first.click();
    const reader = feeds.getByRole("article", { name: "Leitura" });
    await expect(reader.locator(".feeds-watch-cover img")).toHaveAttribute(
      "src",
      /\/img\/150\.png\?v=1$/,
    );
    await expect(reader.getByText("Já estava na página quando você assinou")).toBeVisible();
    await expect(reader.getByRole("button", { name: "Abrir no site" }).last()).toBeVisible();
    expect(await notices(window)).toBe(0);

    // Painel aberto no item 150: a imagem nova aparece depois da checagem, sem reabrir.
    galleryV = 2;
    await feeds.getByRole("button", { name: "Checar agora" }).click();
    await expect(feeds.locator(".feeds-item").first().locator(".feeds-item-thumb")).toHaveAttribute(
      "src",
      /150\.png\?v=2$/,
      { timeout: 40_000 },
    );
    await expect(reader.locator(".feeds-watch-cover img")).toHaveAttribute(
      "src",
      /150\.png\?v=2$/,
      {
        timeout: 40_000,
      },
    );
    galleryMax = 151;
    await feeds.getByRole("button", { name: "Checar agora" }).click();
    await expect(feeds.locator(".feeds-item").first().locator(".feeds-item-thumb")).toHaveAttribute(
      "src",
      /\/img\/151\.png\?v=2$/,
      { timeout: 40_000 },
    );
    await feeds.locator(".feeds-item").first().click();
    await expect(reader.getByText(/^Detectado em /)).toBeVisible();
    await expect.poll(() => notices(window), { timeout: 5000 }).toBe(1);
  } finally {
    await app.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
