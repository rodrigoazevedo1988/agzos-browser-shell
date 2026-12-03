// 5.5 (bloco V): regras puras do volume por guia (sem Electron). O serviço fica em
// electron/volume.cjs e o script da página em electron/volume-page.cjs.

const MIN_LEVEL = 0;
const MAX_LEVEL = 600;
const DEFAULT_LEVEL = 100;
/** Valores rápidos do painel (porcentagem). */
const QUICK_LEVELS = Object.freeze([0, 50, 100, 150, 200, 300, 400, 600]);
/** Sites lembrados (meta `volumeSites`): o mais antigo sai quando passa disso. */
const SITES_LIMIT = 500;
const HOST = /^[a-z0-9.-]{1,253}$/;

/** Nível válido (inteiro de 0 a 600); qualquer outra coisa vira null. */
function cleanLevel(value) {
  const number = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(number)) return null;
  return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, Math.round(number)));
}

/** Site lembrado de um endereço: o host de http(s), em minúsculas (sem "www."). */
function siteOfUrl(url) {
  if (typeof url !== "string") return null;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  return HOST.test(host) ? host : null;
}

/** Meta `volumeSites`: { host: nível }; entradas inválidas e os 100 % somem. */
function parseSites(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  let count = 0;
  for (const [host, raw] of Object.entries(value)) {
    if (count >= SITES_LIMIT) break;
    const level = cleanLevel(raw);
    if (!HOST.test(host) || level === null || level === DEFAULT_LEVEL) continue;
    out[host] = level;
    count += 1;
  }
  return out;
}

/** Lembra (ou esquece, com `level` null ou 100) o nível de um site. Devolve um objeto novo. */
function withSite(sites, host, level) {
  const next = { ...parseSites(sites) };
  if (!host || !HOST.test(host)) return next;
  delete next[host];
  const clean = cleanLevel(level);
  if (clean !== null && clean !== DEFAULT_LEVEL) next[host] = clean;
  const hosts = Object.keys(next);
  for (const old of hosts.slice(0, Math.max(0, hosts.length - SITES_LIMIT))) delete next[old];
  return next;
}

/**
 * Estado da guia depois de abrir um documento em `host`. `state` = { level, site }, em que
 * `site` é o host lembrado de onde veio o nível (null = nível escolhido para a guia).
 * - site lembrado: vale o nível dele;
 * - saiu do site lembrado: volta aos 100 %;
 * - nível da guia: continua (como no Volume Master, o nível é da guia).
 */
function stateAfterNavigate(state, host, sites) {
  const level = cleanLevel(state?.level) ?? DEFAULT_LEVEL;
  const remembered = host ? cleanLevel(parseSites(sites)[host]) : null;
  if (remembered !== null) return { level: remembered, site: host };
  if (state?.site) return { level: state.site === host ? level : DEFAULT_LEVEL, site: null };
  return { level, site: null };
}

/** Relatório do script da página, só números (o que não for vira 0). */
function cleanReport(value) {
  if (!value || typeof value !== "object") return null;
  const count = (raw) =>
    typeof raw === "number" && Number.isFinite(raw)
      ? Math.max(0, Math.min(9999, Math.round(raw)))
      : 0;
  return {
    media: count(value.media),
    boosted: count(value.boosted),
    limited: count(value.limited),
    playing: count(value.playing),
  };
}

/** Rótulo curto do nível ("250 %"). */
function levelLabel(level) {
  const clean = cleanLevel(level) ?? DEFAULT_LEVEL;
  return `${clean} %`;
}

module.exports = {
  MIN_LEVEL,
  MAX_LEVEL,
  DEFAULT_LEVEL,
  QUICK_LEVELS,
  SITES_LIMIT,
  cleanLevel,
  siteOfUrl,
  parseSites,
  withSite,
  stateAfterNavigate,
  cleanReport,
  levelLabel,
};
