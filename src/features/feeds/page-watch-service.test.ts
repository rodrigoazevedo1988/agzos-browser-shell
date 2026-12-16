import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

type Entry = {
  title?: string;
  items: {
    id: string;
    title: string;
    baseline?: boolean;
    image?: string;
    seenAt?: number;
    rank?: number;
  }[];
  seen?: string[];
  failures?: number;
  lastRoute?: string;
  error?: string;
  checkedAt?: number;
  renderPoorAt?: number;
};
type Note = { key: string; title: string; body: string; url: string };
type Sub = { url: string; watch: true | { mode?: string; every?: number; selector?: string } };

const require = createRequire(import.meta.url);
const { createPageWatchService } = require("../../../electron/page-watch.cjs") as {
  createPageWatchService(deps: Record<string, unknown>): {
    preview(url: string): Promise<{ ok: boolean; items: unknown[]; route: string; error?: string }>;
    check(url: string): Promise<{ ok: boolean; added: number; route: string; error?: string }>;
    tick(): Promise<void>;
  };
};

const URL_A = "https://site.test/lista";

const page = (ids: number[], title = "Site") =>
  `<!doctype html><html><head><title>${title}</title></head><body><main>${ids
    .map(
      (n) =>
        `<article class="post"><h2><a href="/p/${n}">Post numero ${n}</a></h2><p>Resumo do post numero ${n} com texto suficiente.</p></article>`,
    )
    .join("")}</main></body></html>`;

const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function setup(options: { subs?: Sub[]; enabled?: boolean } = {}) {
  const subs: Sub[] = options.subs ?? [{ url: URL_A, watch: { mode: "auto", every: 60 } }];
  const cache = new Map<string, Entry>();
  const notes: Note[] = [];
  const bodies = new Map<string, string>();
  const status = new Map<string, number>();
  const rendered: string[] = [];
  const renderHtml = new Map<string, string>();
  const clock = { at: 1_000_000 };
  const svc = createPageWatchService({
    fetchImpl: async (url: string) => {
      const code = status.get(url) ?? 200;
      return new Response(bodies.get(url) ?? "", {
        status: code,
        headers: { "content-type": "text/html" },
      });
    },
    render: async (url: string) => {
      rendered.push(url);
      const html = renderHtml.get(url);
      return html === undefined ? { ok: false, error: "render" } : { ok: true, html };
    },
    loadSection: () => ({ subscriptions: subs }),
    cacheEntry: (url: string) => cache.get(url) ?? null,
    putEntry: (url: string, entry: Entry) => cache.set(url, entry),
    notify: (note: Note) => notes.push(note),
    enabled: () => options.enabled ?? true,
    now: () => clock.at,
  });
  return { svc, cache, notes, bodies, status, rendered, renderHtml, clock, subs };
}

describe("serviço do monitor de páginas", () => {
  it("primeiro check grava baseline e não notifica", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 5)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, added: 0, route: "light" });
    const entry = t.cache.get(URL_A)!;
    expect(entry.title).toBe("Site");
    expect(entry.items).toHaveLength(5);
    expect(entry.items.every((item) => item.baseline)).toBe(true);
    expect(entry.lastRoute).toBe("light");
    expect(t.notes).toHaveLength(0);
  });

  it("segundo check com 2 itens novos notifica uma vez 'Site: 2 novos'", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 5)));
    await t.svc.check(URL_A);
    t.bodies.set(URL_A, page(ids(1, 7)));
    const result = await t.svc.check(URL_A);
    expect(result.added).toBe(2);
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0]!.title).toBe("Site");
    expect(t.notes[0]!.body).toBe("2 novos");
    expect(t.notes[0]!.key).toMatch(/^pw:[0-9a-f]{16}$/);
  });

  it("um item novo avisa com o título do item", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 5)));
    await t.svc.check(URL_A);
    t.bodies.set(URL_A, page(ids(1, 6)));
    await t.svc.check(URL_A);
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0]!.body).toContain("Post numero 6");
  });

  it("não renotifica item que saiu e voltou", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 5)));
    await t.svc.check(URL_A);
    t.bodies.set(URL_A, page(ids(2, 6)));
    await t.svc.check(URL_A);
    expect(t.notes).toHaveLength(1);
    t.bodies.set(URL_A, page(ids(1, 5)));
    const again = await t.svc.check(URL_A);
    expect(again.added).toBe(0);
    expect(t.notes).toHaveLength(1);
  });

  it("auto com 1 item leve cai no render e grava lastRoute render", async () => {
    const t = setup();
    t.bodies.set(URL_A, page([1]));
    t.renderHtml.set(URL_A, page(ids(1, 6)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, route: "render" });
    expect(t.rendered).toEqual([URL_A]);
    const entry = t.cache.get(URL_A)!;
    expect(entry.lastRoute).toBe("render");
    expect(entry.items).toHaveLength(6);
  });

  it("blocked mantém itens e soma falha", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 5)));
    await t.svc.check(URL_A);
    t.bodies.set(
      URL_A,
      "<html><head><title>Just a moment...</title></head><body>cf-chl</body></html>",
    );
    t.renderHtml.set(
      URL_A,
      "<html><head><title>Just a moment...</title></head><body>cf-chl</body></html>",
    );
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: false, error: "blocked" });
    const entry = t.cache.get(URL_A)!;
    expect(entry.items).toHaveLength(5);
    expect(entry.failures).toBe(1);
    expect(entry.error).toBe("blocked");
    expect(t.notes).toHaveLength(0);
  });

  it("erro http no auto cai no render e usa os itens dele", async () => {
    const t = setup();
    t.status.set(URL_A, 403);
    t.renderHtml.set(URL_A, page(ids(1, 5)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, route: "render" });
    expect(t.rendered).toEqual([URL_A]);
    expect(t.cache.get(URL_A)!.lastRoute).toBe("render");
  });

  it("erro http e render também falhando soma falha e não notifica", async () => {
    const t = setup();
    t.status.set(URL_A, 403);
    const result = await t.svc.check(URL_A);
    expect(t.rendered).toEqual([URL_A]);
    expect(result).toMatchObject({ ok: false, error: "render", route: "render" });
    expect(t.cache.get(URL_A)!.failures).toBe(1);
    expect(t.notes).toHaveLength(0);
  });

  it("várias assinaturas vencidas geram um aviso por site", async () => {
    const urls = [1, 2, 3, 4].map((n) => `https://site${n}.test/`);
    const t = setup({ subs: urls.map((url) => ({ url, watch: { mode: "auto", every: 15 } })) });
    for (const url of urls) t.bodies.set(url, page(ids(1, 5), url));
    await t.svc.tick();
    expect(t.notes).toHaveLength(0);
    t.clock.at += 16 * 60000;
    for (const url of urls) t.bodies.set(url, page(ids(1, 7), url));
    await t.svc.tick();
    expect(t.notes).toHaveLength(4);
    expect(new Set(t.notes.map((note) => note.url)).size).toBe(4);
  });

  it("21ª renderização na mesma hora fica com error rate", async () => {
    const urls = Array.from({ length: 21 }, (_, n) => `https://r${n}.test/`);
    const t = setup({ subs: urls.map((url) => ({ url, watch: { mode: "render", every: 60 } })) });
    for (const url of urls) t.renderHtml.set(url, page(ids(1, 5)));
    const results = [];
    for (const url of urls) results.push(await t.svc.check(url));
    expect(results.slice(0, 20).every((r) => r.ok)).toBe(true);
    expect(results[20]).toMatchObject({ ok: false, error: "rate" });
    const waiting = t.cache.get(urls[20]!)!;
    expect(waiting).toMatchObject({ error: "rate", items: [], title: "r20.test" });
    expect(waiting.failures ?? 0).toBe(0);
    t.clock.at += 61 * 60000;
    expect((await t.svc.check(urls[20]!)).ok).toBe(true);
  });

  it("enabled false: tick não faz nada", async () => {
    const t = setup({ enabled: false });
    t.bodies.set(URL_A, page(ids(1, 5)));
    await t.svc.tick();
    expect(t.cache.size).toBe(0);
  });

  it("seletor salvo que acha 0 itens grava error empty", async () => {
    const t = setup({
      subs: [{ url: URL_A, watch: { mode: "auto", every: 60, selector: "div.nada > a.card" } }],
    });
    t.bodies.set(URL_A, page(ids(1, 5)));
    t.renderHtml.set(URL_A, page(ids(1, 5)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: false, error: "empty" });
    expect(t.cache.get(URL_A)!.error).toBe("empty");
  });

  it("preview não grava e limita a 5 itens", async () => {
    const t = setup();
    t.bodies.set(URL_A, page(ids(1, 9)));
    const result = await t.svc.preview(URL_A);
    expect(result.ok).toBe(true);
    expect(result.items).toHaveLength(5);
    expect(t.cache.size).toBe(0);
  });

  it("URL longa: chaves de aviso curtas e distintas passam pelo notificador real", async () => {
    const { createFocusNotifier } = require("../../../electron/focus.cjs") as {
      createFocusNotifier(deps: { show(note: unknown): void }): (payload: unknown) => unknown;
    };
    const shown: unknown[] = [];
    const notifier = createFocusNotifier({ show: (note) => shown.push(note) });
    const long = `https://site.test/lista?${"q=a&".repeat(75)}`;
    expect(long.length).toBeGreaterThan(290);
    const t = setup({ subs: [{ url: long, watch: { mode: "auto", every: 60 } }] });
    const keys: string[] = [];
    const svc = createPageWatchService({
      fetchImpl: async () =>
        new Response(t.bodies.get(long) ?? "", { headers: { "content-type": "text/html" } }),
      render: async () => ({ ok: false, error: "render" }),
      loadSection: () => ({ subscriptions: t.subs }),
      cacheEntry: (url: string) => t.cache.get(url) ?? null,
      putEntry: (url: string, entry: Entry) => t.cache.set(url, entry),
      notify: (note: Note) => {
        keys.push(note.key);
        notifier(note);
      },
      enabled: () => true,
      now: () => t.clock.at,
    });
    t.bodies.set(long, page(ids(1, 5)));
    await svc.check(long);
    t.bodies.set(long, page(ids(1, 6)));
    await svc.check(long);
    t.bodies.set(long, page(ids(1, 7)));
    await svc.check(long);
    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe(keys[1]);
    expect(keys.every((key) => key.length <= 160)).toBe(true);
    expect(shown).toHaveLength(2);
  });

  const bare = (n: number[]) =>
    `<html><head><title>Galeria</title></head><body><main>${n
      .map((i) => `<a class="card" href="/g/${i}"> </a>`)
      .join("")}</main></body></html>`;
  const pics = (n: number[]) =>
    `<html><head><title>Galeria</title></head><body><main>${n
      .map(
        (i) =>
          `<a class="card" href="/g/${i}"><div style="background-image:url(/i/${i}.jpg)"></div></a>`,
      )
      .join("")}</main></body></html>`;

  it("leve pobre: tenta o navegador e usa o resultado melhor", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, pics(ids(1, 6)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, route: "render" });
    expect(t.rendered).toEqual([URL_A]);
    const entry = t.cache.get(URL_A)!;
    expect(entry.lastRoute).toBe("render");
    expect(entry.items.every((item) => item.image)).toBe(true);
  });

  it("leve pobre e navegador também pobre: fica com o leve", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, bare(ids(1, 6)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, route: "light" });
    expect(t.rendered).toEqual([URL_A]);
    expect(t.cache.get(URL_A)!.lastRoute).toBe("light");
    expect(t.cache.get(URL_A)!.items).toHaveLength(6);
  });

  it("segunda checagem atualiza imagem sem perder seenAt/baseline nem notificar", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, bare(ids(1, 6)));
    await t.svc.check(URL_A);
    const first = t.cache.get(URL_A)!.items.map((item) => ({ ...item }));
    expect(first.every((item) => !item.image && item.baseline)).toBe(true);
    t.clock.at += 60_000;
    t.bodies.set(URL_A, pics(ids(1, 6)));
    const result = await t.svc.check(URL_A);
    expect(result.added).toBe(0);
    expect(t.notes).toHaveLength(0);
    const items = t.cache.get(URL_A)!.items;
    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.image).toMatch(/\/i\/\d+\.jpg$/);
      expect(item.baseline).toBe(true);
      expect(item.seenAt).toBe(first[0]!.seenAt);
    }
  });

  it("grava rank e ordena por ele quando o seenAt é igual", async () => {
    const t = setup();
    t.bodies.set(URL_A, pics(ids(1, 6)));
    await t.svc.check(URL_A);
    const items = t.cache.get(URL_A)!.items;
    expect(items.map((item) => item.rank)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("mergeItems desempata itens sem data e com o mesmo seenAt pelo rank", () => {
    const { mergeItems } = require("../../../electron/feeds.cjs") as {
      mergeItems(a: unknown, b: unknown[], now: number): { id: string }[];
    };
    const fresh = [2, 0, 1].map((rank) => ({ id: `i${rank}`, title: "", rank }));
    expect(mergeItems([], fresh, 5).map((item) => item.id)).toEqual(["i0", "i1", "i2"]);
  });

  it("leitura sem imagem não apaga a imagem que o item já tinha", async () => {
    const t = setup();
    t.bodies.set(URL_A, pics(ids(1, 6)));
    await t.svc.check(URL_A);
    t.clock.at += 60_000;
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, bare(ids(1, 6)));
    await t.svc.check(URL_A);
    expect(t.cache.get(URL_A)!.items.every((item) => item.image)).toBe(true);
  });

  it("aviso de item sem título usa 'Item novo'", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, bare(ids(1, 6)));
    await t.svc.check(URL_A);
    t.bodies.set(URL_A, bare(ids(1, 7)));
    t.renderHtml.set(URL_A, bare(ids(1, 7)));
    await t.svc.check(URL_A);
    expect(t.notes).toHaveLength(1);
    expect(t.notes[0]!.body).toBe("Item novo");
  });

  it("página com mais itens que o cache: repetir a checagem não embaralha a ordem", async () => {
    const t = setup();
    const list = (n: number[]) => pics([...n].reverse());
    t.bodies.set(URL_A, list(ids(51, 150)));
    await t.svc.check(URL_A);
    t.clock.at += 60_000;
    await t.svc.check(URL_A);
    const items = t.cache.get(URL_A)!.items;
    expect(items).toHaveLength(60);
    expect(items.map((item) => item.rank)).toEqual(Array.from({ length: 60 }, (_, i) => i));
    expect(new Set(items.map((item) => item.seenAt)).size).toBe(1);
    expect(t.notes).toHaveLength(0);
  });

  it("cache no formato 5.5.6 (ids antigos, sem rank): re-baseline sem avisos", async () => {
    const t = setup();
    t.bodies.set(URL_A, pics(ids(101, 160)));
    t.cache.set(URL_A, {
      title: "Galeria",
      items: ids(1, 100).map((n) => ({ id: `old${n}`, title: `Antigo ${n}`, seenAt: 5 })),
      seen: ids(1, 100).map((n) => `old${n}`),
      lastRoute: "light",
    });
    const result = await t.svc.check(URL_A);
    expect(result.added).toBe(0);
    expect(t.notes).toHaveLength(0);
    const fresh = t.cache.get(URL_A)!.items.filter((item) => typeof item.rank === "number");
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((item) => item.baseline)).toBe(true);
    t.clock.at += 60_000;
    t.bodies.set(URL_A, pics([161, ...ids(101, 159)]));
    expect((await t.svc.check(URL_A)).added).toBe(1);
    expect(t.notes).toHaveLength(1);
  });

  it("troca de rota com ids disjuntos: re-baseline sem avisos, depois avisa o novo", async () => {
    const t = setup();
    t.bodies.set(URL_A, pics(ids(1, 6)));
    await t.svc.check(URL_A);
    t.clock.at += 60_000;
    t.bodies.set(URL_A, "");
    t.status.set(URL_A, 403);
    t.renderHtml.set(URL_A, pics(ids(11, 16)));
    const result = await t.svc.check(URL_A);
    expect(result).toMatchObject({ ok: true, route: "render", added: 0 });
    expect(t.notes).toHaveLength(0);
    t.clock.at += 60_000;
    t.renderHtml.set(URL_A, pics(ids(11, 17)));
    expect((await t.svc.check(URL_A)).added).toBe(1);
    expect(t.notes).toHaveLength(1);
  });

  it("render indisponível depois de render rico: mantém os itens ricos", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, pics(ids(11, 16)));
    await t.svc.check(URL_A);
    const before = t.cache.get(URL_A)!;
    expect(before.lastRoute).toBe("render");
    const itemsBefore = JSON.stringify(before.items);
    t.clock.at += 60_000;
    t.renderHtml.delete(URL_A);
    const result = await t.svc.check(URL_A);
    expect(result.added).toBe(0);
    const after = t.cache.get(URL_A)!;
    expect(JSON.stringify(after.items)).toBe(itemsBefore);
    expect(after.failures ?? 0).toBe(0);
    expect(after.checkedAt).toBe(t.clock.at);
    expect(after.lastRoute).toBe("render");
    expect(t.notes).toHaveLength(0);
  });

  it("render pobre: não tenta de novo por 6 h", async () => {
    const t = setup();
    t.bodies.set(URL_A, bare(ids(1, 6)));
    t.renderHtml.set(URL_A, bare(ids(1, 6)));
    await t.svc.check(URL_A);
    expect(t.rendered).toHaveLength(1);
    expect(t.cache.get(URL_A)!.renderPoorAt).toBe(t.clock.at);
    t.clock.at += 60 * 60_000;
    await t.svc.check(URL_A);
    expect(t.rendered).toHaveLength(1);
    t.clock.at += 6 * 60 * 60_000;
    await t.svc.check(URL_A);
    expect(t.rendered).toHaveLength(2);
  });
});
