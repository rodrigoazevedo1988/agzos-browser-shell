/**
 * 5.5 (flag tab_groups_v2): grupos de abas no estilo do Comet. Regras puras: grupos salvos
 * (fechados pelo "Fechar grupo", reabertos pelo menu principal › Grupos de abas), a lista
 * do menu, a migração das pilhas (5.3) para grupos e a seleção que "Adicionar N guias ao
 * grupo" usa. O estado dos grupos abertos continua em `BrowserState.groups` (TabGroup) e
 * nas guias (`groupId`); aqui não há estrutura paralela.
 */

import { entryOf, orderTabs, workspaceTabs } from "./store/selectors";
import type { BrowserState } from "./store/state";
import {
  TAB_GROUP_COLORS,
  isStack,
  type ClosedPage,
  type Tab,
  type TabGroup,
  type TabGroupColor,
} from "./types";

/** Grupo fechado guardado para reabrir (seção `tabGroups` do BrowserStore). */
export type SavedTabGroup = {
  id: string;
  title: string;
  color: TabGroupColor;
  pages: ClosedPage[];
  savedAt: number;
  pinned?: boolean | undefined;
};

export const SAVED_GROUPS_LIMIT = 40;
export const SAVED_GROUP_PAGES_LIMIT = 50;
export const GROUP_TITLE_LIMIT = 60;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";
const SAVED_ID_RE = /^[a-z0-9-]{4,40}$/;
/** Só páginas de site (http/https/file) voltam; páginas da casca ficam de fora. */
const PAGE_URL_RE = /^(https?:|file:)/i;

function parsePage(value: unknown): ClosedPage | null {
  if (!isObject(value) || !isString(value["url"]) || !PAGE_URL_RE.test(value["url"])) return null;
  const page: ClosedPage = {
    title: isString(value["title"]) ? value["title"].slice(0, 300) : value["url"],
    url: value["url"].slice(0, 4000),
  };
  const favicon = value["favicon"];
  if (isString(favicon) && /^(https?:|data:image\/)/.test(favicon) && favicon.length <= 64_000) {
    page.favicon = favicon;
  }
  return page;
}

/** Lista gravada → só grupos válidos (id, cor conhecida, ao menos uma página http(s)/file). */
export function parseSavedGroups(value: unknown): SavedTabGroup[] {
  const list = isObject(value) && Array.isArray(value["saved"]) ? value["saved"] : [];
  const seen = new Set<string>();
  const groups: SavedTabGroup[] = [];
  for (const item of list) {
    if (!isObject(item) || !isString(item["id"]) || !SAVED_ID_RE.test(item["id"])) continue;
    if (seen.has(item["id"]) || !Array.isArray(item["pages"])) continue;
    const pages = item["pages"]
      .map(parsePage)
      .filter((page): page is ClosedPage => page !== null)
      .slice(0, SAVED_GROUP_PAGES_LIMIT);
    if (!pages.length) continue;
    seen.add(item["id"]);
    groups.push({
      id: item["id"],
      title: isString(item["title"]) ? item["title"].trim().slice(0, GROUP_TITLE_LIMIT) : "",
      color: (TAB_GROUP_COLORS as readonly unknown[]).includes(item["color"])
        ? (item["color"] as TabGroupColor)
        : "grey",
      pages,
      savedAt: Number.isFinite(item["savedAt"]) ? (item["savedAt"] as number) : 0,
      ...(item["pinned"] === true ? { pinned: true } : {}),
    });
    if (groups.length >= SAVED_GROUPS_LIMIT) break;
  }
  return groups;
}

/** Formato gravado da seção. */
export const savedGroupsSection = (saved: SavedTabGroup[]) => ({ saved });

/**
 * O grupo aberto como entrada salva: as páginas das guias dele (anônimas e a página inicial
 * ficam de fora). Sem página, null (não há o que reabrir).
 */
export function savedGroupOf(
  group: TabGroup,
  tabs: Tab[],
  now: number,
  id: string,
): SavedTabGroup | null {
  const pages = orderTabs(tabs.filter((tab) => tab.groupId === group.id && !tab.private))
    .map((tab) => entryOf(tab))
    .filter((entry) => entry.kind === "page")
    .map((entry) => ({ title: entry.title, url: entry.url }))
    .filter((page) => PAGE_URL_RE.test(page.url))
    .slice(0, SAVED_GROUP_PAGES_LIMIT);
  if (!pages.length) return null;
  return {
    id,
    title: group.title.trim().slice(0, GROUP_TITLE_LIMIT),
    color: group.color,
    pages,
    savedAt: now,
    ...(group.pinned ? { pinned: true } : {}),
  };
}

/** Guarda (no topo) sem repetir o id e dentro do limite. */
export function withSavedGroup(list: SavedTabGroup[], saved: SavedTabGroup): SavedTabGroup[] {
  return [saved, ...list.filter((item) => item.id !== saved.id)].slice(0, SAVED_GROUPS_LIMIT);
}

export function withoutSavedGroup(list: SavedTabGroup[], id: string): SavedTabGroup[] {
  return list.some((item) => item.id === id) ? list.filter((item) => item.id !== id) : list;
}

/** Pilhas (5.3) viram grupos: só some o `kind`; nome, cor e guias continuam. */
export function stacksToGroups(groups: TabGroup[]): TabGroup[] {
  if (!groups.some(isStack)) return groups;
  return groups.map((group) => {
    if (!isStack(group)) return group;
    const { kind: _kind, ...rest } = group;
    return rest;
  });
}

/**
 * Guias que "Adicionar N guias ao grupo" e "Fixar N guias" usam: as selecionadas
 * (Ctrl/Shift+clique) mais a do menu, na ordem da barra. A guia do menu fora da seleção
 * age sozinha (como no Chrome, o clique direito numa guia não marcada).
 */
export function tabSelection(
  state: Pick<BrowserState, "tabs" | "activeWorkspaceId" | "selected">,
  tabId: number,
): number[] {
  if (!state.selected.includes(tabId)) return [tabId];
  const ids = new Set(state.selected);
  return workspaceTabs(state)
    .filter((tab) => ids.has(tab.id))
    .map((tab) => tab.id);
}

/** Entrada do menu principal › Grupos de abas (abertos nesta janela e salvos). */
export type GroupMenuEntry = {
  /** "open:<id do grupo>" ou "saved:<id salvo>". */
  key: string;
  title: string;
  color: TabGroupColor;
  count: number;
  open: boolean;
  pinned: boolean;
};

export const groupLabel = (title: string) => title.trim() || "Grupo sem nome";

/** Fixados primeiro; depois os abertos (na ordem da barra) e os salvos (mais novo antes). */
export function groupMenuEntries(
  groups: TabGroup[],
  tabs: Tab[],
  saved: SavedTabGroup[],
): GroupMenuEntry[] {
  const order = orderTabs(tabs);
  const open = groups
    .filter((group) => !isStack(group))
    .map((group) => ({
      group,
      first: order.findIndex((tab) => tab.groupId === group.id),
      count: tabs.filter((tab) => tab.groupId === group.id).length,
    }))
    .filter((item) => item.count > 0)
    .sort((a, b) => a.first - b.first)
    .map(({ group, count }): GroupMenuEntry => ({
      key: `open:${group.id}`,
      title: groupLabel(group.title),
      color: group.color,
      count,
      open: true,
      pinned: Boolean(group.pinned),
    }));
  const closed = [...saved]
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((item): GroupMenuEntry => ({
      key: `saved:${item.id}`,
      title: groupLabel(item.title),
      color: item.color,
      count: item.pages.length,
      open: false,
      pinned: Boolean(item.pinned),
    }));
  const all = [...open, ...closed];
  return [...all.filter((item) => item.pinned), ...all.filter((item) => !item.pinned)];
}

/** Atalhos fixos do Comet para os grupos (configuráveis em Configurações › Atalhos). */
export const GROUP_SHORTCUTS = {
  "group.create": "alt+shift+p",
  "group.new-tab": "alt+shift+c",
  "group.close": "alt+shift+w",
} as const;
