import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import {
  addFolder,
  folderOptions,
  folderTreeIds,
  moveFolder,
  setFolderCollapsed,
  addSubscription,
  emptyFeedsLibrary,
  exportOpml,
  importOpml,
  moveSubscription,
  parseFeedsLibrary,
  parseOpml,
  removeFolder,
  setRead,
  setWatch,
  unreadByFeed,
  WATCH_LIMIT,
} from "./model";
import { sanitizeHtml, textOfNodes, type SafeNode } from "./sanitize";

const require = createRequire(import.meta.url);
const feeds = require("../../../electron/feeds.cjs") as {
  parseFeed(
    xml: string,
    url: string,
  ): {
    kind: string;
    title: string;
    siteUrl?: string;
    podcast: boolean;
    items: {
      id: string;
      title: string;
      url?: string;
      published?: number;
      enclosure?: { url: string; type?: string };
      image?: string;
      content: string;
      snippet?: string;
    }[];
  } | null;
  discoverFeedLinks(html: string, base: string): { url: string; title?: string }[];
  youtubeFeedUrl(url: string): string | null;
  normalizeInput(url: string): string | null;
  fetchLimited(
    fetchImpl: (url: string, init: unknown) => Promise<Response>,
    url: string,
    options?: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
  mergeItems(previous: unknown[], fresh: { id: string }[], now: number): { id: string }[];
  cleanDetected(list: unknown, pageUrl: string): { url: string; title?: string }[];
  subscribedUrls(section: unknown): string[];
  watchedSubscriptions(section: unknown): { url: string; watch: Record<string, unknown> }[];
  createFeedService(deps: Record<string, unknown>): {
    resolve(input: string): Promise<Record<string, unknown>>;
    refresh(options?: Record<string, unknown>): Promise<Record<string, unknown>>;
    items(): { feeds: Record<string, unknown>; items: { id: string; title: string }[] };
    content(feedUrl: string, id: string): { content: string } | null;
    cacheEntry(url: string): Record<string, unknown> | null;
    putEntry(url: string, entry: Record<string, unknown>): void;
  };
};

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
<channel>
  <atom:link href="https://ex.com/feed" rel="self" type="application/rss+xml"/>
  <title>Blog &amp; Cia</title>
  <link>https://ex.com/</link>
  <item>
    <title><![CDATA[Olá <b>mundo</b>]]></title>
    <link>/posts/1</link>
    <guid isPermaLink="false">post-1</guid>
    <pubDate>Tue, 10 Jun 2025 04:00:00 GMT</pubDate>
    <dc:creator>Ana</dc:creator>
    <description>&lt;p&gt;Resumo&lt;/p&gt;</description>
    <content:encoded><![CDATA[<p>Texto <a href="/x">link</a></p><script>alert(1)</script>]]></content:encoded>
  </item>
  <item>
    <title>Episódio 2</title>
    <enclosure url="https://ex.com/ep2.mp3" type="audio/mpeg" length="10"/>
    <guid>https://ex.com/ep2</guid>
  </item>
</channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/">
  <title>Canal</title>
  <link rel="alternate" href="https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"/>
  <entry>
    <id>yt:video:abc</id>
    <yt:videoId>abc</yt:videoId>
    <title>Vídeo novo</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc"/>
    <published>2025-06-01T10:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/abc/hq.jpg"/>
      <media:description>linha 1
linha 2</media:description>
    </media:group>
  </entry>
  <entry>
    <id>urn:2</id>
    <title type="html">&lt;em&gt;Dois&lt;/em&gt;</title>
    <link href="/dois"/>
    <updated>2025-05-01T10:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>Oi <strong>xhtml</strong></p></div></content>
  </entry>
</feed>`;

const RDF = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://rdf.example/"><title>RDF</title><link>https://rdf.example/</link></channel>
  <item rdf:about="https://rdf.example/1"><title>Um</title><link>https://rdf.example/1</link><dc:date>2024-01-02T03:04:05Z</dc:date></item>
</rdf:RDF>`;

describe("5.4 feeds: parser (electron/feeds.cjs)", () => {
  it("lê RSS 2.0 com CDATA, entidades, content:encoded, links relativos e podcast", () => {
    const feed = feeds.parseFeed(RSS, "https://ex.com/feed")!;
    expect(feed.kind).toBe("rss");
    expect(feed.title).toBe("Blog & Cia");
    // O <atom:link rel=self> antes do <link> não vira o endereço do site.
    expect(feed.siteUrl).toBe("https://ex.com/");
    expect(feed.podcast).toBe(true);
    const [first, second] = feed.items;
    expect(first!.title).toBe("Olá mundo");
    expect(first!.url).toBe("https://ex.com/posts/1");
    expect(first!.published).toBe(Date.UTC(2025, 5, 10, 4));
    expect(first!.content).toContain('<a href="/x">');
    expect(second!.url).toBe("https://ex.com/ep2");
    expect(second!.enclosure).toEqual({ url: "https://ex.com/ep2.mp3", type: "audio/mpeg" });
    // Id estável: o mesmo feed lido de novo dá os mesmos ids.
    expect(feeds.parseFeed(RSS, "https://ex.com/feed")!.items[0]!.id).toBe(first!.id);
  });

  it("lê Atom (YouTube com media:group, título html e conteúdo xhtml)", () => {
    const feed = feeds.parseFeed(ATOM, "https://www.youtube.com/feeds/videos.xml?channel_id=UCx")!;
    expect(feed.kind).toBe("atom");
    expect(feed.siteUrl).toBe("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv");
    const [video, two] = feed.items;
    expect(video!.url).toBe("https://www.youtube.com/watch?v=abc");
    expect(video!.image).toBe("https://i.ytimg.com/vi/abc/hq.jpg");
    expect(video!.content).toBe("linha 1<br>linha 2");
    expect(two!.title).toBe("Dois");
    expect(two!.url).toBe("https://www.youtube.com/dois");
    expect(two!.content).toContain("<p>Oi <strong>xhtml</strong></p>");
  });

  it("lê RDF/RSS 1.0 e recusa o que não é feed", () => {
    const feed = feeds.parseFeed(RDF, "https://rdf.example/rss")!;
    expect(feed.kind).toBe("rdf");
    expect(feed.items.map((item) => item.title)).toEqual(["Um"]);
    expect(feed.items[0]!.published).toBe(Date.UTC(2024, 0, 2, 3, 4, 5));
    expect(feeds.parseFeed("<html><body>oi</body></html>", "https://a.com")).toBeNull();
    expect(feeds.parseFeed("", "https://a.com")).toBeNull();
  });

  it("acha feeds no <head>, converte canais do YouTube e normaliza o endereço", () => {
    const html = `<html><head><base href="https://a.com/blog/">
      <link rel="alternate" type="application/rss+xml" title="RSS" href="feed.xml">
      <link rel="alternate stylesheet" href="x.css">
      <link rel="alternate" type="application/atom+xml" href="javascript:alert(1)">
      <link rel="alternate" type="application/atom+xml" href="https://a.com/atom"></head></html>`;
    expect(feeds.discoverFeedLinks(html, "https://a.com/")).toEqual([
      { url: "https://a.com/blog/feed.xml", title: "RSS", type: "application/rss+xml" },
      { url: "https://a.com/atom", title: undefined, type: "application/atom+xml" },
    ]);
    expect(
      feeds.youtubeFeedUrl("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/videos"),
    ).toBe("https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv");
    expect(feeds.youtubeFeedUrl("https://youtube.com/playlist?list=PL1234567890ab")).toBe(
      "https://www.youtube.com/feeds/videos.xml?playlist_id=PL1234567890ab",
    );
    expect(feeds.youtubeFeedUrl("https://www.youtube.com/@canal")).toBeNull();
    expect(feeds.youtubeFeedUrl("https://example.com/channel/UCabcdefghijklmnopqrstuv")).toBeNull();
    expect(feeds.normalizeInput("ex.com/feed")).toBe("https://ex.com/feed");
    expect(feeds.normalizeInput("feed://ex.com/rss")).toBe("https://ex.com/rss");
    expect(feeds.normalizeInput("file:///etc/passwd")).toBeNull();
    expect(feeds.normalizeInput("javascript:alert(1)")).toBeNull();
  });

  it("só aceita feeds http(s) detectados na página e põe o do canal do YouTube", () => {
    expect(
      feeds.cleanDetected(
        [{ url: "/rss" }, { url: "javascript:x" }, { url: "/rss" }, "lixo"],
        "https://a.com/x",
      ),
    ).toEqual([{ url: "https://a.com/rss", title: undefined }]);
    expect(
      feeds.cleanDetected([], "https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv")[0]!.url,
    ).toContain("channel_id=UCabcdefghijklmnopqrstuv");
  });

  it("junta itens novos aos guardados, mais novos primeiro e com teto", () => {
    const old = Array.from({ length: 70 }, (_, index) => ({ id: `o${index}`, published: index }));
    const merged = feeds.mergeItems(old, [{ id: "novo", published: 1000 } as never], 5);
    expect(merged).toHaveLength(60);
    expect(merged[0]!.id).toBe("novo");
  });
});

const response = (
  body: string,
  { status = 200, headers = {} as Record<string, string>, url = "" } = {},
) => {
  const result = new Response(status === 304 ? null : body, { status, headers });
  Object.defineProperty(result, "url", { value: url });
  return result;
};

describe("5.4 feeds: busca e serviço", () => {
  it("busca com limite, ETag/Last-Modified e 304", async () => {
    const seen: Record<string, string>[] = [];
    const fetchImpl = async (url: string, init: unknown) => {
      seen.push((init as { headers: Record<string, string> }).headers);
      if (url.endsWith("/big")) return response("x".repeat(2000), { url });
      if (seen.length > 1) return response("", { status: 304, url });
      return response(RSS, { url, headers: { etag: '"v1"', "last-modified": "Mon, 01 Jan 2024" } });
    };
    const first = await feeds.fetchLimited(fetchImpl, "https://ex.com/feed");
    expect(first).toMatchObject({ ok: true, etag: '"v1"', lastModified: "Mon, 01 Jan 2024" });
    const second = await feeds.fetchLimited(fetchImpl, "https://ex.com/feed", { etag: '"v1"' });
    expect(second).toMatchObject({ ok: true, notModified: true });
    expect(seen[1]!["If-None-Match"]).toBe('"v1"');
    expect(await feeds.fetchLimited(fetchImpl, "https://ex.com/big", { maxBytes: 100 })).toEqual({
      ok: false,
      error: "too-large",
    });
    expect(await feeds.fetchLimited(fetchImpl, "file:///etc/passwd")).toEqual({
      ok: false,
      error: "url",
    });
    const slow = () => new Promise<Response>(() => {});
    expect(await feeds.fetchLimited(slow, "https://ex.com/", { timeoutMs: 20 })).toEqual({
      ok: false,
      error: "timeout",
    });
  });

  it("acha o feed de um site, guarda os itens e só atualiza o que está assinado", async () => {
    const meta = new Map<string, unknown>();
    let section: unknown = { subscriptions: [] };
    const fetchImpl = async (url: string) => {
      if (url === "https://ex.com/") {
        return response(
          '<!doctype html><html><head><link rel="alternate" type="application/rss+xml" href="/feed"></head></html>',
          { url, headers: { "content-type": "text/html" } },
        );
      }
      return response(RSS, { url, headers: { "content-type": "application/rss+xml" } });
    };
    const emitted: unknown[] = [];
    const service = feeds.createFeedService({
      fetchImpl,
      getMeta: (key: string) => meta.get(key) ?? null,
      setMeta: (key: string, value: unknown) => meta.set(key, JSON.parse(JSON.stringify(value))),
      loadSection: () => section,
      emit: (payload: unknown) => emitted.push(payload),
    });
    const resolved = await service.resolve("ex.com");
    expect(resolved).toEqual({
      ok: true,
      feed: { url: "https://ex.com/feed", title: "Blog & Cia", siteUrl: "https://ex.com/" },
    });
    expect(emitted).toHaveLength(1);
    // Sem assinatura gravada, a lista fica vazia.
    expect(service.items().items).toEqual([]);
    section = { subscriptions: [{ id: "f1", url: "https://ex.com/feed" }] };
    const list = service.items();
    // Sem data, vale quando o app viu o item (agora): fica acima do post de 2025.
    expect(list.items.map((item) => item.title)).toEqual(["Episódio 2", "Olá mundo"]);
    // A lista não leva o HTML; o conteúdo vem por item.
    expect(JSON.stringify(list)).not.toContain("<script>");
    const post = list.items.find((item) => item.title === "Olá mundo")!;
    expect(service.content("https://ex.com/feed", post.id)!.content).toContain("Texto");
    expect(await service.refresh({ force: true })).toMatchObject({ ok: true, checked: 1 });
    // Feed sem assinatura sai do cache.
    section = { subscriptions: [] };
    await service.refresh();
    expect(Object.keys((meta.get("feedCache") as { feeds: object }).feeds)).toEqual([]);
  });

  it("devolve erro legível para página sem feed", async () => {
    const service = feeds.createFeedService({
      fetchImpl: async (url: string) =>
        response("<!doctype html><html><head></head></html>", {
          url,
          headers: { "content-type": "text/html" },
        }),
      getMeta: () => null,
      setMeta: () => {},
      loadSection: () => null,
    });
    expect(await service.resolve("https://a.com")).toEqual({ ok: false, error: "no-feed" });
  });
});

describe("5.4 feeds: biblioteca e OPML", () => {
  it("assina sem repetir, move entre pastas e apagar a pasta solta os feeds", () => {
    let library = addFolder(emptyFeedsLibrary(), "Notícias", "p1");
    library = addSubscription(
      library,
      { url: "https://a.com/rss", title: "A", folderId: "p1" },
      1,
      "f1",
    );
    library = addSubscription(library, { url: "https://a.com/rss", title: "A de novo" }, 2, "f2");
    library = addSubscription(library, { url: "javascript:alert(1)" }, 3, "f3");
    expect(library.subscriptions).toHaveLength(1);
    expect(library.subscriptions[0]!.folderId).toBe("p1");
    library = moveSubscription(library, "f1", null);
    expect(library.subscriptions[0]!.folderId).toBeNull();
    library = moveSubscription(library, "f1", "p1");
    library = removeFolder(library, "p1");
    expect(library.folders).toEqual([]);
    expect(library.subscriptions[0]!.folderId).toBeNull();
  });

  it("marca lidos e conta não lidos por feed", () => {
    let library = setRead(emptyFeedsLibrary(), ["a", "b"], true);
    library = setRead(library, ["a"], false);
    expect(library.read).toEqual(["b"]);
    const counts = unreadByFeed(library, [
      { id: "a", feedUrl: "u1" },
      { id: "b", feedUrl: "u1" },
      { id: "c", feedUrl: "u2" },
    ]);
    expect(Object.fromEntries(counts)).toEqual({ u1: 1, u2: 1 });
  });

  it("valida o que veio do disco", () => {
    const library = parseFeedsLibrary({
      folders: [{ id: "p", name: "X" }, { id: "p", name: "dup" }, { name: "sem id" }],
      subscriptions: [
        { id: "a", url: "https://a.com/rss", folderId: "p", addedAt: 1 },
        { id: "b", url: "ftp://a.com/rss" },
        { id: "c", url: "https://c.com/rss", folderId: "sumiu" },
      ],
      read: ["ok", 3, "<script>"],
    });
    expect(library.folders).toEqual([{ id: "p", name: "X" }]);
    expect(library.subscriptions.map((sub) => [sub.id, sub.folderId])).toEqual([
      ["a", "p"],
      ["c", null],
    ]);
    expect(library.read).toEqual(["ok"]);
  });

  it("subpastas: aninhar sem ciclo, sanfona, apagar sobe um nível e OPML ida e volta", () => {
    let library = addFolder(emptyFeedsLibrary(), "Pai", "p1");
    library = addFolder(library, "Filha", "p2", "p1");
    library = addFolder(library, "Neta", "p3", "p2");
    library = addSubscription(library, { url: "https://a.com/rss", folderId: "p3" }, 1, "a");
    expect([...folderTreeIds(library.folders, "p1")]).toEqual(["p1", "p2", "p3"]);
    expect(moveFolder(library, "p1", "p3")).toBe(library);
    expect(folderOptions(library.folders).map((folder) => folder.label)).toEqual([
      "Pai",
      "Pai / Filha",
      "Pai / Filha / Neta",
    ]);
    const closed = setFolderCollapsed(library, "p2", true);
    expect(parseFeedsLibrary(JSON.parse(JSON.stringify(closed)))).toEqual(closed);

    const back = importOpml(emptyFeedsLibrary(), parseOpml(exportOpml(library)), 1).library;
    expect(folderOptions(back.folders)).toHaveLength(3);
    expect(back.subscriptions[0]!.folderId).toBe(back.folders[2]!.id);

    const removed = removeFolder(library, "p2");
    expect(removed.folders).toEqual([
      { id: "p1", name: "Pai" },
      { id: "p3", name: "Neta", parentId: "p1" },
    ]);
    expect(removeFolder(library, "p3").subscriptions[0]!.folderId).toBe("p2");

    // Ciclo ou pai inexistente no disco: ninguém some da árvore.
    const broken = parseFeedsLibrary({
      folders: [
        { id: "x", name: "X", parentId: "y" },
        { id: "y", name: "Y", parentId: "x" },
        { id: "z", name: "Z", parentId: "sumiu" },
      ],
    });
    expect(folderOptions(broken.folders)).toHaveLength(3);
  });

  it("exporta e importa OPML com pastas (ida e volta)", () => {
    let library = addFolder(emptyFeedsLibrary(), "Tech & Cia", "p1");
    library = addSubscription(
      library,
      {
        url: "https://a.com/rss?x=1&y=2",
        title: 'A "aspas"',
        folderId: "p1",
        siteUrl: "https://a.com/",
      },
      1,
      "f1",
    );
    library = addSubscription(library, { url: "https://b.com/feed", title: "B" }, 1, "f2");
    const opml = exportOpml(library, 0);
    expect(opml).toContain('xmlUrl="https://a.com/rss?x=1&amp;y=2"');
    const parsed = parseOpml(opml);
    expect(parsed).toEqual([
      {
        url: "https://a.com/rss?x=1&y=2",
        title: 'A "aspas"',
        siteUrl: "https://a.com/",
        folder: "Tech & Cia",
      },
      { url: "https://b.com/feed", title: "B", folder: null },
    ]);
    const { library: imported, added } = importOpml(emptyFeedsLibrary(), parsed, 5);
    expect(added).toBe(2);
    expect(imported.folders.map((folder) => folder.name)).toEqual(["Tech & Cia"]);
    expect(imported.subscriptions[0]!.folderId).toBe(imported.folders[0]!.id);
    // Importar de novo não duplica.
    expect(importOpml(imported, parsed, 6).added).toBe(0);
  });

  it("lê OPML de outros leitores (aninhado, aspas simples, comentários)", () => {
    const opml = `<opml><body><!-- <outline xmlUrl="https://comentado.com"/> -->
      <outline text='Grupo'><outline text="Sub"><outline type="rss" text="X" xmlUrl='https://x.com/rss'/></outline></outline>
      <outline text="Solto" xmlUrl="https://y.com/atom"></outline>
      <outline text="Ruim" xmlUrl="javascript:alert(1)"/></body></opml>`;
    expect(parseOpml(opml)).toEqual([
      { url: "https://x.com/rss", title: "X", folder: "Grupo", path: ["Grupo", "Sub"] },
      { url: "https://y.com/atom", title: "Solto", folder: null },
    ]);
  });
});

const tags = (nodes: SafeNode[]): string[] =>
  nodes.flatMap((node) => (typeof node === "string" ? [] : [node.tag, ...tags(node.children)]));

describe("5.4 feeds: HTML do item vira árvore segura (nunca innerHTML)", () => {
  it("tira scripts, estilos, iframes, eventos e links que não são http(s)", () => {
    const nodes = sanitizeHtml(
      `<p onclick="x()">Oi <b>forte</b> <a href="javascript:alert(1)">ruim</a> <a href="/bom" onmouseover="y">bom</a></p>
       <script>alert(1)</script><style>p{}</style><iframe src="https://evil"></iframe>
       <img src="data:image/png;base64,AAA" alt="dados"><img src="//cdn.ex.com/a.png" alt="foto" onerror="z">
       <form><input value="x"><button>Enviar</button></form><svg><script>1</script></svg>`,
      { base: "https://ex.com/post" },
    );
    const json = JSON.stringify(nodes);
    for (const bad of [
      "onclick",
      "onmouseover",
      "onerror",
      "javascript:",
      "alert",
      "iframe",
      "evil",
      "Enviar",
      "data:",
    ]) {
      expect(json).not.toContain(bad);
    }
    expect(tags(nodes)).toEqual(["p", "strong", "a", "img"]);
    expect(json).toContain('"href":"https://ex.com/bom"');
    expect(json).toContain('"src":"https://cdn.ex.com/a.png"');
    // Imagem recusada deixa o texto alternativo.
    expect(textOfNodes(nodes)).toContain("dados");
    expect(textOfNodes(nodes)).toContain("ruim");
  });

  it("sem imagens quando pedido, entidades decodificadas e HTML solto fechado", () => {
    const nodes = sanitizeHtml(
      "<p>um<p>dois &amp; tr&ecirc;s &#x1F600;<img src='https://a/b.png' alt='x'>",
      {
        images: false,
      },
    );
    expect(tags(nodes)).toEqual(["p", "p"]);
    expect(textOfNodes(nodes)).toBe("um dois & três 😀 x");
  });

  it("mapeia títulos, listas, citações e código para as tags permitidas", () => {
    const nodes = sanitizeHtml(
      "<h1>T</h1><ul><li>a<li>b</ul><blockquote>c</blockquote><pre>  x\n y</pre><table><tr><td>d</td></tr></table>",
    );
    expect(tags(nodes)).toEqual(["h3", "ul", "li", "li", "blockquote", "pre", "div", "div"]);
    expect(JSON.stringify(nodes)).toContain("  x\\n y");
  });
});

describe("5.5.6 monitor de páginas: campo watch nas assinaturas", () => {
  it("parseFeedsLibrary mantém watch válido", () => {
    const library = parseFeedsLibrary({
      subscriptions: [
        {
          id: "a",
          url: "https://a.com/lista",
          watch: { mode: "render", every: 15, selector: "ul.g > li" },
        },
      ],
    });
    expect(library.subscriptions[0]?.watch).toEqual({
      mode: "render",
      every: 15,
      selector: "ul.g > li",
    });
  });

  it("watch inválido cai no padrão", () => {
    const library = parseFeedsLibrary({
      subscriptions: [{ id: "a", url: "https://a.com/lista", watch: { mode: "x", every: 7 } }],
    });
    expect(library.subscriptions[0]?.watch).toEqual({ mode: "auto", every: 60 });
  });

  it("seletor acima de 500 chars é descartado", () => {
    const library = parseFeedsLibrary({
      subscriptions: [
        {
          id: "a",
          url: "https://a.com/lista",
          watch: { mode: "render", every: 360, selector: "x".repeat(501) },
        },
      ],
    });
    expect(library.subscriptions[0]?.watch).toEqual({ mode: "render", every: 360 });
  });

  it("watch que não é objeto some", () => {
    const library = parseFeedsLibrary({
      subscriptions: [{ id: "a", url: "https://a.com/lista", watch: "ul.g" }],
    });
    expect("watch" in library.subscriptions[0]!).toBe(false);
  });

  it("addSubscription respeita WATCH_LIMIT", () => {
    const watch = { mode: "auto" as const, every: 60 as const };
    let library = emptyFeedsLibrary();
    for (let i = 0; i < WATCH_LIMIT; i += 1) {
      library = addSubscription(library, { url: `https://p${i}.com/`, watch }, 1, `w${i}`);
    }
    expect(library.subscriptions.filter((sub) => sub.watch)).toHaveLength(WATCH_LIMIT);
    const full = library;
    expect(addSubscription(full, { url: "https://extra.com/", watch }, 1, "extra")).toBe(full);
    // Sem watch, a assinatura comum continua entrando.
    expect(
      addSubscription(full, { url: "https://comum.com/rss" }, 1, "comum").subscriptions,
    ).toHaveLength(WATCH_LIMIT + 1);
  });

  it("setWatch troca só a assinatura do id", () => {
    let library = addSubscription(
      emptyFeedsLibrary(),
      { url: "https://a.com/lista", title: "A" },
      1,
      "a",
    );
    library = addSubscription(library, { url: "https://b.com/lista", title: "B" }, 2, "b");
    const next = setWatch(library, "a", { mode: "render", every: 15, selector: "ul.g > li" });
    expect(next.subscriptions.find((sub) => sub.id === "a")?.watch).toEqual({
      mode: "render",
      every: 15,
      selector: "ul.g > li",
    });
    expect(next.subscriptions.find((sub) => sub.id === "b")).toEqual(library.subscriptions[1]);
    expect(next.subscriptions.find((sub) => sub.id === "b")).not.toHaveProperty("watch");
  });

  it("setWatch não passa do WATCH_LIMIT", () => {
    const watch = { mode: "auto" as const, every: 60 as const };
    let library = emptyFeedsLibrary();
    for (let i = 0; i < WATCH_LIMIT; i += 1) {
      library = addSubscription(library, { url: `https://p${i}.com/`, watch }, 1, `w${i}`);
    }
    library = addSubscription(library, { url: "https://comum.com/" }, 1, "comum");
    expect(setWatch(library, "comum", watch)).toBe(library);
  });
});

describe("5.5.6 monitor de páginas: feeds.cjs convive com assinaturas watch", () => {
  const WATCHED = "https://galeria.example/";
  // Fixture sintética: nada aqui vem de site real.
  const watchedItem = {
    id: "foto-1",
    title: "Foto nova",
    url: "https://galeria.example/foto/1",
    published: Date.parse("2026-01-02T10:00:00Z"),
    content: "Legenda da foto",
  };
  const watchedSection = () => ({
    subscriptions: [
      { id: "f1", url: "https://ex.com/feed", title: "Blog" },
      { id: "w1", url: WATCHED, title: "Galeria", watch: { mode: "auto", every: 60 } },
    ],
  });
  const makeService = (overrides: Record<string, unknown> = {}) => {
    const meta = new Map<string, unknown>();
    const fetched: string[] = [];
    const emitted: unknown[] = [];
    const service = feeds.createFeedService({
      fetchImpl: async (url: string) => {
        fetched.push(url);
        return response(RSS, { url, headers: { "content-type": "application/rss+xml" } });
      },
      getMeta: (key: string) => meta.get(key) ?? null,
      setMeta: (key: string, value: unknown) => meta.set(key, JSON.parse(JSON.stringify(value))),
      loadSection: watchedSection,
      emit: (payload: unknown) => emitted.push(payload),
      now: () => 500,
      ...overrides,
    });
    return { service, meta, fetched, emitted };
  };

  it("subscribedUrls ignora watch e watchedSubscriptions só traz páginas http(s), sem repetir e normalizadas", () => {
    const section = {
      subscriptions: [
        {
          id: "a",
          url: "https://galeria.example/",
          watch: { mode: "render", every: 15, selector: " .fotos " },
        },
        { id: "b", url: "https://galeria.example/", watch: { mode: "auto", every: 60 } },
        { id: "c", url: "ftp://x.example/", watch: { mode: "auto", every: 60 } },
        { id: "d", url: "https://rss.example/" },
        { id: "e", url: "https://x.example/", watch: "sim" },
        { id: "f", url: "https://y.example/", watch: { mode: "estranho", every: 7 } },
      ],
    };
    expect(feeds.subscribedUrls(section)).toEqual(["https://rss.example/", "https://x.example/"]);
    expect(feeds.watchedSubscriptions(section)).toEqual([
      { url: "https://galeria.example/", watch: { mode: "render", every: 15, selector: ".fotos" } },
      { url: "https://y.example/", watch: { mode: "auto", every: 60 } },
    ]);
    const many = {
      subscriptions: Array.from({ length: 60 }, (_, i) => ({
        id: `w${i}`,
        url: `https://p${i}.example/`,
        watch: { mode: "auto", every: 60 },
      })),
    };
    expect(feeds.watchedSubscriptions(many)).toHaveLength(50);
  });

  it("refresh ignora e preserva assinaturas com watch", async () => {
    const { service, meta, fetched } = makeService();
    service.putEntry(WATCHED, {
      title: "Galeria",
      watch: true,
      lastRoute: "light",
      fetchedAt: 1,
      checkedAt: 1,
      items: [watchedItem],
    });
    expect(await service.refresh({ force: true })).toMatchObject({ ok: true, checked: 1 });
    // Só a RSS é buscada; a página monitorada nunca passa pelo parser de feed.
    expect(fetched).toEqual(["https://ex.com/feed"]);
    expect(service.cacheEntry(WATCHED)).toMatchObject({
      watch: true,
      items: [{ title: "Foto nova" }],
    });
    expect(Object.keys((meta.get("feedCache") as { feeds: object }).feeds).sort()).toEqual(
      ["https://ex.com/feed", WATCHED].sort(),
    );
  });

  it("items inclui itens de páginas monitoradas com watch:true no status", () => {
    const { service } = makeService();
    service.putEntry(WATCHED, {
      title: "Galeria",
      watch: true,
      lastRoute: "light",
      fetchedAt: 1,
      checkedAt: 1,
      items: [watchedItem],
    });
    const list = service.items();
    expect(list.feeds[WATCHED]).toMatchObject({ watch: true, lastRoute: "light" });
    expect(list.items.map((item) => item.title)).toEqual(["Foto nova"]);
    expect(list.items[0]).toMatchObject({ feedUrl: WATCHED });
  });

  it("putEntry emite feeds-updated", () => {
    const { service, emitted } = makeService();
    service.putEntry(WATCHED, { title: "Galeria", watch: true, items: [watchedItem] });
    expect(emitted).toEqual([{ at: 500 }]);
    expect(service.cacheEntry(WATCHED)).toMatchObject({ watch: true });
  });

  it("OPML: assinatura monitorada faz ida e volta mantendo o watch", () => {
    let library = addSubscription(
      emptyFeedsLibrary(),
      {
        url: "https://site.test/lista?a=1&b=2",
        title: 'Lista "A"',
        watch: { mode: "render", every: 15, selector: "ul > li.item[data-x='1']" },
      },
      1,
    );
    library = addSubscription(library, { url: "https://site.test/feed.xml", title: "Feed" }, 2);
    const xml = exportOpml(library, 0);
    expect(xml).toContain("agzos:watch=");
    const feeds = parseOpml(xml);
    expect(feeds.find((feed) => feed.url.includes("lista"))?.watch).toEqual({
      mode: "render",
      every: 15,
      selector: "ul > li.item[data-x='1']",
    });
    expect(feeds.find((feed) => feed.url.endsWith("feed.xml"))?.watch).toBeUndefined();
    const { library: back } = importOpml(emptyFeedsLibrary(), feeds, 3);
    expect(back.subscriptions.find((sub) => sub.url.includes("lista"))?.watch?.mode).toBe("render");
    expect(back.subscriptions.find((sub) => sub.url.endsWith("feed.xml"))?.watch).toBeUndefined();
  });

  it("OPML: watch inválido vira feed comum e o limite de monitores é respeitado", () => {
    const bad = `<opml><body><outline type="rss" text="X" xmlUrl="https://a.test/f" agzos:watch="nao-json"/></body></opml>`;
    expect(parseOpml(bad)).toEqual([{ url: "https://a.test/f", title: "X", folder: null }]);
    const watch = "{&quot;mode&quot;:&quot;auto&quot;,&quot;every&quot;:60}";
    const outlines = Array.from(
      { length: WATCH_LIMIT + 3 },
      (_, i) =>
        `<outline type="link" text="P${i}" xmlUrl="https://p.test/${i}" agzos:watch="${watch}"/>`,
    ).join("");
    const feeds = parseOpml(`<opml><body>${outlines}</body></opml>`);
    const { library } = importOpml(emptyFeedsLibrary(), feeds, 1);
    expect(library.subscriptions.filter((sub) => sub.watch)).toHaveLength(WATCH_LIMIT);
  });

  it("OPML exportado declara o namespace agzos no root antes de qualquer uso", () => {
    const library = addSubscription(
      emptyFeedsLibrary(),
      {
        url: "https://site.test/lista",
        title: "Lista",
        watch: { mode: "render", every: 15, selector: "ul > li" },
      },
      1,
    );
    const xml = exportOpml(library, 0);
    const root = xml.match(/<opml\b[^>]*>/)?.[0] ?? "";
    expect(root).toContain('xmlns:agzos="https://agzosagency.com.br/ns/opml"');
    const declaredAt = xml.indexOf("xmlns:agzos=");
    expect(declaredAt).toBeGreaterThan(xml.indexOf("<opml"));
    expect(declaredAt).toBeLessThan(xml.indexOf("<opml") + root.length);
    const first = xml.indexOf("agzos:");
    expect(first).toBeGreaterThan(-1);
    expect(first).toBeGreaterThan(declaredAt);
    expect(parseOpml(xml)[0]?.watch?.mode).toBe("render");
    // Sem monitor também sai com a declaração (inofensiva).
    expect(exportOpml(emptyFeedsLibrary(), 0)).toContain('xmlns:agzos="');
  });

  it("OPML de outros leitores continua importando como antes", () => {
    const other = `<opml version="1.0"><body><outline text="Tech"><outline type="rss" text="Um" xmlUrl="https://um.test/rss" htmlUrl="https://um.test/"/></outline></body></opml>`;
    expect(parseOpml(other)).toEqual([
      { url: "https://um.test/rss", title: "Um", siteUrl: "https://um.test/", folder: "Tech" },
    ]);
  });
});
