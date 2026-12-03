import type { Entry, Tab, TabGroup } from "../types";
import { tileIds } from "../tiling";
import { DEFAULT_WORKSPACE_ID, homeEntry, type BrowserState } from "./state";

export function entryOf(tab: Tab): Entry {
  return tab.history[tab.index] ?? homeEntry;
}

/** 5.5: o nome que a barra mostra (o nome próprio da guia, se houver; senão o do site). */
export function tabTitle(tab: Tab): string {
  return tab.customTitle ?? entryOf(tab).title;
}

export function hostOf(url: string): string | null {
  const target = url.startsWith("view-source:") ? url.slice("view-source:".length) : url;
  try {
    const parsed = new URL(target);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function normalizeUrlKey(url: string): string {
  return url
    .replace(/^https?:\/\//, "")
    .replace(/\/+$/, "")
    .toLowerCase();
}

/** Ordem exibida: fixadas primeiro, o resto na ordem de abertura. */
export function orderTabs(tabs: Tab[]): Tab[] {
  return [...tabs].sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
}

/** Workspace da guia (sem valor: o padrão). */
export function workspaceOf(tab: Tab): number {
  return tab.workspaceId ?? DEFAULT_WORKSPACE_ID;
}

/** Guias do workspace ativo, na ordem exibida (o que a barra mostra). */
export function workspaceTabs(
  state: Pick<BrowserState, "tabs" | "activeWorkspaceId">,
  workspaceId = state.activeWorkspaceId,
): Tab[] {
  return orderTabs(state.tabs.filter((tab) => workspaceOf(tab) === workspaceId));
}

/** A tela dividida (tiling, 5.3) está à vista: a guia ativa é um dos panes. */
export function splitShown(state: Pick<BrowserState, "split" | "activeId">) {
  return state.split !== null && tileIds(state.split.root).includes(state.activeId)
    ? state.split
    : null;
}

/** Guias dos panes à vista (vazio fora do tiling). */
export function splitShownIds(state: Pick<BrowserState, "split" | "activeId">): number[] {
  const split = splitShown(state);
  return split ? tileIds(split.root) : [];
}

export function activeTabOf(state: BrowserState): Tab {
  return state.tabs.find((tab) => tab.id === state.activeId) ?? state.tabs[0]!;
}

/** 5.3: guias de uma pilha (ou grupo), na ordem exibida. */
export function stackMembers(state: Pick<BrowserState, "tabs">, groupId: number): Tab[] {
  return orderTabs(state.tabs.filter((tab) => tab.groupId === groupId));
}

/**
 * 5.3: a guia que representa a pilha na barra: a ativa, se for dela; senão a usada mais
 * recentemente; senão a primeira.
 */
export function stackLead(
  state: Pick<BrowserState, "tabs" | "activeId" | "recent">,
  groupId: number,
): Tab | undefined {
  const members = stackMembers(state, groupId);
  const active = members.find((tab) => tab.id === state.activeId);
  if (active) return active;
  for (const id of state.recent) {
    const tab = members.find((item) => item.id === id);
    if (tab) return tab;
  }
  return members[0];
}

/** 5.3: pilha da guia ativa (a segunda barra mostra as guias dela). */
export function activeStackOf(
  state: Pick<BrowserState, "tabs" | "activeId" | "groups">,
): TabGroup | null {
  const tab = state.tabs.find((item) => item.id === state.activeId);
  if (tab?.groupId === undefined) return null;
  return state.groups.find((group) => group.id === tab.groupId && group.kind === "stack") ?? null;
}

/** No desktop, páginas web são dirigidas pelo WebContentsView, não pelo histórico local. */
export function navState(state: BrowserState, desktop: boolean) {
  const tab = activeTabOf(state);
  const viewDriven = desktop && entryOf(tab).kind === "page";
  return {
    viewDriven,
    canBack: viewDriven ? (state.viewNav?.canBack ?? false) : tab.index > 0,
    canForward: viewDriven
      ? (state.viewNav?.canForward ?? false)
      : tab.index < tab.history.length - 1,
  };
}

/** Favorito da página da aba ativa (a estrela da omnibox). */
export function currentBookmark(state: BrowserState) {
  const current = entryOf(activeTabOf(state));
  if (current.kind !== "page") return undefined;
  const key = normalizeUrlKey(current.url);
  return state.bookmarks.find(
    (node) => node.kind === "url" && node.url !== undefined && normalizeUrlKey(node.url) === key,
  );
}
