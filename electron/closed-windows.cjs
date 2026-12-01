// Janela fechada entre várias (5.3.0): entra em "Guias fechadas recentemente" do ⋯ como
// "N guias" (uma guia só vira a própria guia, com título e ícone). Regras puras; quem grava
// na seção compartilhada `closedTabs` e avisa as outras janelas é o main (window "close").
// Mesmo formato do ClosedTab da casca (src/features/browser/types.ts).

/** Igual a CLOSED_TABS_LIMIT em src/features/browser/store/state.ts. */
const CLOSED_TABS_LIMIT = 20;
/** Igual a CLOSED_WINDOW_TABS_LIMIT em src/features/browser/closed-tabs.ts. */
const WINDOW_TABS_LIMIT = 50;
const FAVICON_MAX = 4096;
const TEXT_MAX = 500;
const URL_MAX = 4096;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function favicon(value) {
  if (typeof value !== "string" || !value || value.length > FAVICON_MAX) return undefined;
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : undefined;
}

/** A página atual de uma guia da sessão, se for um site (nada de anônima ou interna). */
function pageOfTab(tab) {
  if (!isObject(tab) || tab.private === true || !Array.isArray(tab.history)) return null;
  const index = Number.isSafeInteger(tab.index) ? tab.index : tab.history.length - 1;
  const entry = tab.history[index];
  if (!isObject(entry) || entry.kind !== "page" || typeof entry.url !== "string") return null;
  if (!entry.url || entry.url.length > URL_MAX) return null;
  const page = {
    title: typeof entry.title === "string" ? entry.title.slice(0, TEXT_MAX) : "",
    url: entry.url,
  };
  const icon = favicon(tab.favicon);
  return icon ? { ...page, favicon: icon } : page;
}

/**
 * Entrada de "fechadas recentemente" para a sessão de uma janela (ctx.session). null quando
 * não sobra nenhum site. Uma guia: a própria guia. Várias: `tabs` com todas, e o título e o
 * endereço da guia que estava ativa.
 */
function closedWindowEntry(session) {
  if (!isObject(session) || !Array.isArray(session.tabs)) return null;
  const pages = [];
  let active = null;
  for (const tab of session.tabs) {
    const page = pageOfTab(tab);
    if (!page) continue;
    if (pages.length < WINDOW_TABS_LIMIT) pages.push(page);
    if (isObject(tab) && tab.id === session.activeId) active = page;
  }
  if (!pages.length) return null;
  if (pages.length === 1) return pages[0];
  const head = active ?? pages[0];
  return { ...head, tabs: pages };
}

/** A lista salva com a janela no fim (a mais nova), no limite da casca. */
function withClosedEntry(list, entry) {
  const current = Array.isArray(list) ? list : [];
  return entry ? [...current, entry].slice(-CLOSED_TABS_LIMIT) : current;
}

module.exports = { CLOSED_TABS_LIMIT, closedWindowEntry, withClosedEntry };
