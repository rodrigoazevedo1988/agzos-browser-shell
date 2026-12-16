import { describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { API_PREFIX, createApp } from "../src/app.ts";
import { openDatabase } from "../src/db.ts";
import { blockedAddress, manifestIcons, pageIcons } from "../scripts/seed-icons.ts";
import { setAdmin } from "../scripts/make-admin.ts";

const PASSWORD = "senha-forte-123";
const API_BASE = "http://127.0.0.1";
const ADMIN_HOST = "admin.test";
const ORIGIN = `http://${ADMIN_HOST}`;
const BASE = ORIGIN;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SVG = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>");

async function setup() {
  let clock = 1_700_000_000_000;
  const db = openDatabase(":memory:");
  const app = createApp({ db, config: { adminHost: ADMIN_HOST }, now: () => clock });
  const tokens = new Map<string, string>();
  const codes = new Map<string, string[]>();
  const signup = async (email: string) => {
    const response = await app.handle(
      new Request(`${API_BASE}${API_PREFIX}/signup`, {
        method: "POST",
        headers: { "X-Agzos-Client": "t", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Ana", email, password: PASSWORD, device: "t" }),
      }),
      "10.0.0.1",
    );
    const body = (await response.json()) as { token: string; recoveryCodes: string[] };
    tokens.set(email, body.token);
    codes.set(email, body.recoveryCodes);
    return body.token;
  };
  await signup("admin@x.com");
  await signup("user@x.com");
  setAdmin(db, "admin@x.com", true);

  const raw = (method: string, route: string, init: RequestInit = {}, ip = "10.0.0.2") =>
    app.handle(new Request(`${BASE}${route}`, { method, ...init }), ip);
  const login = (email = "admin@x.com", password = PASSWORD, ip = "10.0.0.2") =>
    raw(
      "POST",
      "/api/login",
      {
        headers: { Origin: ORIGIN, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      },
      ip,
    );
  const session = async () => {
    const response = await login();
    const cookie = (response.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
    const { csrf } = (await response.json()) as { csrf: string };
    const call = async (
      method: string,
      route: string,
      body?: unknown,
      extra: Record<string, string> = {},
    ) => {
      const response = await raw(method, `/api${route}`, {
        headers: {
          Cookie: cookie,
          Origin: ORIGIN,
          "X-Agzos-CSRF": csrf,
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
          ...extra,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await response.text();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { status: response.status, body: (text ? JSON.parse(text) : null) as any };
    };
    return { cookie, csrf, call };
  };
  const catalog = async () => {
    const token = await signup(`c${Math.random().toString(36).slice(2)}@x.com`);
    const response = await app.handle(
      new Request(`${API_BASE}${API_PREFIX}/catalog`, {
        headers: { "X-Agzos-Client": "t", Authorization: `Bearer ${token}` },
      }),
      "10.0.0.3",
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (await response.json()) as any;
  };
  const audit = () =>
    db.query("SELECT action, target FROM admin_audit ORDER BY id").all() as {
      action: string;
      target: string;
    }[];
  return {
    token: async (email: string) => tokens.get(email) as string,
    codes: async (email: string) => codes.get(email) as string[],
    db,
    app,
    raw,
    login,
    session,
    catalog,
    audit,
    tick: (ms: number) => (clock += ms),
  };
}

const item = {
  slug: "novo",
  name: "Novo",
  url: "https://novo.example.com/",
  description: "Teste",
};

describe("login do CMS", () => {
  it("conta sem is_admin: 403 e sem cookie", async () => {
    const t = await setup();
    const response = await t.login("user@x.com");
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("senha errada: 401 igual para e-mail que não existe", async () => {
    const t = await setup();
    expect((await t.login("admin@x.com", "errada-errada")).status).toBe(401);
    expect((await t.login("ninguem@x.com", "errada-errada")).status).toBe(401);
  });

  it("admin: cookie com os atributos exatos e csrf", async () => {
    const t = await setup();
    const response = await t.login();
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toMatch(
      /^__Host-agzos-admin=[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200$/,
    );
    const body = (await response.json()) as { csrf: string };
    expect(body.csrf.length).toBeGreaterThan(20);
  });

  it("login sem Origin ou com Origin de outro site: 403", async () => {
    const t = await setup();
    const body = JSON.stringify({ email: "admin@x.com", password: PASSWORD });
    expect((await t.raw("POST", "/api/login", { body })).status).toBe(403);
    expect(
      (await t.raw("POST", "/api/login", { body, headers: { Origin: "https://evil.example" } }))
        .status,
    ).toBe(403);
  });

  it("limitador: 5 falhas no mesmo e-mail travam até o admin certo", async () => {
    const t = await setup();
    for (let i = 0; i < 5; i += 1) await t.login("admin@x.com", "errada-errada", `10.1.0.${i}`);
    expect((await t.login("admin@x.com", PASSWORD, "10.1.0.9")).status).toBe(429);
  });

  it("limitador por IP: 30 tentativas", async () => {
    const t = await setup();
    for (let i = 0; i < 30; i += 1) await t.login(`n${i}@x.com`, "errada-errada", "10.2.0.1");
    expect((await t.login("admin@x.com", PASSWORD, "10.2.0.1")).status).toBe(429);
  }, 60_000);

  it("origem vem de X-Forwarded-Proto atrás do nginx", async () => {
    const t = await setup();
    const response = await t.raw("POST", "/api/login", {
      headers: { Origin: "https://admin.test", "X-Forwarded-Proto": "https" },
      body: JSON.stringify({ email: "admin@x.com", password: PASSWORD }),
    });
    expect(response.status).toBe(200);
  });
});

describe("sessão e CSRF", () => {
  it("rotas sem cookie: 401", async () => {
    const t = await setup();
    expect((await t.raw("GET", "/api/items", { headers: { Origin: ORIGIN } })).status).toBe(401);
  });

  it("escrita sem X-Agzos-CSRF: 403 e sem efeito", async () => {
    const t = await setup();
    const s = await t.session();
    const response = await t.raw("POST", "/api/items", {
      headers: { Cookie: s.cookie, Origin: ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    expect(response.status).toBe(403);
    const wrong = await s.call("POST", "/items", item, { "X-Agzos-CSRF": "outro" });
    expect(wrong.status).toBe(403);
    expect(
      (await s.call("GET", "/items")).body.items.some((i: { slug: string }) => i.slug === "novo"),
    ).toBe(false);
    expect(t.audit().filter((a) => a.action.startsWith("item.")).length).toBe(0);
  });

  it("Origin de outro site (ou ausente) numa escrita: 403 e sem efeito", async () => {
    const t = await setup();
    const s = await t.session();
    expect((await s.call("POST", "/items", item, { Origin: "https://evil.example" })).status).toBe(
      403,
    );
    const none = await t.raw("POST", "/api/items", {
      headers: { Cookie: s.cookie, "X-Agzos-CSRF": s.csrf, "Content-Type": "application/json" },
      body: JSON.stringify(item),
    });
    expect(none.status).toBe(403);
    expect((await s.call("GET", "/items")).body.items.length).toBe(12);
  });

  it("2 h sem uso expira; uso renova; 12 h é o teto", async () => {
    const t = await setup();
    const s = await t.session();
    t.tick(100 * 60 * 1000);
    expect((await s.call("GET", "/items")).status).toBe(200);
    t.tick(100 * 60 * 1000);
    expect((await s.call("GET", "/items")).status).toBe(200);
    t.tick(121 * 60 * 1000);
    const expired = await s.call("GET", "/items");
    expect(expired.status).toBe(401);
    const s2 = await t.session();
    for (let i = 0; i < 6; i += 1) {
      t.tick(110 * 60 * 1000);
      await s2.call("GET", "/items");
    }
    t.tick(110 * 60 * 1000);
    expect((await s2.call("GET", "/items")).status).toBe(401);
  });

  it("perder is_admin derruba a sessão; make-admin --off também", async () => {
    const t = await setup();
    const s = await t.session();
    setAdmin(t.db, "admin@x.com", false);
    expect((await s.call("GET", "/items")).status).toBe(401);
  });

  it("sair encerra a sessão e limpa o cookie", async () => {
    const t = await setup();
    const s = await t.session();
    const out = await t.raw("POST", "/api/logout", {
      headers: { Cookie: s.cookie, Origin: ORIGIN, "X-Agzos-CSRF": s.csrf },
    });
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    expect((await s.call("GET", "/items")).status).toBe(401);
  });

  it("token guardado só como sha256", async () => {
    const t = await setup();
    const s = await t.session();
    const token = s.cookie.split("=")[1] as string;
    const rows = t.db.query("SELECT token_hash FROM admin_sessions").all() as {
      token_hash: string;
    }[];
    expect(rows.every((row) => row.token_hash !== token)).toBe(true);
  });
});

describe("serviços", () => {
  it("criar, editar, ordenar, ativar/desativar, excluir e ícone refletem no catálogo e geram auditoria", async () => {
    const t = await setup();
    const s = await t.session();
    const created = await s.call("POST", "/items", { ...item, position: 99 });
    expect(created.status).toBe(201);
    expect((await t.catalog()).items.at(-1).slug).toBe("novo");

    const edited = await s.call("PUT", "/items/novo", { name: "Renomeado", access: "premium" });
    expect(edited.status).toBe(200);
    const locked = (await t.catalog()).items.find((i: { slug: string }) => i.slug === "novo");
    expect(locked.name).toBe("Renomeado");
    expect(locked.locked).toBe(true);
    expect(locked.url).toBeUndefined();

    const order = await s.call("POST", "/items/order", { slugs: ["novo", "flix"] });
    expect(order.status).toBe(200);
    const slugs = (await t.catalog()).items.map((i: { slug: string }) => i.slug);
    expect(slugs.slice(0, 2)).toEqual(["novo", "flix"]);

    expect((await s.call("PUT", "/items/novo", { enabled: false })).status).toBe(200);
    expect((await t.catalog()).items.some((i: { slug: string }) => i.slug === "novo")).toBe(false);
    expect((await s.call("PUT", "/items/novo", { enabled: true })).status).toBe(200);

    const iconResponse = await t.raw("PUT", "/api/items/novo/icon", {
      headers: { Cookie: s.cookie, Origin: ORIGIN, "X-Agzos-CSRF": s.csrf },
      body: PNG,
    });
    expect(iconResponse.status).toBe(200);
    const withIcon = (await t.catalog()).items.find((i: { slug: string }) => i.slug === "novo");
    expect(withIcon.iconEtag).toMatch(/^[0-9a-f]{16}$/);
    const preview = await t.raw("GET", "/api/items/novo/icon", {
      headers: { Cookie: s.cookie, Origin: ORIGIN },
    });
    expect(preview.headers.get("content-type")).toBe("image/png");

    expect((await s.call("DELETE", "/items/novo")).status).toBe(200);
    expect((await t.catalog()).items.some((i: { slug: string }) => i.slug === "novo")).toBe(false);

    const actions = t.audit().map((a) => a.action);
    for (const action of ["item.create", "item.update", "item.order", "item.icon", "item.delete"]) {
      expect(actions).toContain(action);
    }
  });

  it("validação recusa com 400 e não grava nada", async () => {
    const t = await setup();
    const s = await t.session();
    for (const bad of [
      { ...item, url: "http://novo.example.com/" },
      { ...item, slug: "x".repeat(27) },
      { ...item, slug: "order" },
      { ...item, access: "emails", emails: [] },
    ]) {
      const response = await s.call("POST", "/items", bad);
      expect(response.status).toBe(400);
    }
    expect((await s.call("POST", "/items", { ...item, slug: "flix" })).status).toBe(409);
    expect(t.audit().filter((a) => a.action === "item.create").length).toBe(0);
    expect((await s.call("PUT", "/items/inexistente", item)).status).toBe(404);
    expect((await s.call("POST", "/items/order", { slugs: ["nao-existe"] })).status).toBe(400);
  });

  it("ícone SVG e grande demais são recusados", async () => {
    const t = await setup();
    const s = await t.session();
    const send = (body: Uint8Array) =>
      t.raw("PUT", "/api/items/flix/icon", {
        headers: { Cookie: s.cookie, Origin: ORIGIN, "X-Agzos-CSRF": s.csrf },
        body,
      });
    expect((await send(SVG)).status).toBe(400);
    const big = new Uint8Array(257 * 1024);
    big.set(PNG);
    expect((await send(big)).status).toBe(413);
    expect(t.audit().filter((a) => a.action === "item.icon").length).toBe(0);
  });
});

describe("flags e avisos", () => {
  it("flag muda no catálogo, volta ao padrão e recusa nome desconhecido", async () => {
    const t = await setup();
    const s = await t.session();
    expect((await s.call("PUT", "/flags", { name: "kiosk", value: true })).status).toBe(200);
    expect((await t.catalog()).flags["kiosk"]).toBe(true);
    expect((await s.call("PUT", "/flags", { name: "kiosk", value: null })).status).toBe(200);
    expect((await t.catalog()).flags["kiosk"]).toBeUndefined();
    const before = t.audit().length;
    expect((await s.call("PUT", "/flags", { name: "inventada", value: true })).status).toBe(400);
    expect((await s.call("PUT", "/flags", { name: "kiosk", value: "sim" })).status).toBe(400);
    expect(t.audit().length).toBe(before);
    const list = await s.call("GET", "/flags");
    expect(list.body.flags.length).toBeGreaterThan(30);
    expect(t.audit().map((a) => a.action)).toContain("flag.set");
  });

  it("CRUD de aviso aparece no catálogo e grava auditoria", async () => {
    const t = await setup();
    const s = await t.session();
    const created = await s.call("POST", "/notices", { text: "Novidade", placement: "newtab" });
    expect(created.status).toBe(201);
    const id = created.body.notice.id as number;
    expect((await t.catalog()).notices.map((n: { text: string }) => n.text)).toContain("Novidade");
    expect(
      (await s.call("PUT", `/notices/${id}`, { text: "Outra", link: "https://a.example/" })).status,
    ).toBe(200);
    expect((await t.catalog()).notices[0].text).toBe("Outra");
    expect(
      (await s.call("POST", "/notices", { text: "x", link: "http://a.example/" })).status,
    ).toBe(400);
    expect((await s.call("DELETE", `/notices/${id}`)).status).toBe(200);
    expect((await t.catalog()).notices.length).toBe(0);
    expect((await s.call("DELETE", `/notices/${id}`)).status).toBe(404);
    const actions = t.audit().map((a) => a.action);
    for (const action of ["notice.create", "notice.update", "notice.delete"]) {
      expect(actions).toContain(action);
    }
  });

  it("auditoria lista do mais novo e pagina com before", async () => {
    const t = await setup();
    const s = await t.session();
    for (let i = 0; i < 55; i += 1) await s.call("POST", "/notices", { text: `n${i}` });
    const first = await s.call("GET", "/audit");
    expect(first.body.entries.length).toBe(50);
    expect(first.body.next).not.toBeNull();
    const second = await s.call("GET", `/audit?before=${first.body.next}`);
    expect(second.body.entries.length).toBeGreaterThan(0);
    expect(second.body.entries[0].id).toBeLessThan(first.body.next);
    expect((await s.call("GET", "/audit?before=abc")).status).toBe(400);
  });
});

describe("páginas estáticas e API do navegador", () => {
  it("serve só os três arquivos, com CSP estrita e sem iframe", async () => {
    const t = await setup();
    for (const route of ["/", "/admin.css", "/admin.js"]) {
      const response = await t.raw("GET", route);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-security-policy")).toContain("default-src 'self'");
      expect(response.headers.get("content-security-policy")).not.toContain("unsafe-inline");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
    }
    expect((await t.raw("GET", "/../src/db.ts")).status).toBe(404);
    expect((await t.raw("GET", "/segredo.txt")).status).toBe(404);
  });

  it("páginas não têm script nem estilo em linha nem innerHTML", async () => {
    const html = await Bun.file(path.join(import.meta.dir, "../admin/index.html")).text();
    const js = await Bun.file(path.join(import.meta.dir, "../admin/admin.js")).text();
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/i);
    expect(html).not.toMatch(/<style|style=|\son[a-z]+=/i);
    expect(js).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });

  it("a API do navegador continua recusando Origin de navegador", async () => {
    const t = await setup();
    const response = await t.app.handle(
      new Request(`${API_BASE}${API_PREFIX}/catalog`, {
        headers: { "X-Agzos-Client": "t", Origin: "https://evil.example" },
      }),
      "10.0.0.2",
    );
    expect(response.status).toBe(403);
    const other = await t.app.handle(new Request(`${API_BASE}/outra-coisa`), "10.0.0.2");
    expect(other.status).toBe(404);
  });
});

describe("scripts", () => {
  it("make-admin liga e desliga num banco temporário", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "agzos-admin-"));
    try {
      const db = openDatabase(path.join(dir, "a.db"));
      db.query(
        "INSERT INTO users (email, name, password_hash, created_at, updated_at) VALUES ('a@x.com', 'A', 'h', 1, 1)",
      ).run();
      const flag = () =>
        (
          db.query("SELECT is_admin FROM users WHERE email = 'a@x.com'").get() as {
            is_admin: number;
          }
        ).is_admin;
      expect(flag()).toBe(0);
      expect(setAdmin(db, " A@X.com ", true)).toBe(true);
      expect(flag()).toBe(1);
      expect(setAdmin(db, "a@x.com", false)).toBe(true);
      expect(flag()).toBe(0);
      expect(setAdmin(db, "nao@x.com", true)).toBe(false);
      expect(setAdmin(db, "invalido", true)).toBe(false);
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("seed-icons lê <link> e manifesto, só https, maiores primeiro", () => {
    const html = `<link rel="icon" href="/p.png" sizes="16x16"><link rel='apple-touch-icon' href='/g.png' sizes='180x180'>
      <link rel="icon" href="http://x.com/inseguro.png"><link rel="manifest" href="/m.json">`;
    const found = pageIcons(html, "https://site.example/app");
    expect(found.icons).toEqual(["https://site.example/g.png", "https://site.example/p.png"]);
    expect(found.manifest).toBe("https://site.example/m.json");
    const icons = manifestIcons(
      JSON.stringify({
        icons: [
          { src: "a.png", sizes: "48x48" },
          { src: "http://x/b.png", sizes: "512x512" },
          { src: "c.png", sizes: "192x192" },
        ],
      }),
      "https://site.example/m.json",
    );
    expect(icons).toEqual(["https://site.example/c.png", "https://site.example/a.png"]);
    expect(manifestIcons("não é json", "https://a.example/")).toEqual([]);
  });

  it("seed-icons recusa endereços locais, privados e reservados", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fe80::1",
      "fc00::1",
      "fd12::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "[::ffff:7f00:1]",
      "::ffff:7f00:1",
      "::ffff:a00:1",
      "::ffff:0:0",
      "::7f00:1",
      "::a00:1",
      "0:0:0:0:0:0:7f00:1",
      "64:ff9b::7f00:1",
      "64:ff9b::a00:1",
      "64:ff9b::192.168.0.1",
      "::ffff:169.254.169.254",
    ]) {
      expect(blockedAddress(ip)).toBe(true);
    }
    for (const ip of [
      "8.8.8.8",
      "172.32.0.1",
      "100.63.0.1",
      "2606:4700::1111",
      "::ffff:8.8.8.8",
      "::ffff:808:808",
      "64:ff9b::808:808",
      "2001:4860:4860::8888",
    ]) {
      expect(blockedAddress(ip)).toBe(false);
    }
    expect(blockedAddress("não-é-ip")).toBe(true);
  });
});

describe("reforço do CMS", () => {
  it("falhas na API e no CMS dividem o mesmo limite por e-mail", async () => {
    const t = await setup();
    for (let i = 0; i < 4; i += 1) {
      await t.app.handle(
        new Request(`${API_BASE}${API_PREFIX}/login`, {
          method: "POST",
          headers: { "X-Agzos-Client": "t", "Content-Type": "application/json" },
          body: JSON.stringify({ email: "admin@x.com", password: "errada-errada" }),
        }),
        `10.3.0.${i}`,
      );
    }
    expect((await t.login("admin@x.com", "errada-errada", "10.3.1.1")).status).toBe(401);
    expect((await t.login("admin@x.com", PASSWORD, "10.3.1.2")).status).toBe(429);
  });

  it("trocar a senha e redefinir por código derrubam as sessões do CMS", async () => {
    const t = await setup();
    const s = await t.session();
    const token = await t.token("admin@x.com");
    const change = await t.app.handle(
      new Request(`${API_BASE}${API_PREFIX}/password/change`, {
        method: "POST",
        headers: {
          "X-Agzos-Client": "t",
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ currentPassword: PASSWORD, newPassword: "outra-senha-123" }),
      }),
      "10.0.0.9",
    );
    expect(change.status).toBe(200);
    expect((await s.call("GET", "/items")).status).toBe(401);

    const t2 = await setup();
    const s2 = await t2.session();
    const codes = await t2.codes("admin@x.com");
    const reset = await t2.app.handle(
      new Request(`${API_BASE}${API_PREFIX}/password/recover`, {
        method: "POST",
        headers: { "X-Agzos-Client": "t", "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "admin@x.com",
          recoveryCode: codes[0],
          newPassword: "outra-senha-123",
        }),
      }),
      "10.0.0.9",
    );
    expect(reset.status).toBe(200);
    expect((await s2.call("GET", "/items")).status).toBe(401);
  });

  it("falhas no CMS contam no contador da conta, igual à API", async () => {
    const t = await setup();
    const count = () =>
      t.db
        .query("SELECT failed_logins, login_locked_until FROM users WHERE email = 'admin@x.com'")
        .get() as {
        failed_logins: number;
        login_locked_until: number;
      };
    await t.login("admin@x.com", "errada-errada", "10.4.0.1");
    await t.login("admin@x.com", "errada-errada", "10.4.0.2");
    expect(count().failed_logins).toBe(2);
    expect((await t.login("admin@x.com", PASSWORD, "10.4.0.3")).status).toBe(200);
    expect(count().failed_logins).toBe(0);
    // O bloqueio por conta gravado pela API vale para o CMS (e vice-versa).
    t.db
      .query("UPDATE users SET login_locked_until = ? WHERE email = 'admin@x.com'")
      .run(Date.now() * 2);
    expect((await t.login("admin@x.com", PASSWORD, "10.4.0.4")).status).toBe(429);
  });

  it("novo login encerra a sessão que o navegador já mandava", async () => {
    const t = await setup();
    const s = await t.session();
    const again = await t.raw("POST", "/api/login", {
      headers: { Origin: ORIGIN, Cookie: s.cookie },
      body: JSON.stringify({ email: "admin@x.com", password: PASSWORD }),
    });
    expect(again.status).toBe(200);
    expect((await s.call("GET", "/items")).status).toBe(401);
  });

  it("respostas do CMS levem HSTS", async () => {
    const t = await setup();
    expect((await t.raw("GET", "/")).headers.get("strict-transport-security")).toBe(
      "max-age=31536000",
    );
  });
});

describe("host próprio do CMS", () => {
  it("Host errado: 404 em toda rota do CMS, inclusive o prefixo antigo", async () => {
    const t = await setup();
    for (const host of [
      "http://127.0.0.1",
      "https://agzosagency.com.br",
      "http://admin.test.evil.com",
    ]) {
      for (const route of [
        "/",
        "/admin.js",
        "/admin.css",
        "/api/items",
        "/api/session",
        "/browser-admin/",
        "/browser-admin/api/login",
      ]) {
        for (const method of ["GET", "POST"]) {
          const response = await t.app.handle(
            new Request(`${host}${route}`, { method, headers: { Origin: host } }),
            "10.0.0.2",
          );
          expect(response.status).toBe(404);
          expect(response.headers.get("content-security-policy")).toBeNull();
        }
      }
    }
  });

  it("Host certo com Origin certo funciona; Origin do site principal é 403 nas escritas", async () => {
    const t = await setup();
    const s = await t.session();
    expect((await s.call("GET", "/items")).status).toBe(200);
    expect(
      (await s.call("POST", "/items", item, { Origin: "https://agzosagency.com.br" })).status,
    ).toBe(403);
    expect(
      (await s.call("POST", "/items", item, { Origin: "https://admin.agzosagency.com.br" })).status,
    ).toBe(403);
    const login = await t.raw("POST", "/api/login", {
      headers: { Origin: "https://agzosagency.com.br" },
      body: JSON.stringify({ email: "admin@x.com", password: PASSWORD }),
    });
    expect(login.status).toBe(403);
    expect((await t.raw("GET", "/")).status).toBe(200);
  });

  it("o host esperado vem da configuração, não do Host da requisição", async () => {
    const t = await setup();
    const response = await t.app.handle(
      new Request("https://admin.agzosagency.com.br/api/login", {
        method: "POST",
        headers: { Origin: "https://admin.agzosagency.com.br" },
        body: JSON.stringify({ email: "admin@x.com", password: PASSWORD }),
      }),
      "10.0.0.2",
    );
    expect(response.status).toBe(404);
  });
});
