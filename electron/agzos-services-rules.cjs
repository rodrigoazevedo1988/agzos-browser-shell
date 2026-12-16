// Serviços Agzos (5.5.8): regras puras do catálogo que o servidor entrega. Sem Electron,
// sem rede e sem token. A cópia do servidor fica em services/accounts/src/catalog.ts.

const { FLAG_NAMES } = require("./feature-flags.cjs");

const OPEN_MODES = Object.freeze(["pwa", "tab", "panel"]);
const PLACEMENTS = Object.freeze(["conta", "newtab"]);
const SLUG_PATTERN = /^[a-z0-9-]{2,26}$/;
const STORE_ID_PATTERN = /^[a-p]{32}$/;
const MAX_ITEMS = 50;
const MAX_NOTICES = 20;
const MATCH_LIMIT = 3;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function clean(value, max) {
  return typeof value === "string"
    ? value
        .replace(/[\r\n\t]+/g, " ")
        .trim()
        .slice(0, max)
    : "";
}

/** URL https sem credenciais, normalizada; ou null. */
function httpsUrl(value, max = 2048) {
  if (typeof value !== "string" || value.length > max) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Item do catálogo → item limpo, ou { drop: motivo }. */
function parseItem(raw) {
  if (!isObject(raw)) return { drop: "?" };
  const slug = typeof raw.slug === "string" && SLUG_PATTERN.test(raw.slug) ? raw.slug : null;
  if (!slug) return { drop: "?" };
  const name = clean(raw.name, 80);
  if (!name) return { drop: slug };
  if (!OPEN_MODES.includes(raw.openMode)) return { drop: slug };
  const locked = raw.locked === true;
  let url;
  if (raw.url !== undefined && raw.url !== null) {
    url = httpsUrl(raw.url);
    if (!url) return { drop: slug };
  } else if (!locked) {
    return { drop: slug };
  }
  let scope;
  if (raw.scope !== undefined && raw.scope !== null) {
    scope = httpsUrl(raw.scope);
    if (!scope) return { drop: slug };
  }
  let extensionCrxUrl;
  if (raw.extensionCrxUrl !== undefined && raw.extensionCrxUrl !== null) {
    extensionCrxUrl = httpsUrl(raw.extensionCrxUrl);
    if (!extensionCrxUrl) return { drop: slug };
  }
  let extensionStoreId;
  if (raw.extensionStoreId !== undefined && raw.extensionStoreId !== null) {
    if (typeof raw.extensionStoreId !== "string" || !STORE_ID_PATTERN.test(raw.extensionStoreId)) {
      return { drop: slug };
    }
    extensionStoreId = raw.extensionStoreId;
  }
  const iconEtag =
    typeof raw.iconEtag === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(raw.iconEtag)
      ? raw.iconEtag
      : undefined;
  const item = {
    slug,
    name,
    description: clean(raw.description, 300),
    openMode: raw.openMode,
    allowPanel: raw.allowPanel === true,
    locked,
    position: Number.isFinite(raw.position) ? Math.trunc(raw.position) : 0,
  };
  // Item bloqueado nunca carrega endereço, mesmo que o servidor mandasse.
  if (!locked) {
    if (url) item.url = url;
    if (scope) item.scope = scope;
    if (extensionCrxUrl) item.extensionCrxUrl = extensionCrxUrl;
    if (extensionStoreId) item.extensionStoreId = extensionStoreId;
  }
  if (iconEtag) item.iconEtag = iconEtag;
  return { item };
}

function parseNotice(raw) {
  if (!isObject(raw)) return null;
  if (!Number.isInteger(raw.id) || raw.id < 0) return null;
  const text = clean(raw.text, 300);
  if (!text || !PLACEMENTS.includes(raw.placement)) return null;
  const notice = { id: raw.id, text, placement: raw.placement };
  if (raw.link !== undefined && raw.link !== null) {
    const link = httpsUrl(raw.link);
    if (!link) return null;
    notice.link = link;
  }
  return notice;
}

/**
 * Resposta de GET /catalog → catálogo limpo. Item inválido cai sozinho (e entra em `dropped`);
 * o resto da lista segue. Corpo que não é objeto vira catálogo vazio.
 */
function parseCatalog(json) {
  const dropped = [];
  const items = [];
  const flags = {};
  const notices = [];
  if (!isObject(json)) return { items, flags, notices, version: "", dropped };
  const seen = new Set();
  const list = Array.isArray(json.items) ? json.items.slice(0, MAX_ITEMS) : [];
  for (const raw of list) {
    const parsed = parseItem(raw);
    if (parsed.drop || seen.has(parsed.item.slug)) {
      dropped.push(parsed.drop ?? parsed.item.slug);
      continue;
    }
    seen.add(parsed.item.slug);
    items.push(parsed.item);
  }
  items.sort((a, b) => a.position - b.position);
  if (isObject(json.flags)) {
    for (const name of FLAG_NAMES) {
      if (typeof json.flags[name] === "boolean") flags[name] = json.flags[name];
    }
  }
  const rawNotices = Array.isArray(json.notices) ? json.notices.slice(0, MAX_NOTICES) : [];
  for (const raw of rawNotices) {
    const notice = parseNotice(raw);
    if (notice) notices.push(notice);
    else dropped.push(`aviso:${isObject(raw) ? String(raw.id) : "?"}`);
  }
  // O servidor manda o ETag do catálogo (texto) como versão.
  const version = typeof json.version === "string" && json.version.length <= 64 ? json.version : "";
  return { items, flags, notices, version, dropped };
}

/** Dados de exibição para a casca: nada de URL de extensão, token ou endereço bruto. */
function displayItem(item, { iconDataUrl = null, installed = false } = {}) {
  return {
    slug: item.slug,
    name: item.name,
    description: item.description,
    icon:
      typeof iconDataUrl === "string" && iconDataUrl.startsWith("data:image/") ? iconDataUrl : null,
    openMode: item.openMode,
    allowPanel: item.allowPanel === true,
    locked: item.locked === true,
    hasExtension: Boolean(item.extensionStoreId || item.extensionCrxUrl),
    installed: installed === true,
  };
}

/** Manifesto no formato que `parseManifest` (electron/pwa.cjs) lê, vindo do catálogo. */
function manifestFromCatalog(item) {
  if (!item || item.locked || typeof item.url !== "string") return null;
  const start = httpsUrl(item.url);
  if (!start) return null;
  const scope = (item.scope && httpsUrl(item.scope)) || new URL(".", start).href;
  const manifest = {
    name: item.name,
    short_name: item.name.slice(0, 40),
    start_url: start,
    scope,
    id: start,
    display: "standalone",
    agzosService: item.slug,
    icons: [],
  };
  if (typeof item.icon === "string" && item.icon.startsWith("data:image/png")) {
    manifest.icons.push({ src: item.icon, sizes: "256x256", type: "image/png", purpose: "any" });
  }
  return manifest;
}

/**
 * Slug do único item liberado do catálogo que corresponde a um app instalado (manifesto próprio
 * do site): mesma origem e o endereço do item dentro do escopo do app (ou o início do app dentro
 * do escopo do item). Vence o escopo mais longo; empate entre slugs diferentes → null.
 */
function serviceForApp(items, { startUrl, scope } = {}) {
  if (!Array.isArray(items)) return null;
  let start;
  let appScope;
  try {
    start = new URL(startUrl);
    appScope = new URL(scope || startUrl);
  } catch {
    return null;
  }
  let best = null;
  let bestLength = -1;
  let tie = false;
  for (const item of items) {
    if (!isObject(item) || item.locked === true || typeof item.url !== "string") continue;
    let url;
    let itemScope;
    try {
      url = new URL(item.url);
      itemScope = new URL(item.scope || new URL(".", url).href);
    } catch {
      continue;
    }
    if (url.origin !== start.origin || itemScope.origin !== start.origin) continue;
    if (!url.href.startsWith(appScope.href) && !start.href.startsWith(itemScope.href)) continue;
    const length = itemScope.href.length;
    if (length > bestLength) {
      best = item.slug;
      bestLength = length;
      tie = false;
    } else if (length === bestLength && item.slug !== best) {
      tie = true;
    }
  }
  return best && !tie ? best : null;
}

const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** Busca da barra de endereço: começo do nome ou do slug, sem acento, até 3. */
function matchServices(input, items) {
  const query = fold(input);
  if (!query || !Array.isArray(items)) return [];
  const found = [];
  for (const item of items) {
    if (fold(item.name).startsWith(query) || String(item.slug).startsWith(query)) found.push(item);
    if (found.length >= MATCH_LIMIT) break;
  }
  return found;
}

const REFRESH_MIN_MS = 30 * 1000;

/** Limite de buscas pedidas pela casca: uma a cada 30 s por chave (e-mail da conta). */
function createRefreshThrottle({ now = Date.now, minMs = REFRESH_MIN_MS } = {}) {
  const last = new Map();
  return {
    allow(key) {
      const id = String(key ?? "");
      const at = now();
      const before = last.get(id);
      if (before !== undefined && at - before < minMs) return false;
      last.clear();
      last.set(id, at);
      return true;
    },
  };
}

module.exports = {
  REFRESH_MIN_MS,
  createRefreshThrottle,
  MATCH_LIMIT,
  OPEN_MODES,
  PLACEMENTS,
  SLUG_PATTERN,
  displayItem,
  manifestFromCatalog,
  matchServices,
  parseCatalog,
  serviceForApp,
};
