// Serviços Agzos (5.5.8): catálogo no processo principal. Busca GET /catalog com o token da
// conta (que nunca sai daqui), valida pelas regras puras, guarda o último catálogo bom na meta
// `agzosCatalog` (preso ao e-mail) e entrega à casca só dados de exibição.

const { displayItem, parseCatalog } = require("./agzos-services-rules.cjs");

const META_KEY = "agzosCatalog";
const REFRESH_MS = 60 * 60 * 1000;
const OFFLINE = "Sem conexão com o servidor. Mostrando a última lista salva.";

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function sameFlags(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) if (a[key] !== b[key]) return false;
  return true;
}

/**
 * account: { state(), authedRequest(method, route, { headers, reply }) }
 * fetchIcon({ slug, etag }) → Promise<data URL PNG | null> (recodifica no main)
 * onChange({ flags }) é chamado quando a lista mostrada ou as flags remotas mudam.
 */
function createAgzosServices({
  account,
  database,
  fetchIcon = async () => null,
  now = Date.now,
  onChange = () => {},
  installed = () => false,
  enabled = () => true,
  intervalMs = REFRESH_MS,
  log = (message) => console.log(message),
}) {
  let running = null;
  let runningEmail = null;
  let timer = null;

  function stored() {
    const value = database?.getMeta?.(META_KEY);
    if (!isObject(value) || !isObject(value.catalog) || !Array.isArray(value.catalog.items)) {
      return null;
    }
    return value;
  }

  /** Cache só vale para quem está logado com o mesmo e-mail. */
  function cacheFor(state) {
    if (!state?.loggedIn) return null;
    const cache = stored();
    return cache && cache.email === state.email ? cache : null;
  }

  function list() {
    const state = account.state();
    const cache = cacheFor(state);
    if (!cache)
      return { items: [], notices: [], fetchedAt: null, loggedIn: Boolean(state?.loggedIn) };
    const icons = isObject(cache.icons) ? cache.icons : {};
    return {
      items: cache.catalog.items.map((item) =>
        displayItem(item, {
          iconDataUrl: icons[item.slug] ?? null,
          installed: installed(item.slug),
        }),
      ),
      notices: cache.catalog.notices ?? [],
      fetchedAt: typeof cache.fetchedAt === "number" ? cache.fetchedAt : null,
      loggedIn: true,
    };
  }

  /** Item bruto (com URL), só para o main abrir/instalar. */
  function item(slug) {
    const cache = cacheFor(account.state());
    const found = cache?.catalog.items.find((entry) => entry.slug === slug);
    if (!found) return null;
    const icon = isObject(cache.icons) ? (cache.icons[slug] ?? null) : null;
    return { ...found, icon };
  }

  function remoteFlags() {
    const cache = cacheFor(account.state());
    return cache && isObject(cache.catalog.flags) ? { ...cache.catalog.flags } : {};
  }

  async function iconsOf(catalog, previous) {
    const icons = {};
    const etags = {};
    const before = previous && isObject(previous.icons) ? previous.icons : {};
    const beforeEtags = previous && isObject(previous.iconEtags) ? previous.iconEtags : {};
    for (const entry of catalog.items) {
      if (!entry.iconEtag) continue;
      if (before[entry.slug] && beforeEtags[entry.slug] === entry.iconEtag) {
        icons[entry.slug] = before[entry.slug];
        etags[entry.slug] = entry.iconEtag;
        continue;
      }
      let dataUrl = null;
      try {
        dataUrl = await fetchIcon({ slug: entry.slug, etag: entry.iconEtag });
      } catch {
        dataUrl = null;
      }
      if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) {
        icons[entry.slug] = dataUrl;
        etags[entry.slug] = entry.iconEtag;
      } else if (before[entry.slug]) {
        // Falha ao baixar: o ícone anterior segue até a próxima tentativa.
        icons[entry.slug] = before[entry.slug];
      }
    }
    return { icons, iconEtags: etags };
  }

  async function run() {
    const state = account.state();
    if (!state?.loggedIn) return { ok: false, error: "Entre na conta Agzos para ver os serviços." };
    const cache = cacheFor(state);
    const headers = {};
    if (cache?.etag) headers["If-None-Match"] = cache.etag;
    let result;
    try {
      result = await account.authedRequest("GET", "/catalog", { headers, reply: "json" });
    } catch {
      return { ok: false, error: OFFLINE };
    }
    if (!result?.ok) return { ok: false, error: result?.error || OFFLINE };
    // A conta pode ter trocado durante o pedido: a resposta é da conta antiga, descarta.
    if (account.state()?.email !== state.email) return { ok: false, error: "account-changed" };
    if (result.status === 304) {
      if (cache) database.setMeta(META_KEY, { ...cache, fetchedAt: now() });
      // "Atualizado há X" muda na tela; as flags não mudaram.
      onChange({ flags: false });
      return { ok: true };
    }
    if (!isObject(result.data)) return { ok: false, error: OFFLINE };
    const catalog = parseCatalog(result.data);
    if (catalog.dropped.length) {
      log(`Agzos: serviços: itens descartados do catálogo: ${catalog.dropped.join(", ")}.`);
    }
    const before = remoteFlags();
    const { icons, iconEtags } = await iconsOf(catalog, cache);
    if (account.state()?.email !== state.email) return { ok: false, error: "account-changed" };
    const { dropped: _dropped, ...kept } = catalog;
    database.setMeta(META_KEY, {
      email: state.email,
      version: catalog.version,
      etag: typeof result.etag === "string" ? result.etag : null,
      catalog: kept,
      icons,
      iconEtags,
      fetchedAt: now(),
    });
    onChange({ flags: !sameFlags(before, catalog.flags) });
    return { ok: true };
  }

  function refresh() {
    // Flag desligada pelo usuário: nem catálogo nem ícones são buscados.
    if (!enabled()) return Promise.resolve({ ok: false, error: "disabled" });
    const email = account.state()?.email ?? null;
    // Pedido em andamento de outra conta não serve: a resposta dele será descartada.
    if (running && runningEmail === email) return running;
    const previous = running;
    const start = async () => {
      if (previous) await previous.catch(() => {});
      let result = await run().catch(() => ({ ok: false, error: OFFLINE }));
      // A conta trocou durante o pedido: refaz para a conta atual.
      if (result.error === "account-changed" && account.state()?.email) {
        result = await run().catch(() => ({ ok: false, error: OFFLINE }));
      }
      return result;
    };
    runningEmail = email;
    const mine = start().finally(() => {
      if (running === mine) {
        running = null;
        runningEmail = null;
      }
    });
    running = mine;
    return mine;
  }

  if (intervalMs > 0) {
    timer = setInterval(() => void refresh(), intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  /** Itens brutos do catálogo em cache (com URL), para o main casar apps instalados. */
  function rawItems() {
    return cacheFor(account.state())?.catalog.items ?? [];
  }

  return { list, refresh, item, rawItems, remoteFlags, stop };
}

module.exports = { META_KEY, REFRESH_MS, createAgzosServices };
