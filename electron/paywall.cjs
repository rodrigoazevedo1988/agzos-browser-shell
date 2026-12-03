// 5.6 (bloco Paywall, flag `paywall_bypass`): o Burlesco dentro do Agzos.
//
// Porte das Rules do Burlesco (github.com/burlesco/burlesco, MIT) para o motor daqui:
// o Burlesco precisa de duas versões (extensão Firefox com webRequest e userscript)
// porque no Chrome o Tampermonkey ignora @webRequest. O Agzos é um Chromium com
// webRequest completo, então faz as duas coisas ao mesmo tempo: bloqueia os pedidos do
// paywall e roda o código de página que o Burlesco roda no content script.
//
// Este arquivo só tem regras puras, sem Electron: os matches viram regex, os bloqueios
// viram decisões de rede e o código de página vira a fonte injetada no mundo da página.
// Quem aplica é `electron/main.cjs` (pipeline de rede + script por documento).

const { RULES } = require("./paywall-rules.cjs");

// Tradução do match pattern do WebExtension para regex (o mesmo formato que o Burlesco
// usa em build/match-pattern.js): `*://*.folha.uol.com.br/*`.
const PATTERN = /^(\*|https?|wss?|ftp|file):\/\/(\*|(?:\*\.)?[^/*:]+)?(\/.*)$/;

function matchPatternToRegExp(pattern) {
  const found = typeof pattern === "string" ? PATTERN.exec(pattern) : null;
  if (!found) return null;
  const [, scheme, host = "", path] = found;
  if (scheme !== "file" && !host) return null;
  const escape = (text) => text.replace(/[.+?^${}()|[\]\\/]/g, "\\$&");
  let source = "^" + (scheme === "*" ? "https?" : scheme) + ":\\/\\/";
  if (host === "*") source += "[^/]+";
  else if (host.startsWith("*.")) source += "(?:[^/]+\\.)?" + escape(host.slice(2));
  else source += escape(host);
  // O padrão não nomeia porta; qualquer uma serve.
  source += "(?::\\d+)?";
  source += path.split("*").map(escape).join(".*");
  try {
    return new RegExp(source + "$");
  } catch {
    return null;
  }
}

// Tipos de pedido do webRequest que um bloqueio atinge quando não nomeia nenhum.
const DEFAULT_TYPES = new Set(["script", "xmlhttprequest"]);

// ResourceType do Electron → tipo do padrão do Burlesco.
const TYPES = {
  mainFrame: "main_frame",
  subFrame: "sub_frame",
  stylesheet: "stylesheet",
  script: "script",
  image: "image",
  font: "font",
  object: "object",
  xhr: "xmlhttprequest",
  ping: "ping",
  media: "media",
  webSocket: "websocket",
  other: "other",
  cspReport: "other",
};

/** Regras compiladas: regex uma vez por padrão, na ordem do arquivo de regras. */
const COMPILED = RULES.map((rule) => ({
  id: rule.id,
  name: rule.name,
  matches: (rule.matches ?? []).map(matchPatternToRegExp).filter(Boolean),
  blocks: (rule.blockRequests ?? []).map((block) => ({
    urls: (block.urls ?? []).map(matchPatternToRegExp).filter(Boolean),
    except: (block.except ?? []).map(matchPatternToRegExp).filter(Boolean),
    types: new Set(block.types ?? DEFAULT_TYPES),
  })),
  headers: (rule.setRequestHeader ?? []).map((header) => ({
    urls: (header.urls ?? []).map(matchPatternToRegExp).filter(Boolean),
    name: String(header.name ?? ""),
    value: String(header.value ?? ""),
  })),
  siteStart: rule.siteStart ?? null,
  siteIdle: rule.siteIdle ?? null,
}));

const anyMatch = (list, url) => list.some((regex) => regex.test(url));

/** Rule que vale nesta URL de página (a primeira, como no Burlesco). */
function ruleFor(pageUrl) {
  if (typeof pageUrl !== "string" || !pageUrl) return null;
  for (const rule of COMPILED) {
    if (anyMatch(rule.matches, pageUrl)) return rule;
  }
  return null;
}

/** Ids das regras que valem nesta URL (para a interface mostrar o site). */
function rulesFor(pageUrl) {
  if (typeof pageUrl !== "string" || !pageUrl) return [];
  return COMPILED.filter((rule) => anyMatch(rule.matches, pageUrl)).map((rule) => rule.id);
}

/**
 * Decisão de rede para um pedido: `{ cancel: true }` quando o Burlesco bloqueia esse
 * pedido nesta página, senão null. `type` é o ResourceType do Electron.
 */
function blockDecision({ url, type, pageUrl }) {
  if (typeof url !== "string" || !url) return null;
  const rule = ruleFor(pageUrl);
  if (!rule) return null;
  const kind = TYPES[type] ?? "other";
  for (const block of rule.blocks) {
    if (!block.types.has(kind)) continue;
    if (!anyMatch(block.urls, url)) continue;
    if (block.except.length && anyMatch(block.except, url)) continue;
    return { cancel: true };
  }
  return null;
}

/**
 * Cabeçalhos que o Burlesco troca nesta página (`setRequestHeader`): lista de
 * { name, value } para o pedido, ou null. É o caso do UOL, que serve a matéria
 * completa para o UA do iPhone.
 */
function headerOverrides({ url, pageUrl }) {
  if (typeof url !== "string" || !url) return null;
  const rule = ruleFor(pageUrl);
  if (!rule || !rule.headers.length) return null;
  const out = [];
  for (const header of rule.headers) {
    if (!header.name) continue;
    if (!anyMatch(header.urls, url)) continue;
    out.push({ name: header.name, value: header.value });
  }
  return out.length ? out : null;
}

/**
 * Código de página do Site, pronto para o mundo da página: roda `siteStart` antes dos
 * scripts da página (a janela ainda está vazia, como no `document_start` do Burlesco) e
 * `siteIdle` no DOMContentLoaded. Devolve "" quando o Site não tem código.
 */
function pageCode(pageUrl) {
  const rule = ruleFor(pageUrl);
  if (!rule) return "";
  const parts = [];
  if (rule.siteStart) parts.push(`try { (${rule.siteStart})(); } catch (_) {}`);
  if (rule.siteIdle) {
    parts.push(
      `try { (function () { const run = () => { try { (${rule.siteIdle})(); } catch (_) {} };` +
        ` if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });` +
        ` else run(); })(); } catch (_) {}`,
    );
  }
  return parts.join("\n");
}

/** Nome do Site para a interface ("Folha de S.Paulo"), ou null. */
function siteName(pageUrl) {
  return ruleFor(pageUrl)?.name ?? null;
}

module.exports = {
  DEFAULT_TYPES,
  RULES,
  blockDecision,
  headerOverrides,
  matchPatternToRegExp,
  pageCode,
  ruleFor,
  rulesFor,
  siteName,
};
