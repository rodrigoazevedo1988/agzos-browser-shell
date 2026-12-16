// CMS do navegador em admin.agzosagency.com.br (5.5.8). Fica fora de API_PREFIX: o app.ts despacha
// para cá antes da checagem de Origin/X-Agzos-Client da API. Login com a conta Agzos
// (is_admin = 1), cookie __Host-agzos-admin, CSRF em X-Agzos-CSRF e Origin igual ao do site
// em toda escrita. Toda escrita aceita grava uma linha em admin_audit.
import type { Database } from "bun:sqlite";
import fs from "node:fs";
import path from "node:path";
import {
  FLAG_NAMES,
  ICON_MAX_BYTES,
  iconEtagOf,
  iconProblem,
  validateItem,
  validateNotice,
  type ItemInput,
} from "../catalog.ts";
import { avatarTypeOf } from "../avatar.ts";
import { createLimiter, type Limiter } from "../rate-limit.ts";
import { dummyPasswordHash, normalizeEmail, safeEqual, verifySecret } from "../security.ts";
import {
  SECURITY_HEADERS,
  clearCookie,
  cookieToken,
  sessionCookie,
  siteOrigin,
} from "./headers.ts";
import { IDLE_MS, MAX_MS, createSessions, type AdminSession } from "./session.ts";

const JSON_MAX = 64 * 1024;
const PAGE_SIZE = 50;
const STATIC_DIR = path.resolve(import.meta.dir, "../../admin");
const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/": { file: "index.html", type: "text/html; charset=utf-8" },
  "/index.html": { file: "index.html", type: "text/html; charset=utf-8" },
  "/admin.css": { file: "admin.css", type: "text/css; charset=utf-8" },
  "/admin.js": { file: "admin.js", type: "text/javascript; charset=utf-8" },
};

export type AdminConfig = {
  /** Único Host em que o CMS responde (ex.: admin.agzosagency.com.br). */
  adminHost: string;
  loginLockThreshold: number;
  loginLockMs: number;
  idleMs?: number;
  maxMs?: number;
};

const M = {
  badRequest: "Requisição inválida.",
  forbidden: "Origem não permitida.",
  csrf: "Token de segurança inválido. Recarregue a página.",
  unauthorized: "Sessão expirada. Entre de novo.",
  invalidLogin: "E-mail ou senha incorretos.",
  notAdmin: "Esta conta não tem acesso ao CMS.",
  rateLimited: "Muitas tentativas. Espere alguns minutos e tente de novo.",
  notFound: "Endereço não encontrado.",
  tooLarge: "Requisição grande demais.",
  duplicate: "Já existe um serviço com esse identificador.",
  server: "Erro no servidor. Tente de novo.",
} as const;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

const FIELD_LABELS: Record<string, string> = {
  slug: "Identificador (2 a 26 letras minúsculas, números ou hífen)",
  name: "Nome (1 a 60 caracteres)",
  description: "Descrição (até 200 caracteres)",
  url: "Endereço (só https)",
  scope: "Escopo (só https)",
  openMode: "Modo de abertura",
  allowPanel: "Permitir painel lateral",
  position: "Posição",
  enabled: "Ativo",
  access: "Acesso",
  emails: "E-mails (até 200, válidos; obrigatórios no acesso por e-mail)",
  extensionStoreId: "Id da extensão na Chrome Web Store (32 letras a-p)",
  extensionCrxUrl: "Endereço do .crx (só https)",
  text: "Texto (1 a 280 caracteres)",
  link: "Link (só https)",
  startsAt: "Início",
  endsAt: "Fim (depois do início)",
  placement: "Local do aviso",
  name_flag: "Flag desconhecida",
};
const invalid = (field: string) =>
  new HttpError(400, "invalid", `Valor inválido: ${FIELD_LABELS[field] ?? field}.`, field);

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...SECURITY_HEADERS, ...headers },
  });

type ItemRow = {
  slug: string;
  name: string;
  description: string;
  url: string;
  scope: string | null;
  open_mode: string;
  allow_panel: number;
  position: number;
  enabled: number;
  access: string;
  emails: string | null;
  extension_store_id: string | null;
  extension_crx_url: string | null;
  icon_etag: string | null;
  updated_at: number;
};
type NoticeRow = {
  id: number;
  text: string;
  link: string | null;
  starts_at: number | null;
  ends_at: number | null;
  placement: string;
  access: string;
  emails: string | null;
  updated_at: number;
};

const listOf = (json: string | null): string[] => {
  try {
    const value: unknown = json ? JSON.parse(json) : [];
    return Array.isArray(value) ? value.filter((e): e is string => typeof e === "string") : [];
  } catch {
    return [];
  }
};

const itemOut = (row: ItemRow) => ({
  slug: row.slug,
  name: row.name,
  description: row.description,
  url: row.url,
  scope: row.scope,
  openMode: row.open_mode,
  allowPanel: row.allow_panel === 1,
  position: row.position,
  enabled: row.enabled === 1,
  access: row.access,
  emails: listOf(row.emails),
  extensionStoreId: row.extension_store_id,
  extensionCrxUrl: row.extension_crx_url,
  hasIcon: row.icon_etag !== null,
  iconEtag: row.icon_etag,
  updatedAt: row.updated_at,
});
const noticeOut = (row: NoticeRow) => ({
  id: row.id,
  text: row.text,
  link: row.link,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  placement: row.placement,
  access: row.access,
  emails: listOf(row.emails),
  updatedAt: row.updated_at,
});

const ITEM_COLUMNS = `slug, name, description, url, scope, open_mode, allow_panel, position, enabled,
  access, emails, extension_store_id, extension_crx_url, icon_etag, updated_at`;

/** Campos que mudaram entre o item gravado e o novo, para o resumo da auditoria. */
function changedFields(before: ReturnType<typeof itemOut>, next: ItemInput): string[] {
  const after: Record<string, unknown> = { ...next };
  const old = before as Record<string, unknown>;
  return Object.keys(after).filter(
    (key) => key !== "slug" && JSON.stringify(old[key]) !== JSON.stringify(after[key]),
  );
}

export function createAdminRouter({
  db,
  now = Date.now,
  config,
  limiters,
}: {
  db: Database;
  now?: () => number;
  config: AdminConfig;
  /** Os mesmos limitadores do login da API: um orçamento só para os dois caminhos. */
  limiters?: { ip: Limiter; email: Limiter };
}): (request: Request, ip: string) => Promise<Response | null> {
  const idleMs = config.idleMs ?? IDLE_MS;
  const maxMs = config.maxMs ?? MAX_MS;
  const sessions = createSessions(db, now);
  const ipLogin = limiters?.ip ?? createLimiter({ limit: 30, windowMs: 10 * 60 * 1000, now });
  const emailLogin =
    limiters?.email ??
    createLimiter({ limit: config.loginLockThreshold, windowMs: config.loginLockMs, now });
  const loginFailed = db.query(
    "UPDATE users SET failed_logins = ?, login_locked_until = ? WHERE id = ?",
  );
  const userByEmail = db.query("SELECT * FROM users WHERE email = ?");

  const audit = (
    who: { userId: number | null; email: string },
    action: string,
    target: string,
    summary = "",
  ) =>
    db
      .query(
        "INSERT INTO admin_audit (at, user_id, email, action, target, summary) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(now(), who.userId, who.email, action, target, summary.slice(0, 500));

  async function readJson(request: Request): Promise<Record<string, unknown>> {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > JSON_MAX) throw new HttpError(413, "too_large", M.tooLarge);
    const text = await request.text();
    if (text.length > JSON_MAX) throw new HttpError(413, "too_large", M.tooLarge);
    try {
      const body: unknown = JSON.parse(text);
      if (typeof body === "object" && body !== null && !Array.isArray(body)) {
        return body as Record<string, unknown>;
      }
    } catch {
      // cai no erro abaixo
    }
    throw new HttpError(400, "bad_request", M.badRequest);
  }

  function requireAdmin(request: Request, write: boolean): AdminSession {
    const session = sessions.read(cookieToken(request.headers.get("cookie")), idleMs, maxMs);
    if (!session) throw new HttpError(401, "unauthorized", M.unauthorized);
    if (write) {
      const sent = request.headers.get("x-agzos-csrf") ?? "";
      if (!safeEqual(sent, session.csrf)) throw new HttpError(403, "csrf", M.csrf);
    }
    return session;
  }

  // --- Login e sessão ---

  async function login(request: Request, ip: string) {
    if (!ipLogin.allowed(ip)) throw new HttpError(429, "rate_limited", M.rateLimited);
    ipLogin.hit(ip);
    const body = await readJson(request);
    const email = normalizeEmail(body["email"]);
    const password = typeof body["password"] === "string" ? (body["password"] as string) : "";
    const key = email ?? "invalid";
    if (!emailLogin.allowed(key)) throw new HttpError(429, "rate_limited", M.rateLimited);
    const user = email
      ? (userByEmail.get(email) as {
          id: number;
          email: string;
          name: string;
          password_hash: string;
          is_admin: number;
          failed_logins: number;
          login_locked_until: number;
        } | null)
      : null;
    if (user && user.login_locked_until > now()) {
      throw new HttpError(429, "rate_limited", M.rateLimited);
    }
    const ok =
      user && password
        ? await verifySecret(password, user.password_hash)
        : (await verifySecret(password || "x", await dummyPasswordHash()), false);
    if (!ok || !user) {
      emailLogin.hit(key);
      if (user) {
        // Mesmo contador por conta do login da API: o bloqueio é um só.
        const failures = user.failed_logins + 1;
        const lock = failures >= config.loginLockThreshold;
        loginFailed.run(lock ? 0 : failures, lock ? now() + config.loginLockMs : 0, user.id);
      }
      throw new HttpError(401, "invalid_login", M.invalidLogin);
    }
    // Só depois da senha certa: não revela quais e-mails são de administradores.
    if (user.is_admin !== 1) throw new HttpError(403, "not_admin", M.notAdmin);
    emailLogin.reset(key);
    loginFailed.run(0, 0, user.id);
    // Um token de sessão que o navegador já mandou não sobrevive ao novo login.
    sessions.end(cookieToken(request.headers.get("cookie")));
    const { token, csrf } = sessions.create(user.id, idleMs);
    audit({ userId: user.id, email: user.email }, "login", "sessão");
    return respond(
      200,
      { csrf, email: user.email, name: user.name },
      { "Set-Cookie": sessionCookie(token, Math.floor(maxMs / 1000)) },
    );
  }

  // --- Itens ---

  const itemRow = (slug: string) =>
    db
      .query(`SELECT ${ITEM_COLUMNS} FROM catalog_items WHERE slug = ?`)
      .get(slug) as ItemRow | null;

  function listItems() {
    const rows = db
      .query(`SELECT ${ITEM_COLUMNS} FROM catalog_items ORDER BY position, id`)
      .all() as ItemRow[];
    return respond(200, { items: rows.map(itemOut) });
  }

  function writeItem(item: ItemInput, mode: "insert" | "update") {
    const values = [
      item.name,
      item.description,
      item.url,
      item.scope,
      item.openMode,
      item.allowPanel ? 1 : 0,
      item.position,
      item.enabled ? 1 : 0,
      item.access,
      item.emails.length ? JSON.stringify(item.emails) : null,
      item.extensionStoreId,
      item.extensionCrxUrl,
      now(),
      item.slug,
    ];
    if (mode === "insert") {
      db.query(
        `INSERT INTO catalog_items (name, description, url, scope, open_mode, allow_panel, position,
           enabled, access, emails, extension_store_id, extension_crx_url, updated_at, slug)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(...values);
    } else {
      db.query(
        `UPDATE catalog_items SET name = ?, description = ?, url = ?, scope = ?, open_mode = ?,
           allow_panel = ?, position = ?, enabled = ?, access = ?, emails = ?,
           extension_store_id = ?, extension_crx_url = ?, updated_at = ? WHERE slug = ?`,
      ).run(...values);
    }
  }

  async function createItem(request: Request, admin: AdminSession) {
    const body = await readJson(request);
    const checked = validateItem(body);
    if (!checked.ok) throw invalid(checked.field);
    const item = checked.item;
    if (item.slug === "order") throw invalid("slug");
    if (itemRow(item.slug)) throw new HttpError(409, "duplicate", M.duplicate, "slug");
    if (body["position"] === undefined) {
      const top = db.query("SELECT COALESCE(MAX(position), 0) AS p FROM catalog_items").get() as {
        p: number;
      };
      item.position = top.p + 1;
    }
    writeItem(item, "insert");
    audit(admin, "item.create", item.slug, item.name);
    return respond(201, { item: itemOut(itemRow(item.slug) as ItemRow) });
  }

  async function updateItem(request: Request, admin: AdminSession, slug: string) {
    const before = itemRow(slug);
    if (!before) throw new HttpError(404, "not_found", M.notFound);
    const body = await readJson(request);
    if (body["slug"] !== undefined && body["slug"] !== slug) throw invalid("slug");
    // Campos que o formulário não manda ficam como estão.
    const current = itemOut(before);
    const checked = validateItem({ ...current, ...body, slug });
    if (!checked.ok) throw invalid(checked.field);
    writeItem(checked.item, "update");
    const changed = changedFields(current, checked.item);
    audit(admin, "item.update", slug, changed.join(", ") || "sem mudanças");
    return respond(200, { item: itemOut(itemRow(slug) as ItemRow) });
  }

  function deleteItem(admin: AdminSession, slug: string) {
    if (!itemRow(slug)) throw new HttpError(404, "not_found", M.notFound);
    db.query("DELETE FROM catalog_items WHERE slug = ?").run(slug);
    audit(admin, "item.delete", slug);
    return respond(200, { ok: true });
  }

  async function orderItems(request: Request, admin: AdminSession) {
    const body = await readJson(request);
    const slugs = body["slugs"];
    const existing = (db.query("SELECT slug FROM catalog_items").all() as { slug: string }[]).map(
      (row) => row.slug,
    );
    if (
      !Array.isArray(slugs) ||
      slugs.some((slug) => typeof slug !== "string" || !existing.includes(slug)) ||
      new Set(slugs).size !== slugs.length
    ) {
      throw new HttpError(400, "invalid", "Lista de serviços inválida.", "slugs");
    }
    const ordered = slugs as string[];
    // Os que ficaram de fora vão para o fim, na ordem em que já estavam.
    const rest = (
      db.query("SELECT slug FROM catalog_items ORDER BY position, id").all() as { slug: string }[]
    )
      .map((row) => row.slug)
      .filter((slug) => !ordered.includes(slug));
    const set = db.query("UPDATE catalog_items SET position = ?, updated_at = ? WHERE slug = ?");
    db.transaction(() => {
      [...ordered, ...rest].forEach((slug, index) => set.run(index + 1, now(), slug));
    })();
    audit(admin, "item.order", `${ordered.length} serviços`, ordered.join(","));
    return listItems();
  }

  async function putIcon(request: Request, admin: AdminSession, slug: string) {
    if (!itemRow(slug)) throw new HttpError(404, "not_found", M.notFound);
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > ICON_MAX_BYTES) throw new HttpError(413, "too_large", M.tooLarge);
    const bytes = new Uint8Array(await request.arrayBuffer());
    const problem = iconProblem(bytes);
    if (problem === "too_big") throw new HttpError(413, "too_large", M.tooLarge);
    if (problem) {
      throw new HttpError(400, "invalid_icon", "O ícone precisa ser PNG, JPEG ou WebP.", "icon");
    }
    const mime = avatarTypeOf(bytes) as string;
    const etag = iconEtagOf(bytes);
    db.query(
      "UPDATE catalog_items SET icon = ?, icon_mime = ?, icon_etag = ?, updated_at = ? WHERE slug = ?",
    ).run(bytes, mime, etag, now(), slug);
    audit(admin, "item.icon", slug, `${mime}, ${bytes.byteLength} bytes`);
    return respond(200, { item: itemOut(itemRow(slug) as ItemRow) });
  }

  function getIcon(slug: string) {
    const row = db
      .query(
        "SELECT icon AS data, icon_mime AS mime FROM catalog_items WHERE slug = ? AND icon IS NOT NULL",
      )
      .get(slug) as { data: Uint8Array; mime: string } | null;
    if (!row) throw new HttpError(404, "not_found", M.notFound);
    return new Response(row.data, {
      headers: { ...SECURITY_HEADERS, "Content-Type": row.mime },
    });
  }

  // --- Flags ---

  function listFlags() {
    const set = new Map(
      (
        db.query("SELECT name, value, updated_at FROM catalog_flags").all() as {
          name: string;
          value: number;
          updated_at: number;
        }[]
      ).map((row) => [row.name, row]),
    );
    return respond(200, {
      flags: FLAG_NAMES.map((name) => ({
        name,
        value: set.has(name) ? set.get(name)?.value === 1 : null,
        updatedAt: set.get(name)?.updated_at ?? null,
      })),
    });
  }

  async function putFlag(request: Request, admin: AdminSession) {
    const body = await readJson(request);
    const name = body["name"];
    const value = body["value"];
    if (typeof name !== "string" || !FLAG_NAMES.includes(name)) throw invalid("name_flag");
    if (value !== null && typeof value !== "boolean") {
      throw new HttpError(
        400,
        "invalid",
        "O valor da flag é ligado, desligado ou padrão.",
        "value",
      );
    }
    if (value === null) db.query("DELETE FROM catalog_flags WHERE name = ?").run(name);
    else {
      db.query(
        `INSERT INTO catalog_flags (name, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      ).run(name, value ? 1 : 0, now());
    }
    audit(admin, "flag.set", name, value === null ? "padrão" : value ? "ligada" : "desligada");
    return listFlags();
  }

  // --- Avisos ---

  const noticeRow = (id: number) =>
    db.query("SELECT * FROM catalog_notices WHERE id = ?").get(id) as NoticeRow | null;

  function listNotices() {
    const rows = db.query("SELECT * FROM catalog_notices ORDER BY id DESC").all() as NoticeRow[];
    return respond(200, { notices: rows.map(noticeOut) });
  }

  async function saveNotice(request: Request, admin: AdminSession, id: number | null) {
    const before = id === null ? null : noticeRow(id);
    if (id !== null && !before) throw new HttpError(404, "not_found", M.notFound);
    const body = await readJson(request);
    const base = before ? noticeOut(before) : {};
    const checked = validateNotice({ ...base, ...body });
    if (!checked.ok) throw invalid(checked.field);
    const n = checked.item;
    const values = [
      n.text,
      n.link,
      n.startsAt,
      n.endsAt,
      n.placement,
      n.access,
      n.emails.length ? JSON.stringify(n.emails) : null,
      now(),
    ];
    let savedId = id;
    if (id === null) {
      const row = db
        .query(
          `INSERT INTO catalog_notices (text, link, starts_at, ends_at, placement, access, emails, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(...values) as { id: number };
      savedId = row.id;
    } else {
      db.query(
        `UPDATE catalog_notices SET text = ?, link = ?, starts_at = ?, ends_at = ?, placement = ?,
           access = ?, emails = ?, updated_at = ? WHERE id = ?`,
      ).run(...values, id);
    }
    audit(
      admin,
      id === null ? "notice.create" : "notice.update",
      `#${savedId}`,
      n.text.slice(0, 80),
    );
    return respond(id === null ? 201 : 200, {
      notice: noticeOut(noticeRow(savedId as number) as NoticeRow),
    });
  }

  function deleteNotice(admin: AdminSession, id: number) {
    if (!noticeRow(id)) throw new HttpError(404, "not_found", M.notFound);
    db.query("DELETE FROM catalog_notices WHERE id = ?").run(id);
    audit(admin, "notice.delete", `#${id}`);
    return respond(200, { ok: true });
  }

  // --- Auditoria ---

  function listAudit(url: URL) {
    const raw = url.searchParams.get("before");
    const before = raw === null ? Number.MAX_SAFE_INTEGER : Number(raw);
    if (!Number.isInteger(before) || before < 1) {
      throw new HttpError(400, "bad_request", M.badRequest);
    }
    const rows = db
      .query(
        `SELECT id, at, email, action, target, summary FROM admin_audit
         WHERE id < ? ORDER BY id DESC LIMIT ?`,
      )
      .all(before, PAGE_SIZE + 1) as {
      id: number;
      at: number;
      email: string;
      action: string;
      target: string;
      summary: string;
    }[];
    const more = rows.length > PAGE_SIZE;
    const entries = rows.slice(0, PAGE_SIZE);
    return respond(200, { entries, next: more ? (entries[entries.length - 1]?.id ?? null) : null });
  }

  // --- Despacho ---

  async function api(request: Request, ip: string, route: string, url: URL) {
    const method = request.method;
    const write = method !== "GET" && method !== "HEAD";
    const origin = request.headers.get("origin");
    // Escrita sem Origin também é recusada: o navegador sempre manda em POST/PUT/DELETE.
    if (
      write
        ? origin !== siteOrigin(request, config.adminHost)
        : origin !== null && origin !== siteOrigin(request, config.adminHost)
    ) {
      throw new HttpError(403, "forbidden", M.forbidden);
    }
    if (method === "POST" && route === "/login") return login(request, ip);

    const admin = requireAdmin(request, write);
    if (method === "GET" && route === "/session") {
      return respond(200, { csrf: admin.csrf, email: admin.email, name: admin.name });
    }
    if (method === "POST" && route === "/logout") {
      sessions.end(cookieToken(request.headers.get("cookie")));
      audit(admin, "logout", "sessão");
      return respond(200, { ok: true }, { "Set-Cookie": clearCookie() });
    }
    if (route === "/items") {
      if (method === "GET") return listItems();
      if (method === "POST") return createItem(request, admin);
    }
    if (method === "POST" && route === "/items/order") return orderItems(request, admin);
    const icon = /^\/items\/([a-z0-9-]{2,26})\/icon$/.exec(route);
    if (icon?.[1]) {
      if (method === "PUT") return putIcon(request, admin, icon[1]);
      if (method === "GET") return getIcon(icon[1]);
    }
    const item = /^\/items\/([a-z0-9-]{2,26})$/.exec(route);
    if (item?.[1]) {
      if (method === "PUT") return updateItem(request, admin, item[1]);
      if (method === "DELETE") return deleteItem(admin, item[1]);
    }
    if (route === "/flags") {
      if (method === "GET") return listFlags();
      if (method === "PUT") return putFlag(request, admin);
    }
    if (route === "/notices") {
      if (method === "GET") return listNotices();
      if (method === "POST") return saveNotice(request, admin, null);
    }
    const notice = /^\/notices\/(\d{1,12})$/.exec(route);
    if (notice?.[1]) {
      const id = Number(notice[1]);
      if (method === "PUT") return saveNotice(request, admin, id);
      if (method === "DELETE") return deleteNotice(admin, id);
    }
    if (method === "GET" && route === "/audit") return listAudit(url);
    throw new HttpError(404, "not_found", M.notFound);
  }

  function staticPage(request: Request, route: string) {
    const entry = STATIC_FILES[route];
    if (!entry || (request.method !== "GET" && request.method !== "HEAD")) {
      return respond(404, { error: { code: "not_found", message: M.notFound } });
    }
    const body = fs.readFileSync(path.join(STATIC_DIR, entry.file));
    return new Response(request.method === "HEAD" ? null : body, {
      headers: { ...SECURITY_HEADERS, "Content-Type": entry.type },
    });
  }

  return async function handleAdmin(request, ip) {
    const url = new URL(request.url);
    // Só no host do CMS: no site principal (/wiki, /talkie...) nada disto existe.
    if (url.host.toLowerCase() !== config.adminHost.toLowerCase()) return null;
    const route = url.pathname;
    try {
      if (route.startsWith("/api/")) {
        return await api(request, ip, route.slice(4).replace(/\/+$/, "") || "/", url);
      }
      return staticPage(request, route);
    } catch (error) {
      if (error instanceof HttpError) {
        const headers: Record<string, string> =
          error.status === 401 ? { "Set-Cookie": clearCookie() } : {};
        return respond(
          error.status,
          { error: { code: error.code, message: error.message, field: error.field } },
          headers,
        );
      }
      console.error("accounts: erro inesperado no CMS", error);
      return respond(500, { error: { code: "server_error", message: M.server } });
    }
  };
}
