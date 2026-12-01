// 5.3 Sessões salvas: conjuntos de guias com nome, gravados na seção "savedSessions" do
// BrowserStore. Não confundir com as Session Tabs (4.5, partições isoladas por guia).
// Regras puras: montar a sessão a partir do estado, validar o que veio do disco, renomear,
// apagar e preparar as guias para reabrir (ids novos, só a ativa carrega).

import {
  parseGroups,
  parseSplit,
  parseTabs,
  parseWorkspaces,
} from "@/features/browser/persistence/snapshot";
import { workspaceOf } from "@/features/browser/store/selectors";
import {
  isLeaf,
  normalizeTile,
  removeTile,
  tileIds,
  type TileNode,
} from "@/features/browser/tiling";
import { DEFAULT_WORKSPACE_ID } from "@/features/browser/store/state";
import type { SplitView, Tab, TabGroup, Workspace } from "@/features/browser/types";

export const SAVED_SESSIONS_URL = "agzos://sessoes";
export const SAVED_SESSIONS_TITLE = "Sessões salvas";
/** Teto de sessões guardadas, de janelas por sessão e de guias por janela. */
export const SAVED_SESSIONS_LIMIT = 100;
export const SAVED_WINDOWS_LIMIT = 20;
export const SAVED_TABS_LIMIT = 500;
/** Histórico guardado por guia (as entradas mais perto da atual). */
export const SAVED_HISTORY_LIMIT = 10;
export const SESSION_NAME_LIMIT = 80;

/** Guias de uma janela, como a sessão da janela (snapshot.ts), sem guias anônimas. */
export type SavedWindow = {
  tabs: Tab[];
  activeId: number | null;
  groups: TabGroup[];
  workspaces: Workspace[];
  split: SplitView | null;
};

export type SavedSession = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  windows: SavedWindow[];
};

export type SavedSessions = { items: SavedSession[] };

export const emptySavedSessions = (): SavedSessions => ({ items: [] });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const ID_RE = /^[a-z0-9-]{4,64}$/;

export function cleanSessionName(name: unknown, fallback: string): string {
  const text = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  return (text || fallback).slice(0, SESSION_NAME_LIMIT);
}

/** "Sessão de 01/12/2026 14:05" (horário local). */
export function defaultSessionName(now: number): string {
  const date = new Date(now);
  const two = (value: number) => String(value).padStart(2, "0");
  return (
    `Sessão de ${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ` +
    `${two(date.getHours())}:${two(date.getMinutes())}`
  );
}

/** Corta o histórico em volta da entrada atual (a sessão fica pequena no disco). */
function trimHistory(tab: Tab): Tab {
  if (tab.history.length <= SAVED_HISTORY_LIMIT) return tab;
  const start = Math.max(
    0,
    Math.min(tab.index - SAVED_HISTORY_LIMIT + 1, tab.history.length - SAVED_HISTORY_LIMIT),
  );
  return {
    ...tab,
    history: tab.history.slice(start, start + SAVED_HISTORY_LIMIT),
    index: tab.index - start,
  };
}

/**
 * Janela pronta para guardar: tira as guias anônimas (nunca vão para o disco), fica só com
 * `only` quando a escolha foi de algumas guias, e leva os grupos, workspaces e a tela
 * dividida que essas guias ainda usam.
 */
export function savedWindowOf(
  source: {
    tabs: Tab[];
    activeId: number | null;
    groups?: TabGroup[] | undefined;
    workspaces?: Workspace[] | undefined;
    split?: SplitView | null | undefined;
  },
  only?: ReadonlySet<number> | null,
): SavedWindow | null {
  const tabs = source.tabs
    .filter((tab) => !tab.private && (!only || only.has(tab.id)))
    .slice(0, SAVED_TABS_LIMIT)
    .map(({ private: _private, ...tab }) => trimHistory(tab));
  if (!tabs.length) return null;
  const ids = new Set(tabs.map((tab) => tab.id));
  const groupIds = new Set(tabs.flatMap((tab) => (tab.groupId === undefined ? [] : [tab.groupId])));
  const workspaceIds = new Set(tabs.map(workspaceOf));
  // Tiling (5.3): guias que não entram na sessão saem do layout; com menos de 2 não há tile.
  let root: TileNode | null = source.split?.root ?? null;
  for (const id of tileIds(root)) if (!ids.has(id) && root) root = removeTile(root, id);
  const split = root && !isLeaf(root) ? { root } : null;
  return {
    tabs,
    activeId: source.activeId !== null && ids.has(source.activeId) ? source.activeId : null,
    groups: (source.groups ?? []).filter((group) => groupIds.has(group.id)),
    workspaces: (source.workspaces ?? []).filter(
      (item) => item.id === DEFAULT_WORKSPACE_ID || workspaceIds.has(item.id),
    ),
    split,
  };
}

export function tabCountOf(session: Pick<SavedSession, "windows">): number {
  return session.windows.reduce((total, window) => total + window.tabs.length, 0);
}

export function parseSavedWindow(value: unknown): SavedWindow | null {
  if (!isObject(value)) return null;
  const tabs = parseTabs(value["tabs"]).slice(0, SAVED_TABS_LIMIT);
  if (!tabs.length) return null;
  return savedWindowOf({
    tabs,
    activeId: Number.isSafeInteger(value["activeId"]) ? (value["activeId"] as number) : null,
    groups: parseGroups(value["groups"]),
    workspaces: parseWorkspaces(value["workspaces"]),
    split: parseSplit(value["split"]),
  });
}

function parseSession(value: unknown): SavedSession | null {
  if (!isObject(value)) return null;
  const id = value["id"];
  if (typeof id !== "string" || !ID_RE.test(id)) return null;
  const windows = Array.isArray(value["windows"])
    ? value["windows"]
        .map(parseSavedWindow)
        .filter((window): window is SavedWindow => window !== null)
        .slice(0, SAVED_WINDOWS_LIMIT)
    : [];
  if (!windows.length) return null;
  const createdAt = Number.isFinite(value["createdAt"]) ? (value["createdAt"] as number) : 0;
  const updatedAt = Number.isFinite(value["updatedAt"])
    ? (value["updatedAt"] as number)
    : createdAt;
  return {
    id,
    name: cleanSessionName(value["name"], "Sessão sem nome"),
    createdAt,
    updatedAt,
    windows,
  };
}

/** O que veio do disco (ou de outra janela): só sessões válidas, sem ids repetidos. */
export function parseSavedSessions(value: unknown): SavedSessions {
  if (!isObject(value) || !Array.isArray(value["items"])) return emptySavedSessions();
  const seen = new Set<string>();
  const items: SavedSession[] = [];
  for (const raw of value["items"]) {
    const session = parseSession(raw);
    if (!session || seen.has(session.id)) continue;
    seen.add(session.id);
    items.push(session);
    if (items.length >= SAVED_SESSIONS_LIMIT) break;
  }
  return { items };
}

/** Sessão nova no topo da lista (a mais antiga sai quando passa do teto). */
export function addSession(
  library: SavedSessions,
  input: { id: string; name: string; now: number; windows: SavedWindow[] },
): SavedSessions {
  const windows = input.windows
    .filter((window) => window.tabs.length)
    .slice(0, SAVED_WINDOWS_LIMIT);
  if (!windows.length || !ID_RE.test(input.id)) return library;
  const session: SavedSession = {
    id: input.id,
    name: cleanSessionName(input.name, defaultSessionName(input.now)),
    createdAt: input.now,
    updatedAt: input.now,
    windows,
  };
  return {
    items: [session, ...library.items.filter((item) => item.id !== input.id)].slice(
      0,
      SAVED_SESSIONS_LIMIT,
    ),
  };
}

export function renameSession(
  library: SavedSessions,
  id: string,
  name: string,
  now: number,
): SavedSessions {
  return {
    items: library.items.map((item) =>
      item.id === id ? { ...item, name: cleanSessionName(name, item.name), updatedAt: now } : item,
    ),
  };
}

export function removeSession(library: SavedSessions, id: string): SavedSessions {
  return { items: library.items.filter((item) => item.id !== id) };
}

/**
 * Guias de uma janela salva com ids a partir de `nextId` (não colidem com as abertas).
 * Grupos e tela dividida acompanham os ids novos; a guia ativa é a salva (ou a primeira).
 */
export function restoreWindow(
  window: SavedWindow,
  nextId: number,
): SavedWindow & { activeId: number; nextId: number } {
  const map = new Map<number, number>();
  const tabs = window.tabs.map((tab, index) => {
    const id = nextId + index;
    map.set(tab.id, id);
    return { ...tab, id };
  });
  const activeId = (window.activeId !== null ? map.get(window.activeId) : undefined) ?? tabs[0]!.id;
  const remap = (node: TileNode): TileNode =>
    isLeaf(node)
      ? { tab: map.get(node.tab)! }
      : { ...node, sizes: [...node.sizes], children: node.children.map(remap) };
  const root =
    window.split && tileIds(window.split.root).every((id) => map.has(id))
      ? normalizeTile(remap(window.split.root))
      : null;
  const split = root && !isLeaf(root) ? { root } : null;
  return {
    tabs,
    activeId,
    groups: window.groups,
    workspaces: window.workspaces,
    split,
    nextId: nextId + tabs.length,
  };
}

export function newSavedSessionId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return random.toLowerCase();
}
