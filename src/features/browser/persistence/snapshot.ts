import { parseAgzosServices } from "@/features/account/services-model";
import { parseFeaturePrefs } from "../feature-prefs";
import { clampGlassOpacity } from "../glass";
import { parseToolbarLayout } from "../toolbar-layout";
import { emptyColorLibrary, parseColorLibrary, type ColorLibrary } from "@/features/colors/color";
import { parseBookmarks } from "../bookmarks";
import { parseClosedEntry } from "../closed-tabs";
import { parseLimits } from "../control/limits";
import {
  clampPanelWidth,
  clampSideBarWidth,
  parsePanelWidths,
  parseSidePanels,
  withNewSidePanels,
} from "../side-panels";
import { parseSoundTick, parseSoundVolume } from "@/features/sounds/sounds";
import { isMusicUrl } from "@/features/media/audio/model";
import { isEditorUrl } from "@/features/editor/url";
import { parsePlaylists, type Playlist } from "@/features/media/audio/playlists";
import { parseGestures } from "@/features/gestures/gestures";
import { parseChains } from "@/features/chains/model";
import { isChainCommand } from "@/features/chains/step";
import { clampTerminalHeight } from "@/features/terminal/model";
import { parseTerminalSettings } from "@/features/terminal/config";
import { parseDashboard, parseHomeMode } from "@/features/dashboard/layout";
import type { HydratePayload } from "../store/reducer";
import {
  BOOKMARKS_URL,
  CLOSED_TABS_LIMIT,
  DIAL_URL,
  SCRATCHPAD_URL,
  HIBERNATE_MINUTES,
  HISTORY_URL,
  SETTINGS_URL,
  AI_CHAT_WIDTH,
  defaultPrefs,
  type BrowserState,
  type Prefs,
} from "../store/state";
import {
  NOTES_LIMIT,
  NOTE_TEXT_LIMIT,
  SESSION_ID_RE,
  cleanTabTitle,
  TAB_GROUP_COLORS,
  noteKeyOf,
  type BookmarkNode,
  type PageNote,
  type ClosedTab,
  type Entry,
  type QuickLink,
  type SplitView,
  type Tab,
  type TabGroup,
  type Workspace,
} from "../types";
import {
  parseTileLayout,
  removeTile,
  serializeTileLayout,
  tileIds,
  type TileNode,
} from "../tiling";

export const SNAPSHOT_VERSION = 1;

/** Formato gravado em disco (localStorage na web, tabela kv do SQLite no desktop). */
export type Snapshot = {
  version: typeof SNAPSHOT_VERSION;
  prefs: Prefs;
  session: {
    tabs: Tab[];
    activeId: number | null;
    /** 2.0: grupos, workspaces e tela dividida desta janela. */
    groups?: TabGroup[];
    workspaces?: Workspace[];
    split?: SplitView | null;
  };
  /** null = usar os atalhos padrão. */
  links: QuickLink[] | null;
  /** Cards do Discador (3.0); null/ausente = os padrão. */
  dial?: QuickLink[] | null;
  closedTabs: ClosedTab[];
  /** null = ainda não existia (antes da 1.6): os favoritos nascem dos atalhos. */
  bookmarks: BookmarkNode[] | null;
  /** Notas por página (4.5); ausente = nenhuma. */
  notes?: Record<string, PageNote>;
  /** 4.7: ColorTools (histórico e paletas). */
  colors?: ColorLibrary;
  /**
   * 5.1: biblioteca de vídeo e áudio. Só a lê/grava a própria biblioteca (media-store); o
   * snapshot da casca não a carrega, então a gravação dele a mantém (ver store.ts).
   */
  media?: MediaLibrary;
};

export type MediaKind = "video" | "audio";
export type MediaRecent = {
  path: string;
  kind: MediaKind;
  /** Segundos onde parou. */
  position: number;
  /** Duração em segundos (0 = desconhecida). */
  duration: number;
  /** Quando foi tocado (ms desde a época). */
  at: number;
};
export type MediaLibrary = {
  recent: MediaRecent[];
  favorites: string[];
  /** Pastas fixadas no seletor de pastas. */
  folders: string[];
  /** 5.1: playlists do agzos://musica (validadas em parsePlaylists). */
  playlists: Playlist[];
};
export const MEDIA_RECENT_LIMIT = 60;
export const MEDIA_PATHS_LIMIT = 200;

export const SNAPSHOT_SECTIONS = [
  "version",
  "prefs",
  "session",
  "links",
  "closedTabs",
  "bookmarks",
  "dial",
  "notes",
  "colors",
  "media",
  // 5.3: sessões salvas e Foco (Pomodoro e tarefas). Como "media", têm leitura e gravação
  // próprias (features/sessions/store.ts, features/focus/store.ts).
  "savedSessions",
  "focus",
  // 5.4: feeds (features/feeds/store.ts) e agenda (features/calendar/store.ts).
  "feeds",
  "calendar",
  // 5.5: grupos de abas salvos (features/browser/tab-groups.ts, v55-groups.tsx).
  "tabGroups",
] as const;

const INTERNAL_URLS = new Set([
  HISTORY_URL,
  BOOKMARKS_URL,
  SETTINGS_URL,
  DIAL_URL,
  SCRATCHPAD_URL,
  // 5.3: Sessões salvas (inline para não importar features/sessions, que importa daqui).
  "agzos://sessoes",
  // 5.4: Feeds e Agenda.
  "agzos://feeds",
  "agzos://agenda",
]);
/** agzos://musica aceita ?file=… (arquivo aberto de fora); o resto é igual ao das outras. */
// 5.1: agzos://videos (com ?file=… quando abre um arquivo de fora). Inline para não importar
// video/model.ts, que já importa deste arquivo.
const isVideosUrl = (url: string) => url === "agzos://videos" || url.startsWith("agzos://videos?");
const isInternalUrl = (url: string) =>
  INTERNAL_URLS.has(url) || isMusicUrl(url) || isVideosUrl(url) || isEditorUrl(url);

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";

function parseEntry(value: unknown): Entry | null {
  if (!isObject(value) || !isString(value["title"]) || !isString(value["url"])) return null;
  const kind =
    value["kind"] === "home"
      ? "home"
      : value["kind"] === "page"
        ? "page"
        : value["kind"] === "internal" && isInternalUrl(value["url"])
          ? "internal"
          : null;
  return kind ? { title: value["title"], url: value["url"], kind } : null;
}

function parseTab(value: unknown): Tab | null {
  if (!isObject(value) || !Number.isSafeInteger(value["id"]) || !Array.isArray(value["history"])) {
    return null;
  }
  const history = value["history"].map(parseEntry).filter((entry) => entry !== null);
  if (!history.length) return null;
  const rawIndex = Number.isInteger(value["index"]) ? (value["index"] as number) : 0;
  const tab: Tab = {
    id: value["id"] as number,
    history,
    index: Math.min(Math.max(rawIndex, 0), history.length - 1),
  };
  if (value["pinned"] === true) tab.pinned = true;
  if (Number.isSafeInteger(value["groupId"])) tab.groupId = value["groupId"] as number;
  if (Number.isSafeInteger(value["workspaceId"])) {
    tab.workspaceId = value["workspaceId"] as number;
  }
  if (value["muted"] === true) tab.muted = true;
  // Session Tab (4.5): o id aponta para a partição; a cor só aceita hex.
  const session = value["session"];
  if (
    isObject(session) &&
    isString(session["id"]) &&
    SESSION_ID_RE.test(session["id"]) &&
    isString(session["color"]) &&
    /^#[0-9a-f]{6}$/i.test(session["color"])
  ) {
    tab.session = { id: session["id"], color: session["color"] };
  }
  if (isString(value["favicon"]) && /^(https?:|data:image\/)/.test(value["favicon"])) {
    tab.favicon = value["favicon"];
  }
  // 5.5: nome próprio da guia (tab_rename); texto limpo, sem quebras e dentro do limite.
  const customTitle = cleanTabTitle(value["customTitle"]);
  if (customTitle) tab.customTitle = customTitle;
  return tab;
}

export function parseTabs(value: unknown): Tab[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const tabs: Tab[] = [];
  for (const item of value) {
    // Abas anônimas nunca deveriam estar em disco; se estiverem, são descartadas.
    if (isObject(item) && item["private"] === true) continue;
    const tab = parseTab(item);
    if (tab && !seen.has(tab.id)) {
      seen.add(tab.id);
      tabs.push(tab);
    }
  }
  return tabs;
}

/**
 * 5.3: guia que chega de outra janela (destacar/soltar). Mesma validação do disco, mas a
 * anônima continua anônima (ela só existe em memória, nas duas janelas).
 */
export function parseMovedTab(value: unknown): Tab | null {
  const tab = parseTab(value);
  if (!tab) return null;
  if (isObject(value) && value["private"] === true) {
    const { session: _session, ...rest } = tab;
    return { ...rest, private: true };
  }
  return tab;
}

export function parseGroups(value: unknown): TabGroup[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const groups: TabGroup[] = [];
  for (const item of value) {
    if (!isObject(item) || !Number.isSafeInteger(item["id"]) || seen.has(item["id"] as number)) {
      continue;
    }
    const color = (TAB_GROUP_COLORS as readonly unknown[]).includes(item["color"])
      ? (item["color"] as TabGroup["color"])
      : "grey";
    seen.add(item["id"] as number);
    groups.push({
      id: item["id"] as number,
      title: isString(item["title"]) ? item["title"].slice(0, 60) : "",
      color,
      ...(item["collapsed"] === true ? { collapsed: true } : {}),
      // 5.3: pilha de guias (o resto é igual ao grupo).
      ...(item["kind"] === "stack" ? { kind: "stack" as const } : {}),
      // 5.5: grupos 2.0 (fixado e nome oculto no chip).
      ...(item["pinned"] === true ? { pinned: true } : {}),
      ...(item["hideName"] === true ? { hideName: true } : {}),
    });
  }
  return groups;
}

export function parseWorkspaces(value: unknown): Workspace[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<number>();
  const workspaces: Workspace[] = [];
  for (const item of value) {
    if (!isObject(item) || !Number.isSafeInteger(item["id"]) || seen.has(item["id"] as number)) {
      continue;
    }
    if (!isString(item["name"]) || !item["name"].trim()) continue;
    seen.add(item["id"] as number);
    workspaces.push({
      id: item["id"] as number,
      name: item["name"].trim().slice(0, 40),
      icon: isString(item["icon"]) && item["icon"] ? item["icon"].slice(0, 8) : "🗂️",
    });
  }
  return workspaces;
}

/**
 * Tela dividida / tiling da sessão. Lê a árvore do 5.3 e migra o par do 2.0
 * (`{ ids: [a, b], ratio }`) para uma divisão lado a lado.
 */
export function parseSplit(value: unknown): SplitView | null {
  return parseTileLayout(value);
}

/** Layout só com as guias gravadas; com menos de duas, nada. */
function savedTile(split: SplitView, saved: Set<number>): SplitView | null {
  let root: TileNode | null = split.root;
  for (const id of tileIds(split.root)) if (!saved.has(id) && root) root = removeTile(root, id);
  return root ? serializeTileLayout({ root }) : null;
}

export function parseLinks(value: unknown): QuickLink[] | null {
  if (!Array.isArray(value)) return null;
  return value
    .filter(
      (item): item is QuickLink =>
        isObject(item) && isString(item["name"]) && isString(item["url"]),
    )
    .map((link) => quickLinkOf(link));
}

/** Só os campos conhecidos; a categoria entra quando é um texto não vazio. */
function quickLinkOf(link: QuickLink): QuickLink {
  const category = isString(link.category) ? link.category.trim().slice(0, 40) : "";
  return category
    ? { name: link.name, url: link.url, category }
    : { name: link.name, url: link.url };
}

/** Cards do Discador: só nome e endereço válidos, sem repetir endereço. */
export function parseDial(value: unknown): QuickLink[] | null {
  const links = parseLinks(value);
  if (!links) return null;
  const seen = new Set<string>();
  return links
    .filter((link) => link.url.trim() && !seen.has(link.url) && Boolean(seen.add(link.url)))
    .map((link) => quickLinkOf(link));
}

export function parseClosedTabs(value: unknown): ClosedTab[] {
  if (!Array.isArray(value)) return [];
  // 5.3.0: ícone da guia e janelas fechadas (`tabs`); entradas antigas seguem valendo.
  return value
    .map(parseClosedEntry)
    .filter((item): item is ClosedTab => item !== null)
    .slice(-CLOSED_TABS_LIMIT);
}

/** Acento padrão até a 4.1.3. */
const LEGACY_ACCENT = "#D43420";

/** Origens https da ponte de Chromecast; ausente = padrão, inválido some. */
function parseCastOrigins(value: unknown): string[] {
  if (!Array.isArray(value)) return [...defaultPrefs.castOrigins];
  const out: string[] = [];
  for (const item of value) {
    if (!isString(item)) continue;
    try {
      const url = new URL(item);
      if (
        url.protocol === "https:" &&
        url.origin === item &&
        /^[a-z0-9.-]+(:\d+)?$/.test(item.slice(8)) &&
        !out.includes(item)
      ) {
        out.push(item);
      }
    } catch {
      // origem inválida: some
    }
  }
  return out.slice(0, 50);
}

/**
 * 5.3.0: cadeias (só comandos do registro) e gestos; ação de gesto com comando ou cadeia
 * que não existe mais volta ao padrão.
 */
function parseChainPrefs(raw: Record<string, unknown>): Pick<Prefs, "chains" | "gestures"> {
  const chains = parseChains(raw["chains"], isChainCommand);
  const ids = new Set(chains.map((chain) => chain.id));
  return {
    chains,
    gestures: parseGestures(raw["gestures"], {
      command: isChainCommand,
      chain: (id) => ids.has(id),
    }),
  };
}

export function parsePrefs(value: unknown): Prefs {
  const raw = isObject(value) ? value : {};
  const bool = (key: keyof Prefs) =>
    typeof raw[key] === "boolean" ? (raw[key] as boolean) : (defaultPrefs[key] as boolean);
  return {
    dark: bool("dark"),
    shield: bool("shield"),
    aiOpen: bool("aiOpen"),
    aiSidebar: bool("aiSidebar"),
    aiChatWidth:
      typeof raw["aiChatWidth"] === "number" && Number.isFinite(raw["aiChatWidth"])
        ? Math.round(Math.min(AI_CHAT_WIDTH.max, Math.max(AI_CHAT_WIDTH.min, raw["aiChatWidth"])))
        : defaultPrefs.aiChatWidth,
    notesOpen: bool("notesOpen"),
    readerFontSize:
      typeof raw["readerFontSize"] === "number" && Number.isFinite(raw["readerFontSize"])
        ? Math.round(Math.min(26, Math.max(15, raw["readerFontSize"])))
        : defaultPrefs.readerFontSize,
    pipMode: raw["pipMode"] === "nativo" ? "nativo" : "agzos",
    railCollapsed: bool("railCollapsed"),
    bookmarksBar: bool("bookmarksBar"),
    searchSuggestions: bool("searchSuggestions"),
    keyBarPinned: bool("keyBarPinned"),
    hibernate: bool("hibernate"),
    sidebar: bool("sidebar"),
    ...withNewSidePanels(parseSidePanels(raw["sidePanels"]), raw["sidePanelsSeen"]),
    ...parseLimits(raw),
    sidePanelWidth: clampPanelWidth(raw["sidePanelWidth"]),
    sideBarWidth: clampSideBarWidth(raw["sideBarWidth"]),
    agzosServices: parseAgzosServices(raw["agzosServices"]),
    sidePanelWidths: parsePanelWidths(raw["sidePanelWidths"]),
    sounds: bool("sounds"),
    soundHover: bool("soundHover"),
    soundKeys: bool("soundKeys"),
    soundTick: parseSoundTick(raw["soundTick"]),
    soundVolume: parseSoundVolume(raw["soundVolume"], defaultPrefs.soundVolume),
    hibernateMinutes: (HIBERNATE_MINUTES as readonly unknown[]).includes(raw["hibernateMinutes"])
      ? (raw["hibernateMinutes"] as number)
      : defaultPrefs.hibernateMinutes,
    engine:
      raw["engine"] === "yandex" || raw["engine"] === "duckduckgo" ? raw["engine"] : "duckduckgo",
    orientation: raw["orientation"] === "vertical" ? "vertical" : "horizontal",
    stackMode: raw["stackMode"] === "accordion" ? "accordion" : "two-level",
    pausedHosts: Array.isArray(raw["pausedHosts"])
      ? [...new Set(raw["pausedHosts"].filter(isString))]
      : [],
    cookieNotices: bool("cookieNotices"),
    cookieNoticeHosts: Array.isArray(raw["cookieNoticeHosts"])
      ? [...new Set(raw["cookieNoticeHosts"].filter(isString))]
      : [],
    castOrigins: parseCastOrigins(raw["castOrigins"]),
    passkeys:
      raw["passkeys"] === "block" || raw["passkeys"] === "allow" ? raw["passkeys"] : "click",
    // 4.5: o vermelho padrão antigo (#D43420) vira o novo padrão (#D10A11).
    accentColor:
      isString(raw["accentColor"]) && /^#[0-9a-f]{6}$/i.test(raw["accentColor"])
        ? raw["accentColor"].toUpperCase() === LEGACY_ACCENT
          ? defaultPrefs.accentColor
          : raw["accentColor"]
        : defaultPrefs.accentColor,
    backgroundImage: isString(raw["backgroundImage"])
      ? raw["backgroundImage"]
      : defaultPrefs.backgroundImage,
    backgroundBlur:
      typeof raw["backgroundBlur"] === "number"
        ? raw["backgroundBlur"]
        : defaultPrefs.backgroundBlur,
    backgroundOpacity:
      typeof raw["backgroundOpacity"] === "number"
        ? raw["backgroundOpacity"]
        : defaultPrefs.backgroundOpacity,
    uiBlur: typeof raw["uiBlur"] === "boolean" ? raw["uiBlur"] : defaultPrefs.uiBlur,
    glassOpacity: clampGlassOpacity(raw["glassOpacity"]),
    aiModel: isString(raw["aiModel"]) ? raw["aiModel"].slice(0, 120) : defaultPrefs.aiModel,
    ...parseChainPrefs(raw),
    terminalOpen: bool("terminalOpen"),
    terminalHeight: clampTerminalHeight(raw["terminalHeight"]),
    terminalShell: isString(raw["terminalShell"])
      ? raw["terminalShell"].slice(0, 260)
      : defaultPrefs.terminalShell,
    terminal: parseTerminalSettings(raw["terminal"]),
    features: parseFeaturePrefs(raw["features"]),
    terminalCwd: isString(raw["terminalCwd"])
      ? raw["terminalCwd"].slice(0, 1024)
      : defaultPrefs.terminalCwd,
    statusBar: bool("statusBar"),
    toolbarLayout: parseToolbarLayout(raw["toolbarLayout"]),
    // 5.4 Painel: ids desconhecidos somem; os reservados (feeds, calendar) ficam.
    homeMode: parseHomeMode(raw["homeMode"]),
    dashboard: parseDashboard(raw["dashboard"]),
  };
}

/** Aceita qualquer coisa vinda do disco; campos inválidos voltam ao padrão. */
export function parseSnapshot(value: unknown): Snapshot | null {
  if (!isObject(value) || value["version"] !== SNAPSHOT_VERSION) return null;
  const session = isObject(value["session"]) ? value["session"] : {};
  const activeId = Number.isSafeInteger(session["activeId"])
    ? (session["activeId"] as number)
    : null;
  return {
    version: SNAPSHOT_VERSION,
    prefs: parsePrefs(value["prefs"]),
    session: {
      tabs: parseTabs(session["tabs"]),
      activeId,
      groups: parseGroups(session["groups"]),
      workspaces: parseWorkspaces(session["workspaces"]),
      split: parseSplit(session["split"]),
    },
    links: parseLinks(value["links"]),
    dial: parseDial(value["dial"]),
    closedTabs: parseClosedTabs(value["closedTabs"]),
    bookmarks: parseBookmarks(value["bookmarks"]),
    notes: parseNotes(value["notes"]),
    colors: parseColorLibrary(value["colors"]),
    ...(value["media"] === undefined ? {} : { media: parseMedia(value["media"]) }),
  };
}

export const emptyMedia = (): MediaLibrary => ({
  recent: [],
  favorites: [],
  folders: [],
  playlists: [],
});

/** Caminho absoluto de Windows, Mac ou Linux, sem ser absurdo de tamanho. */
function isPathLike(value: unknown): value is string {
  return (
    isString(value) &&
    value.length > 0 &&
    value.length <= 4096 &&
    (value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\"))
  );
}

/** Biblioteca gravada → só o válido (caminhos absolutos, sem repetição, dentro dos limites). */
export function parseMedia(value: unknown): MediaLibrary {
  if (!isObject(value)) return emptyMedia();
  const recent: MediaRecent[] = [];
  const seen = new Set<string>();
  if (Array.isArray(value["recent"])) {
    for (const item of value["recent"]) {
      if (!isObject(item) || !isPathLike(item["path"]) || seen.has(item["path"])) continue;
      if (item["kind"] !== "video" && item["kind"] !== "audio") continue;
      const position = Number(item["position"]);
      const duration = Number(item["duration"]);
      const at = Number(item["at"]);
      if (!Number.isFinite(position) || !Number.isFinite(duration) || !Number.isFinite(at))
        continue;
      seen.add(item["path"]);
      recent.push({
        path: item["path"],
        kind: item["kind"],
        position: Math.max(0, position),
        duration: Math.max(0, duration),
        at,
      });
    }
  }
  const paths = (list: unknown) =>
    Array.isArray(list) ? [...new Set(list.filter(isPathLike))].slice(0, MEDIA_PATHS_LIMIT) : [];
  return {
    recent: recent.sort((a, b) => b.at - a.at).slice(0, MEDIA_RECENT_LIMIT),
    favorites: paths(value["favorites"]),
    folders: paths(value["folders"]),
    playlists: parsePlaylists(value["playlists"]),
  };
}

/** Notas gravadas → só as válidas (chave igual à da URL, texto dentro do limite). */
export function parseNotes(value: unknown): Record<string, PageNote> {
  if (!isObject(value)) return {};
  const notes: [string, PageNote][] = [];
  for (const [key, item] of Object.entries(value)) {
    if (!isObject(item) || !isString(item["url"]) || !isString(item["text"])) continue;
    if (noteKeyOf(item["url"]) !== key || !item["text"].trim()) continue;
    notes.push([
      key,
      {
        url: item["url"].slice(0, 4000),
        title: isString(item["title"]) ? item["title"].slice(0, 300) : "",
        text: item["text"].slice(0, NOTE_TEXT_LIMIT),
        updatedAt: Number.isFinite(item["updatedAt"]) ? (item["updatedAt"] as number) : 0,
      },
    ]);
  }
  return Object.fromEntries(
    notes.sort((a, b) => b[1].updatedAt - a[1].updatedAt).slice(0, NOTES_LIMIT),
  );
}

export type PersistedSlice = Pick<
  BrowserState,
  "tabs" | "activeId" | "prefs" | "links" | "closedTabs" | "bookmarks"
> &
  Partial<Pick<BrowserState, "groups" | "workspaces" | "split" | "dial" | "notes" | "colors">>;

export function snapshotOf(state: PersistedSlice): Snapshot {
  const tabs = state.tabs.filter((tab) => !tab.private).map(({ private: _private, ...tab }) => tab);
  return {
    version: SNAPSHOT_VERSION,
    prefs: state.prefs,
    session: {
      tabs,
      activeId: tabs.some((tab) => tab.id === state.activeId) ? state.activeId : null,
      groups: state.groups ?? [],
      workspaces: state.workspaces ?? [],
      // 5.3: panes de guias que não são gravadas (anônimas) saem do layout salvo.
      split: state.split ? savedTile(state.split, new Set(tabs.map((tab) => tab.id))) : null,
    },
    links: state.links,
    dial: state.dial ?? null,
    closedTabs: state.closedTabs.slice(-CLOSED_TABS_LIMIT),
    bookmarks: state.bookmarks,
    notes: state.notes ?? {},
    colors: state.colors ?? emptyColorLibrary,
  };
}

export function toHydratePayload(snapshot: Snapshot | null): HydratePayload | null {
  if (!snapshot) return null;
  return {
    prefs: snapshot.prefs,
    tabs: snapshot.session.tabs.length ? snapshot.session.tabs : null,
    activeId: snapshot.session.activeId,
    links: snapshot.links,
    dial: snapshot.dial ?? null,
    closedTabs: snapshot.closedTabs,
    bookmarks: snapshot.bookmarks,
    groups: snapshot.session.groups ?? [],
    workspaces: snapshot.session.workspaces ?? [],
    split: snapshot.session.split ?? null,
    notes: snapshot.notes ?? {},
    colors: snapshot.colors ?? emptyColorLibrary,
  };
}

// --- Formato antigo (v1.3.x): uma chave de localStorage por preferência. ---

export const LEGACY_KEYS = [
  "agzos-theme",
  "agzos-tabs",
  "agzos-engine",
  "agzos-shield",
  "agzos-ai",
  "agzos-links",
  "agzos-paused-hosts",
  "agzos-tab-orientation",
  "agzos-tab-rail-collapsed",
  "agzos-closed-tabs",
] as const;

function readJson(storage: StorageLike, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** Lê o estado gravado pela 1.3.x. Retorna null quando nenhuma chave antiga existe. */
export function readLegacySnapshot(storage: StorageLike): Snapshot | null {
  if (!LEGACY_KEYS.some((key) => storage.getItem(key) !== null)) return null;
  const tabs = parseTabs(readJson(storage, "agzos-tabs"));
  return {
    version: SNAPSHOT_VERSION,
    prefs: parsePrefs({
      dark: storage.getItem("agzos-theme") === "dark",
      shield: storage.getItem("agzos-shield") !== "off",
      aiOpen: storage.getItem("agzos-ai") !== "off",
      engine: storage.getItem("agzos-engine"),
      orientation: storage.getItem("agzos-tab-orientation"),
      railCollapsed: storage.getItem("agzos-tab-rail-collapsed") === "1",
      pausedHosts: readJson(storage, "agzos-paused-hosts"),
    }),
    // A 1.3 abria sempre na primeira aba.
    session: { tabs, activeId: tabs[0]?.id ?? null, groups: [], workspaces: [], split: null },
    links: parseLinks(readJson(storage, "agzos-links")),
    dial: null,
    // A 1.3 empilhava no fim e reabria o último.
    closedTabs: parseClosedTabs(readJson(storage, "agzos-closed-tabs")),
    bookmarks: null,
    notes: {},
    colors: emptyColorLibrary,
  };
}

export function clearLegacy(storage: StorageLike) {
  for (const key of LEGACY_KEYS) storage.removeItem(key);
}
