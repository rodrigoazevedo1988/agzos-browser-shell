// 5.5 (flag cookie_editor): regras puras do editor de cookies. Sem Electron aqui: o
// serviço (electron/cookie-editor.cjs) busca e grava com `session.cookies` da guia e usa
// estas funções para filtrar pelo site, validar e converter os formatos de arquivo.
//
// Formatos de troca:
// - JSON do Cookie-Editor (array de objetos no formato do chrome.cookies: domain,
//   expirationDate, hostOnly, httpOnly, name, path, sameSite, secure, session, storeId,
//   value);
// - Netscape (cookies.txt: domínio, subdomínios, caminho, Secure, expiração, nome, valor;
//   `#HttpOnly_` antes do domínio marca HttpOnly).

const SAME_SITE = Object.freeze(["unspecified", "no_restriction", "lax", "strict"]);
const MAX_NAME = 256;
// Limite do Chromium para nome + valor de um cookie.
const MAX_PAIR = 4096;
const MAX_PATH = 1024;
const MAX_DOMAIN = 253;
const MAX_IMPORT_BYTES = 1_000_000;
const MAX_IMPORT_COOKIES = 1000;
// 31/12/9999: depois disso a data não é uma expiração de verdade.
const MAX_EXPIRATION = 253402300799;
const NETSCAPE_HEADER = "# Netscape HTTP Cookie File";

const CONTROL = /[\x00-\x1f\x7f]/;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const HOST_LABELS =
  /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?(?:\.[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?)*$/;

/** Página da guia: só http(s), com host. null para o resto (agzos://, file://, about:). */
function pageOf(url) {
  if (typeof url !== "string") return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();
  if (!host) return null;
  return { url: parsed.href, host, secure: parsed.protocol === "https:" };
}

function isIpHost(host) {
  return IPV4.test(host) || host.includes(":") || host.startsWith("[");
}

/** Domínio do cookie sem o ponto do começo, em minúsculas. */
function bareDomain(domain) {
  return String(domain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^\./, "");
}

/** O cookie deste domínio vale para o host (o próprio host ou um domínio pai dele)? */
function domainMatches(domain, host) {
  const bare = bareDomain(domain);
  if (!bare || !host) return false;
  return host === bare || host.endsWith(`.${bare}`);
}

/** Cookie do Electron → item que a casca vê (só campos conhecidos). */
function toItem(cookie) {
  const session = cookie.session === true || typeof cookie.expirationDate !== "number";
  const item = {
    name: String(cookie.name ?? ""),
    value: String(cookie.value ?? ""),
    domain: String(cookie.domain ?? ""),
    hostOnly: cookie.hostOnly === true,
    path: String(cookie.path ?? "/"),
    secure: cookie.secure === true,
    httpOnly: cookie.httpOnly === true,
    session,
    sameSite: SAME_SITE.includes(cookie.sameSite) ? cookie.sameSite : "unspecified",
  };
  if (!session) item.expirationDate = cookie.expirationDate;
  return item;
}

/**
 * Cookies da partição que valem para o host da guia: os do próprio host (host-only ou
 * não) e os dos domínios pais. Qualquer caminho, Secure ou não (é um editor). Em ordem
 * de nome, domínio e caminho.
 */
function cookiesForHost(all, host) {
  if (!Array.isArray(all) || !host) return [];
  return all
    .filter((cookie) =>
      cookie && cookie.hostOnly
        ? bareDomain(cookie.domain) === host
        : domainMatches(cookie?.domain, host),
    )
    .map(toItem)
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        bareDomain(a.domain).localeCompare(bareDomain(b.domain)) ||
        a.path.localeCompare(b.path),
    );
}

/** Mesmo cookie (o Chromium identifica por nome, domínio, caminho e host-only). */
function sameCookie(a, b) {
  return (
    Boolean(a && b) &&
    a.name === b.name &&
    bareDomain(a.domain) === bareDomain(b.domain) &&
    (a.path || "/") === (b.path || "/") &&
    Boolean(a.hostOnly) === Boolean(b.hostOnly)
  );
}

/** Endereço que alcança o cookie (para `cookies.set` e `cookies.remove`). */
function urlOfCookie(cookie, page) {
  const host = bareDomain(cookie.domain) || page.host;
  const secure = cookie.secure === true || page.secure;
  const shown = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  return `${secure ? "https" : "http"}://${shown}${cookie.path || "/"}`;
}

function sameSiteOf(value) {
  if (value === null || value === undefined || value === "") return "unspecified";
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  if (lower === "none" || lower === "no_restriction") return "no_restriction";
  if (lower === "unspecified") return "unspecified";
  if (lower === "lax" || lower === "strict") return lower;
  return null;
}

const fail = (error, message) => ({ ok: false, error, message });

/**
 * Valida um cookie editado, criado ou importado para a página da guia e devolve os
 * detalhes para `session.cookies.set`. O domínio tem de ser o host da guia ou um pai
 * dele (nada de gravar cookie de outro site por aqui).
 */
function validateCookie(input, page, now = Date.now() / 1000) {
  if (!page) return fail("page", "Os cookies só podem ser editados em páginas http(s).");
  if (!input || typeof input !== "object") return fail("format", "Cookie inválido.");
  const name = typeof input.name === "string" ? input.name : "";
  const value = typeof input.value === "string" ? input.value : "";
  if (!name) return fail("name", "Dê um nome ao cookie.");
  if (name.length > MAX_NAME) return fail("name", "Nome longo demais.");
  if (CONTROL.test(name) || /[;=]/.test(name) || name.trim() !== name) {
    return fail(
      "name",
      "O nome não pode ter espaço nas pontas, ';', '=' nem caracteres de controle.",
    );
  }
  if (CONTROL.test(value) || value.includes(";")) {
    return fail("value", "O valor não pode ter ';' nem caracteres de controle.");
  }
  if (name.length + value.length > MAX_PAIR) {
    return fail("value", `Nome e valor passam de ${MAX_PAIR} caracteres.`);
  }

  const path = typeof input.path === "string" && input.path ? input.path : "/";
  if (!path.startsWith("/") || path.length > MAX_PATH || CONTROL.test(path) || path.includes(";")) {
    return fail("path", "O caminho começa com '/' e não pode ter ';'.");
  }

  const rawDomain = typeof input.domain === "string" ? input.domain : "";
  const domain = bareDomain(rawDomain) || page.host;
  if (domain.length > MAX_DOMAIN || (!isIpHost(domain) && !HOST_LABELS.test(domain))) {
    return fail("domain", "Domínio inválido.");
  }
  if (!domainMatches(domain, page.host)) {
    return fail("domain", `O domínio tem de ser ${page.host} ou um domínio pai dele.`);
  }
  // Em IP e em nomes sem ponto (localhost) só existe cookie do próprio host.
  const hostOnly = input.hostOnly === true || isIpHost(page.host) || !domain.includes(".") || false;
  if (hostOnly && domain !== page.host) {
    return fail("domain", "Cookie só deste host: o domínio tem de ser o da guia.");
  }

  const secure = input.secure === true;
  const httpOnly = input.httpOnly === true;
  const sameSite = sameSiteOf(input.sameSite);
  if (sameSite === null) return fail("sameSite", "SameSite inválido.");
  if (sameSite === "no_restriction" && !secure) {
    return fail("sameSite", "SameSite=None precisa de Secure.");
  }
  if (name.startsWith("__Secure-") && !secure) {
    return fail("secure", "Cookies __Secure- precisam de Secure.");
  }
  if (name.startsWith("__Host-") && (!secure || !hostOnly || path !== "/")) {
    return fail("secure", "Cookies __Host- precisam de Secure, só deste host e caminho '/'.");
  }
  if (secure && !page.secure && !isLocalHost(page.host)) {
    return fail("secure", "Secure só vale em páginas https.");
  }

  const session = input.session === true || input.expirationDate == null;
  let expirationDate;
  if (!session) {
    expirationDate = Number(input.expirationDate);
    if (!Number.isFinite(expirationDate) || expirationDate <= 0) {
      return fail("expiration", "Data de expiração inválida.");
    }
    expirationDate = Math.min(Math.floor(expirationDate), MAX_EXPIRATION);
    if (expirationDate <= now) {
      return fail("expiration", "A data de expiração já passou (para tirar o cookie, apague-o).");
    }
  }

  const cookie = { name, value, domain: hostOnly ? page.host : `.${domain}`, path, secure };
  const details = {
    url: urlOfCookie({ ...cookie, domain }, page),
    name,
    value,
    path,
    secure,
    httpOnly,
    sameSite,
  };
  if (!hostOnly) details.domain = `.${domain}`;
  if (!session) details.expirationDate = expirationDate;
  return {
    ok: true,
    details,
    cookie: {
      ...cookie,
      hostOnly,
      httpOnly,
      sameSite,
      session,
      ...(session ? {} : { expirationDate }),
    },
  };
}

/** localhost e 127.0.0.1 contam como seguros no Chromium (Secure vale em http). */
function isLocalHost(host) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    /^127\./.test(host) ||
    host === "[::1]" ||
    host === "::1"
  );
}

// --- Exportar ---

/** JSON no formato do Cookie-Editor (o do chrome.cookies). */
function toCookieEditorJson(items) {
  const list = (Array.isArray(items) ? items : []).map((item) => {
    const out = {
      domain: item.domain,
      ...(item.session ? {} : { expirationDate: item.expirationDate }),
      hostOnly: item.hostOnly === true,
      httpOnly: item.httpOnly === true,
      name: item.name,
      path: item.path || "/",
      sameSite: SAME_SITE.includes(item.sameSite) ? item.sameSite : "unspecified",
      secure: item.secure === true,
      session: item.session === true,
      storeId: null,
      value: item.value,
    };
    return out;
  });
  return `${JSON.stringify(list, null, 2)}\n`;
}

/** cookies.txt (Netscape), o formato do curl, do wget e do yt-dlp. */
function toNetscape(items) {
  const lines = [NETSCAPE_HEADER, "# Exportado pelo Agzos Browser", ""];
  for (const item of Array.isArray(items) ? items : []) {
    const bare = bareDomain(item.domain);
    const domain = item.hostOnly ? bare : `.${bare}`;
    lines.push(
      [
        `${item.httpOnly ? "#HttpOnly_" : ""}${domain}`,
        item.hostOnly ? "FALSE" : "TRUE",
        item.path || "/",
        item.secure ? "TRUE" : "FALSE",
        item.session ? "0" : String(Math.floor(item.expirationDate ?? 0)),
        item.name,
        item.value,
      ].join("\t"),
    );
  }
  return `${lines.join("\n")}\n`;
}

// --- Importar ---

/** Objeto do JSON (Cookie-Editor, EditThisCookie, chrome.cookies) → entrada da validação. */
function fromJsonObject(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const domain = typeof raw.domain === "string" ? raw.domain : "";
  const hostOnly =
    typeof raw.hostOnly === "boolean" ? raw.hostOnly : Boolean(domain) && !domain.startsWith(".");
  const expiration = raw.expirationDate ?? raw.expires ?? raw.expiry;
  const session =
    raw.session === true || expiration === undefined || expiration === null || expiration === -1;
  return {
    name: typeof raw.name === "string" ? raw.name : "",
    value: typeof raw.value === "string" ? raw.value : String(raw.value ?? ""),
    domain,
    hostOnly,
    path: typeof raw.path === "string" ? raw.path : "/",
    secure: raw.secure === true,
    httpOnly: raw.httpOnly === true,
    sameSite: raw.sameSite ?? null,
    session,
    ...(session ? {} : { expirationDate: Number(expiration) }),
  };
}

/** Uma linha do cookies.txt → entrada da validação (null: comentário, vazia ou quebrada). */
function fromNetscapeLine(line) {
  let text = line.replace(/\r$/, "");
  let httpOnly = false;
  if (text.startsWith("#HttpOnly_")) {
    httpOnly = true;
    text = text.slice("#HttpOnly_".length);
  } else if (!text.trim() || text.trimStart().startsWith("#")) return null;
  const fields = text.split("\t");
  if (fields.length === 6) fields.push("");
  if (fields.length !== 7) return { invalid: true };
  const [domain, subdomains, path, secure, expiry, name, value] = fields;
  const expires = Number(expiry);
  const session = !Number.isFinite(expires) || expires <= 0;
  return {
    name,
    value,
    domain,
    hostOnly: subdomains.toUpperCase() !== "TRUE",
    path: path || "/",
    secure: secure.toUpperCase() === "TRUE",
    httpOnly,
    sameSite: null,
    session,
    ...(session ? {} : { expirationDate: expires }),
  };
}

/**
 * Texto colado ou lido do arquivo → entradas (JSON se começar com `[` ou `{`, senão
 * Netscape). `{ ok: false }` com a mensagem quando o texto todo não serve.
 */
function parseImport(text) {
  if (typeof text !== "string" || !text.trim()) {
    return fail("empty", "Cole o JSON ou o cookies.txt para importar.");
  }
  if (Buffer.byteLength(text, "utf8") > MAX_IMPORT_BYTES) {
    return fail("size", "Arquivo grande demais (máximo de 1 MB).");
  }
  const trimmed = text.trim().replace(/^﻿/, "");
  let entries = [];
  let format;
  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    format = "json";
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return fail("format", "JSON inválido.");
    }
    const list = Array.isArray(data) ? data : Array.isArray(data?.cookies) ? data.cookies : [data];
    entries = list.map((raw) => fromJsonObject(raw) ?? { invalid: true });
  } else {
    format = "netscape";
    for (const line of trimmed.split("\n")) {
      const entry = fromNetscapeLine(line);
      if (entry) entries.push(entry);
    }
    if (!entries.some((entry) => !entry.invalid)) {
      return fail("format", "Nenhum cookie no texto (JSON ou cookies.txt).");
    }
  }
  if (entries.length > MAX_IMPORT_COOKIES) {
    return fail("size", `Cookies demais (máximo de ${MAX_IMPORT_COOKIES}).`);
  }
  return { ok: true, format, entries };
}

/**
 * O que entra e o que fica de fora numa importação para a página da guia: só cookies
 * válidos e de domínios dela (o host ou os pais). Os outros vão para `skipped` com o
 * motivo.
 */
function planImport(entries, page, now = Date.now() / 1000) {
  const valid = [];
  const skipped = [];
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (!entry || entry.invalid) {
      skipped.push({ name: "", reason: "format" });
      continue;
    }
    const checked = validateCookie(entry, page, now);
    if (checked.ok) valid.push(checked);
    else skipped.push({ name: String(entry.name ?? "").slice(0, 80), reason: checked.error });
  }
  return { valid, skipped };
}

/**
 * Antes de editar ou apagar: o que `cookies.remove(url, nome)` também levaria junto (o
 * Chromium tira todo cookie com esse nome que iria para a URL). Esses voltam depois.
 */
function collateralOf(items, target, page) {
  const url = pageOf(urlOfCookie({ ...target, domain: bareDomain(target.domain) }, page));
  if (!url) return [];
  const path = new URL(url.url).pathname;
  return (Array.isArray(items) ? items : []).filter(
    (item) =>
      item.name === target.name &&
      !sameCookie(item, target) &&
      (item.hostOnly
        ? bareDomain(item.domain) === url.host
        : domainMatches(item.domain, url.host)) &&
      (path === item.path ||
        path.startsWith(item.path.endsWith("/") ? item.path : `${item.path}/`)),
  );
}

/** Nome sugerido para o arquivo exportado. */
function exportFileName(host, format) {
  const safe =
    String(host ?? "")
      .replace(/[^a-z0-9.-]+/gi, "_")
      .slice(0, 80) || "cookies";
  return format === "netscape" ? `cookies-${safe}.txt` : `cookies-${safe}.json`;
}

module.exports = {
  SAME_SITE,
  MAX_PAIR,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_COOKIES,
  NETSCAPE_HEADER,
  pageOf,
  bareDomain,
  domainMatches,
  toItem,
  cookiesForHost,
  sameCookie,
  urlOfCookie,
  validateCookie,
  toCookieEditorJson,
  toNetscape,
  parseImport,
  planImport,
  collateralOf,
  exportFileName,
};
