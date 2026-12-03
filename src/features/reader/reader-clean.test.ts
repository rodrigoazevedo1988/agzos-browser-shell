import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { shouldAutoOpen } from "./bridge";

// 5.5 (bloco R, flag reader_clean): regras puras da leitura limpa e da página limpa. Os
// HTML de e2e/fixtures/reader-clean imitam a estrutura de portais de notícia (nada é
// baixado da internet); o e2e desktop roda as mesmas páginas no Electron.
const require = createRequire(import.meta.url);
const root = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
const fixture = (name: string) => read(`e2e/fixtures/reader-clean/${name}`);

type Noise = {
  tag?: string;
  id?: string;
  cls?: string;
  role?: string;
  label?: string;
  text?: string;
  chars?: number;
};
type JsonArticle = {
  headline: string;
  body: string;
  author: string;
  date: string;
  free: boolean | null;
} | null;
const rules = require(path.join(root, "electron/reader-clean.cjs")) as {
  READER_CLEAN_WORLD: number;
  CLEAN_PAGE_CSS: string;
  noiseKind: (info: Noise) => string | null;
  isTeaserText: (text: string) => boolean;
  isPaywallText: (text: string) => boolean;
  articleFromJsonLd: (values: unknown[]) => JsonArticle;
  bodyParagraphs: (body: string) => string[];
  wordCount: (text: string) => number;
  preferJsonBody: (dom: number, json: number) => boolean;
  isRestricted: (input: { free?: boolean | null; marker?: boolean; words?: number }) => boolean;
  formatArticleDate: (value: string) => string;
  parseCleanSites: (raw: unknown) => Record<string, { reader?: true; page?: true }>;
  siteChoice: (map: object, domain: string | null) => { reader: boolean; page: boolean };
  withSiteChoice: (
    map: object,
    domain: string,
    patch: { reader?: boolean; page?: boolean },
  ) => Record<string, { reader?: true; page?: true }>;
  cleanDomainOf: (url: string) => string | null;
  cleanPageSource: () => string;
  cleanPageResetSource: () => string;
  pageHelpersSource: () => string;
};
const reader = require(path.join(root, "electron/reader.cjs")) as {
  READER_WORLD: number;
  cleanArticle: (value: unknown) => {
    date: string;
    restricted: boolean;
    byline: string;
  } | null;
  readerSource: (options?: { clean?: boolean }) => string;
  readerProbeSource: (options?: { clean?: boolean }) => string;
};

/** Os <script type="application/ld+json"> de um HTML, já parseados. */
function jsonLdOf(html: string): unknown[] {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
    (match) => JSON.parse(match[1]!) as unknown,
  );
}

describe("5.5 leitura limpa: o que é ruído na página", () => {
  it("anúncios, recomendação, compartilhar, cookie, newsletter, comentários e player", () => {
    const cases: [Noise, string][] = [
      [{ cls: "content-ads" }, "ad"],
      [{ id: "div-gpt-ad-1234-0" }, "ad"],
      [{ cls: "adsbygoogle" }, "ad"],
      [{ cls: "banner-publicidade" }, "ad"],
      [{ cls: "OUTBRAIN" }, "ad"],
      [{ id: "taboola-below-article" }, "ad"],
      [{ cls: "adSlot top" }, "ad"],
      [{ cls: "bstn-related" }, "related"],
      [{ cls: "mais-lidas" }, "related"],
      [{ cls: "leia-tambem" }, "related"],
      [{ tag: "ASIDE" }, "related"],
      [{ cls: "share-bar" }, "share"],
      [{ cls: "compartilhar" }, "share"],
      [{ id: "cookie-banner" }, "cookie"],
      [{ cls: "lgpd-notice" }, "cookie"],
      [{ cls: "newsletter-modal" }, "newsletter"],
      [{ cls: "comments" }, "comments"],
      [{ cls: "video-player--sticky" }, "player"],
      [{ cls: "jwplayer" }, "player"],
      [{ cls: "paywall" }, "paywall"],
      [{ cls: "tp-modal" }, "paywall"],
      [{ tag: "DIV", text: "LEIA TAMBÉM: Chamada de outra notícia", chars: 37 }, "related"],
      [{ tag: "DIV", text: "Publicidade", chars: 11 }, "related"],
    ];
    for (const [info, kind] of cases) expect([info, rules.noiseKind(info)]).toEqual([info, kind]);
  });

  it("conteúdo do artigo não é ruído (nem 'carregar mais', cabeçalho ou sombra)", () => {
    for (const cls of [
      "content-text",
      "content-text__container",
      "materia",
      "news-body",
      "continue-reading",
      "read-more-button",
      "load-more",
      "headline",
      "header-title",
      "shadow badge loaded",
      "content-media",
      "content-intertitle",
    ]) {
      expect([cls, rules.noiseKind({ tag: "DIV", cls })]).toEqual([cls, null]);
    }
    // Texto longo que começa parecido com chamada não é tratado como chamada.
    const long = `Leia também o relatório completo. ${"x ".repeat(200)}`;
    expect(rules.noiseKind({ tag: "P", text: long, chars: long.length })).toBeNull();
  });

  it("chamadas e convites curtos", () => {
    for (const text of [
      "Leia também: outra notícia",
      "VEJA TAMBÉM",
      "Saiba mais sobre o caso",
      "Assista ao vídeo",
      "Receba as notícias no WhatsApp",
      "Continua depois da publicidade",
      "Conteúdo patrocinado",
      "Read more",
    ]) {
      expect([text, rules.isTeaserText(text)]).toEqual([text, true]);
    }
    for (const text of ["", "A prefeitura leia o relatório", "Veja que o prazo terminou"]) {
      expect([text, rules.isTeaserText(text)]).toEqual([text, false]);
    }
  });

  it("aviso de barreira de assinante", () => {
    expect(
      rules.isPaywallText("Conteúdo exclusivo para assinantes. Assine para continuar lendo."),
    ).toBe(true);
    expect(rules.isPaywallText("Já é assinante? Faça login")).toBe(true);
    expect(rules.isPaywallText("A prefeitura informou o novo prazo.")).toBe(false);
    expect(rules.isPaywallText(`exclusivo para assinantes ${"a".repeat(500)}`)).toBe(false);
  });
});

describe("5.5 leitura limpa: JSON-LD, corpo e restrição", () => {
  it("lê NewsArticle dentro de @graph, com autor, data e articleBody", () => {
    const article = rules.articleFromJsonLd(jsonLdOf(fixture("portal-j.html")))!;
    expect(article.headline).toBe("Seleção vence e garante vaga");
    expect(article.author).toBe("Ana Esportes");
    expect(article.date).toBe("2026-11-30T21:00:00-03:00");
    expect(article.free).toBeNull();
    const paragraphs = rules.bodyParagraphs(article.body);
    expect(paragraphs).toHaveLength(12);
    expect(paragraphs[11]).toMatch(/^Trecho JSON 12 do artigo/);
  });

  it("isAccessibleForFree como texto 'False' e artigo sem corpo", () => {
    const article = rules.articleFromJsonLd(jsonLdOf(fixture("portal-p.html")))!;
    expect(article.free).toBe(false);
    expect(article.body).toBe("");
    expect(rules.articleFromJsonLd(jsonLdOf(fixture("portal-g.html")))!.free).toBe(true);
    expect(rules.articleFromJsonLd([{ "@type": "WebPage" }, null, "x", 3])).toBeNull();
    // Laço no objeto não trava.
    const loop: Record<string, unknown> = { "@type": "NewsArticle", articleBody: "Oi" };
    loop["mainEntity"] = loop;
    expect(rules.articleFromJsonLd([loop])!.body).toBe("Oi");
  });

  it("corpo em bloco único muito longo vira parágrafos por frases", () => {
    const blob = "Frase curta do artigo, com detalhes do caso. ".repeat(80);
    const parts = rules.bodyParagraphs(blob);
    expect(parts.length).toBeGreaterThan(3);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(blob.trim().replace(/\s+/g, " "));
    expect(rules.bodyParagraphs("Um\n\nDois\r\nTrês")).toEqual(["Um", "Dois", "Três"]);
  });

  it("o JSON-LD só substitui o DOM quando traz bem mais texto", () => {
    expect(rules.preferJsonBody(120, 480)).toBe(true);
    expect(rules.preferJsonBody(470, 480)).toBe(false);
    expect(rules.preferJsonBody(0, 30)).toBe(false);
    expect(rules.wordCount(" um  dois\ntrês ")).toBe(3);
  });

  it("restrito só quando a página declara a barreira e o texto é curto", () => {
    expect(rules.isRestricted({ free: false, words: 120 })).toBe(true);
    expect(rules.isRestricted({ marker: true, words: 120 })).toBe(true);
    // A editora entregou o texto inteiro (barreira só visual): não é restrito.
    expect(rules.isRestricted({ free: false, marker: true, words: 900 })).toBe(false);
    expect(rules.isRestricted({ free: null, words: 50 })).toBe(false);
    expect(rules.isRestricted({ free: true, words: 50 })).toBe(false);
  });

  it("cleanArticle passa a data legível e o aviso de restrito", () => {
    const blocks = [{ kind: "paragraph", children: [{ kind: "text", text: "Oi" }] }];
    const article = reader.cleanArticle({
      title: "T",
      byline: "Ana",
      date: "2026-12-02T09:30:00-03:00",
      restricted: true,
      blocks,
    })!;
    expect(article.date).toBe("2 de dezembro de 2026");
    expect(article.restricted).toBe(true);
    const plain = reader.cleanArticle({ title: "T", restricted: "sim", blocks })!;
    expect(plain.restricted).toBe(false);
    expect(plain.date).toBe("");
    expect(rules.formatArticleDate("2026-13-40")).toBe("");
    expect(rules.formatArticleDate("ontem às 10h")).toBe("ontem às 10h");
  });
});

describe("5.5 leitura limpa: escolha por site", () => {
  it("guarda só domínios registráveis válidos com alguma opção ligada", () => {
    expect(
      rules.parseCleanSites({
        "www.g1.globo.com": { reader: true },
        "folha.uol.com.br": { page: true, reader: "sim" },
        "estadao.com.br": { reader: false, page: false },
        "": { page: true },
        x: "page",
      }),
    ).toEqual({ "globo.com": { reader: true }, "uol.com.br": { page: true } });
    expect(rules.parseCleanSites(null)).toEqual({});
    expect(rules.parseCleanSites([1])).toEqual({});
  });

  it("liga e desliga por domínio sem mexer nos outros", () => {
    let map = rules.withSiteChoice({}, "noticias.uol.com.br", { page: true });
    map = rules.withSiteChoice(map, "uol.com.br", { reader: true });
    map = rules.withSiteChoice(map, "estadao.com.br", { reader: true });
    expect(map).toEqual({
      "uol.com.br": { reader: true, page: true },
      "estadao.com.br": { reader: true },
    });
    map = rules.withSiteChoice(map, "estadao.com.br", { reader: false });
    expect(map).toEqual({ "uol.com.br": { reader: true, page: true } });
    expect(rules.siteChoice(map, "uol.com.br")).toEqual({ reader: true, page: true });
    expect(rules.siteChoice(map, null)).toEqual({ reader: false, page: false });
    expect(rules.cleanDomainOf("https://www1.folha.uol.com.br/x")).toBe("uol.com.br");
    expect(rules.cleanDomainOf("agzos://feeds")).toBeNull();
  });

  it("leitura automática só abre uma vez por URL, com o site marcado", () => {
    const event = { readable: true, auto: true, url: "https://a.com/1" };
    expect(shouldAutoOpen(event, { reading: false, handledUrl: undefined })).toBe(true);
    expect(shouldAutoOpen(event, { reading: false, handledUrl: "https://a.com/1" })).toBe(false);
    expect(shouldAutoOpen(event, { reading: true, handledUrl: undefined })).toBe(false);
    expect(shouldAutoOpen({ ...event, auto: false }, { reading: false, handledUrl: "" })).toBe(
      false,
    );
    expect(shouldAutoOpen({ ...event, readable: false }, { reading: false, handledUrl: "" })).toBe(
      false,
    );
  });
});

describe("5.5 leitura limpa: scripts e limites combinados", () => {
  it("os scripts compilam e a página limpa usa o mundo isolado 4140", () => {
    expect(rules.READER_CLEAN_WORLD).toBe(4140);
    expect(reader.READER_WORLD).toBe(4133);
    for (const code of [
      rules.cleanPageSource(),
      rules.cleanPageResetSource(),
      reader.readerSource(),
      reader.readerSource({ clean: true }),
      reader.readerProbeSource({ clean: true }),
    ]) {
      expect(() => new Function(code)).not.toThrow();
    }
    // Sem a flag, o extrator não recebe as regras novas (comportamento da 4.5).
    expect(reader.readerSource()).toContain("(null, {})");
    expect(reader.readerSource({ clean: true })).toContain("noiseKind");
  });

  it("a página limpa nunca mexe na barreira de assinante nem usa innerHTML", () => {
    expect(rules.CLEAN_PAGE_CSS).not.toMatch(/paywall|assinante|subscriber/i);
    const source = rules.cleanPageSource();
    expect(source).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
    expect(source).toContain('kind === "paywall"');
  });

  it("nada de burlar paywall: sem UA/Referer falso, limpar cookies ou bloquear script da editora", () => {
    const files = [
      "electron/reader-clean.cjs",
      "electron/reader.cjs",
      "src/features/reader/use-reader-clean.ts",
      "src/features/reader/bridge.ts",
    ];
    for (const file of files) {
      // Só o código (os comentários explicam o limite e citam esses nomes).
      const code = read(file).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
      expect([file, /googlebot|facebookexternalhit|twitterbot/i.test(code)]).toEqual([file, false]);
      expect([file, /userAgent|setUserAgent|user-agent|referer/i.test(code)]).toEqual([
        file,
        false,
      ]);
      expect([file, /clearStorageData|cookies\.remove|localStorage\.clear/.test(code)]).toEqual([
        file,
        false,
      ]);
      expect([file, /webRequest|onBeforeRequest/.test(code)]).toEqual([file, false]);
    }
  });

  it("main liga as peças: flag, meta, IPC, mundo 4140 e ELECTRON_FILES", () => {
    const main = read("electron/main.cjs");
    expect(main).toContain('require("./reader-clean.cjs")');
    expect(main).toContain('database?.getMeta("readerClean")');
    expect(main).toContain('ipcMain.handle("reader-clean:get"');
    expect(main).toContain('ipcMain.handle("reader-clean:set"');
    expect(main).toContain("readerClean.READER_CLEAN_WORLD");
    expect(main).toContain("readerSource({ clean: Boolean(featureFlags().reader_clean) })");
    expect(read("scripts/build-all.sh")).toMatch(/ELECTRON_FILES=\(.* reader-clean\.cjs /);
    const flags = require(path.join(root, "electron/feature-flags.cjs")) as {
      FLAG_DEFAULTS: Record<string, boolean>;
    };
    expect(flags.FLAG_DEFAULTS["reader_clean"]).toBe(true);
  });
});
