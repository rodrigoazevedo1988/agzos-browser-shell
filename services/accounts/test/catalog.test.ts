import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { API_PREFIX, createApp } from "../src/app.ts";
import {
  FLAG_NAMES,
  catalogFor,
  iconEtagOf,
  iconProblem,
  validateItem,
  validateNotice,
} from "../src/catalog.ts";
import { openDatabase } from "../src/db.ts";

const PASSWORD = "senha-forte-123";
const NOW = 1_700_000_000_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

function setup() {
  const db = openDatabase(":memory:");
  const app = createApp({ db, config: {}, now: () => NOW });
  const send = (
    method: string,
    route: string,
    token?: string,
    headers: Record<string, string> = {},
  ) =>
    app.handle(
      new Request(`http://127.0.0.1${API_PREFIX}${route}`, {
        method,
        headers: {
          "X-Agzos-Client": "agzos-browser/test",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...headers,
        },
      }),
      "10.0.0.1",
    );
  const signup = async (email: string) => {
    const response = await app.handle(
      new Request(`http://127.0.0.1${API_PREFIX}/signup`, {
        method: "POST",
        headers: { "X-Agzos-Client": "agzos-browser/test", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Ana", email, password: PASSWORD, device: "teste" }),
      }),
      "10.0.0.1",
    );
    const body = (await response.json()) as { token: string };
    return body.token;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const catalog = async (token?: string, headers: Record<string, string> = {}) => {
    const response = await send("GET", "/catalog", token, headers);
    const text = await response.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { response, body: (text ? JSON.parse(text) : null) as any };
  };
  return { db, send, signup, catalog };
}

const valid = {
  slug: "flix",
  name: "Flix",
  url: "https://flix.rsolutionsbr.com/",
  openMode: "pwa",
};

describe("migração e semente", () => {
  it("cria as tabelas e os 12 itens na ordem da spec", () => {
    const { db } = setup();
    const slugs = db.query("SELECT slug FROM catalog_items ORDER BY position").all() as {
      slug: string;
    }[];
    expect(slugs.map((s) => s.slug)).toEqual([
      "agency",
      "flix",
      "wiki",
      "key",
      "office",
      "project",
      "talkie",
      "hub",
      "hacklife",
      "raspador",
      "raspamidias",
      "sdd",
    ]);
    for (const table of ["catalog_flags", "catalog_notices", "admin_sessions", "admin_audit"]) {
      expect(db.query(`SELECT COUNT(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
    }
    const user = db.query("PRAGMA table_info(users)").all() as { name: string }[];
    expect(user.some((c) => c.name === "is_admin")).toBe(true);
  });

  it("FLAG_NAMES copia electron/feature-flags.cjs e inclui agzos_services", () => {
    const source = readFileSync(
      new URL("../../../electron/feature-flags.cjs", import.meta.url),
      "utf8",
    );
    const block = source.slice(
      source.indexOf("FLAG_DEFAULTS = "),
      source.indexOf("const FLAG_NAMES"),
    );
    const names = [...block.matchAll(/^ {2}([a-z_]+): (?:true|false),/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(20);
    for (const name of names) expect(FLAG_NAMES).toContain(name);
    expect(FLAG_NAMES).toContain("agzos_services");
  });
});

describe("GET /catalog", () => {
  it("sem token é 401", async () => {
    const { catalog } = setup();
    expect((await catalog()).response.status).toBe(401);
  });

  it("gratuito recebe flix com url; item premium vem trancado sem url, escopo e extensão", async () => {
    const { db, signup, catalog } = setup();
    const token = await signup("free@example.com");
    db.query(
      "UPDATE catalog_items SET access = 'premium', extension_store_id = ?, extension_crx_url = ? WHERE slug = 'key'",
    ).run("a".repeat(32), "https://exemplo.com/a.crx");
    const { response, body } = await catalog(token);
    expect(response.status).toBe(200);
    const flix = body.items.find((i: { slug: string }) => i.slug === "flix");
    expect(flix.url).toBe("https://flix.rsolutionsbr.com/");
    expect(flix.scope).toBe("https://flix.rsolutionsbr.com");
    expect(flix.locked).toBe(false);
    const key = body.items.find((i: { slug: string }) => i.slug === "key");
    expect(key.locked).toBe(true);
    for (const field of ["url", "scope", "extensionStoreId", "extensionCrxUrl"]) {
      expect(field in key).toBe(false);
    }
    expect(body.items).toHaveLength(12);
  });

  it("premium recebe a url do item premium", async () => {
    const { db, signup, catalog } = setup();
    const token = await signup("vip@example.com");
    db.query("UPDATE users SET plan = 'premium'").run();
    db.query("UPDATE catalog_items SET access = 'premium' WHERE slug = 'key'").run();
    const { body } = await catalog(token);
    const key = body.items.find((i: { slug: string }) => i.slug === "key");
    expect(key.locked).toBe(false);
    expect(key.url).toBe("https://key.rsolutionsbr.com/app");
  });

  it("emails só aparece para o e-mail listado (normalizado)", async () => {
    const { db, signup, catalog } = setup();
    const other = await signup("outra@example.com");
    const listed = await signup("Lista@Example.com");
    db.query("UPDATE catalog_items SET access = 'emails', emails = ? WHERE slug = 'hub'").run(
      JSON.stringify(["lista@example.com"]),
    );
    const slugs = (body: { items: { slug: string }[] }) => body.items.map((i) => i.slug);
    expect(slugs((await catalog(other)).body)).not.toContain("hub");
    expect(slugs((await catalog(listed)).body)).toContain("hub");
  });

  it("item desativado não vem; aviso fora da janela não vem", async () => {
    const { db, signup, catalog } = setup();
    const token = await signup("ana@example.com");
    db.query("UPDATE catalog_items SET enabled = 0 WHERE slug = 'sdd'").run();
    const add = db.query(
      "INSERT INTO catalog_notices (text, placement, starts_at, ends_at) VALUES (?, 'conta', ?, ?)",
    );
    add.run("agora", NOW - 1000, NOW + 1000);
    add.run("futuro", NOW + 1000, null);
    add.run("passado", null, NOW - 1);
    add.run("sempre", null, null);
    const { body } = await catalog(token);
    expect(body.items.map((i: { slug: string }) => i.slug)).not.toContain("sdd");
    expect(body.notices.map((n: { text: string }) => n.text)).toEqual(["agora", "sempre"]);
  });

  it("flags remotas só de nomes conhecidos", async () => {
    const { db, signup, catalog } = setup();
    const token = await signup("ana@example.com");
    db.query(
      "INSERT INTO catalog_flags (name, value, updated_at) VALUES ('kiosk', 1, 0), ('inventada', 1, 0), ('agzos_services', 0, 0)",
    ).run();
    expect((await catalog(token)).body.flags).toEqual({ agzos_services: false, kiosk: true });
  });

  it("ETag estável e 304 com If-None-Match; muda quando o conteúdo muda", async () => {
    const { db, signup, catalog } = setup();
    const token = await signup("ana@example.com");
    const first = await catalog(token);
    const etag = first.response.headers.get("etag") as string;
    expect(etag).toBe(first.body.version);
    expect((await catalog(token)).response.headers.get("etag")).toBe(etag);
    const again = await catalog(token, { "If-None-Match": etag });
    expect(again.response.status).toBe(304);
    db.query("UPDATE catalog_items SET name = 'Outro' WHERE slug = 'flix'").run();
    const changed = await catalog(token, { "If-None-Match": etag });
    expect(changed.response.status).toBe(200);
    expect(changed.response.headers.get("etag")).not.toBe(etag);
  });

  it("If-None-Match aceita W/, lista e *", async () => {
    const { signup, catalog } = setup();
    const token = await signup("ana@example.com");
    const etag = (await catalog(token)).response.headers.get("etag") as string;
    for (const header of [`W/${etag}`, `"x", ${etag}`, `W/"y" , W/${etag}`, "*"]) {
      expect((await catalog(token, { "If-None-Match": header })).response.status).toBe(304);
    }
    expect((await catalog(token, { "If-None-Match": '"x", W/"y"' })).response.status).toBe(200);
  });

  it("o GET /services antigo segue igual", async () => {
    const { signup, send } = setup();
    const token = await signup("ana@example.com");
    const body = (await (await send("GET", "/services", token)).json()) as {
      plan: string;
      services: unknown[];
    };
    expect(body.plan).toBe("free");
    expect(Array.isArray(body.services)).toBe(true);
  });
});

describe("GET /catalog/icon/<slug>", () => {
  it("serve com cache imutável quando v bate", async () => {
    const { db, signup, send } = setup();
    const token = await signup("ana@example.com");
    const etag = iconEtagOf(PNG);
    db.query(
      "UPDATE catalog_items SET icon = ?, icon_mime = 'image/png', icon_etag = ? WHERE slug = 'flix'",
    ).run(PNG, etag);
    const hit = await send("GET", `/catalog/icon/flix?v=${etag}`, token);
    expect(hit.status).toBe(200);
    expect(hit.headers.get("content-type")).toBe("image/png");
    expect(hit.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(new Uint8Array(await hit.arrayBuffer())).toEqual(PNG);
    const miss = await send("GET", "/catalog/icon/flix?v=velho", token);
    expect(miss.headers.get("cache-control")).toBe("no-cache");
    expect((await send("GET", "/catalog/icon/agency", token)).status).toBe(404);
    expect((await send("GET", `/catalog/icon/flix?v=${etag}`)).status).toBe(401);
  });
});

describe("validação", () => {
  it("aceita um item válido e normaliza", () => {
    const result = validateItem({ ...valid, emails: [], position: 3 });
    expect(result.ok).toBe(true);
  });

  it("recusa http:, slug de 27 chars, emails > 200, open_mode e escopo ruins", () => {
    expect(validateItem({ ...valid, url: "http://flix.rsolutionsbr.com/" })).toEqual({
      ok: false,
      field: "url",
    });
    expect(validateItem({ ...valid, scope: "http://x.com/" })).toEqual({
      ok: false,
      field: "scope",
    });
    expect(validateItem({ ...valid, slug: "a".repeat(27) })).toEqual({ ok: false, field: "slug" });
    expect(validateItem({ ...valid, slug: "Ab" })).toEqual({ ok: false, field: "slug" });
    const emails = Array.from({ length: 201 }, (_, i) => `u${i}@example.com`);
    expect(validateItem({ ...valid, access: "emails", emails })).toEqual({
      ok: false,
      field: "emails",
    });
    expect(validateItem({ ...valid, openMode: "janela" })).toEqual({
      ok: false,
      field: "openMode",
    });
    expect(
      validateItem({ slug: "flix", name: "Flix", url: valid.url, open_mode: "janela" }),
    ).toEqual({ ok: false, field: "openMode" });
    expect(validateItem({ ...valid, extensionStoreId: "xyz" })).toEqual({
      ok: false,
      field: "extensionStoreId",
    });
    expect(validateItem({ ...valid, extensionCrxUrl: "http://a.com/a.crx" })).toEqual({
      ok: false,
      field: "extensionCrxUrl",
    });
  });

  it("aviso: https no link, janela coerente, texto até 280", () => {
    expect(validateNotice({ text: "oi", link: "https://a.com/" }).ok).toBe(true);
    expect(validateNotice({ text: "oi", link: "http://a.com/" })).toEqual({
      ok: false,
      field: "link",
    });
    expect(validateNotice({ text: "x".repeat(281) })).toEqual({ ok: false, field: "text" });
    expect(validateNotice({ text: "oi", startsAt: 5, endsAt: 5 })).toEqual({
      ok: false,
      field: "endsAt",
    });
    expect(validateNotice({ text: "oi", placement: "outro" })).toEqual({
      ok: false,
      field: "placement",
    });
  });

  it("ícone: PNG/JPEG/WebP por assinatura, SVG e grande recusados", () => {
    expect(iconProblem(PNG)).toBeNull();
    expect(iconProblem(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBe(
      "bad_type",
    );
    expect(iconProblem(new Uint8Array(0))).toBe("empty");
    const big = new Uint8Array(256 * 1024 + 1);
    big.set(PNG);
    expect(iconProblem(big)).toBe("too_big");
  });

  it("catalogFor devolve vazio de avisos sem dados", () => {
    const { db } = setup();
    expect(catalogFor(db, { plan: "free", email: "a@b.co" }, NOW).notices).toEqual([]);
  });
});

describe("flags do navegador", () => {
  it("a lista do servidor tem os mesmos nomes de electron/feature-flags.cjs", () => {
    const require = createRequire(import.meta.url);
    const browser = require("../../../electron/feature-flags.cjs") as { FLAG_NAMES: string[] };
    expect([...FLAG_NAMES].sort()).toEqual([...browser.FLAG_NAMES].sort());
  });
});
