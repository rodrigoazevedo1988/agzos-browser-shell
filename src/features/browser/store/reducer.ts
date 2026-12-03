import { emptyColorLibrary, type ColorLibrary } from "@/features/colors/color";
import { BOOKMARKS_LIMIT, moveNode, seedFromLinks, subtreeIds } from "../bookmarks";
import { closedFavicon, pagesOf } from "../closed-tabs";
import type {
  AdblockStats,
  BlockedTracker,
  CrashReason,
  DownloadRecord,
  LoadFailure,
} from "../desktop";
import {
  TAB_GROUP_COLORS,
  type BookmarkNode,
  type ClosedPage,
  type ClosedTab,
  type Entry,
  type QuickLink,
  type SplitView,
  type Tab,
  type TabGroup,
  type TabGroupColor,
  type TabSession,
  type PageNote,
  type Workspace,
  NOTES_LIMIT,
  NOTE_TEXT_LIMIT,
  STACK_DEFAULT_TITLE,
  cleanTabTitle,
  isStack,
} from "../types";
import { stacksToGroups } from "../tab-groups";
import {
  TILE_LIMIT,
  insertTile,
  isLeaf,
  mirrorTile,
  neighborTile,
  pairTile,
  presetTile,
  removeTile,
  resizeTile,
  tileCount,
  tileIds,
  type TileDirection,
  type TileEdge,
  type TileNode,
  type TilePreset,
} from "../tiling";
import { restoreWindow, type SavedWindow } from "@/features/sessions/model";
import {
  entryOf,
  orderTabs,
  splitShown,
  stackMembers,
  workspaceOf,
  workspaceTabs,
} from "./selectors";
import {
  CLOSED_TABS_LIMIT,
  DEFAULT_WORKSPACE_ID,
  HOME_URL,
  defaultWorkspaces,
  defaultDial,
  defaultLinks,
  homeEntry,
  initialState,
  type BrowserState,
  type Prefs,
} from "./state";

export type HydratePayload = {
  prefs: Prefs;
  tabs: Tab[] | null;
  activeId: number | null;
  links: QuickLink[] | null;
  dial?: QuickLink[] | null | undefined;
  closedTabs: ClosedTab[];
  bookmarks: BookmarkNode[] | null;
  groups?: TabGroup[] | undefined;
  workspaces?: Workspace[] | undefined;
  split?: SplitView | null | undefined;
  notes?: Record<string, PageNote> | undefined;
  colors?: ColorLibrary | undefined;
};

/** Seções compartilhadas que outra janela gravou. */
export type SyncPayload = {
  prefs?: Prefs;
  links?: QuickLink[] | null;
  dial?: QuickLink[] | null;
  closedTabs?: ClosedTab[];
  bookmarks?: BookmarkNode[] | null;
  notes?: Record<string, PageNote>;
  colors?: ColorLibrary;
};

export type BrowserAction =
  | { type: "hydrate"; payload: HydratePayload | null }
  | { type: "sync"; payload: SyncPayload }
  /** A guia foi para outra janela: sai daqui sem entrar em "reabrir guia fechada". */
  | { type: "tab/detach"; id: number }
  | { type: "tab/new"; private?: boolean; rightOf?: number; session?: TabSession }
  /** `from`: guia de onde o link saiu (4.5: a nova fica na mesma sessão). */
  /** `tile` (5.3): "Abrir link em tile", a guia nova entra como pane ao lado de `from`. */
  | { type: "tab/open-page"; entry: Entry; from?: number | undefined; tile?: boolean }
  | { type: "tab/activate"; id: number }
  /** Próxima (1) ou anterior (-1) na ordem exibida, dando a volta. */
  | { type: "tab/activate-relative"; delta: 1 | -1 }
  /** Posição na ordem exibida (0 = primeira); -1 = última. */
  | { type: "tab/activate-index"; index: number }
  | { type: "tab/close"; id: number }
  | { type: "tab/close-others"; id: number }
  | { type: "tab/close-side"; id: number; direction: 1 | -1 }
  | { type: "tab/duplicate"; id: number }
  | { type: "tab/toggle-pin"; id: number }
  /**
   * Arrasta a guia para `index` da ordem exibida (contada sem ela). Fixadas ficam entre as
   * fixadas e as outras depois delas, como no Chrome.
   */
  | { type: "tab/move"; id: number; index: number }
  /** Uma posição para trás (-1) ou para frente (1) na ordem exibida (Ctrl+Shift+PgUp/PgDn). */
  | { type: "tab/move-relative"; id: number; delta: 1 | -1 }
  | { type: "tab/toggle-mute"; id: number }
  /** Sem `index`: a última fechada (Ctrl+Shift+T). Janela fechada: todas as guias dela. */
  | { type: "tab/reopen-closed"; index?: number }
  /** Tira uma entrada das fechadas (a janela reaberta numa janela nova pelo main). */
  | { type: "closed/forget"; index: number }
  | { type: "tabs/reset" }
  | { type: "nav/push"; entry: Entry }
  /**
   * Página da casca (histórico, favoritos): reaproveita a aba que já a mostra, ocupa a
   * aba atual se ela não tem site aberto, ou abre numa aba nova (a página do site fica).
   */
  | { type: "nav/open-internal"; entry: Entry }
  /** Volta a guia ativa para a página inicial (atalho "Início" do Discador). */
  | { type: "nav/home" }
  | { type: "nav/step"; delta: number }
  | { type: "address/set"; value: string }
  | { type: "links/add"; link: QuickLink }
  | { type: "links/remove"; url: string }
  /** Discador (3.0): card novo no fim, remover e arrastar para outra posição. */
  | { type: "dial/add"; link: QuickLink }
  | { type: "dial/remove"; url: string }
  | { type: "dial/move"; url: string; index: number }
  /** Novos favoritos/pastas, no fim de cada pasta (ou em `index`, quando há um só). */
  | { type: "bookmarks/add"; nodes: BookmarkNode[]; index?: number }
  | { type: "bookmarks/update"; id: string; title?: string; url?: string }
  | { type: "bookmarks/move"; id: string; parentId: string; index?: number }
  /** Remove o nó e, se for pasta, tudo dentro dela. */
  | { type: "bookmarks/remove"; id: string }
  | { type: "prefs/set"; patch: Partial<Prefs> }
  | { type: "prefs/pause-host"; host: string; pause: boolean }
  | {
      type: "view/updated";
      id: number;
      url: string;
      title: string;
      canBack: boolean;
      canForward: boolean;
    }
  | { type: "view/favicon"; id: number; icon: string | null }
  | { type: "view/audio"; id: number; playing: boolean }
  | { type: "view/muted"; id: number; muted: boolean }
  | { type: "view/crashed"; id: number; reason?: CrashReason }
  | { type: "view/load-failed"; id: number; failure: LoadFailure | null }
  | { type: "view/hibernated"; id: number }
  | { type: "view/unresponsive"; id: number; value: boolean }
  | { type: "view/pip"; id: number; active: boolean }
  | { type: "view/video-window"; id: number; active: boolean }
  | { type: "view/recovered"; id: number }
  | { type: "view/login-rejected"; id: number; continueUrl: string | null }
  | { type: "fullscreen/set"; active: boolean }
  | { type: "view/blocked"; id: number; count: number; trackers: BlockedTracker[] }
  | { type: "view/zoom"; id: number; factor: number }
  /** A navegação virou download: a URL do arquivo sai do histórico da aba. */
  | { type: "view/download-navigation"; id: number; urls: string[] }
  | { type: "view/find"; id: number; active: number; total: number }
  /** Abre a barra de busca na aba ativa. */
  | { type: "find/open" }
  | { type: "find/clear" }
  | { type: "downloads/set"; list: DownloadRecord[] }
  | { type: "downloads/upsert"; record: DownloadRecord }
  | { type: "adblock/stats"; stats: AdblockStats }
  /** Ctrl+Tab / Ctrl+Shift+Tab: abre o seletor (ordem de uso) ou anda nele. */
  | { type: "switcher/step"; delta: 1 | -1 }
  | { type: "switcher/select"; index: number }
  /** Soltou o Ctrl (ou clicou): ativa a aba selecionada. */
  | { type: "switcher/commit"; index?: number }
  | { type: "switcher/cancel" }
  | { type: "view/thumbnail"; id: number; dataUrl: string }
  // --- Grupos de guias (2.0) ---
  /** Novo grupo com as guias (juntas, na posição da primeira). */
  | { type: "group/create"; ids: number[]; title?: string; color?: TabGroupColor }
  /** A guia entra no grupo (vai para o fim dele). */
  | { type: "group/add"; id: number; groupId: number }
  /** A guia sai do grupo (fica logo depois dele). */
  | { type: "group/leave"; id: number }
  | {
      type: "group/update";
      groupId: number;
      title?: string;
      color?: TabGroupColor;
      collapsed?: boolean;
      /** 5.5: "Fixar grupo" (vai para o começo da barra, depois das fixadas). */
      pinned?: boolean;
      /** 5.5: "Sempre mostrar nome do grupo" desmarcado. */
      hideName?: boolean;
    }
  /** Desfaz o grupo (as guias ficam). */
  | { type: "group/ungroup"; groupId: number }
  /** Fecha todas as guias do grupo. */
  | { type: "group/close"; groupId: number }
  // --- Grupos 2.0 (5.5, tab_groups_v2) ---
  /** Várias guias entram no grupo (na ordem da barra, no fim dele). */
  | { type: "group/add-tabs"; ids: number[]; groupId: number }
  /** Reabre um grupo salvo: guias novas no fim do workspace, só a primeira carrega. */
  | {
      type: "group/restore";
      title: string;
      color: TabGroupColor;
      pages: ClosedPage[];
      pinned?: boolean | undefined;
    }
  /** As pilhas (5.3) viram grupos comuns. */
  | { type: "groups/from-stacks" }
  /** "Fixar N guias" / "Desafixar N guias". */
  | { type: "tabs/pin"; ids: number[]; pinned: boolean }
  /** 5.5 (tab_rename): nome próprio da guia; null volta ao nome do site. */
  | { type: "tab/rename"; id: number; title: string | null }
  // --- Pilhas de guias (5.3) ---
  /** Nova pilha com as guias (juntas, na posição da primeira). */
  | { type: "stack/create"; ids: number[]; title?: string }
  /** Guia `id` solta sobre a guia `onto`: entra na pilha dela ou as duas viram uma pilha. */
  | { type: "stack/drop"; id: number; onto: number }
  /** Move a pilha inteira para o fim de outro workspace (continua pilha). */
  | { type: "stack/move-to-workspace"; groupId: number; workspaceId: number }
  /** Arrasta a pilha inteira para antes da guia `before` (null: fim do workspace). */
  | { type: "stack/move-before"; groupId: number; before: number | null }
  /** Reordena dentro da pilha: `id` antes de `before` (null: última da pilha). */
  | { type: "stack/reorder"; id: number; before: number | null }
  /** Arrasta a guia para antes de `before` na ordem exibida (null: fim do workspace). */
  | { type: "tab/move-before"; id: number; before: number | null }
  /** Ctrl/⌘+clique marca/desmarca; Shift+clique marca da ativa até ela. */
  | { type: "tab/select"; id: number; mode: "toggle" | "range" }
  | { type: "tab/select-clear" }
  /** Várias guias foram para outra janela (pilha movida): saem sem ir para "reabrir". */
  | { type: "tabs/detach"; ids: number[] }
  /**
   * Guias que chegaram de outra janela. `live[i]`: a página veio junto (senão ela volta
   * do histórico ao abrir). `stack`: chegaram como pilha. `before`: posição na barra.
   */
  | {
      type: "tabs/adopt";
      token: string;
      tabs: Tab[];
      live: boolean[];
      stack?: { title: string; color: TabGroupColor } | null | undefined;
      before?: number | null | undefined;
    }
  /** A casca já avisou o main dos ids das guias recebidas. */
  | { type: "tabs/adopted-clear"; token: string }
  // --- Workspaces (2.0) ---
  | { type: "workspace/create"; name: string; icon: string }
  | { type: "workspace/switch"; id: number }
  | { type: "workspace/update"; id: number; name?: string; icon?: string }
  /** Apaga o workspace e fecha as guias dele (o padrão não pode ser apagado). */
  | { type: "workspace/remove"; id: number }
  | { type: "tab/move-to-workspace"; id: number; workspaceId: number }
  // --- Tela dividida (2.0) e tiling (5.3) ---
  /**
   * Divide a tela: `id` ao lado da guia ativa (sem `id`: uma guia nova). Com `add` e o
   * tiling à vista, entra como mais um pane; sem `add`, vira um par novo (2.0).
   */
  | { type: "split/open"; id?: number; add?: boolean }
  | { type: "split/close" }
  /** Troca os lados (inverte os filhos da raiz). */
  | { type: "split/swap" }
  /** Guia arrastada para a borda ou o centro do pane de `target`. */
  | { type: "tile/insert"; id: number; target: number; edge: TileEdge }
  /** Tile vertical, horizontal ou em grade (os panes atuais, ou a ativa e as seguintes). */
  | { type: "tile/preset"; preset: TilePreset }
  /** Fecha o pane (a guia continua aberta); sem `id`, o da guia ativa. */
  | { type: "tile/remove"; id?: number }
  /** Divisória `index` da divisão em `path` arrastada para `position` (0–1). */
  | { type: "tile/resize"; path: number[]; index: number; position: number }
  /** Foco para o pane vizinho na direção. */
  | { type: "tile/focus"; direction: TileDirection }
  // --- Notas (4.5) ---
  /** Grava (ou apaga, com texto vazio) a nota da página `key`. */
  | { type: "notes/set"; key: string; url: string; title: string; text: string; now: number }
  | { type: "notes/delete"; key: string }
  /** 4.7: ColorTools (histórico e paletas inteiros, a casca calcula). */
  | { type: "colors/set"; library: ColorLibrary }
  /**
   * 5.3 Sessões salvas: abre as guias de uma janela salva no lugar das desta janela
   * ("replace") ou junto delas ("append", versão web). Só a guia ativa carrega.
   */
  | { type: "session/open"; window: SavedWindow; mode: "replace" | "append" };

function homeTab(id: number, isPrivate?: boolean, session?: TabSession): Tab {
  if (isPrivate) return { id, history: [homeEntry], index: 0, private: true };
  return session
    ? { id, history: [homeEntry], index: 0, session }
    : { id, history: [homeEntry], index: 0 };
}

/** Guia aberta a partir de outra (link, duplicata): anônima e Session Tab continuam. */
function sameJar(source: Tab | undefined): Pick<Tab, "private" | "session"> {
  if (source?.private) return { private: true };
  return source?.session ? { session: source.session } : {};
}

/** Guia nova no workspace indicado (o padrão fica sem o campo). */
function inWorkspace(tab: Tab, workspaceId: number): Tab {
  if (workspaceId === DEFAULT_WORKSPACE_ID) {
    if (tab.workspaceId === undefined) return tab;
    const { workspaceId: _omit, ...rest } = tab;
    return rest;
  }
  return tab.workspaceId === workspaceId ? tab : { ...tab, workspaceId };
}

function withoutGroup(tab: Tab): Tab {
  if (tab.groupId === undefined) return tab;
  const { groupId: _omit, ...rest } = tab;
  return rest;
}

/**
 * Grupos sem guias somem. No tiling, sai o pane da guia que fechou ou foi para outro
 * workspace (fica o workspace da maioria); com menos de duas guias, o tiling some.
 */
function pruneOrphans(state: BrowserState): BrowserState {
  const used = new Set(state.tabs.map((tab) => tab.groupId).filter((id) => id !== undefined));
  const groups = state.groups.some((group) => !used.has(group.id))
    ? state.groups.filter((group) => used.has(group.id))
    : state.groups;
  let split = state.split;
  if (split) {
    const ids = tileIds(split.root);
    const present = ids
      .map((id) => state.tabs.find((tab) => tab.id === id))
      .filter((tab): tab is Tab => tab !== undefined);
    const votes = new Map<number, number>();
    for (const tab of present) {
      votes.set(workspaceOf(tab), (votes.get(workspaceOf(tab)) ?? 0) + 1);
    }
    let workspace = present[0] ? workspaceOf(present[0]) : null;
    for (const [id, count] of votes) {
      if (workspace === null || count > (votes.get(workspace) ?? 0)) workspace = id;
    }
    const keep = new Set(
      present.filter((tab) => workspaceOf(tab) === workspace).map((tab) => tab.id),
    );
    let root: TileNode | null = split.root;
    for (const id of ids) if (!keep.has(id) && root) root = removeTile(root, id);
    if (root !== split.root) split = root && !isLeaf(root) ? { root } : null;
  }
  return groups === state.groups && split === state.split ? state : { ...state, groups, split };
}

/** Panes à vista voltam a ter página (o main recria as guias hibernadas). */
function wakeTiles(state: BrowserState): BrowserState {
  if (!state.split) return state;
  const ids = new Set(tileIds(state.split.root));
  if (!ids.has(state.activeId) || !state.hibernated.some((id) => ids.has(id))) return state;
  return { ...state, hibernated: state.hibernated.filter((id) => !ids.has(id)) };
}

/** Novo layout do tiling (null ou uma guia só desfazem). */
function withTile(state: BrowserState, root: TileNode | null): BrowserState {
  return { ...state, split: root && !isLeaf(root) ? { root } : null };
}

function nextGroupColor(groups: TabGroup[]): TabGroupColor {
  const used = new Set(groups.map((group) => group.color));
  return TAB_GROUP_COLORS.find((color) => !used.has(color)) ?? TAB_GROUP_COLORS[groups.length % 9]!;
}

/** 5.5: o bloco do grupo vai para o começo do workspace dele, logo depois das fixadas. */
function groupToFront(state: Pick<BrowserState, "tabs">, groupId: number): Tab[] {
  const members = state.tabs.filter((tab) => tab.groupId === groupId);
  if (!members.length) return state.tabs;
  const workspaceId = workspaceOf(members[0]!);
  const ids = new Set(members.map((tab) => tab.id));
  const rest = state.tabs.filter((tab) => !ids.has(tab.id));
  const at = rest.findIndex((tab) => workspaceOf(tab) === workspaceId && !tab.pinned);
  const tabs =
    at < 0 ? [...rest, ...members] : [...rest.slice(0, at), ...members, ...rest.slice(at)];
  return tabs.every((tab, index) => tab === state.tabs[index]) ? state.tabs : tabs;
}

/** Reordena `ids` para ficarem juntos logo depois de `anchor` (ou no lugar da 1ª delas). */
function gather(tabs: Tab[], ids: Set<number>, update: (tab: Tab) => Tab): Tab[] {
  const first = tabs.findIndex((tab) => ids.has(tab.id));
  if (first < 0) return tabs;
  const moving = tabs.filter((tab) => ids.has(tab.id)).map(update);
  const rest = tabs.filter((tab) => !ids.has(tab.id));
  const at = tabs.slice(0, first).filter((tab) => !ids.has(tab.id)).length;
  return [...rest.slice(0, at), ...moving, ...rest.slice(at)];
}

/** Grupo da guia depois de arrastada: entre duas do mesmo grupo entra nele; senão sai. */
function regroupAfterMove(tabs: Tab[], id: number): Tab[] {
  const display = orderTabs(tabs.filter((tab) => workspaceOf(tab) === workspaceOfId(tabs, id)));
  const at = display.findIndex((tab) => tab.id === id);
  const tab = display[at];
  if (!tab || tab.pinned) return tabs;
  const before = display[at - 1]?.groupId;
  const after = display[at + 1]?.groupId;
  let groupId: number | undefined;
  if (before !== undefined && before === after) groupId = before;
  else if (tab.groupId !== undefined && (before === tab.groupId || after === tab.groupId)) {
    groupId = tab.groupId;
  }
  if (groupId === tab.groupId) return tabs;
  return tabs.map((item) =>
    item.id !== id ? item : groupId === undefined ? withoutGroup(item) : { ...item, groupId },
  );
}

function workspaceOfId(tabs: Tab[], id: number) {
  const tab = tabs.find((item) => item.id === id);
  return tab ? workspaceOf(tab) : DEFAULT_WORKSPACE_ID;
}

/** Arrasta dentro do workspace da guia (`index` na ordem exibida dele, contada sem ela). */
function moveInWorkspace(tabs: Tab[], id: number, index: number): Tab[] {
  const workspaceId = workspaceOfId(tabs, id);
  const own = tabs.filter((tab) => workspaceOf(tab) === workspaceId);
  const moved = moveTab(own, id, index);
  if (moved === own) return tabs;
  return regroupAfterMove(
    [...tabs.filter((tab) => workspaceOf(tab) !== workspaceId), ...moved],
    id,
  );
}

function withoutKeys<T>(record: Record<number, T>, ids: Set<number>): Record<number, T> {
  if (!Object.keys(record).some((key) => ids.has(Number(key)))) return record;
  const next = { ...record };
  for (const id of ids) delete next[id];
  return next;
}

function withoutId(list: number[], id: number) {
  return list.includes(id) ? list.filter((item) => item !== id) : list;
}

function withoutKey<T>(record: Record<number, T>, id: number): Record<number, T> {
  return id in record ? withoutKeys(record, new Set([id])) : record;
}

/** Abas anônimas e a página inicial nunca entram na pilha de "reabrir guia fechada". */
function rememberClosed(closed: ClosedTab[], tabs: Tab[]): ClosedTab[] {
  const additions = tabs
    .filter((tab) => !tab.private && entryOf(tab).kind === "page")
    .map((tab): ClosedTab => {
      const entry = entryOf(tab);
      // 5.3.0: o ícone vai junto (o submenu "Histórico" mostra a guia como ela era).
      const favicon = closedFavicon(tab.favicon);
      return favicon
        ? { title: entry.title, url: entry.url, favicon }
        : { title: entry.title, url: entry.url };
    });
  if (!additions.length) return closed;
  return [...closed, ...additions].slice(-CLOSED_TABS_LIMIT);
}

function activate(state: BrowserState, tab: Tab): BrowserState {
  const recent =
    state.recent[0] === tab.id ? state.recent : [tab.id, ...withoutId(state.recent, tab.id)];
  const workspaceId = workspaceOf(tab);
  // Guia de um grupo recolhido: o grupo abre (a guia ativa sempre aparece).
  const groups = state.groups.some((group) => group.id === tab.groupId && group.collapsed)
    ? state.groups.map((group) =>
        group.id === tab.groupId ? { ...group, collapsed: false } : group,
      )
    : state.groups;
  return {
    ...state,
    groups,
    activeWorkspaceId: workspaceId,
    workspaceActive:
      state.workspaceActive[workspaceId] === tab.id
        ? state.workspaceActive
        : { ...state.workspaceActive, [workspaceId]: tab.id },
    activeId: tab.id,
    address: entryOf(tab).url,
    addressEdited: false,
    viewNav: null,
    find: null,
    recent,
    // A guia visível volta a ter página (o main recria a hibernada).
    hibernated: withoutId(state.hibernated, tab.id),
    // Clique normal desfaz a seleção múltipla (como no Chrome).
    selected: state.selected.length ? [] : state.selected,
  };
}

/** Guias `ids` saíram do workspace ativo: se a ativa era uma delas, a vizinha assume. */
function refillWorkspace(state: BrowserState, next: BrowserState, ids: Set<number>): BrowserState {
  if (!ids.has(state.activeId)) return next;
  const own = workspaceTabs(state);
  const index = own.findIndex((item) => item.id === state.activeId);
  const left = workspaceTabs(next, state.activeWorkspaceId);
  const fallback = left[Math.max(0, index - 1)] ?? left[0];
  if (fallback) return activate(next, fallback);
  const home = inWorkspace(homeTab(next.nextId), state.activeWorkspaceId);
  return activate({ ...next, tabs: [...next.tabs, home], nextId: next.nextId + 1 }, home);
}

/** Índice de `before` na ordem exibida do workspace de `id`, contado sem ela. */
function displayIndexBefore(tabs: Tab[], id: number, before: number | null): number | null {
  const display = orderTabs(tabs.filter((tab) => workspaceOf(tab) === workspaceOfId(tabs, id)));
  const others = display.filter((tab) => tab.id !== id);
  if (before === null) return others.length;
  const index = others.findIndex((tab) => tab.id === before);
  return index < 0 ? null : index;
}

const isStackId = (state: BrowserState, groupId: number | undefined) =>
  groupId !== undefined && state.groups.some((group) => group.id === groupId && isStack(group));

/** Abas na ordem do Ctrl+Tab: usadas mais recentemente primeiro, depois as nunca vistas. */
export function recentOrder(state: BrowserState): number[] {
  // Só as guias do workspace ativo (como a barra).
  const own = workspaceTabs(state);
  const alive = new Set(own.map((tab) => tab.id));
  const seen = state.recent.filter((id) => alive.has(id));
  const rest = own.map((tab) => tab.id).filter((id) => !seen.includes(id));
  return [...seen, ...rest];
}

function insertAfter(tabs: Tab[], id: number, tab: Tab): Tab[] {
  const at = tabs.findIndex((item) => item.id === id);
  if (at < 0) return [...tabs, tab];
  return [...tabs.slice(0, at + 1), tab, ...tabs.slice(at + 1)];
}

/** Nova ordem das guias com `id` na posição `index` (dentro do grupo dela). */
export function moveTab(tabs: Tab[], id: number, index: number): Tab[] {
  const display = orderTabs(tabs);
  const tab = display.find((item) => item.id === id);
  if (!tab) return tabs;
  const others = display.filter((item) => item.id !== id);
  const pinned = others.filter((item) => item.pinned).length;
  const [min, max] = tab.pinned ? [0, pinned] : [pinned, others.length];
  const target = Math.min(Math.max(Math.round(index), min), max);
  const next = [...others.slice(0, target), tab, ...others.slice(target)];
  return next.every((item, position) => item === display[position]) &&
    tabs.every((item, position) => item === display[position])
    ? tabs
    : next;
}

function mapTab(state: BrowserState, id: number, update: (tab: Tab) => Tab): BrowserState {
  let changed = false;
  const tabs = state.tabs.map((tab) => {
    if (tab.id !== id) return tab;
    const next = update(tab);
    if (next !== tab) changed = true;
    return next;
  });
  return changed ? { ...state, tabs } : state;
}

/** Remove as abas indicadas; se a ativa sumir, `fallbackId` (ou a vizinha) assume. */
function removeTabs(
  state: BrowserState,
  doomed: Tab[],
  fallbackId?: number,
  remember = true,
): BrowserState {
  if (!doomed.length) return state;
  const ids = new Set(doomed.map((tab) => tab.id));
  const remaining = state.tabs.filter((tab) => !ids.has(tab.id));
  const closedTabs = remember ? rememberClosed(state.closedTabs, doomed) : state.closedTabs;
  const cleanup = {
    audioPlaying: state.audioPlaying.filter((id) => !ids.has(id)),
    crashed: state.crashed.filter((id) => !ids.has(id)),
    crashReasons: withoutKeys(state.crashReasons, ids),
    failed: withoutKeys(state.failed, ids),
    hibernated: state.hibernated.filter((id) => !ids.has(id)),
    unresponsive: state.unresponsive.filter((id) => !ids.has(id)),
    pip: state.pip.filter((id) => !ids.has(id)),
    videoWindow: state.videoWindow.filter((id) => !ids.has(id)),
    blocked: withoutKeys(state.blocked, ids),
    zoom: withoutKeys(state.zoom, ids),
    thumbnails: withoutKeys(state.thumbnails, ids),
    recent: state.recent.filter((id) => !ids.has(id)),
    switcher: null,
  };

  const workspaceId = state.activeWorkspaceId;
  if (!remaining.length) {
    const replacement = inWorkspace(homeTab(state.nextId), workspaceId);
    return pruneOrphans({
      ...state,
      ...cleanup,
      tabs: [replacement],
      activeId: replacement.id,
      nextId: state.nextId + 1,
      address: HOME_URL,
      viewNav: null,
      closedTabs,
      recent: [replacement.id],
      workspaceActive: { [workspaceId]: replacement.id },
    });
  }

  const next = pruneOrphans({ ...state, ...cleanup, tabs: remaining, closedTabs });
  if (!ids.has(state.activeId)) return next;
  // A vizinha da ativa, no mesmo workspace; workspace vazio ganha uma guia nova.
  const own = state.tabs.filter((tab) => workspaceOf(tab) === workspaceId);
  const index = own.findIndex((tab) => tab.id === state.activeId);
  const left = remaining.filter((tab) => workspaceOf(tab) === workspaceId);
  const fallback =
    left.find((tab) => tab.id === fallbackId) ?? left[Math.max(0, index - 1)] ?? left[0];
  if (fallback) return activate(next, fallback);
  const replacement = inWorkspace(homeTab(next.nextId), workspaceId);
  return activate(
    { ...next, tabs: [...next.tabs, replacement], nextId: next.nextId + 1 },
    replacement,
  );
}

export function browserReducer(state: BrowserState, action: BrowserAction): BrowserState {
  switch (action.type) {
    case "hydrate": {
      const saved = action.payload;
      if (!saved) return { ...state, hydrated: true };
      // Workspaces e grupos que as guias citam precisam existir (senão caem no padrão).
      const workspaces = saved.workspaces?.some((item) => item.id === DEFAULT_WORKSPACE_ID)
        ? saved.workspaces
        : [...defaultWorkspaces, ...(saved.workspaces ?? [])];
      const workspaceIds = new Set(workspaces.map((item) => item.id));
      const savedGroups = saved.groups ?? [];
      const groupIds = new Set(savedGroups.map((group) => group.id));
      const tabs = (saved.tabs?.length ? saved.tabs : state.tabs).map((tab) => {
        let next = tab;
        if (next.workspaceId !== undefined && !workspaceIds.has(next.workspaceId)) {
          next = inWorkspace(next, DEFAULT_WORKSPACE_ID);
        }
        if (next.groupId !== undefined && (!groupIds.has(next.groupId) || next.pinned)) {
          next = withoutGroup(next);
        }
        return next;
      });
      const active = tabs.find((tab) => tab.id === saved.activeId) ?? tabs[0]!;
      const nextId = Math.max(state.nextId, ...tabs.map((tab) => tab.id + 1));
      const restored = pruneOrphans({
        ...state,
        tabs,
        groups: savedGroups,
        split: saved.split ?? null,
      });
      return {
        ...state,
        hydrated: true,
        workspaces,
        groups: restored.groups,
        split: restored.split,
        activeWorkspaceId: workspaceOf(active),
        workspaceActive: { [workspaceOf(active)]: active.id },
        prefs: saved.prefs,
        links: saved.links ?? defaultLinks,
        dial: saved.dial ?? defaultDial,
        notes: saved.notes ?? {},
        colors: saved.colors ?? emptyColorLibrary,
        // Antes da 1.6 a estrela salvava nos atalhos: eles viram favoritos da barra.
        bookmarks: saved.bookmarks ?? seedFromLinks(saved.links ?? [], defaultLinks, 0),
        closedTabs: saved.closedTabs.slice(-CLOSED_TABS_LIMIT),
        tabs,
        nextId,
        activeId: active.id,
        address: entryOf(active).url,
        recent: [active.id],
        // Restauradas: só a guia ativa carrega; as outras esperam ser abertas.
        hibernated: tabs
          .filter((tab) => tab.id !== active.id && entryOf(tab).kind === "page")
          .map((tab) => tab.id),
      };
    }

    case "sync": {
      const { prefs, links, dial, closedTabs, bookmarks, notes, colors } = action.payload;
      return {
        ...state,
        ...(notes ? { notes } : {}),
        ...(colors ? { colors } : {}),
        ...(prefs ? { prefs } : {}),
        ...(links !== undefined ? { links: links ?? defaultLinks } : {}),
        ...(dial !== undefined ? { dial: dial ?? defaultDial } : {}),
        ...(closedTabs ? { closedTabs: closedTabs.slice(-CLOSED_TABS_LIMIT) } : {}),
        ...(bookmarks ? { bookmarks } : {}),
      };
    }

    case "notes/set": {
      const text = action.text.slice(0, NOTE_TEXT_LIMIT);
      if (!text.trim()) {
        if (!(action.key in state.notes)) return state;
        const { [action.key]: _removed, ...rest } = state.notes;
        return { ...state, notes: rest };
      }
      const notes = {
        ...state.notes,
        [action.key]: {
          url: action.url,
          title: action.title.slice(0, 300),
          text,
          updatedAt: action.now,
        },
      };
      const keys = Object.keys(notes);
      if (keys.length > NOTES_LIMIT) {
        // Passou do limite: some a nota parada há mais tempo.
        const oldest = keys.sort((a, b) => notes[a]!.updatedAt - notes[b]!.updatedAt)[0]!;
        delete notes[oldest];
      }
      return { ...state, notes };
    }

    case "colors/set":
      return { ...state, colors: action.library };

    case "notes/delete": {
      if (!(action.key in state.notes)) return state;
      const { [action.key]: _removed, ...rest } = state.notes;
      return { ...state, notes: rest };
    }

    case "tab/detach": {
      const tab = state.tabs.find((item) => item.id === action.id);
      return tab ? removeTabs(state, [tab], undefined, false) : state;
    }

    case "tab/new": {
      let tab = inWorkspace(
        homeTab(state.nextId, action.private, action.session),
        state.activeWorkspaceId,
      );
      // "Nova guia à direita" de uma guia agrupada entra no grupo (como no Chrome).
      const reference = state.tabs.find((item) => item.id === action.rightOf);
      if (reference?.groupId !== undefined) tab = { ...tab, groupId: reference.groupId };
      const tabs =
        action.rightOf != null
          ? insertAfter(state.tabs, action.rightOf, tab)
          : [...state.tabs, tab];
      return activate({ ...state, tabs, nextId: state.nextId + 1 }, tab);
    }

    case "tab/open-page": {
      const source = state.tabs.find((item) => item.id === action.from);
      const tab = inWorkspace(
        { id: state.nextId, history: [action.entry], index: 0, ...sameJar(source) },
        state.activeWorkspaceId,
      );
      // 5.3: "Abrir link em tile": ao lado do pane de onde veio o link.
      if (action.tile && source && workspaceOf(source) === state.activeWorkspaceId) {
        const shown = splitShown(state);
        const root =
          shown && tileIds(shown.root).includes(source.id)
            ? tileCount(shown.root) < TILE_LIMIT
              ? insertTile(shown.root, source.id, tab.id, "right")
              : null
            : source.id === state.activeId
              ? pairTile(source.id, tab.id)
              : null;
        if (root) {
          const next = {
            ...state,
            tabs: insertAfter(state.tabs, source.id, tab),
            nextId: state.nextId + 1,
          };
          return wakeTiles(activate(withTile(next, root), tab));
        }
      }
      return activate({ ...state, tabs: [...state.tabs, tab], nextId: state.nextId + 1 }, tab);
    }

    case "tab/activate": {
      const tab = state.tabs.find((item) => item.id === action.id);
      return tab ? activate(state, tab) : state;
    }

    case "tab/activate-relative": {
      const display = workspaceTabs(state);
      if (display.length < 2) return state;
      const index = display.findIndex((tab) => tab.id === state.activeId);
      const target = display[(index + action.delta + display.length) % display.length]!;
      return activate(state, target);
    }

    case "tab/activate-index": {
      const display = workspaceTabs(state);
      const target = action.index < 0 ? display[display.length - 1] : display[action.index];
      if (!target || target.id === state.activeId) return state;
      return activate(state, target);
    }

    case "tab/close": {
      const tab = state.tabs.find((item) => item.id === action.id);
      return tab ? removeTabs(state, [tab]) : state;
    }

    case "tab/close-others": {
      if (!state.tabs.some((tab) => tab.id === action.id)) return state;
      const doomed = workspaceTabs(state).filter((tab) => tab.id !== action.id && !tab.pinned);
      return removeTabs(state, doomed, action.id);
    }

    case "tab/close-side": {
      const display = workspaceTabs(state);
      const index = display.findIndex((tab) => tab.id === action.id);
      if (index < 0) return state;
      const doomed = display.filter((tab, position) => {
        if (position === index || tab.pinned) return false;
        return action.direction === 1 ? position > index : position < index;
      });
      return removeTabs(state, doomed, action.id);
    }

    case "tab/duplicate": {
      const source = state.tabs.find((tab) => tab.id === action.id);
      if (!source) return state;
      const clone: Tab = {
        id: state.nextId,
        history: source.history.slice(0, source.index + 1),
        index: source.index,
        ...sameJar(source),
        ...(source.groupId !== undefined ? { groupId: source.groupId } : {}),
        ...(source.workspaceId !== undefined ? { workspaceId: source.workspaceId } : {}),
      };
      return activate(
        { ...state, tabs: insertAfter(state.tabs, source.id, clone), nextId: state.nextId + 1 },
        clone,
      );
    }

    case "tab/move": {
      const tabs = moveInWorkspace(state.tabs, action.id, action.index);
      return tabs === state.tabs ? state : pruneOrphans({ ...state, tabs });
    }

    case "tab/move-relative": {
      const tab = state.tabs.find((item) => item.id === action.id);
      if (!tab) return state;
      const display = workspaceTabs(state, workspaceOf(tab));
      const index = display.findIndex((item) => item.id === action.id);
      const tabs = moveInWorkspace(state.tabs, action.id, index + action.delta);
      return tabs === state.tabs ? state : pruneOrphans({ ...state, tabs });
    }

    case "tab/toggle-pin":
      // Guia fixada sai do grupo (as fixadas ficam antes de tudo, como no Chrome).
      return pruneOrphans(
        mapTab(state, action.id, (tab) =>
          tab.pinned ? { ...tab, pinned: false } : { ...withoutGroup(tab), pinned: true },
        ),
      );

    case "tab/toggle-mute":
      return mapTab(state, action.id, (tab) => ({ ...tab, muted: !tab.muted }));

    case "tab/reopen-closed": {
      const index = action.index ?? state.closedTabs.length - 1;
      const entry = state.closedTabs[index];
      if (!entry) return state;
      const opened = pagesOf(entry).map((page, offset) =>
        inWorkspace(
          {
            id: state.nextId + offset,
            history: [{ title: page.title, url: page.url, kind: "page" as const }],
            index: 0,
            ...(page.favicon ? { favicon: page.favicon } : {}),
          },
          state.activeWorkspaceId,
        ),
      );
      // Janela: a guia que estava ativa nela (a do título) fica à vista.
      const focus = opened.find((_tab, offset) => pagesOf(entry)[offset]?.url === entry.url);
      return activate(
        {
          ...state,
          tabs: [...state.tabs, ...opened],
          nextId: state.nextId + opened.length,
          closedTabs: state.closedTabs.filter((_item, at) => at !== index),
        },
        focus ?? opened[opened.length - 1]!,
      );
    }

    case "closed/forget":
      return state.closedTabs[action.index]
        ? { ...state, closedTabs: state.closedTabs.filter((_item, at) => at !== action.index) }
        : state;
    case "session/open": {
      if (!action.window.tabs.length) return state;
      const restored = restoreWindow(action.window, state.nextId);
      if (action.mode === "append") {
        // Na janela atual: as guias entram no workspace à vista, sem grupos nem divisão.
        const tabs = restored.tabs.map((tab) =>
          inWorkspace(withoutGroup(tab), state.activeWorkspaceId),
        );
        const active = tabs.find((tab) => tab.id === restored.activeId) ?? tabs[0]!;
        return activate(
          {
            ...state,
            tabs: [...state.tabs, ...tabs],
            nextId: restored.nextId,
            hibernated: [
              ...state.hibernated,
              ...tabs
                .filter((tab) => tab.id !== active.id && entryOf(tab).kind === "page")
                .map((tab) => tab.id),
            ],
          },
          active,
        );
      }
      const workspaces = restored.workspaces.some((item) => item.id === DEFAULT_WORKSPACE_ID)
        ? restored.workspaces
        : [...defaultWorkspaces, ...restored.workspaces];
      const workspaceIds = new Set(workspaces.map((item) => item.id));
      const groupIds = new Set(restored.groups.map((group) => group.id));
      const tabs = restored.tabs.map((tab) => {
        let next = tab;
        if (next.workspaceId !== undefined && !workspaceIds.has(next.workspaceId)) {
          next = inWorkspace(next, DEFAULT_WORKSPACE_ID);
        }
        if (next.groupId !== undefined && (!groupIds.has(next.groupId) || next.pinned)) {
          next = withoutGroup(next);
        }
        return next;
      });
      const active = tabs.find((tab) => tab.id === restored.activeId) ?? tabs[0]!;
      const pruned = pruneOrphans({
        ...state,
        tabs,
        groups: restored.groups,
        split: restored.split,
      });
      return {
        ...state,
        tabs,
        groups: pruned.groups,
        split: pruned.split,
        workspaces,
        activeWorkspaceId: workspaceOf(active),
        workspaceActive: { [workspaceOf(active)]: active.id },
        activeId: active.id,
        nextId: restored.nextId,
        address: entryOf(active).url,
        addressEdited: false,
        viewNav: null,
        crashed: [],
        crashReasons: {},
        failed: {},
        // Como ao abrir o app: só a guia ativa carrega; as outras esperam ser abertas.
        hibernated: tabs
          .filter((tab) => tab.id !== active.id && entryOf(tab).kind === "page")
          .map((tab) => tab.id),
        unresponsive: [],
        pip: [],
        videoWindow: [],
        audioPlaying: [],
        loginRejected: {},
        requestedUrl: null,
        blocked: {},
        zoom: {},
        find: null,
        recent: [active.id],
        switcher: null,
        thumbnails: {},
      };
    }

    case "tabs/reset": {
      const tab = homeTab(state.nextId);
      return {
        ...state,
        groups: [],
        workspaces: defaultWorkspaces,
        activeWorkspaceId: DEFAULT_WORKSPACE_ID,
        workspaceActive: { [DEFAULT_WORKSPACE_ID]: tab.id },
        split: null,
        tabs: [tab],
        activeId: tab.id,
        nextId: state.nextId + 1,
        address: HOME_URL,
        viewNav: null,
        crashed: [],
        crashReasons: {},
        failed: {},
        hibernated: [],
        unresponsive: [],
        pip: [],
        videoWindow: [],
        audioPlaying: [],
        loginRejected: {},
        requestedUrl: null,
        recent: [tab.id],
        switcher: null,
        thumbnails: {},
      };
    }

    case "nav/push": {
      const next = mapTab(state, state.activeId, (tab) => ({
        ...tab,
        history: [...tab.history.slice(0, tab.index + 1), action.entry],
        index: tab.index + 1,
      }));
      // 5.0.3: navegar sai da tela de "guia travada" (a página nova reanima a guia).
      return {
        ...next,
        address: action.entry.url,
        addressEdited: false,
        crashed: withoutId(state.crashed, state.activeId),
        crashReasons: withoutKey(state.crashReasons, state.activeId),
        requestedUrl: { id: state.activeId, url: action.entry.url },
      };
    }

    case "nav/open-internal": {
      const showing = state.tabs.find(
        (tab) => !tab.private && entryOf(tab).url === action.entry.url,
      );
      if (showing) return showing.id === state.activeId ? state : activate(state, showing);
      const active = state.tabs.find((tab) => tab.id === state.activeId);
      if (active && !active.private && entryOf(active).kind !== "page") {
        const next = mapTab(state, active.id, (tab) => ({
          ...tab,
          history: [...tab.history.slice(0, tab.index + 1), action.entry],
          index: tab.index + 1,
        }));
        return { ...next, address: action.entry.url, addressEdited: false, viewNav: null };
      }
      const tab = inWorkspace(
        { id: state.nextId, history: [action.entry], index: 0 },
        state.activeWorkspaceId,
      );
      const tabs = active ? insertAfter(state.tabs, active.id, tab) : [...state.tabs, tab];
      return activate({ ...state, tabs, nextId: state.nextId + 1 }, tab);
    }

    case "nav/home": {
      const next = mapTab(state, state.activeId, (tab) =>
        entryOf(tab).kind === "home"
          ? tab
          : {
              ...tab,
              history: [...tab.history.slice(0, tab.index + 1), homeEntry],
              index: tab.index + 1,
            },
      );
      return next === state
        ? state
        : { ...next, address: HOME_URL, addressEdited: false, viewNav: null };
    }

    case "nav/step": {
      let address = state.address;
      const next = mapTab(state, state.activeId, (tab) => {
        const index = Math.min(Math.max(tab.index + action.delta, 0), tab.history.length - 1);
        if (index === tab.index) return tab;
        address = tab.history[index]!.url;
        return { ...tab, index };
      });
      return next === state ? state : { ...next, address, addressEdited: false };
    }

    case "address/set":
      return { ...state, address: action.value, addressEdited: true };

    case "links/add":
      return { ...state, links: [...state.links, action.link] };

    case "links/remove":
      return { ...state, links: state.links.filter((link) => link.url !== action.url) };

    case "dial/add":
      if (state.dial.some((link) => link.url === action.link.url)) return state;
      return { ...state, dial: [...state.dial, action.link] };

    case "dial/remove":
      return { ...state, dial: state.dial.filter((link) => link.url !== action.url) };

    case "dial/move": {
      const from = state.dial.findIndex((link) => link.url === action.url);
      if (from < 0) return state;
      const dial = state.dial.filter((_, index) => index !== from);
      const to = Math.max(0, Math.min(dial.length, action.index));
      if (to === from) return state;
      dial.splice(to, 0, state.dial[from]!);
      return { ...state, dial };
    }

    case "bookmarks/add": {
      const known = new Set(state.bookmarks.map((node) => node.id));
      const fresh = action.nodes.filter((node) => !known.has(node.id));
      if (!fresh.length || state.bookmarks.length + fresh.length > BOOKMARKS_LIMIT) return state;
      let bookmarks = [...state.bookmarks, ...fresh];
      if (fresh.length === 1 && action.index !== undefined) {
        bookmarks = moveNode(bookmarks, fresh[0]!.id, fresh[0]!.parentId, action.index);
      }
      return { ...state, bookmarks };
    }

    case "bookmarks/update": {
      let changed = false;
      const bookmarks = state.bookmarks.map((node) => {
        if (node.id !== action.id) return node;
        const title = action.title?.trim() || node.title;
        const url = node.kind === "url" && action.url ? action.url : node.url;
        if (title === node.title && url === node.url) return node;
        changed = true;
        return { ...node, title, url };
      });
      return changed ? { ...state, bookmarks } : state;
    }

    case "bookmarks/move": {
      const bookmarks = moveNode(state.bookmarks, action.id, action.parentId, action.index);
      return bookmarks === state.bookmarks ? state : { ...state, bookmarks };
    }

    case "bookmarks/remove": {
      if (!state.bookmarks.some((node) => node.id === action.id)) return state;
      const doomed = subtreeIds(state.bookmarks, action.id);
      return { ...state, bookmarks: state.bookmarks.filter((node) => !doomed.has(node.id)) };
    }

    case "prefs/set":
      return { ...state, prefs: { ...state.prefs, ...action.patch } };

    case "prefs/pause-host": {
      const others = state.prefs.pausedHosts.filter((host) => host !== action.host);
      const pausedHosts = action.pause ? [...others, action.host] : others;
      return { ...state, prefs: { ...state.prefs, pausedHosts } };
    }

    case "view/updated": {
      const next = mapTab(state, action.id, (tab) => {
        const entry = tab.history[tab.index];
        if (!entry || entry.kind !== "page") return tab;
        const title = action.title || entry.title;
        if (entry.url === action.url && entry.title === title) return tab;
        const history = [...tab.history];
        history[tab.index] = { ...entry, url: action.url, title };
        return { ...tab, history };
      });
      if (action.id !== state.activeId) return next;
      // Texto digitado sobrevive a título/recarga da mesma página; navegar para outro
      // endereço (link na página) mostra o endereço novo.
      const before = state.tabs.find((tab) => tab.id === action.id);
      const keep =
        state.addressEdited && before !== undefined && entryOf(before).url === action.url;
      return {
        ...next,
        address: keep ? state.address : action.url,
        addressEdited: keep,
        viewNav: { canBack: action.canBack, canForward: action.canForward },
      };
    }

    case "view/favicon":
      return mapTab(state, action.id, (tab) =>
        tab.favicon === (action.icon ?? undefined)
          ? tab
          : { ...tab, favicon: action.icon ?? undefined },
      );

    case "view/audio": {
      const without = withoutId(state.audioPlaying, action.id);
      return { ...state, audioPlaying: action.playing ? [...without, action.id] : without };
    }

    case "view/muted":
      return mapTab(state, action.id, (tab) =>
        Boolean(tab.muted) === action.muted ? tab : { ...tab, muted: action.muted },
      );

    case "view/crashed":
      return {
        ...state,
        crashed: [...withoutId(state.crashed, action.id), action.id],
        crashReasons: { ...state.crashReasons, [action.id]: action.reason ?? "crashed" },
        unresponsive: withoutId(state.unresponsive, action.id),
        audioPlaying: withoutId(state.audioPlaying, action.id),
      };

    case "view/recovered":
      return {
        ...state,
        crashed: withoutId(state.crashed, action.id),
        crashReasons: withoutKey(state.crashReasons, action.id),
      };

    case "view/load-failed": {
      if (!action.failure) {
        return action.id in state.failed
          ? { ...state, failed: withoutKey(state.failed, action.id) }
          : state;
      }
      if (!state.tabs.some((tab) => tab.id === action.id)) return state;
      return { ...state, failed: { ...state.failed, [action.id]: action.failure } };
    }

    case "view/hibernated":
      if (action.id === state.activeId || !state.tabs.some((tab) => tab.id === action.id)) {
        return state;
      }
      return {
        ...state,
        hibernated: [...withoutId(state.hibernated, action.id), action.id],
        audioPlaying: withoutId(state.audioPlaying, action.id),
        crashed: withoutId(state.crashed, action.id),
        crashReasons: withoutKey(state.crashReasons, action.id),
        failed: withoutKey(state.failed, action.id),
        unresponsive: withoutId(state.unresponsive, action.id),
      };

    case "view/pip": {
      const without = withoutId(state.pip, action.id);
      if (action.active && !state.tabs.some((tab) => tab.id === action.id)) return state;
      return { ...state, pip: action.active ? [...without, action.id] : without };
    }

    case "view/video-window": {
      const without = withoutId(state.videoWindow, action.id);
      if (action.active && !state.tabs.some((tab) => tab.id === action.id)) return state;
      return { ...state, videoWindow: action.active ? [...without, action.id] : without };
    }

    case "view/unresponsive": {
      const without = withoutId(state.unresponsive, action.id);
      return { ...state, unresponsive: action.value ? [...without, action.id] : without };
    }

    case "view/login-rejected": {
      const loginRejected = { ...state.loginRejected };
      if (action.continueUrl) loginRejected[action.id] = action.continueUrl;
      else delete loginRejected[action.id];
      return { ...state, loginRejected };
    }

    case "fullscreen/set":
      return { ...state, fullscreen: action.active };

    case "view/blocked":
      if (!state.tabs.some((tab) => tab.id === action.id)) return state;
      return {
        ...state,
        blocked: {
          ...state.blocked,
          [action.id]: { count: action.count, trackers: action.trackers },
        },
      };

    case "view/download-navigation": {
      const tab = state.tabs.find((item) => item.id === action.id);
      const entry = tab?.history[tab.index];
      if (!tab || !entry || entry.kind !== "page" || !action.urls.includes(entry.url)) {
        return state;
      }
      if (tab.index === 0 || tab.history[tab.index - 1]!.kind === "home") {
        // Aba sem página antes do arquivo (como a guia em branco que o Chrome fecha): vira
        // uma aba nova, com outro id, para o main descartar o WebContentsView vazio.
        const replacement = inWorkspace(homeTab(state.nextId, tab.private), workspaceOf(tab));
        const tabs = state.tabs.map((item) =>
          item.id === tab.id
            ? {
                ...replacement,
                ...(tab.pinned ? { pinned: true } : {}),
                ...(tab.groupId !== undefined ? { groupId: tab.groupId } : {}),
              }
            : item,
        );
        const next = { ...state, tabs, nextId: state.nextId + 1 };
        return state.activeId === tab.id
          ? activate(
              next,
              tabs.find((item) => item.id === replacement.id)!,
            )
          : next;
      }
      const next = mapTab(state, tab.id, (item) => ({
        ...item,
        history: item.history.slice(0, item.index),
        index: item.index - 1,
      }));
      if (state.activeId !== tab.id) return next;
      return { ...next, address: tab.history[tab.index - 1]!.url, requestedUrl: null };
    }

    case "view/zoom":
      if (state.zoom[action.id] === action.factor) return state;
      return { ...state, zoom: { ...state.zoom, [action.id]: action.factor } };

    case "view/find":
      // Resultado atrasado de uma busca já fechada ou de outra aba: ignora.
      if (!state.find || action.id !== state.activeId) return state;
      return { ...state, find: { id: action.id, active: action.active, total: action.total } };

    case "find/open":
      if (state.find?.id === state.activeId) return state;
      return { ...state, find: { id: state.activeId, active: 0, total: 0 } };

    case "find/clear":
      return state.find ? { ...state, find: null } : state;

    case "downloads/set":
      return { ...state, downloads: action.list };

    case "downloads/upsert": {
      const others = state.downloads.filter((item) => item.id !== action.record.id);
      if (action.record.removed) return { ...state, downloads: others };
      const exists = others.length !== state.downloads.length;
      const downloads = exists
        ? state.downloads.map((item) => (item.id === action.record.id ? action.record : item))
        : [action.record, ...state.downloads];
      return { ...state, downloads };
    }

    case "adblock/stats":
      return { ...state, adblock: action.stats };

    case "switcher/step": {
      if (!state.switcher) {
        const ids = recentOrder(state);
        if (ids.length < 2) return state;
        // A 1ª posição é a aba atual: Ctrl+Tab começa na anterior usada.
        return { ...state, switcher: { ids, index: action.delta > 0 ? 1 : ids.length - 1 } };
      }
      const { ids, index } = state.switcher;
      const next = (index + action.delta + ids.length) % ids.length;
      return { ...state, switcher: { ids, index: next } };
    }

    case "switcher/select":
      if (!state.switcher || !state.switcher.ids[action.index]) return state;
      return { ...state, switcher: { ...state.switcher, index: action.index } };

    case "switcher/commit": {
      if (!state.switcher) return state;
      const id = state.switcher.ids[action.index ?? state.switcher.index];
      const closed = { ...state, switcher: null };
      const tab = state.tabs.find((item) => item.id === id);
      return tab && tab.id !== state.activeId ? activate(closed, tab) : closed;
    }

    case "switcher/cancel":
      return state.switcher ? { ...state, switcher: null } : state;

    case "view/thumbnail":
      if (!state.tabs.some((tab) => tab.id === action.id)) return state;
      return { ...state, thumbnails: { ...state.thumbnails, [action.id]: action.dataUrl } };

    // --- Grupos de guias ---

    case "group/create": {
      const members = state.tabs.filter((tab) => action.ids.includes(tab.id));
      if (!members.length) return state;
      const id = Math.max(0, ...state.groups.map((group) => group.id)) + 1;
      const group: TabGroup = {
        id,
        title: action.title?.trim() ?? "",
        color: action.color ?? nextGroupColor(state.groups),
      };
      const ids = new Set(members.map((tab) => tab.id));
      const tabs = gather(state.tabs, ids, (tab) => ({ ...tab, pinned: false, groupId: id }));
      return pruneOrphans({
        ...state,
        tabs,
        groups: [...state.groups, group],
        selected: state.selected.length ? [] : state.selected,
      });
    }

    case "group/add": {
      const tab = state.tabs.find((item) => item.id === action.id);
      const members = state.tabs.filter((item) => item.groupId === action.groupId);
      if (!tab || !members.length || tab.groupId === action.groupId) return state;
      // Vai para o fim do grupo, no workspace dele.
      const last = members[members.length - 1]!;
      const moved = inWorkspace(
        { ...tab, pinned: false, groupId: action.groupId },
        workspaceOf(last),
      );
      const rest = state.tabs.filter((item) => item.id !== tab.id);
      const next = pruneOrphans({ ...state, tabs: insertAfter(rest, last.id, moved) });
      return tab.id === state.activeId ? activate(next, moved) : next;
    }

    case "group/leave": {
      const tab = state.tabs.find((item) => item.id === action.id);
      if (!tab || tab.groupId === undefined) return state;
      const members = state.tabs.filter(
        (item) => item.groupId === tab.groupId && item.id !== tab.id,
      );
      const rest = state.tabs.filter((item) => item.id !== tab.id);
      const last = members[members.length - 1];
      const tabs = last
        ? insertAfter(rest, last.id, withoutGroup(tab))
        : state.tabs.map((item) => (item.id === tab.id ? withoutGroup(item) : item));
      return pruneOrphans({ ...state, tabs });
    }

    case "group/update": {
      const group = state.groups.find((item) => item.id === action.groupId);
      if (!group) return state;
      const next: TabGroup = {
        ...group,
        ...(action.title !== undefined ? { title: action.title.trim() } : {}),
        ...(action.color ? { color: action.color } : {}),
        ...(action.collapsed !== undefined ? { collapsed: action.collapsed } : {}),
      };
      if (action.pinned !== undefined) {
        if (action.pinned) next.pinned = true;
        else delete next.pinned;
      }
      if (action.hideName !== undefined) {
        if (action.hideName) next.hideName = true;
        else delete next.hideName;
      }
      let result: BrowserState = {
        ...state,
        groups: state.groups.map((item) => (item.id === group.id ? next : item)),
      };
      // Fixar: o bloco do grupo vai para o começo do workspace, logo depois das fixadas.
      if (action.pinned && !group.pinned)
        result = { ...result, tabs: groupToFront(state, group.id) };
      // Recolher o grupo da guia ativa: a ativa passa para a guia mais próxima fora dele
      // que não esteja num grupo recolhido (ativar uma guia de grupo recolhido abriria
      // aquele grupo: recolher um expandia o outro). Sem nenhuma, o grupo recolhe e a ativa
      // continua à vista no chip. A pilha recolhida (acordeão) mostra a ativa no lugar dela.
      const active = state.tabs.find((tab) => tab.id === state.activeId);
      if (next.collapsed && active?.groupId === group.id && !isStack(group)) {
        const collapsed = new Set(
          result.groups.filter((item) => item.collapsed).map((item) => item.id),
        );
        const visible = (tab: Tab) => tab.groupId === undefined || !collapsed.has(tab.groupId);
        const list = workspaceTabs(state);
        const first = list.findIndex((tab) => tab.groupId === group.id);
        const last =
          list.length - 1 - [...list].reverse().findIndex((tab) => tab.groupId === group.id);
        const outside =
          list.slice(last + 1).find(visible) ?? list.slice(0, first).reverse().find(visible);
        if (outside) result = activate(result, outside);
      }
      return result;
    }

    case "group/ungroup": {
      if (!state.groups.some((group) => group.id === action.groupId)) return state;
      const tabs = state.tabs.map((tab) =>
        tab.groupId === action.groupId ? withoutGroup(tab) : tab,
      );
      return pruneOrphans({ ...state, tabs });
    }

    case "group/close":
      return removeTabs(
        state,
        state.tabs.filter((tab) => tab.groupId === action.groupId),
      );

    // --- Grupos 2.0 (5.5) ---

    case "group/add-tabs": {
      if (!state.groups.some((group) => group.id === action.groupId)) return state;
      const wanted = new Set(action.ids);
      const ordered = workspaceTabs(state)
        .filter((tab) => wanted.has(tab.id))
        .concat(
          state.tabs.filter(
            (tab) => wanted.has(tab.id) && workspaceOf(tab) !== state.activeWorkspaceId,
          ),
        );
      let next = state;
      for (const tab of ordered) {
        next = browserReducer(next, { type: "group/add", id: tab.id, groupId: action.groupId });
      }
      return next === state
        ? state
        : { ...next, selected: next.selected.length ? [] : next.selected };
    }

    case "group/restore": {
      const pages = action.pages.slice(0, 50);
      if (!pages.length) return state;
      const id = Math.max(0, ...state.groups.map((group) => group.id)) + 1;
      const group: TabGroup = {
        id,
        title: action.title.trim().slice(0, 60),
        color: action.color,
        ...(action.pinned ? { pinned: true } : {}),
      };
      const opened = pages.map((page, offset) =>
        inWorkspace(
          {
            id: state.nextId + offset,
            history: [{ title: page.title, url: page.url, kind: "page" as const }],
            index: 0,
            groupId: id,
            ...(page.favicon ? { favicon: page.favicon } : {}),
          },
          state.activeWorkspaceId,
        ),
      );
      const first = opened[0]!;
      let next: BrowserState = {
        ...state,
        tabs: [...state.tabs, ...opened],
        groups: [...state.groups, group],
        nextId: state.nextId + opened.length,
        // Só a primeira carrega; as outras esperam o clique (como as sessões salvas).
        hibernated: [...state.hibernated, ...opened.slice(1).map((tab) => tab.id)],
      };
      if (group.pinned) next = { ...next, tabs: groupToFront(next, id) };
      return activate(next, first);
    }

    case "groups/from-stacks": {
      const groups = stacksToGroups(state.groups);
      return groups === state.groups ? state : { ...state, groups };
    }

    case "tabs/pin": {
      const ids = new Set(action.ids);
      if (!state.tabs.some((tab) => ids.has(tab.id) && Boolean(tab.pinned) !== action.pinned)) {
        return state;
      }
      const tabs = state.tabs.map((tab) => {
        if (!ids.has(tab.id) || Boolean(tab.pinned) === action.pinned) return tab;
        return action.pinned ? { ...withoutGroup(tab), pinned: true } : { ...tab, pinned: false };
      });
      return pruneOrphans({
        ...state,
        tabs,
        selected: state.selected.length ? [] : state.selected,
      });
    }

    case "tab/rename": {
      const title = cleanTabTitle(action.title);
      const tab = state.tabs.find((item) => item.id === action.id);
      if (!tab || (tab.customTitle ?? null) === title) return state;
      return mapTab(state, action.id, (item) => {
        if (title) return { ...item, customTitle: title };
        const { customTitle: _omit, ...rest } = item;
        return rest;
      });
    }

    // --- Pilhas de guias (5.3) ---

    case "stack/create": {
      const members = state.tabs.filter((tab) => action.ids.includes(tab.id));
      if (!members.length) return state;
      const id = Math.max(0, ...state.groups.map((group) => group.id)) + 1;
      const stack: TabGroup = {
        id,
        title: action.title?.trim().slice(0, 60) || STACK_DEFAULT_TITLE,
        color: nextGroupColor(state.groups),
        kind: "stack",
      };
      // A pilha fica no workspace da primeira guia (na ordem da barra).
      const workspaceId = workspaceOf(orderTabs(members)[0]!);
      const ids = new Set(members.map((tab) => tab.id));
      const tabs = gather(state.tabs, ids, (tab) =>
        inWorkspace({ ...tab, pinned: false, groupId: id }, workspaceId),
      );
      return pruneOrphans({ ...state, tabs, groups: [...state.groups, stack], selected: [] });
    }

    case "stack/drop": {
      const tab = state.tabs.find((item) => item.id === action.id);
      const onto = state.tabs.find((item) => item.id === action.onto);
      if (!tab || !onto || tab.id === onto.id) return state;
      if (isStackId(state, onto.groupId)) {
        return browserReducer(state, { type: "group/add", id: tab.id, groupId: onto.groupId! });
      }
      // As duas viram uma pilha, com a solta logo depois da outra.
      const rest = state.tabs.filter((item) => item.id !== tab.id);
      const placed = { ...state, tabs: insertAfter(rest, onto.id, tab) };
      const next = browserReducer(pruneOrphans(placed), {
        type: "stack/create",
        ids: [onto.id, tab.id],
      });
      const moved = next.tabs.find((item) => item.id === tab.id);
      return moved && tab.id === state.activeId ? activate(next, moved) : next;
    }

    case "stack/move-to-workspace": {
      const members = state.tabs.filter((tab) => tab.groupId === action.groupId);
      if (!members.length || !isStackId(state, action.groupId)) return state;
      if (!state.workspaces.some((item) => item.id === action.workspaceId)) return state;
      if (members.every((tab) => workspaceOf(tab) === action.workspaceId)) return state;
      const ids = new Set(members.map((tab) => tab.id));
      const moved = orderTabs(members).map((tab) => inWorkspace(tab, action.workspaceId));
      const next = pruneOrphans({
        ...state,
        tabs: [...state.tabs.filter((tab) => !ids.has(tab.id)), ...moved],
      });
      return refillWorkspace(state, next, ids);
    }

    case "stack/move-before": {
      const members = state.tabs.filter((tab) => tab.groupId === action.groupId);
      if (!members.length || !isStackId(state, action.groupId)) return state;
      if (action.before !== null && members.some((tab) => tab.id === action.before)) return state;
      const ids = new Set(members.map((tab) => tab.id));
      const rest = state.tabs.filter((tab) => !ids.has(tab.id));
      const block = orderTabs(members);
      const at = action.before === null ? -1 : rest.findIndex((tab) => tab.id === action.before);
      if (action.before !== null && at < 0) return state;
      const tabs =
        at < 0 ? [...rest, ...block] : [...rest.slice(0, at), ...block, ...rest.slice(at)];
      return tabs.every((tab, index) => tab === state.tabs[index]) ? state : { ...state, tabs };
    }

    case "stack/reorder": {
      const tab = state.tabs.find((item) => item.id === action.id);
      if (!tab || !isStackId(state, tab.groupId)) return state;
      const members = stackMembers(state, tab.groupId!);
      if (action.before !== null && !members.some((item) => item.id === action.before)) {
        return state;
      }
      if (action.before === action.id) return state;
      const rest = state.tabs.filter((item) => item.id !== tab.id);
      let tabs: Tab[];
      if (action.before === null) {
        const last = members.filter((item) => item.id !== tab.id).pop();
        if (!last) return state;
        tabs = insertAfter(rest, last.id, tab);
      } else {
        const at = rest.findIndex((item) => item.id === action.before);
        tabs = [...rest.slice(0, at), tab, ...rest.slice(at)];
      }
      return tabs.every((item, index) => item === state.tabs[index]) ? state : { ...state, tabs };
    }

    case "tab/move-before": {
      const index = displayIndexBefore(state.tabs, action.id, action.before);
      if (index === null) return state;
      return browserReducer(state, { type: "tab/move", id: action.id, index });
    }

    case "tab/select": {
      const display = workspaceTabs(state);
      if (!display.some((tab) => tab.id === action.id)) return state;
      if (action.mode === "range") {
        const from = display.findIndex((tab) => tab.id === state.activeId);
        const to = display.findIndex((tab) => tab.id === action.id);
        const [a, b] = from < to ? [from, to] : [to, from];
        return { ...state, selected: display.slice(Math.max(0, a), b + 1).map((tab) => tab.id) };
      }
      // A ativa faz parte da seleção desde o primeiro Ctrl+clique.
      const base = state.selected.length ? state.selected : [state.activeId];
      const selected = base.includes(action.id)
        ? base.filter((id) => id !== action.id)
        : [...base, action.id];
      return { ...state, selected };
    }

    case "tab/select-clear":
      return state.selected.length ? { ...state, selected: [] } : state;

    case "tabs/detach": {
      const ids = new Set(action.ids);
      const doomed = state.tabs.filter((tab) => ids.has(tab.id));
      return removeTabs(state, doomed, undefined, false);
    }

    case "tabs/adopt": {
      if (!action.tabs.length) return state;
      const workspaceId = state.activeWorkspaceId;
      let groups = state.groups;
      let groupId: number | undefined;
      if (action.stack) {
        groupId = Math.max(0, ...groups.map((group) => group.id)) + 1;
        groups = [
          ...groups,
          {
            id: groupId,
            title: action.stack.title.trim().slice(0, 60) || STACK_DEFAULT_TITLE,
            color: action.stack.color,
            kind: "stack",
          },
        ];
      }
      let nextId = state.nextId;
      const incoming = action.tabs.map((tab) => {
        const { groupId: _group, workspaceId: _workspace, pinned: _pinned, ...rest } = tab;
        const fresh: Tab = { ...rest, id: nextId++ };
        return inWorkspace(groupId === undefined ? fresh : { ...fresh, groupId }, workspaceId);
      });
      const at =
        action.before == null ? -1 : state.tabs.findIndex((tab) => tab.id === action.before);
      const tabs =
        at < 0
          ? [...state.tabs, ...incoming]
          : [...state.tabs.slice(0, at), ...incoming, ...state.tabs.slice(at)];
      const sleeping = incoming.filter((_tab, index) => !action.live[index]).map((tab) => tab.id);
      let next: BrowserState = {
        ...state,
        tabs,
        groups,
        nextId,
        hibernated: [...state.hibernated, ...sleeping],
        adopted: { token: action.token, ids: incoming.map((tab) => tab.id) },
      };
      // A guia solta entra no lugar certo (antes de uma guia de grupo, entra nele).
      if (groupId === undefined && incoming.length === 1) {
        next = { ...next, tabs: regroupAfterMove(next.tabs, incoming[0]!.id) };
      }
      const first = next.tabs.find((tab) => tab.id === incoming[0]!.id)!;
      return activate(pruneOrphans(next), first);
    }

    case "tabs/adopted-clear":
      return state.adopted?.token === action.token ? { ...state, adopted: null } : state;

    // --- Workspaces ---

    case "workspace/create": {
      const name = action.name.trim();
      if (!name) return state;
      const id = Math.max(0, ...state.workspaces.map((item) => item.id)) + 1;
      const workspace: Workspace = { id, name: name.slice(0, 40), icon: action.icon || "🗂️" };
      const tab = inWorkspace(homeTab(state.nextId), id);
      return activate(
        {
          ...state,
          workspaces: [...state.workspaces, workspace],
          tabs: [...state.tabs, tab],
          nextId: state.nextId + 1,
        },
        tab,
      );
    }

    case "workspace/switch": {
      if (action.id === state.activeWorkspaceId) return state;
      if (!state.workspaces.some((item) => item.id === action.id)) return state;
      const own = workspaceTabs(state, action.id);
      const remembered = own.find((tab) => tab.id === state.workspaceActive[action.id]);
      const target = remembered ?? own[0];
      if (target) return activate({ ...state, switcher: null }, target);
      const tab = inWorkspace(homeTab(state.nextId), action.id);
      return activate(
        { ...state, tabs: [...state.tabs, tab], nextId: state.nextId + 1, switcher: null },
        tab,
      );
    }

    case "workspace/update": {
      const workspaces = state.workspaces.map((item) =>
        item.id !== action.id
          ? item
          : {
              ...item,
              ...(action.name?.trim() ? { name: action.name.trim().slice(0, 40) } : {}),
              ...(action.icon ? { icon: action.icon } : {}),
            },
      );
      return { ...state, workspaces };
    }

    case "workspace/remove": {
      if (action.id === DEFAULT_WORKSPACE_ID) return state;
      if (!state.workspaces.some((item) => item.id === action.id)) return state;
      const doomed = state.tabs.filter((tab) => workspaceOf(tab) === action.id);
      let next: BrowserState = {
        ...state,
        workspaces: state.workspaces.filter((item) => item.id !== action.id),
      };
      // Apagando o workspace atual: vai para o padrão antes de fechar as guias.
      if (state.activeWorkspaceId === action.id) {
        next = browserReducer(next, { type: "workspace/switch", id: DEFAULT_WORKSPACE_ID });
      }
      const remembered = { ...next.workspaceActive };
      delete remembered[action.id];
      return removeTabs({ ...next, workspaceActive: remembered }, doomed);
    }

    case "tab/move-to-workspace": {
      const tab = state.tabs.find((item) => item.id === action.id);
      if (!tab || workspaceOf(tab) === action.workspaceId) return state;
      if (!state.workspaces.some((item) => item.id === action.workspaceId)) return state;
      const moved = inWorkspace(withoutGroup({ ...tab, pinned: false }), action.workspaceId);
      // Vai para o fim do workspace de destino.
      const tabs = [...state.tabs.filter((item) => item.id !== tab.id), moved];
      let next = pruneOrphans({ ...state, tabs });
      if (tab.id === state.activeId) {
        // A guia ativa saiu daqui: a vizinha assume (ou uma guia nova, se ficou vazio).
        const own = workspaceTabs(state);
        const index = own.findIndex((item) => item.id === tab.id);
        const left = workspaceTabs(next, state.activeWorkspaceId);
        const fallback = left[Math.max(0, index - 1)] ?? left[0];
        if (fallback) next = activate(next, fallback);
        else {
          const home = inWorkspace(homeTab(next.nextId), state.activeWorkspaceId);
          next = activate({ ...next, tabs: [...next.tabs, home], nextId: next.nextId + 1 }, home);
        }
      }
      return next;
    }

    // --- Tela dividida (2.0) e tiling (5.3) ---

    case "split/open": {
      const active = state.tabs.find((tab) => tab.id === state.activeId);
      if (!active) return state;
      const shown = action.add ? splitShown(state) : null;
      if (shown && tileCount(shown.root) >= TILE_LIMIT) return state;
      if (action.id !== undefined) {
        const other = state.tabs.find((tab) => tab.id === action.id);
        if (!other || other.id === active.id) return state;
        if (shown && tileIds(shown.root).includes(other.id)) return state;
        // A outra guia vem para o workspace da ativa e fica ao lado dela.
        const moved = inWorkspace(other, workspaceOf(active));
        const tabs = insertAfter(
          state.tabs.filter((tab) => tab.id !== other.id),
          active.id,
          moved,
        );
        const root = shown
          ? insertTile(shown.root, active.id, other.id, "right")
          : pairTile(active.id, other.id);
        return wakeTiles(pruneOrphans(withTile({ ...state, tabs }, root)));
      }
      const tab = inWorkspace(homeTab(state.nextId), workspaceOf(active));
      const root = shown
        ? insertTile(shown.root, active.id, tab.id, "right")
        : pairTile(active.id, tab.id);
      const next = withTile(
        { ...state, tabs: insertAfter(state.tabs, active.id, tab), nextId: state.nextId + 1 },
        root,
      );
      return wakeTiles(activate(next, tab));
    }

    case "split/close":
      return state.split ? { ...state, split: null } : state;

    case "split/swap":
      if (!state.split) return state;
      return withTile(state, mirrorTile(state.split.root));

    case "tile/insert": {
      const dragged = state.tabs.find((tab) => tab.id === action.id);
      const target = state.tabs.find((tab) => tab.id === action.target);
      if (!dragged || !target || dragged.id === target.id) return state;
      const shown = splitShown(state);
      let root: TileNode;
      if (shown && tileIds(shown.root).includes(target.id)) {
        root = insertTile(shown.root, target.id, dragged.id, action.edge);
        if (root === shown.root) return state;
      } else if (target.id === state.activeId && action.edge !== "center") {
        root = insertTile({ tab: target.id }, target.id, dragged.id, action.edge);
      } else return state;
      if (isLeaf(root)) return state;
      // A guia arrastada vem para o workspace do pane (o tiling só vê um workspace).
      const moved = inWorkspace(dragged, workspaceOf(target));
      const tabs = state.tabs.map((tab) => (tab.id === dragged.id ? moved : tab));
      const next = pruneOrphans(withTile({ ...state, tabs }, root));
      return wakeTiles(activate(next, moved));
    }

    case "tile/preset": {
      const active = state.tabs.find((tab) => tab.id === state.activeId);
      if (!active) return state;
      const shown = splitShown(state);
      let ids: number[];
      if (shown) ids = tileIds(shown.root);
      else {
        // Sem tiling: a ativa e as seguintes do workspace (2 lado a lado, 4 na grade).
        const display = workspaceTabs(state);
        const at = Math.max(
          0,
          display.findIndex((tab) => tab.id === active.id),
        );
        const ordered = [...display.slice(at), ...display.slice(0, at)];
        ids = ordered.slice(0, action.preset === "grid" ? 4 : 2).map((tab) => tab.id);
      }
      if (ids.length < 2) {
        const tab = inWorkspace(homeTab(state.nextId), workspaceOf(active));
        const next = {
          ...state,
          tabs: insertAfter(state.tabs, active.id, tab),
          nextId: state.nextId + 1,
        };
        return wakeTiles(withTile(next, presetTile([active.id, tab.id], action.preset)));
      }
      return wakeTiles(withTile(state, presetTile(ids, action.preset)));
    }

    case "tile/remove": {
      const shown = splitShown(state);
      const id = action.id ?? state.activeId;
      if (!shown) return state;
      const ids = tileIds(shown.root);
      const at = ids.indexOf(id);
      if (at < 0) return state;
      const next = withTile(state, removeTile(shown.root, id));
      if (id !== state.activeId) return next;
      // O pane ativo fechou: o foco vai para o vizinho na ordem de leitura.
      const rest = ids.filter((item) => item !== id);
      const neighbor = state.tabs.find((tab) => tab.id === (rest[at] ?? rest[at - 1]));
      return neighbor ? activate(next, neighbor) : next;
    }

    case "tile/resize": {
      if (!state.split) return state;
      const root = resizeTile(state.split.root, action.path, action.index, action.position);
      return root === state.split.root ? state : { ...state, split: { root } };
    }

    case "tile/focus": {
      const shown = splitShown(state);
      if (!shown) return state;
      const id = neighborTile(shown.root, state.activeId, action.direction);
      const tab = state.tabs.find((item) => item.id === id);
      return tab ? activate(state, tab) : state;
    }
  }
}

export { initialState };
