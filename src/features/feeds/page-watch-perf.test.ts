import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const rules = require("../../../electron/page-watch-rules.cjs") as {
  extractItems(
    html: string,
    pageUrl: string,
    selector?: string,
  ): { items: unknown[]; source: string };
};

const PAGE = "https://example.test/";

function timed(run: () => unknown): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

describe("monitor de páginas: páginas patológicas", () => {
  it("60 mil <script> seguidos termina em menos de 2 s", () => {
    const html = "<script>1</script>".repeat(60000);
    expect(timed(() => rules.extractItems(html, PAGE))).toBeLessThan(2000);
  });

  it("60 mil <title>/<style> seguidos termina em menos de 2 s", () => {
    const html = "<title>a</title><style>b</style>".repeat(30000);
    expect(timed(() => rules.extractItems(html, PAGE))).toBeLessThan(2000);
  });

  it("60 mil <div> abertos e 60 mil </p> sem par termina em menos de 2 s", () => {
    const html = "<div>".repeat(60000) + "</p>".repeat(60000);
    expect(timed(() => rules.extractItems(html, PAGE))).toBeLessThan(2000);
  });

  it("aninhamento muito fundo com texto e links não estoura a pilha", () => {
    const html = "<div><a href='/x'>t</a>".repeat(50000);
    let out: { source: string } | undefined;
    const ms = timed(() => {
      out = rules.extractItems(html, PAGE);
    });
    expect(ms).toBeLessThan(2000);
    expect(out).toBeDefined();
  });

  it("seletor com vários passos em DOM fundo termina em menos de 2 s", () => {
    const html = "<div class='a'>".repeat(5000) + "<span class='b'>x</span>".repeat(2000);
    const ms = timed(() => {
      rules.extractItems(html, PAGE, "div.a div.a div.a div.a div.a div.a > span.b");
      rules.extractItems(html, PAGE, "div div div div div div div div div div span.zz");
    });
    expect(ms).toBeLessThan(2000);
  });

  it("seletor que casa 50 mil elementos devolve no máximo 100 itens rápido", () => {
    const html = "<ul>" + "<li><a href='/i/1'>a</a></li>".repeat(50000) + "</ul>";
    let count = 0;
    const ms = timed(() => {
      count = rules.extractItems(html, PAGE, "ul > li").items.length;
    });
    expect(ms).toBeLessThan(2000);
    expect(count).toBeLessThanOrEqual(100);
  });

  it("50 mil blocos irmãos iguais (dom) termina em menos de 2 s", () => {
    const html =
      "<div>" +
      Array.from(
        { length: 50000 },
        (_, i) => `<div class="c"><a href="/p/${i}">p${i}</a></div>`,
      ).join("") +
      "</div>";
    let count = 0;
    const ms = timed(() => {
      count = rules.extractItems(html, PAGE).items.length;
    });
    expect(ms).toBeLessThan(2000);
    expect(count).toBeLessThanOrEqual(100);
  });
});

describe("monitor de páginas: seletor em blocos sem link", () => {
  const chains = (n: number) => "<div>".repeat(500) + "x" + "</div>".repeat(500);

  it("390 cadeias de 500 <div> com seletor `div` termina em menos de 2 s", () => {
    const html = chains(1).repeat(390);
    const ms = timed(() => rules.extractItems(html, PAGE, "div"));
    expect(ms).toBeLessThan(2000);
  });

  it("o mesmo DOM com seletor de 12 passos termina em menos de 2 s", () => {
    const html = chains(1).repeat(390);
    const ms = timed(() =>
      rules.extractItems(html, PAGE, "div div div div div div div div div div div div"),
    );
    expect(ms).toBeLessThan(2000);
  });
});
