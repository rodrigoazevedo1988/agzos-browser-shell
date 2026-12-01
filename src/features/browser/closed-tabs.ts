import type { ClosedPage, ClosedTab } from "./types";

/**
 * Guias e janelas fechadas recentemente (5.3.0): validação do que vem do disco, o ícone
 * guardado e o modelo do submenu "Histórico" do ⋯. Regras puras.
 */

/** Guias de uma janela fechada guardadas (as primeiras, na ordem da janela). */
export const CLOSED_WINDOW_TABS_LIMIT = 50;
/** Ícone guardado: http(s) curto ou data:image pequeno (o estado não incha). */
const FAVICON_MAX = 4096;

/** O ícone da guia, se servir para guardar; senão undefined. */
export function closedFavicon(value: unknown): string | undefined {
  if (typeof value !== "string" || !value || value.length > FAVICON_MAX) return undefined;
  return /^(https?:\/\/|data:image\/)/i.test(value) ? value : undefined;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function pageOf(value: unknown): ClosedPage | null {
  if (!isObject(value)) return null;
  const { title, url } = value;
  if (typeof title !== "string" || typeof url !== "string") return null;
  const favicon = closedFavicon(value["favicon"]);
  return favicon ? { title, url, favicon } : { title, url };
}

/** Uma entrada salva (guia ou janela); null quando não serve. */
export function parseClosedEntry(value: unknown): ClosedTab | null {
  const page = pageOf(value);
  if (!page || !isObject(value)) return null;
  if (!Array.isArray(value["tabs"])) return page;
  const tabs = value["tabs"]
    .map(pageOf)
    .filter((tab): tab is ClosedPage => tab !== null && Boolean(tab.url))
    .slice(0, CLOSED_WINDOW_TABS_LIMIT);
  // Janela sem guias válidas não reabre nada: some.
  return tabs.length ? { ...page, tabs } : null;
}

export type ClosedMenuItem = {
  /** Posição na lista salva (a mais nova é a última). */
  index: number;
  kind: "tab" | "window";
  title: string;
  /** Endereço (guia) ou os sites da janela, para a dica. */
  detail: string;
  favicon: string | null;
  /** Guias que reabrem: 1 numa guia, N numa janela. */
  count: number;
};

/** "1 guia" / "N guias". */
export function tabCountLabel(count: number): string {
  return `${count} ${count === 1 ? "guia" : "guias"}`;
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
};

/**
 * Itens de "Guias fechadas recentemente", da mais nova para a mais antiga. Guia: o título
 * (ou o endereço) e o ícone dela. Janela: "N guias" com os sites na dica.
 */
export function recentlyClosedItems(closed: readonly ClosedTab[], limit = 8): ClosedMenuItem[] {
  const items: ClosedMenuItem[] = [];
  for (let index = closed.length - 1; index >= 0 && items.length < limit; index--) {
    const entry = closed[index]!;
    if (entry.tabs?.length) {
      const hosts = [...new Set(entry.tabs.map((tab) => hostOf(tab.url)))];
      items.push({
        index,
        kind: "window",
        title: `Janela · ${tabCountLabel(entry.tabs.length)}`,
        detail: hosts.slice(0, 4).join(", ") + (hosts.length > 4 ? "…" : ""),
        favicon: entry.tabs[0]?.favicon ?? entry.favicon ?? null,
        count: entry.tabs.length,
      });
      continue;
    }
    items.push({
      index,
      kind: "tab",
      title: entry.title.trim() || hostOf(entry.url),
      detail: entry.url,
      favicon: entry.favicon ?? null,
      count: 1,
    });
  }
  return items;
}

/** As páginas que uma entrada reabre (a guia, ou as guias da janela). */
export function pagesOf(entry: ClosedTab): ClosedPage[] {
  return entry.tabs?.length ? entry.tabs : [entry];
}
