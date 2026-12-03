import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { CookieItem } from "./bridge";
import {
  cookieOfDraft,
  draftOf,
  emptyDraft,
  filterCookies,
  fromLocalInput,
  importText,
  toLocalInput,
} from "./model";

const require = createRequire(import.meta.url);
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../electron");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rules = require(path.join(dir, "cookie-rules.cjs")) as any;

const NOW = 1_800_000_000;
const page = rules.pageOf("https://app.exemplo.com.br/painel?x=1");

const base = {
  name: "sid",
  value: "abc",
  domain: "app.exemplo.com.br",
  hostOnly: true,
  path: "/",
  secure: true,
  httpOnly: true,
  session: true,
  sameSite: "lax",
};

describe("5.5 editor de cookies: página e domínio", () => {
  it("só páginas http(s) têm cookies editáveis", () => {
    expect(page).toEqual({
      url: "https://app.exemplo.com.br/painel?x=1",
      host: "app.exemplo.com.br",
      secure: true,
    });
    expect(rules.pageOf("http://127.0.0.1:8080/")).toMatchObject({
      host: "127.0.0.1",
      secure: false,
    });
    for (const url of ["agzos://downloads", "file:///etc/passwd", "about:blank", "", null, "x"]) {
      expect(rules.pageOf(url)).toBeNull();
    }
  });

  it("lista os cookies do host e dos domínios pais, nunca de irmãos ou de outro site", () => {
    const all = [
      { name: "b", value: "1", domain: ".exemplo.com.br", hostOnly: false, path: "/" },
      { name: "a", value: "2", domain: "app.exemplo.com.br", hostOnly: true, path: "/x" },
      { name: "c", value: "3", domain: "outro.exemplo.com.br", hostOnly: true, path: "/" },
      { name: "d", value: "4", domain: ".com.br", hostOnly: false, path: "/" },
      { name: "e", value: "5", domain: "exemplo.com.br", hostOnly: true, path: "/" },
      { name: "f", value: "6", domain: ".outrosite.com", hostOnly: false, path: "/" },
      { name: "g", value: "7", domain: ".pexemplo.com.br", hostOnly: false, path: "/" },
    ];
    const list = rules.cookiesForHost(all, "app.exemplo.com.br");
    expect(list.map((item: CookieItem) => item.name)).toEqual(["a", "b", "d"]);
    expect(list[0]).toEqual({
      name: "a",
      value: "2",
      domain: "app.exemplo.com.br",
      hostOnly: true,
      path: "/x",
      secure: false,
      httpOnly: false,
      session: true,
      sameSite: "unspecified",
    });
  });
});

describe("5.5 editor de cookies: validação", () => {
  it("cookie host-only válido vira detalhes do cookies.set sem domain", () => {
    const checked = rules.validateCookie(base, page, NOW);
    expect(checked.ok).toBe(true);
    expect(checked.details).toEqual({
      url: "https://app.exemplo.com.br/",
      name: "sid",
      value: "abc",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "lax",
    });
  });

  it("cookie do domínio pai leva domain com ponto e a expiração", () => {
    const checked = rules.validateCookie(
      {
        ...base,
        domain: ".exemplo.com.br",
        hostOnly: false,
        session: false,
        expirationDate: NOW + 3600.7,
      },
      page,
      NOW,
    );
    expect(checked.ok).toBe(true);
    expect(checked.details).toMatchObject({
      url: "https://exemplo.com.br/",
      domain: ".exemplo.com.br",
      expirationDate: NOW + 3600,
    });
  });

  it("recusa domínio de outro site, irmão ou sufixo sem ponto", () => {
    for (const domain of [
      "outrosite.com",
      "outro.exemplo.com.br",
      "br",
      "sub.app.exemplo.com.br",
    ]) {
      const checked = rules.validateCookie({ ...base, domain, hostOnly: false }, page, NOW);
      expect(checked.ok, domain).toBe(false);
      expect(checked.error).toBe("domain");
    }
    // Host-only com domínio pai não existe.
    expect(rules.validateCookie({ ...base, domain: "exemplo.com.br" }, page, NOW).error).toBe(
      "domain",
    );
  });

  it("recusa nome, valor e caminho inválidos e o que passa do tamanho", () => {
    const bad = [
      { name: "" },
      { name: "a;b" },
      { name: "a=b" },
      { name: " a" },
      { name: "x".repeat(257) },
      { value: "a;b" },
      { value: "a\nb" },
      { value: "x".repeat(4096) },
      { path: "sem-barra" },
      { path: "/a;b" },
      { sameSite: "qualquer" },
      { sameSite: "no_restriction", secure: false },
      { name: "__Secure-x", secure: false },
      { name: "__Host-x", path: "/sub" },
      { session: false, expirationDate: NOW - 1 },
      { session: false, expirationDate: "amanhã" },
    ];
    for (const patch of bad) {
      expect(rules.validateCookie({ ...base, ...patch }, page, NOW).ok, JSON.stringify(patch)).toBe(
        false,
      );
    }
    expect(rules.validateCookie(base, null, NOW).error).toBe("page");
  });

  it("Secure só em https (ou localhost); IP e localhost são sempre host-only", () => {
    const http = rules.pageOf("http://site.com/");
    expect(rules.validateCookie({ ...base, domain: "site.com" }, http, NOW).error).toBe("secure");
    const local = rules.pageOf("http://127.0.0.1:3000/");
    const checked = rules.validateCookie(
      { ...base, domain: "127.0.0.1", hostOnly: false, secure: true },
      local,
      NOW,
    );
    expect(checked.ok).toBe(true);
    expect(checked.details.domain).toBeUndefined();
    expect(checked.details.url).toBe("https://127.0.0.1/");
  });

  it("sameSite aceita os nomes do Chrome, do Firefox e null", () => {
    for (const [input, out] of [
      [null, "unspecified"],
      ["None", "no_restriction"],
      ["no_restriction", "no_restriction"],
      ["Lax", "lax"],
      ["strict", "strict"],
    ]) {
      const checked = rules.validateCookie({ ...base, sameSite: input }, page, NOW);
      expect(checked.details.sameSite).toBe(out);
    }
  });
});

describe("5.5 editor de cookies: exportar e importar", () => {
  const items = [
    {
      name: "sid",
      value: "abc",
      domain: "app.exemplo.com.br",
      hostOnly: true,
      path: "/",
      secure: true,
      httpOnly: true,
      session: true,
      sameSite: "lax",
    },
    {
      name: "pref",
      value: "tema=escuro",
      domain: ".exemplo.com.br",
      hostOnly: false,
      path: "/conta",
      secure: false,
      httpOnly: false,
      session: false,
      expirationDate: NOW + 86400,
      sameSite: "unspecified",
    },
  ];

  it("JSON no formato do Cookie-Editor e de volta", () => {
    const text = rules.toCookieEditorJson(items);
    const data = JSON.parse(text);
    expect(data[0]).toEqual({
      domain: "app.exemplo.com.br",
      hostOnly: true,
      httpOnly: true,
      name: "sid",
      path: "/",
      sameSite: "lax",
      secure: true,
      session: true,
      storeId: null,
      value: "abc",
    });
    expect(data[1].expirationDate).toBe(NOW + 86400);
    const parsed = rules.parseImport(text);
    expect(parsed).toMatchObject({ ok: true, format: "json" });
    const plan = rules.planImport(parsed.entries, page, NOW);
    expect(plan.skipped).toEqual([]);
    expect(plan.valid.map((item: { cookie: unknown }) => item.cookie)).toEqual(items);
  });

  it("Netscape (cookies.txt) com #HttpOnly_ e de volta", () => {
    const text = rules.toNetscape(items);
    const lines = text.trim().split("\n");
    expect(lines[0]).toBe(rules.NETSCAPE_HEADER);
    expect(lines).toContain("#HttpOnly_app.exemplo.com.br\tFALSE\t/\tTRUE\t0\tsid\tabc");
    expect(lines).toContain(
      `.exemplo.com.br\tTRUE\t/conta\tFALSE\t${NOW + 86400}\tpref\ttema=escuro`,
    );
    const parsed = rules.parseImport(text);
    expect(parsed).toMatchObject({ ok: true, format: "netscape" });
    const plan = rules.planImport(parsed.entries, page, NOW);
    expect(plan.valid).toHaveLength(2);
    // Sem SameSite no cookies.txt: volta "sem definir".
    expect(plan.valid[0].cookie).toEqual({ ...items[0], sameSite: "unspecified" });
    expect(plan.valid[1].cookie).toEqual(items[1]);
  });

  it("import deixa de fora outros domínios, linhas quebradas e cookies vencidos", () => {
    const text = [
      "# comentário",
      "",
      "app.exemplo.com.br\tFALSE\t/\tFALSE\t0\tok\t1",
      ".outrosite.com\tTRUE\t/\tFALSE\t0\tfora\t2",
      "linha quebrada",
      `app.exemplo.com.br\tFALSE\t/\tFALSE\t${NOW - 10}\tvencido\t3`,
      "app.exemplo.com.br\tFALSE\t/\tFALSE\t0\tvazio",
    ].join("\r\n");
    const parsed = rules.parseImport(text);
    const plan = rules.planImport(parsed.entries, page, NOW);
    expect(plan.valid.map((item: { details: { name: string } }) => item.details.name)).toEqual([
      "ok",
      "vazio",
    ]);
    expect(plan.skipped).toEqual([
      { name: "fora", reason: "domain" },
      { name: "", reason: "format" },
      { name: "vencido", reason: "expiration" },
    ]);
  });

  it("JSON de outras extensões (objeto com cookies, expires e sem hostOnly)", () => {
    const parsed = rules.parseImport(
      JSON.stringify({
        cookies: [
          { name: "a", value: "1", domain: ".exemplo.com.br", path: "/", expires: NOW + 60 },
        ],
      }),
    );
    const plan = rules.planImport(parsed.entries, page, NOW);
    expect(plan.valid[0].cookie).toMatchObject({ hostOnly: false, expirationDate: NOW + 60 });
  });

  it("recusa texto vazio, JSON quebrado, grande demais e cookies demais", () => {
    expect(rules.parseImport("  ").error).toBe("empty");
    expect(rules.parseImport("[{").error).toBe("format");
    expect(rules.parseImport("só texto").error).toBe("format");
    expect(rules.parseImport(`[${" ".repeat(rules.MAX_IMPORT_BYTES)}]`).error).toBe("size");
    const many = Array.from({ length: rules.MAX_IMPORT_COOKIES + 1 }, (_, i) => ({
      name: `c${i}`,
    }));
    expect(rules.parseImport(JSON.stringify(many)).error).toBe("size");
  });

  it("apagar um cookie: acha os que o Chromium levaria junto (mesmo nome, mesma URL)", () => {
    const list = [
      { ...items[0], name: "x", path: "/a" },
      { ...items[1], name: "x", path: "/" },
      { ...items[1], name: "x", path: "/b" },
      { ...items[1], name: "y", path: "/" },
    ];
    const collateral = rules.collateralOf(list, list[0], page);
    expect(collateral).toEqual([list[1]]);
  });

  it("nome do arquivo exportado", () => {
    expect(rules.exportFileName("app.exemplo.com.br", "json")).toBe(
      "cookies-app.exemplo.com.br.json",
    );
    expect(rules.exportFileName("[::1]", "netscape")).toBe("cookies-_1_.txt");
  });
});

describe("5.5 editor de cookies: painel", () => {
  const item: CookieItem = {
    name: "sid",
    value: "Valor",
    domain: ".exemplo.com",
    hostOnly: false,
    path: "/",
    secure: true,
    httpOnly: false,
    session: false,
    expirationDate: 1_900_000_000,
    sameSite: "strict",
  };

  it("busca por nome, valor ou domínio", () => {
    const other = { ...item, name: "outro", value: "x", domain: "a.com" };
    expect(filterCookies([item, other], "valor")).toEqual([item]);
    expect(filterCookies([item, other], "A.COM")).toEqual([other]);
    expect(filterCookies([item, other], " ")).toHaveLength(2);
  });

  it("rascunho ida e volta mantém os campos (expiração em minutos)", () => {
    const draft = draftOf(item);
    expect(draft.domain).toBe("exemplo.com");
    expect(cookieOfDraft(draft)).toEqual({
      ...item,
      expirationDate: 1_900_000_000 - (1_900_000_000 % 60),
    });
    expect(cookieOfDraft({ ...draft, session: false, expires: "" })).toEqual({
      error: "Escolha a data de expiração.",
    });
    const fresh = emptyDraft("site.com", true, 0);
    expect(fresh).toMatchObject({
      domain: "site.com",
      hostOnly: true,
      session: true,
      secure: true,
    });
    expect(cookieOfDraft({ ...fresh, name: "n" })).not.toHaveProperty("expirationDate");
  });

  it("datetime-local na hora local", () => {
    const seconds = fromLocalInput("2030-05-06T07:08");
    expect(seconds).not.toBeNull();
    expect(toLocalInput(seconds!)).toBe("2030-05-06T07:08");
    expect(fromLocalInput("ontem")).toBeNull();
  });

  it("aviso da importação", () => {
    expect(importText(1, 0)).toBe("1 cookie importado.");
    expect(importText(3, 2)).toBe(
      "3 cookies importados; 2 ficaram de fora (outro domínio ou inválido).",
    );
  });
});
