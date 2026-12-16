import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type RawItem = {
  key: string;
  url?: string;
  title?: string;
  image?: string;
  text?: string;
  published?: number;
  rank?: number;
};
type PathNode = {
  tag: string;
  id?: string;
  classes: string[];
  index: number;
  sameSigSiblings: number;
};

const require = createRequire(import.meta.url);
const rules = require("../../../electron/page-watch-rules.cjs") as {
  extractItems(
    html: string,
    pageUrl: string,
    selector?: string,
  ): {
    items: RawItem[];
    source: "selector" | "jsonld" | "json" | "dom" | "none";
    poor: boolean;
  };
  isBlocked(html: string, status?: number): boolean;
  itemKey(
    raw: { url?: string; id?: string | number; title?: string; image?: string },
    pageUrl: string,
  ): string;
  selectorFromPath(path: PathNode[]): string;
  dueAt(entry: { checkedAt?: number; failures?: number }, everyMin: number): number;
  needsRender(mode: "auto" | "render", lightCount: number, blocked: boolean): boolean;
  rulesSource(): string;
};

const fixture = (name: string) =>
  readFileSync(join(__dirname, "__fixtures__", "page-watch", name), "utf8");

describe("monitor de páginas: regras de extração", () => {
  it("wikifeet-like: fonte json, 12 itens, chave = pid, url = pagina#pid", () => {
    const page = "https://example.test/Fulana_Exemplo";
    const out = rules.extractItems(fixture("wikifeet-like.html"), page);
    expect(out.source).toBe("json");
    expect(out.items).toHaveLength(12);
    expect(out.items[0]?.key).toBe("p100");
    expect(out.items[0]?.url).toBe(`${page}#p100`);
  });

  it("wordpress: fonte dom, 10 itens com título, link e imagem absolutos", () => {
    const out = rules.extractItems(fixture("wordpress.html"), "https://blog.example.test/");
    expect(out.source).toBe("dom");
    expect(out.items).toHaveLength(10);
    expect(out.items[0]?.title).toBe("Post numero 1");
    expect(out.items[0]?.url).toBe("https://blog.example.test/blog/post-1?utm_source=feed");
    expect(out.items[0]?.image).toBe("https://blog.example.test/img/1.jpg");
    expect(out.items[0]?.key).toBe("https://blog.example.test/blog/post-1");
  });

  it("next: fonte json, 8 itens com title e thumbnail", () => {
    const out = rules.extractItems(fixture("next.html"), "https://video.example.test/");
    expect(out.source).toBe("json");
    expect(out.items).toHaveLength(8);
    // 5.5.7: ids numéricos crescentes no JSON, então o mais novo (maior id) vem primeiro.
    expect(out.items[0]?.title).toBe("Video 8");
    expect(out.items[5]?.title).toBe("Video 3");
    expect(out.items[5]?.image).toBe("https://video.example.test/t/3.jpg");
    expect(out.items[5]?.url).toBe("https://video.example.test/watch/3");
  });

  it("shop: fonte jsonld, 6 itens", () => {
    const out = rules.extractItems(fixture("shop-jsonld.html"), "https://example.test/loja");
    expect(out.source).toBe("jsonld");
    expect(out.items).toHaveLength(6);
    expect(out.items[0]?.title).toBe("Produto 1");
  });

  it('selector.html com seletor "div.grid > a.card" usa só o seletor', () => {
    const out = rules.extractItems(
      fixture("selector.html"),
      "https://example.test/",
      "div.grid > a.card",
    );
    expect(out.source).toBe("selector");
    expect(out.items).toHaveLength(6);
    expect(out.items.some((item) => item.url?.endsWith("/fora"))).toBe(false);
  });

  it("seletor que não acha nada devolve source selector e 0 itens", () => {
    const out = rules.extractItems(
      fixture("selector.html"),
      "https://example.test/",
      "ul.nada > li",
    );
    expect(out).toEqual({ items: [], source: "selector", poor: false });
  });

  it("cloudflare: isBlocked true; status 403 com cf-chl também", () => {
    expect(rules.isBlocked(fixture("cloudflare.html"))).toBe(true);
    expect(rules.isBlocked("<html><body><div class='cf-chl-x'></div></body></html>", 403)).toBe(
      true,
    );
    expect(rules.isBlocked(fixture("no-list.html"), 200)).toBe(false);
  });

  it("no-list: source none", () => {
    expect(rules.extractItems(fixture("no-list.html"), "https://example.test/")).toEqual({
      items: [],
      source: "none",
      poor: false,
    });
  });

  it("JSON embutido truncado devolve [] sem lançar", () => {
    const html =
      '<html><body><script>var tdata = {"gallery":[{"pid":1},{"pid":2},{"pid":3}</script></body></html>';
    expect(rules.extractItems(html, "https://example.test/x")).toEqual({
      items: [],
      source: "none",
      poor: false,
    });
    expect(rules.extractItems("<div", "not a url")).toEqual({
      items: [],
      source: "none",
      poor: false,
    });
  });

  it("itemKey tira utm_source e fbclid", () => {
    const key = rules.itemKey(
      { url: "/a?id=1&utm_source=x&fbclid=abc&gclid=z#" },
      "https://example.test/lista",
    );
    expect(key).toBe("https://example.test/a?id=1");
    expect(rules.itemKey({ id: 42 }, "https://example.test/")).toBe("42");
    expect(rules.itemKey({ title: "a", image: "b" }, "https://example.test/")).toMatch(
      /^[0-9a-f]{40}$/,
    );
  });

  it("selectorFromPath ignora classe com hash e usa ancestral com irmãos", () => {
    const path: PathNode[] = [
      { tag: "span", classes: ["lbl"], index: 1, sameSigSiblings: 1 },
      { tag: "a", classes: ["card", "css-1x2y3z"], index: 3, sameSigSiblings: 8 },
      { tag: "div", classes: ["grid", "sc-a1b2c3d4"], index: 0, sameSigSiblings: 1 },
      { tag: "body", classes: [], index: 0, sameSigSiblings: 1 },
    ];
    expect(rules.selectorFromPath(path)).toBe("div.grid > a.card");
    const evaluated = (0, eval)(rules.rulesSource()) as { selectorFromPath(p: PathNode[]): string };
    expect(evaluated.selectorFromPath(path)).toBe("div.grid > a.card");
  });

  it("dueAt: 3 falhas com every 60 → +480 min; 9 falhas → teto 24 h", () => {
    const min = 60000;
    expect(rules.dueAt({ checkedAt: 1000, failures: 3 }, 60)).toBe(1000 + 480 * min);
    expect(rules.dueAt({ checkedAt: 1000, failures: 9 }, 60)).toBe(1000 + 1440 * min);
    expect(rules.dueAt({ checkedAt: 1000 }, 15)).toBe(1000 + 15 * min);
  });

  it("needsRender: auto com 2 itens → true, com 3 → false, render → true", () => {
    expect(rules.needsRender("auto", 2, false)).toBe(true);
    expect(rules.needsRender("auto", 3, false)).toBe(false);
    expect(rules.needsRender("auto", 5, true)).toBe(true);
    expect(rules.needsRender("render", 50, false)).toBe(true);
  });

  it("títulos cortados em 300 e só URLs http(s)", () => {
    const long = "x".repeat(500);
    const html = `<html><body><ul>
      <li class="r"><a href="/a">${long}</a></li>
      <li class="r"><a href="javascript:void(0)">Ruim</a><img src="data:image/png;base64,AAAA"></li>
      <li class="r"><a href="mailto:a@b.test">Mail</a></li>
      <li class="r"><a href="/b">B</a></li>
      <li class="r"><a href="//cdn.example.test/c">C</a></li>
    </ul></body></html>`;
    const out = rules.extractItems(html, "https://example.test/");
    expect(out.source).toBe("dom");
    expect(out.items).toHaveLength(3);
    expect(out.items[0]?.title).toHaveLength(300);
    for (const item of out.items) expect(item.url).toMatch(/^https?:\/\//);
  });
});

describe("monitor de páginas: mundo 4142", () => {
  const page = require("../../../electron/page-watch-page.cjs") as {
    PAGE_WATCH_WORLD: number;
    extractSource(selector?: string): string;
    teachSource(token: string): string;
    teachOffSource(): string;
  };

  it("extractSource e teachSource compilam", () => {
    expect(page.PAGE_WATCH_WORLD).toBe(4142);
    expect(() => new Function(`return ${page.extractSource("ul > li")}`)).not.toThrow();
    expect(() => new Function(`return ${page.teachSource("abc")}`)).not.toThrow();
    expect(() => new Function(`return ${page.teachOffSource()}`)).not.toThrow();
  });

  it("teachSource não contém innerHTML", () => {
    expect(page.teachSource("abc")).not.toContain("innerHTML");
    expect(page.extractSource()).not.toContain("innerHTML");
  });

  it("token com aspas é escapado por JSON.stringify", () => {
    const token = 'a"b\\c';
    const src = page.teachSource(token);
    expect(src).toContain(JSON.stringify(token));
    expect(src).toContain("agzos-page-watch:");
    expect(() => new Function(`return ${src}`)).not.toThrow();
  });
});

describe("monitor de páginas: ajustes do modo ensinar", () => {
  const page = require("../../../electron/page-watch-page.cjs") as {
    extractSource(s?: string): string;
    teachSource(t: string): string;
  };
  it("âncora forçada, restaura rolagem e engole mousedown/pointerdown", () => {
    const teach = page.teachSource("t");
    expect(teach).toContain("Math.max(same, 2)");
    expect(teach).toContain('"pointerdown", onSwallow');
    expect(teach).toContain('removeEventListener("mousedown", onSwallow');
    expect(page.extractSource()).toContain("window.scrollTo(x0, y0)");
    expect(() => new Function(`return ${teach}`)).not.toThrow();
  });
});

describe("monitor de páginas: mais novos primeiro, imagens e datas (5.5.7)", () => {
  const gallery = fixture("gallery-ids.html");
  const maxPid = 5000 + 149 * 3;

  it("site com molde: 100 mais novos, imagem, url e título pelo molde", () => {
    const out = rules.extractItems(gallery, "https://wikifeet.com/Fulana_Exemplo");
    expect(out.source).toBe("json");
    expect(out.items).toHaveLength(100);
    expect(out.poor).toBe(false);
    const first = out.items[0];
    expect(first?.key).toBe(String(maxPid));
    expect(first?.image).toBe(`https://thumbs.wikifeet.com/${maxPid}.jpg`);
    expect(first?.url).toBe(`https://pics.wikifeet.com/Fulana-Exemplo-Feet-${maxPid}.jpg`);
    expect(first?.title).toBe(`Fulana Exemplo · #${maxPid}`);
    expect(out.items.map((item) => item.rank)).toEqual(Array.from({ length: 100 }, (_, i) => i));
    // Os três itens `new` são os três maiores pids.
    expect(out.items.slice(0, 3).map((item) => item.key)).toEqual([
      String(maxPid),
      String(maxPid - 3),
      String(maxPid - 6),
    ]);
  });

  it("mesmo HTML em outro host: mais novos primeiro, sem imagem, poor", () => {
    const out = rules.extractItems(gallery, "https://example.test/Fulana_Exemplo");
    expect(out.items).toHaveLength(100);
    expect(out.items[0]?.key).toBe(String(maxPid));
    expect(out.items[0]?.image).toBeUndefined();
    expect(out.poor).toBe(true);
  });

  it("DOM: background-image e data-src viram imagem", () => {
    const html = `<ul>${[1, 2, 3]
      .map(
        (n) =>
          `<li class="card"><a href="/p/${n}">Item ${n}</a><div style="background-image: url('/bg/${n}.jpg')"></div></li>`,
      )
      .join("")}</ul>
      <ul>${[1, 2, 3]
        .map(
          (n) =>
            `<li class="other"><a href="/q/${n}"><img data-src="/lazy/${n}.jpg" alt="Q${n}"></a></li>`,
        )
        .join("")}</ul>`;
    const bg = rules.extractItems(html.split("</ul>")[0] + "</ul>", "https://dom.example.test/");
    expect(bg.items[0]?.image).toBe("https://dom.example.test/bg/1.jpg");
    const lazy = rules.extractItems(html.split("</ul>")[1] + "</ul>", "https://dom.example.test/");
    expect(lazy.items[1]?.image).toBe("https://dom.example.test/lazy/2.jpg");
  });

  it("JSON com timestamp em segundos e ISO ordena por data; número fora da faixa é ignorado", () => {
    const data = [
      { id: "a", title: "A", timestamp: 1700000000 },
      { id: "b", title: "B", published: "2024-05-01T10:00:00Z" },
      { id: "c", title: "C", timestamp: 1800000000 },
      { id: "d", title: "D", timestamp: 5 },
    ];
    const html = `<script type="application/json">${JSON.stringify(data)}</script>`;
    const out = rules.extractItems(html, "https://json.example.test/");
    // "c" (2027) e "d" (5) estão fora da faixa: só 2/4 com data, fica a ordem do documento.
    expect(out.items.map((item) => item.key)).toEqual(["a", "b", "c", "d"]);
    expect(out.items[0]?.published).toBe(1700000000 * 1000);
    expect(out.items[1]?.published).toBe(Date.parse("2024-05-01T10:00:00Z"));
    expect(out.items[3]?.published).toBeUndefined();
    const more = [
      data[0],
      data[1],
      { id: "c", title: "C", timestamp: 1780000000 },
      { id: "e", title: "E", createdAt: 1600000000000 },
    ];
    const sorted = rules.extractItems(
      `<script type="application/json">${JSON.stringify(more)}</script>`,
      "https://json.example.test/",
    );
    expect(sorted.items.map((item) => item.key)).toEqual(["c", "b", "a", "e"]);
  });

  it("lista DOM sem datas mantém a ordem do documento, rank crescente", () => {
    const html = `<ul>${[1, 2, 3, 4]
      .map((n) => `<li class="r"><a href="/n/${n}">Notícia ${n}</a></li>`)
      .join("")}</ul>`;
    const out = rules.extractItems(html, "https://dom.example.test/");
    expect(out.items.map((item) => item.title)).toEqual([
      "Notícia 1",
      "Notícia 2",
      "Notícia 3",
      "Notícia 4",
    ]);
    expect(out.items.map((item) => item.rank)).toEqual([0, 1, 2, 3]);
  });

  it("caso misto: metade dos itens com data não reordena, vale a ordem do documento", () => {
    const data = [
      { id: "a", title: "A", timestamp: 1700000000 },
      { id: "b", title: "B" },
      { id: "c", title: "C", timestamp: 1750000000 },
      { id: "d", title: "D" },
    ];
    const out = rules.extractItems(
      `<script type="application/json">${JSON.stringify(data)}</script>`,
      "https://json.example.test/",
    );
    expect(out.items.map((item) => item.key)).toEqual(["a", "b", "c", "d"]);
    expect(out.items.map((item) => item.rank)).toEqual([0, 1, 2, 3]);
  });

  it("molde não sobrescreve a url que a página já trouxe", () => {
    const pageUrl = "https://wikifeet.com/Fulana_Exemplo";
    const own = "https://wikifeet.com/own/42";
    const html = `<script>var tdata = {"cname":"Fulana Exemplo","gallery":[{"pid":42,"url":"${own}"},{"pid":41},{"pid":40}]};</script>`;
    const out = rules.extractItems(html, pageUrl);
    const first = out.items.find((item) => item.key === "42" || item.url?.startsWith(own));
    expect(first?.url?.startsWith(own)).toBe(true);
  });
});
