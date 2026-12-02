// Bloqueio real de anúncios e rastreadores (NAV-001). Dois motores do
// @ghostery/adblocker: "ads" (EasyList, EasyList Brasil e as listas do uBlock Origin, com
// CSS de ocultação e scriptlets) e "privacy" (EasyPrivacy + privacidade do uBO). As listas
// são baixadas no primeiro uso e renovadas a cada 24 h, compiladas numa worker thread e guardadas
// em cache em userData/adblock/.
// 5.4.0: terceiro motor, "cookies" (EasyList Cookie + avisos de cookies do uBO), só com a
// opção "Ocultar avisos de cookies" ligada; ele vale mesmo com o escudo desligado e tem as
// próprias exceções por site (`cookies.allowedHosts`).
const fs = require("node:fs");
const path = require("node:path");
const { Worker } = require("node:worker_threads");

const VENDOR_FILE = path.join(__dirname, "adblocker.vendor.cjs");
const WORKER_FILE = path.join(__dirname, "adblock-worker.cjs");
// As regras do YouTube mudam quase toda semana: listas com mais de 24 h são renovadas.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 30 * 60 * 1000;
const EMIT_DELAY_MS = 200;
const MAX_HOSTS_PER_PAGE = 200;

// Listas oficiais do uBlock Origin (uAssets): trazem as regras do YouTube (scriptlets
// json-prune, trusted-replace-* contra o anúncio inserido pelo servidor…). Anúncio de
// vídeo vem do mesmo servidor do vídeo e não dá para barrar só por rede. As regras do
// YouTube mudam quase toda semana; o espelho do Ghostery atrasa, então as listas vêm
// direto do uBO. O código dos scriptlets vem do resources.json do Ghostery (formato que
// o motor entende; os nomes batem com os usados nas listas).
const UBO = "https://raw.githubusercontent.com/uBlockOrigin/uAssets/master/filters";
const GHOSTERY =
  "https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets";
const DEFAULT_LISTS = {
  ads: [
    "https://raw.githubusercontent.com/easylist/easylist/gh-pages/easylist.txt",
    "https://raw.githubusercontent.com/easylistbrasil/easylistbrasil/filtro/easylistbrasil.txt",
    `${UBO}/filters.txt`,
    `${UBO}/filters-2020.txt`,
    `${UBO}/filters-2021.txt`,
    `${UBO}/filters-2022.txt`,
    `${UBO}/filters-2023.txt`,
    `${UBO}/filters-2024.txt`,
    `${UBO}/filters-2025.txt`,
    `${UBO}/filters-2026.txt`,
    `${UBO}/quick-fixes.txt`,
    `${UBO}/unbreak.txt`,
    `${UBO}/badware.txt`,
    `${GHOSTERY}/peter-lowe/serverlist.txt`,
  ],
  privacy: [
    "https://raw.githubusercontent.com/easylist/easylist/gh-pages/easyprivacy.txt",
    `${UBO}/privacy.txt`,
  ],
  // 5.4.0: avisos de cookies (banners de consentimento), como o Vivaldi. Baixadas e
  // compiladas só quando a opção está ligada.
  cookies: [`${GHOSTERY}/easylist/easylist-cookie.txt`, `${UBO}/annoyances-cookies.txt`],
  // Código dos scriptlets e dos redirecionamentos (+js(...), $redirect=...).
  resources: `${GHOSTERY}/ublock-origin/resources.json`,
};
const CATEGORY_LABEL = { ads: "Anúncios", privacy: "Rastreadores", cookies: "Avisos de cookies" };
// Verifica rastreadores primeiro: o mesmo host costuma estar nas duas listas.
const CATEGORY_ORDER = ["privacy", "ads"];
const ALL_CATEGORIES = [...CATEGORY_ORDER, "cookies"];

// resourceType do Electron → tipo de requisição do motor.
const REQUEST_TYPES = {
  mainFrame: "main_frame",
  subFrame: "sub_frame",
  stylesheet: "stylesheet",
  script: "script",
  image: "image",
  font: "font",
  object: "object",
  xhr: "xmlhttprequest",
  ping: "ping",
  cspReport: "csp_report",
  media: "media",
  webSocket: "websocket",
  other: "other",
};

function requestTypeOf(resourceType) {
  return REQUEST_TYPES[resourceType] ?? "other";
}

/** Mesmo formato de `hostOf` do renderer (sem "www."): é a chave de "pausar neste site". */
function siteHostOf(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// Login nunca passa pelo filtro: o antifraude do Google usa a própria telemetria
// (play.google.com/log, google.com/gen_204…) para avaliar o navegador, e sem ela recusa
// o login ("navegador não seguro"). Vale para a página de login e para quem ela chama.
// Provedores de identidade conhecidos (o domínio inteiro é tratado como login).
const AUTH_DOMAINS = [
  "accounts.google.com",
  "accounts.youtube.com",
  "myaccount.google.com",
  "appleid.apple.com",
  "idmsa.apple.com",
  "login.microsoftonline.com",
  "login.microsoft.com",
  "login.live.com",
  "account.live.com",
  "okta.com",
  "oktapreview.com",
  "auth0.com",
  "onelogin.com",
  "duosecurity.com",
  "amazoncognito.com",
  "clerk.accounts.dev",
  "sso.acesso.gov.br",
];
// Subdomínios que por convenção só servem login/SSO (login.site.com, auth.site.com…).
const AUTH_SUBDOMAIN =
  /^(accounts?|login|logon|signin|sign-in|auth|oauth|sso|id|identity|secure-login)\./i;
// Caminhos de login em qualquer site (facebook.com/login, github.com/login/oauth…).
const AUTH_PATH =
  /^\/(?:[\w-]+\/)?(?:login|log-in|logon|signin|sign-in|signup|oauth2?|authorize|auth|sso|saml2?|openid|session|sessions|account\/login|u\/login|v\d\/signin)(?:[/?#.]|$)/i;

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

function isAuthHost(hostname) {
  if (hostname === null) return false;
  if (AUTH_DOMAINS.some((auth) => hostname === auth || hostname.endsWith(`.${auth}`))) return true;
  return AUTH_SUBDOMAIN.test(hostname);
}

/**
 * URL de login/SSO: nenhum recurso do Agzos mexe nela (filtro de rede, scriptlets, CSS,
 * leitura do DOM). Antifraudes de login (Google, Microsoft…) recusam o navegador quando
 * a própria telemetria some ou o ambiente da página muda.
 */
function isAuthUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    return isAuthHost(parsed.hostname) || AUTH_PATH.test(parsed.pathname);
  } catch {
    return false;
  }
}

/** Página de login ou requisição para um serviço de conta: nunca bloqueia. */
function isAuthFlow(pageUrl, requestUrl) {
  return isAuthUrl(pageUrl) || isAuthHost(hostnameOf(requestUrl));
}

// 5.3.0: recursos que uma regra das listas pega mas sem os quais o site quebra. Cada item
// é um host (e subdomínios) mais um caminho exato; nada mais do site é liberado.
// - Globoplay/g1/ge: a "Player API" da Globo baixa as configurações do player em
//   s3.glbimg.com/v1/AUTH_<conta>/web/settings/<canal>/settings.min.js. A EasyList Brasil
//   tem `||glbimg.com^*/settings.min.js`: com ele a Player API tenta de novo para sempre
//   ("settings.min.js load error. Retrying to load ...") e o player nunca abre. Ver
//   docs/globoplay-drm.md.
const UNBREAK_REQUESTS = [
  {
    host: "glbimg.com",
    path: /^\/v1\/AUTH_[0-9a-f]+\/web\/settings\/[\w.-]+\/settings\.min\.js$/,
  },
];

/** A requisição é um recurso que o site precisa para funcionar (ver UNBREAK_REQUESTS)? */
function isUnbreakRequest(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const host = parsed.hostname;
  return UNBREAK_REQUESTS.some(
    (rule) =>
      (host === rule.host || host.endsWith(`.${rule.host}`)) && rule.path.test(parsed.pathname),
  );
}

function isAllowedSite(config, pageUrl) {
  if (!config.enabled) return true;
  if (isAuthUrl(pageUrl)) return true;
  const host = siteHostOf(pageUrl);
  return host !== null && config.pausedHosts.has(host);
}

/**
 * 5.4.0: o motor de avisos de cookies vale nesta página? Opção ligada, http(s), fora do
 * login e o site não está nas exceções. Independe do escudo de anúncios.
 */
function cookieNoticesApply(config, pageUrl) {
  const cookies = config.cookies;
  if (!cookies?.enabled) return false;
  if (isAuthUrl(pageUrl)) return false;
  const host = siteHostOf(pageUrl);
  return host !== null && !cookies.allowedHosts.has(host);
}

/**
 * 5.4.0: prefs da casca → config do motor de cookies. `cookieNotices` (padrão desligado) e
 * `cookieNoticeHosts` (sites onde os avisos aparecem); a flag desligada desliga tudo.
 */
function cookieConfigOf(prefs, flagOn) {
  const hosts = Array.isArray(prefs?.cookieNoticeHosts)
    ? prefs.cookieNoticeHosts.filter((host) => typeof host === "string" && host.length > 0)
    : [];
  return {
    enabled: flagOn !== false && prefs?.cookieNotices === true,
    allowedHosts: [...new Set(hosts)],
  };
}

function listsFromEnv(value) {
  if (!value) return DEFAULT_LISTS;
  try {
    const parsed = JSON.parse(value);
    const pick = (key) =>
      Array.isArray(parsed[key]) ? parsed[key].filter((url) => typeof url === "string") : [];
    const resources = typeof parsed.resources === "string" ? parsed.resources : null;
    return { ads: pick("ads"), privacy: pick("privacy"), cookies: pick("cookies"), resources };
  } catch {
    return DEFAULT_LISTS;
  }
}

function today() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function createAdblock({
  userDataDir,
  database,
  fetchText,
  emitPage,
  emitStats,
  lists,
  onEnginesChanged = () => {},
}) {
  let vendor = null;
  try {
    vendor = require(VENDOR_FILE);
  } catch {
    // Sem o bundle (dev sem `desktop:build`): a casca funciona, só não bloqueia.
  }

  const listUrls = lists ?? DEFAULT_LISTS;
  const listsKey = JSON.stringify(listUrls);
  const cacheDir = path.join(userDataDir, "adblock");
  const metaFile = path.join(cacheDir, "meta.json");
  const engines = {};
  const config = {
    enabled: true,
    pausedHosts: new Set(),
    cookies: { enabled: false, allowedHosts: new Set() },
  };
  let started = false;
  // tabId → { hosts: Map<"categoria|host", { host, category }>, count }
  const pages = new Map();
  const pendingEmits = new Map();
  let updatedAt = null;
  let updating = null;
  let retryTimer = null;
  let stats = { day: today(), count: 0 };
  let statsTimer = null;

  const storedStats = database?.getMeta("adblockStats");
  if (storedStats && storedStats.day === today() && Number.isFinite(storedStats.count)) {
    stats = { day: storedStats.day, count: storedStats.count };
  }

  function loadCache() {
    if (!vendor) return false;
    try {
      const meta = JSON.parse(fs.readFileSync(metaFile, "utf8"));
      if (meta.engineVersion !== vendor.ENGINE_VERSION || meta.listsKey !== listsKey) return false;
      const loaded = {};
      for (const category of ALL_CATEGORIES) {
        const file = path.join(cacheDir, `${category}.bin`);
        if (!fs.existsSync(file)) continue;
        loaded[category] = vendor.FiltersEngine.deserialize(new Uint8Array(fs.readFileSync(file)));
      }
      Object.assign(engines, loaded);
      updatedAt = meta.updatedAt;
      return true;
    } catch {
      return false;
    }
  }

  function compile(texts, resources) {
    return new Promise((resolve, reject) => {
      const worker = new Worker(WORKER_FILE, { workerData: { lists: texts, resources } });
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", (code) => {
        if (code !== 0) reject(new Error(`worker saiu com código ${code}`));
      });
    });
  }

  // Avisos de cookies ligados mas o motor ainda não existe (primeira vez que liga).
  const cookiesMissing = () =>
    config.cookies.enabled && !engines.cookies && (listUrls.cookies ?? []).length > 0;

  /**
   * `only: ["cookies"]` compila só o motor de cookies (ao ligar a opção) sem renovar os
   * outros; sem `only` renova tudo o que está em uso.
   */
  async function update({ only = null } = {}) {
    if (!vendor) return false;
    if (updating) return updating;
    updating = (async () => {
      try {
        const categories = only ?? (config.cookies.enabled ? ALL_CATEGORIES : CATEGORY_ORDER);
        const texts = {};
        for (const category of categories) {
          const urls = listUrls[category] ?? [];
          texts[category] = await Promise.all(urls.map((url) => fetchText(url)));
        }
        const resources = listUrls.resources ? await fetchText(listUrls.resources) : null;
        const compiled = await compile(texts, resources);
        fs.mkdirSync(cacheDir, { recursive: true });
        for (const category of categories) {
          if (!compiled[category]) continue;
          const bytes = new Uint8Array(compiled[category]);
          fs.writeFileSync(path.join(cacheDir, `${category}.bin`), bytes);
          engines[category] = vendor.FiltersEngine.deserialize(bytes);
        }
        if (!only) {
          updatedAt = Date.now();
          fs.writeFileSync(
            metaFile,
            JSON.stringify({ engineVersion: vendor.ENGINE_VERSION, listsKey, updatedAt }),
          );
        }
        emitStats(statsInfo());
        onEnginesChanged();
        return true;
      } catch (error) {
        console.error("Agzos: não foi possível atualizar as listas de filtros.", error);
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void update(), RETRY_MS);
        retryTimer.unref?.();
        return false;
      } finally {
        updating = null;
      }
    })();
    // A opção pode ter sido ligada durante uma atualização que não incluía os cookies.
    void updating.then((ok) => {
      if (ok && started && cookiesMissing()) void update({ only: ["cookies"] });
    });
    return updating;
  }

  let ageTimer = null;
  const stale = () => !updatedAt || Date.now() - updatedAt > MAX_AGE_MS;

  function start() {
    started = true;
    const cached = loadCache();
    if (!cached || stale()) void update();
    else if (cookiesMissing()) void update({ only: ["cookies"] });
    // Navegador fica aberto por dias: confere a idade das listas de hora em hora.
    ageTimer = setInterval(
      () => {
        if (stale()) void update();
      },
      60 * 60 * 1000,
    );
    ageTimer.unref?.();
  }

  function flushStats() {
    statsTimer = null;
    database?.setMeta("adblockStats", stats);
  }

  function countBlocked(tabId, url, category) {
    if (stats.day !== today()) stats = { day: today(), count: 0 };
    stats.count += 1;
    if (!statsTimer) {
      statsTimer = setTimeout(flushStats, 2000);
      statsTimer.unref?.();
    }
    if (tabId == null) return;
    const page = pages.get(tabId) ?? { hosts: new Map(), count: 0 };
    pages.set(tabId, page);
    page.count += 1;
    const host = siteHostOf(url) ?? "desconhecido";
    const key = `${category}|${host}`;
    if (!page.hosts.has(key) && page.hosts.size < MAX_HOSTS_PER_PAGE) {
      page.hosts.set(key, { host, category: CATEGORY_LABEL[category] });
    }
    scheduleEmit(tabId);
  }

  function pageInfo(tabId) {
    const page = pages.get(tabId);
    return {
      count: page?.count ?? 0,
      trackers: page ? [...page.hosts.values()] : [],
    };
  }

  function scheduleEmit(tabId) {
    if (pendingEmits.has(tabId)) return;
    pendingEmits.set(
      tabId,
      setTimeout(() => {
        pendingEmits.delete(tabId);
        emitPage(tabId, pageInfo(tabId));
        emitStats(statsInfo());
      }, EMIT_DELAY_MS),
    );
  }

  function statsInfo() {
    if (stats.day !== today()) stats = { day: today(), count: 0 };
    return { today: stats.count, updatedAt, ready: Object.keys(engines).length > 0 };
  }

  /**
   * Decide uma requisição. `pageUrl` é a URL da aba (allowlist); `tabId` só serve para a
   * contagem. Devolve true se deve ser cancelada.
   */
  function decide({ url, resourceType, pageUrl, sourceUrl, tabId }) {
    if (resourceType === "mainFrame") return null;
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      if (!url.startsWith("ws://") && !url.startsWith("wss://")) return null;
    }
    if (!vendor) return null;
    const page = pageUrl ?? sourceUrl ?? "";
    const categories = isAllowedSite(config, page) ? [] : [...CATEGORY_ORDER];
    if (engines.cookies && cookieNoticesApply(config, page)) categories.push("cookies");
    if (!categories.length) return null;
    if (isAuthFlow(sourceUrl ?? "", url)) return null;
    if (isUnbreakRequest(url)) return null;
    const request = vendor.Request.fromRawDetails({
      url,
      type: requestTypeOf(resourceType),
      sourceUrl: sourceUrl || pageUrl || "",
    });
    for (const category of categories) {
      const engine = engines[category];
      if (!engine) continue;
      const result = engine.match(request);
      if (!result.match) continue;
      countBlocked(tabId, url, category);
      // $redirect também cancela: o Chromium recusa redirecionar subrecursos para data:
      // (o substituto do uBO precisaria de um protocolo próprio).
      return { cancel: true };
    }
    return null;
  }

  /** Scriptlets (+js) da página, para rodar no mundo da página antes dos scripts dela. */
  // Funções de scriptlet que o uBO roda no mundo isolado (replace-node-text, remove-node-
  // text…). No mundo da página elas batem nos Trusted Types do YouTube e falham caladas.
  const isolatedCache = new WeakMap();
  function isolatedNames(engine) {
    const cached = isolatedCache.get(engine);
    if (cached) return cached;
    const names = new Set();
    for (const scriptlet of engine.resources?.scriptlets ?? []) {
      const match = /^function\s+([\w$]+)/.exec(scriptlet.body ?? "");
      if (match && scriptlet.executionWorld === "ISOLATED") names.add(match[1]);
    }
    isolatedCache.set(engine, names);
    return names;
  }

  /** Motores cosméticos (CSS e scriptlets) que valem nesta página. */
  function cosmeticEngines(pageUrl) {
    if (!vendor || !/^https?:\/\//.test(pageUrl)) return [];
    const list = [];
    if (engines.ads && !isAllowedSite(config, pageUrl)) list.push(engines.ads);
    if (engines.cookies && cookieNoticesApply(config, pageUrl)) list.push(engines.cookies);
    return list;
  }

  /**
   * Scriptlets (+js) da página, separados pelo mundo em que o uBO os roda: `main` (mundo da
   * página) e `isolated` (mundo isolado, que enxerga o DOM mas não os scripts da página).
   */
  function scriptletsFor(pageUrl) {
    const result = { main: [], isolated: [] };
    for (const engine of cosmeticEngines(pageUrl)) {
      try {
        const hostname = new URL(pageUrl).hostname;
        const { scripts } = engine.getCosmeticsFilters({
          url: pageUrl,
          hostname,
          domain: domainOf(hostname),
          getBaseRules: false,
          getInjectionRules: true,
          getExtendedRules: false,
          getRulesFromHostname: true,
          getRulesFromDOM: false,
        });
        if (!Array.isArray(scripts)) continue;
        const isolated = isolatedNames(engine);
        for (const script of scripts) {
          // O scriptlet principal é o `;(function nome(...` no fim do texto gerado.
          const name = /;\(function ([\w$]+)\(/.exec(script)?.[1];
          (name && isolated.has(name) ? result.isolated : result.main).push(script);
        }
      } catch {
        // Motor com problema nesta página: segue com os outros.
      }
    }
    return result;
  }

  /**
   * CSS de ocultação para a página (vazio se o escudo não vale aqui). `dom` traz as
   * classes/ids/links da página: os filtros genéricos (`##.anuncio`) casam por eles.
   * `base: false` pede só as regras do DOM (segunda passada, depois do load).
   */
  function cosmeticCss(pageUrl, dom = null, { base = true } = {}) {
    const list = (value) =>
      Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
    const parts = [];
    for (const engine of cosmeticEngines(pageUrl)) {
      try {
        const hostname = new URL(pageUrl).hostname;
        const { styles } = engine.getCosmeticsFilters({
          url: pageUrl,
          hostname,
          domain: domainOf(hostname),
          classes: list(dom?.classes),
          ids: list(dom?.ids),
          hrefs: list(dom?.hrefs),
          getBaseRules: base,
          getInjectionRules: false,
          getExtendedRules: false,
          getRulesFromHostname: base,
          getRulesFromDOM: dom !== null,
        });
        if (styles) parts.push(styles);
      } catch {
        // Motor com problema nesta página: segue com os outros.
      }
    }
    return parts.join("\n");
  }

  return {
    start,
    update,
    decide,
    /**
     * O adblock mexe nesta página? (escudo ligado e site não pausado, ou avisos de cookies
     * ligados e site sem exceção; nunca no login)
     */
    appliesTo: (pageUrl) =>
      Boolean(vendor) &&
      (!isAllowedSite(config, pageUrl) ||
        (Boolean(engines.cookies) && cookieNoticesApply(config, pageUrl))),
    shouldBlock: (details) => decide(details) !== null,
    scriptletsFor,
    cosmeticCss,
    statsInfo,
    pageInfo,
    available: () => vendor !== null,
    setConfig({ enabled, pausedHosts, cookies }) {
      if (typeof enabled === "boolean") config.enabled = enabled;
      if (Array.isArray(pausedHosts)) {
        config.pausedHosts = new Set(pausedHosts.filter((host) => typeof host === "string"));
      }
      if (cookies && typeof cookies === "object") {
        if (typeof cookies.enabled === "boolean") config.cookies.enabled = cookies.enabled;
        if (Array.isArray(cookies.allowedHosts)) {
          config.cookies.allowedHosts = new Set(
            cookies.allowedHosts.filter((host) => typeof host === "string"),
          );
        }
      }
      // Ligou agora e o motor não existe: baixa e compila só as listas de cookies.
      if (started && !updating && cookiesMissing()) void update({ only: ["cookies"] });
    },
    /** Navegação nova na aba: a contagem por página recomeça. */
    resetPage(tabId) {
      pages.delete(tabId);
      clearTimeout(pendingEmits.get(tabId));
      pendingEmits.delete(tabId);
      emitPage(tabId, pageInfo(tabId));
    },
    forgetTab(tabId) {
      pages.delete(tabId);
      clearTimeout(pendingEmits.get(tabId));
      pendingEmits.delete(tabId);
    },
    close() {
      clearTimeout(retryTimer);
      clearInterval(ageTimer);
      if (statsTimer) {
        clearTimeout(statsTimer);
        flushStats();
      }
    },
  };
}

// Roda num mundo isolado da página (a página não enxerga nem altera). Limites evitam
// custo alto em páginas enormes.
const COLLECT_DOM_SOURCE = `(() => {
  const classes = new Set(), ids = new Set(), hrefs = new Set();
  const nodes = document.querySelectorAll("[class],[id],a[href]");
  for (let i = 0; i < nodes.length && i < 20000; i++) {
    const node = nodes[i];
    if (node.id) ids.add(node.id);
    if (typeof node.className === "string") {
      for (const name of node.className.split(/\\s+/)) if (name) classes.add(name);
    }
    if (node.tagName === "A" && hrefs.size < 2000) hrefs.add(node.href);
  }
  return { classes: [...classes].slice(0, 10000), ids: [...ids].slice(0, 5000), hrefs: [...hrefs] };
})()`;

// Domínio registrável aproximado (sem lista de sufixos públicos): basta para os
// filtros cosméticos por domínio, que casam também por hostname.
function domainOf(hostname) {
  const parts = hostname.split(".");
  if (parts.length <= 2) return hostname;
  const secondLevel = parts.at(-2);
  const twoPartSuffix = ["com", "net", "org", "gov", "edu", "co"].includes(secondLevel);
  return parts.slice(twoPartSuffix ? -3 : -2).join(".");
}

module.exports = {
  createAdblock,
  requestTypeOf,
  siteHostOf,
  isAllowedSite,
  cookieNoticesApply,
  cookieConfigOf,
  isAuthFlow,
  isAuthUrl,
  isUnbreakRequest,
  AUTH_PATH_SOURCE: AUTH_PATH.source,
  listsFromEnv,
  domainOf,
  DEFAULT_LISTS,
  COLLECT_DOM_SOURCE,
};
