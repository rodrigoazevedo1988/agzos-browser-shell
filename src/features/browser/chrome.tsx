import { MoreHorizontal } from "lucide-react";
import {
  cookieNoticeHostOf,
  cookieNoticesHidden,
  withCookieNoticeHost,
} from "@/features/cookie-notices/rules";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type MouseEvent,
} from "react";

import { Button } from "@/components/ui/button";
import { AI_NEW_CHAT_EVENT } from "@/features/ai/events";
import { runGesture } from "@/features/gestures/run";
import { useCommandChains } from "@/features/chains/use-chains";
import { useGestures } from "@/features/gestures/use-gestures";
import { TerminalDock } from "@/features/terminal/dock";
import { TerminalView } from "@/features/terminal/view";
import { DevtoolsDock } from "@/features/dev/devtools-dock";
import { terminalKeepsBrowserKey } from "@/features/terminal/model";
import { clampGlassOpacity, glassOpacityClass } from "./glass";
import { BookmarkEditor } from "@/features/bookmarks/editor";
import { BookmarksManager, type BookmarkActions } from "@/features/bookmarks/manager";
import { batchProgress } from "@/features/downloads/format";
import { DownloadsPanel } from "@/features/downloads/panel";
import { categoriesOf } from "@/features/dial/dial";
import { LinkDialog } from "@/features/dial/link-dialog";
import { DashboardContext } from "@/features/dashboard/context";
import { DashboardView } from "@/features/dashboard/view";
import { DialPage } from "@/features/dial/page";
import { HistoryPage } from "@/features/history/page";
import { KeyPanel, type KeySection } from "@/features/key/panel";
import { AutofillPopup, type AutofillStatus, type QuickLogin } from "@/features/key/autofill-popup";
import { KeyBar } from "@/features/key/key-bar";
import { SavePrompt, type SaveCandidate } from "@/features/key/save-prompt";
import { LearnPrompt } from "@/features/key/learn-prompt";
import { profileSummary } from "@/features/key/form-fill";
import { useFormFill } from "@/features/key/use-form-fill";
import {
  walletCandidates,
  walletKindOf,
  walletKindsFor,
  walletSummary,
  walletValues,
} from "@/features/key/wallet";
import { PrivacyPanel } from "@/features/privacy/panel";
import { type AppMenuAction } from "@/features/settings/menu";
import { SitePanel } from "@/features/site/panel";
import { originOf } from "@/features/site/permissions";
import { useUiSounds } from "@/features/sounds/use-ui-sounds";
import { cn } from "@/lib/utils";

import { childrenOf, newBookmarkId } from "./bookmarks";
import {
  commandForKey,
  commands,
  isEnabled,
  reopenClosed,
  moveStackToWindow,
  runCommand,
  shortcutCombo,
  shortcutKey,
  stackSelection,
  type CommandContext,
} from "./commands";
import {
  desktopBridge,
  type DesktopBridge,
  type DesktopPermissionRequest,
  type ExtensionInfo,
  type GestureEvent,
  type NativeMenuItem,
  type PwaTabState,
  type ReaderArticle,
  type SitePermission,
  type StartupInfo,
  type UpdateState,
} from "./desktop";
import { useDesktopSync } from "./desktop-sync";
import { PanelView, type PanelSpec } from "./overlay/panels";
import { useLiveOverlay } from "./overlay/use-live-overlay";
import { useThemeShell } from "@/features/themes/shell";
import { switchPresetMode } from "@/features/themes/store";
import { WorkspaceButton } from "./ui/workspace-panel";
import { SIDE_PANEL_APPS, type SidePanelApp, panelWidthOf, sidePanelApp } from "./side-panels";
import {
  CONTROL_PANEL,
  PORTS_PANEL,
  SideBar,
  SideBarResize,
  SidePanel,
  type SideMoreAnchor,
} from "./ui/side-bar";
import { CaptureDialog, type CaptureSources } from "@/features/capture/dialog";
import { composeLayers, composeStrips } from "@/features/capture/compose";
import { PortsPanel } from "@/features/dev/ports-panel";
import { NotesPanel } from "@/features/notes/panel";
import { READER_FONT, ReaderView } from "@/features/reader/view";
import { useReaderClean } from "@/features/reader/use-reader-clean";
import { DownloadsManager } from "@/features/downloads/manager";
import { editorUrlOf, isEditorUrl, newEditorSession } from "@/features/editor/url";
import { createDownloadsApi } from "@/features/downloads/api";
import { PdfHelpPage } from "@/features/pdf/help";
import { comboLabel, comboOfHotkey } from "./feature-prefs";
import { useTranslateShell, type TranslatePanelKind } from "@/features/translate/use-translate";
import { useCastShell, type CastPanelKind } from "@/features/cast/use-cast";
import { useCookieEditorShell, type CookiePanelKind } from "@/features/cookies/use-cookie-editor";
import { useVolumeShell, type VolumePanelKind } from "@/features/volume/use-volume";
import { useFlixShell } from "@/features/flix/use-flix";
import { useYtdlpShell, type YtdlpPanelKind } from "@/features/ytdlp/use-ytdlp";
import { useV47Shell, type PdfRequest } from "./v47-shell";
import { useV48Shell } from "./v48-shell";
import { useV53Shell } from "./v53-shell";
import { useV55Groups } from "./v55-groups";
import { tabSelection } from "./tab-groups";
import { useV54Shell } from "./v54-shell";
import { StatusBar } from "./ui/status-bar";
import { ToolbarEditorBar } from "./ui/toolbar-editor";
import { useV54FeedsShell, type DailyDock } from "./v54-feeds-shell";
import { FeedsPanel } from "@/features/feeds/panel";
import { AgendaPanel } from "@/features/calendar/panel";
import { FEEDS_URL } from "@/features/feeds/model";
import { CALENDAR_URL } from "@/features/calendar/model";
import { FocusIndicator, FocusPanel, PauseScreen } from "@/features/focus/panel";
import { SAVED_SESSIONS_URL } from "@/features/sessions/model";
import { SavedSessionsPage } from "@/features/sessions/page";
import type { SettingsSectionId } from "@/features/settings/page";
import type { ToolId } from "@/features/tools/tools";
import type { ExtensionMenuAction } from "@/features/extensions/menu";

type Rect = { x: number; y: number; width: number; height: number };
const rectOfDom = (box: DOMRect): Rect => ({
  x: Math.round(box.left),
  y: Math.round(box.top),
  width: Math.round(box.width),
  height: Math.round(box.height),
});
import { paletteItems } from "./palette-items";
import { engineOf } from "./engines";
import { STRIP_MENU, TAB_MENU, buildMenu } from "./menus";
import { resolveInput } from "./omnibox-input";
import { reloadOptionsOf, type ReloadMode } from "./reload";
import { defaultHistoryStore } from "./persistence/history-store";
import { recentlyClosedItems } from "./closed-tabs";
import {
  groupHistoryByPeriod,
  loadRecentVisits,
  type HistoryPeriod,
} from "@/features/history/periods";
import { useVault } from "./persistence/use-vault";
import { usePersistence } from "./persistence/use-persistence";
import { browserReducer } from "./store/reducer";
import { loginUrlOf, matchesForUrl, relatedForUrl, withLoginUrl } from "./vault";
import {
  activeStackOf,
  activeTabOf,
  currentBookmark,
  entryOf,
  hostOf,
  navState,
  splitShownIds,
  stackLead,
  stackMembers,
  workspaceTabs,
} from "./store/selectors";
import {
  BOOKMARKS_URL,
  DIAL_URL,
  HISTORY_URL,
  SCRATCHPAD_URL,
  DOWNLOADS_URL,
  PDF_URL,
  PDF_HELP_URL,
  IMAGEM_URL,
  SETTINGS_URL,
  defaultPrefs,
  initialState,
  type Prefs,
} from "./store/state";
import { ContextMenu, useContextMenu } from "./tab-menu";
import {
  BOOKMARK_BAR,
  isStack,
  noteKeyOf,
  type BookmarkNode,
  type Entry,
  type Tab,
  type TabGroup,
  type VaultEntry,
} from "./types";
import { BookmarksBar } from "./ui/bookmarks-bar";
import type { FolderAnchor } from "./ui/folder-dropdown";
import { folderMenu, webMenuGroups } from "./ui/shell-menu";
import { FindBar } from "./ui/find-bar";
import { PermissionBar } from "./ui/permission-bar";
import { TabSwitcher } from "./ui/tab-switcher";
import { StackBar, TabRail, TabStrip, type DragTarget } from "./ui/tab-list";
import type { TabHandlers } from "./ui/tab-item";
import { Toolbar } from "./ui/toolbar";
import { StartupNotice, UnresponsiveBar } from "./ui/notice-bars";
import { Viewport, tileDropAt, type ErrorActions, type TileDrop } from "./ui/viewport";
import { tileIds } from "./tiling";
import { WhatsNew } from "./ui/whats-new";
import { AccountButton } from "@/features/account/button";
import { ACCOUNT_URL } from "@/features/account/model";
import { isVideosUrl } from "@/features/media/video/model";
import { isMusicUrl } from "@/features/media/audio/model";
import { syncMusicTabs } from "@/features/media/audio/session";
import { ProfilePicker } from "@/features/account/picker";
import { ConnectNotice } from "@/features/account/profiles";
import { useAgzosAccount } from "@/features/account/use-account";
import { ServicesStrip, type ServicesUi } from "@/features/account/services-view";
import {
  requestAccountSection,
  staleServicePanel,
  togglePinned,
  validServiceIcon,
} from "@/features/account/services-model";
import type { ServiceOpenMode, ServicesOpenResult } from "@/features/account/services-bridge";
import { useAgzosServices } from "@/features/account/use-services";
import { tabCardOf, useTabPreview } from "./tab-preview";
import { TabPreviewCard } from "./ui/tab-preview-card";

// 5.0.3: Agzos Imagem (camadas, ajustes e exportação) é um chunk próprio.
const ImageStudioPage = lazy(() =>
  import("@/features/image-studio/page").then((module) => ({ default: module.ImageStudioPage })),
);

// Páginas internas grandes e raras (Configurações, Conta, Rascunho): chunk próprio, fora do
// bundle de abertura da casca.
const AiPanel = lazy(() =>
  import("@/features/ai/panel").then((module) => ({ default: module.AiPanel })),
);
const ControlPanel = lazy(() =>
  import("@/features/control/panel").then((module) => ({ default: module.ControlPanel })),
);
const SettingsPage = lazy(() =>
  import("@/features/settings/page").then((module) => ({ default: module.SettingsPage })),
);
const AccountPage = lazy(() =>
  import("@/features/account/page").then((module) => ({ default: module.AccountPage })),
);
// 5.4: leitor de feeds e Agenda.
const FeedsPage = lazy(() =>
  import("@/features/feeds/page").then((module) => ({ default: module.FeedsPage })),
);
const CalendarPage = lazy(() =>
  import("@/features/calendar/page").then((module) => ({ default: module.CalendarPage })),
);
const ScratchpadPage = lazy(() =>
  import("@/features/scratchpad/page").then((module) => ({ default: module.ScratchpadPage })),
);

// 4.7: PDF Tools (pdf.js, pdf-lib e o OCR) só carrega quando a página abre.
const EditorPage = lazy(() =>
  import("@/features/editor/page").then((module) => ({ default: module.EditorPage })),
);

const PdfToolsPage = lazy(() =>
  import("@/features/pdf/page").then((module) => ({ default: module.PdfToolsPage })),
);
// 5.1: biblioteca de vídeos (agzos://videos).
const VideosPage = lazy(() =>
  import("@/features/media/video/videos-page").then((module) => ({ default: module.VideosPage })),
);
// 5.1: Músicas (agzos://musica), também sob demanda.
const MusicPage = lazy(() =>
  import("@/features/media/audio/page").then((module) => ({ default: module.MusicPage })),
);

type Panel =
  | "key"
  | "privacy"
  | "menu"
  | "downloads"
  | "bookmark"
  | "site"
  | "palette"
  | "workspaces"
  | "group"
  | "folder"
  | "login"
  | "sideapps"
  | "extensions"
  | "extmenu"
  | "tools"
  | "colors"
  | "translate"
  | "translation"
  | "ytdlp"
  | "reload"
  | "cast"
  | "cookies"
  | "volume";

/** Grant do Agzos Imagem na URL agzos://imagem?grant=… (5.0.3). */
function imageGrantOf(url: string): string | null {
  return /[?&]grant=([0-9a-f]{32})/.exec(url)?.[1] ?? null;
}

function isMacPlatform() {
  if (typeof navigator === "undefined") return false;
  return /Mac/i.test(navigator.platform || navigator.userAgent);
}

async function writeClipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const temporary = document.createElement("textarea");
    temporary.value = value;
    temporary.style.position = "fixed";
    temporary.style.opacity = "0";
    document.body.appendChild(temporary);
    temporary.select();
    document.execCommand("copy");
    temporary.remove();
  }
}

/** Retângulo do chip na janela (a camada desenha o menu da pasta ancorado nele). */
/** Mesma página (origem e caminho; query e âncora não contam). */
/** Ctrl+N com o foco no Agzos AI (4.1.3): conversa nova em vez de janela nova. */
function aiNewChat() {
  if (!document.activeElement?.closest(".ai-sidebar")) return false;
  window.dispatchEvent(new Event(AI_NEW_CHAT_EVENT));
  return true;
}

function samePage(a: string, b: string) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname;
  } catch {
    return a === b;
  }
}

function anchorOf(element: HTMLElement): FolderAnchor {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

/** 4.8.4: o clone do PWA saiu ad-hoc no Mac (certificado do Agzos fora das Chaves). */
const PWA_UNSIGNED_NOTICE =
  "App instalado sem o certificado do Agzos: as Chaves do macOS vão pedir permissão para ele.";

export function AgzosBrowser() {
  const [state, dispatch] = useReducer(browserReducer, initialState);
  const desktop = useMemo(() => desktopBridge(), []);
  const isMac = useMemo(isMacPlatform, []);
  const [panel, setPanel] = useState<Panel | null>(null);
  // 5.3.0: seção do Agzos Key aberta pelo ⋯ › Senhas e preenchimento automático; o botão
  // da barra volta a abrir nas senhas.
  const [keySection, setKeySection] = useState<KeySection>("logins");
  // 5.3.0: sites mais visitados por período, lidos quando o ⋯ abre.
  const [historyPeriods, setHistoryPeriods] = useState<HistoryPeriod[]>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState<number | null>(null);
  // 5.3: prévia de onde a guia arrastada da barra vai cair no tiling.
  const [tileDrop, setTileDrop] = useState<TileDrop | null>(null);
  const [permission, setPermission] = useState<DesktopPermissionRequest | null>(null);
  // Faixa "salvar no Agzos Key?" (login detectado numa página) e popup de autofill.
  const [saveCandidate, setSaveCandidate] = useState<SaveCandidate | null>(null);
  // "auto": a página tem login e há credencial salva; "focus": o usuário clicou num campo
  // de login (abre mesmo sem credencial, para buscar no cofre ou desbloquear).
  const [autofillOpen, setAutofillOpen] = useState<false | "auto" | "focus">(false);
  const [autofillDismissed, setAutofillDismissed] = useState<string | null>(null);
  // Formulário de login visto na guia (page-preload): mostra a chave na barra de endereço.
  const [loginForm, setLoginForm] = useState<{
    tabId: number;
    host: string;
    url: string;
    field: "password" | "username" | "otp";
  } | null>(null);
  // Usuário/senha já digitados na página, para o "salvar login" da chave da barra.
  const [loginCapture, setLoginCapture] = useState<{ username: string; password: string } | null>(
    null,
  );
  // Barrinha do Key com o código MFA (Authenticator) do login preenchido.
  const [keyBar, setKeyBar] = useState<{
    tabId: number;
    title: string;
    secret: string;
    copiedAt: number | null;
  } | null>(null);
  const [findFocus, setFindFocus] = useState(0);
  // O seletor só aparece se o Ctrl continuar pressionado: toque rápido troca sem piscar.
  const [switcherVisible, setSwitcherVisible] = useState(false);
  const vault = useVault(desktop);
  const omniboxRef = useRef<HTMLInputElement | null>(null);
  const tabMenu = useContextMenu();
  const historyStore = useMemo(() => defaultHistoryStore(), []);
  // Só quando o submenu "Histórico" abre: o ⋯ abre sem esperar o histórico (a camada não
  // recebe dados novos no meio da abertura).
  const [historyWanted, setHistoryWanted] = useState(false);
  useEffect(() => {
    if (panel !== "menu") setHistoryWanted(false);
  }, [panel]);
  useEffect(() => {
    if (panel !== "menu" || !historyWanted || !historyStore) return;
    let cancelled = false;
    void loadRecentVisits(historyStore).then((visits) => {
      if (!cancelled) setHistoryPeriods(groupHistoryByPeriod(visits, Date.now()));
    });
    return () => {
      cancelled = true;
    };
  }, [panel, historyWanted, historyStore]);
  const [omniboxOpen, setOmniboxOpen] = useState(false);
  // Favorito em edição (popover da estrela, "Editar…" da barra).
  const [editing, setEditing] = useState<{ id: string; added: boolean } | null>(null);
  // Pasta da barra de favoritos aberta na camada (app), com o retângulo do chip.
  const [folderOpen, setFolderOpen] = useState<{
    folderId: string;
    anchor: FolderAnchor;
    siblings: { folderId: string; anchor: FolderAnchor }[];
    enterFrom: "left" | "right" | null;
  } | null>(null);
  const [sitePermissions, setSitePermissions] = useState<SitePermission[]>([]);
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [startupInfo, setStartupInfo] = useState<StartupInfo | null>(null);
  // Aviso "Atualizado com sucesso" (celebrate) ou "Novidades" aberto pelas Configurações.
  const [whatsNew, setWhatsNew] = useState<{
    from: string | null;
    to: string;
    celebrate: boolean;
  } | null>(null);
  // Conta Agzos: estado, perfil Google da janela e o modal "Escolha uma conta" do início.
  const account = useAgzosAccount();
  // Modal de novo site (3.1.1): no "Adicionar" da home ou no "+" do Discador.
  const [linkDialog, setLinkDialog] = useState<"home" | "dial" | null>(null);
  // "Esperar" na página sem resposta: a faixa some até ela travar de novo.
  const [waitingId, setWaitingId] = useState<number | null>(null);

  usePersistence(state, dispatch);

  const { prefs } = state;
  useUiSounds(prefs, desktop);

  // Tema, cor de acento e glassmorphism também no <html>: os menus do Radix (favoritos,
  // dropdowns) são renderizados em portais no document.body, fora de .browser-stage, e
  // sem isto herdariam o tema claro (fundo branco no modo escuro) e a cor padrão.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", prefs.dark);
    root.classList.toggle("ui-glass", prefs.uiBlur);
    root.style.setProperty("--glass-opacity", `${clampGlassOpacity(prefs.glassOpacity)}%`);
    // 5.4: com um tema ativo, o --primary do <html> é o do tema (themes/shell.ts).
    if (root.classList.contains("agz-themed")) return;
    if (prefs.accentColor && prefs.accentColor !== defaultPrefs.accentColor) {
      root.style.setProperty("--primary", prefs.accentColor);
    } else {
      root.style.removeProperty("--primary");
    }
  }, [prefs.dark, prefs.uiBlur, prefs.glassOpacity, prefs.accentColor]);

  // 4.5: captura de tela (fotos já tiradas), modo leitura por guia e o alvo do Scratchpad.
  const [capture, setCapture] = useState<CaptureSources | null>(null);
  // Modo leitura: o artigo e a URL da guia quando entrou (navegar sai do modo).
  const [readers, setReaders] = useState<Record<number, { article: ReaderArticle; url: string }>>(
    {},
  );
  const [scratchTarget, setScratchTarget] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // 4.6: extensões (pop-up do quebra-cabeça, ícones fixados e menu de cada uma).
  const [extensionList, setExtensionList] = useState<ExtensionInfo[]>([]);
  const [extAnchor, setExtAnchor] = useState<Rect | null>(null);
  const [extMenu, setExtMenu] = useState<{
    dir: string;
    anchor: Rect;
    activeOnly?: boolean;
  } | null>(null);
  const [toolsAnchor, setToolsAnchor] = useState({ left: 70, top: 160 });
  // 5.0.3: menu do Recarregar com o DevTools aberto (ancorado no botão).
  const [reloadAnchor, setReloadAnchor] = useState({ left: 70, top: 60 });
  const refreshExtensions = useCallback(async () => {
    if (!desktop) return;
    const result = await desktop.extensionsList().catch(() => ({ list: [] as ExtensionInfo[] }));
    setExtensionList(result.list);
  }, [desktop]);
  useEffect(() => {
    if (!desktop) return;
    void refreshExtensions();
    return desktop.onExtensionsChanged(() => void refreshExtensions());
  }, [desktop, refreshExtensions]);
  // 4.5: seção das Configurações pedida de fora ("Extensões" da barra e das Ferramentas).
  const [settingsRequest, setSettingsRequest] = useState<{
    id: SettingsSectionId;
    at: number;
  } | null>(null);
  const activeTab = activeTabOf(state);
  const current = entryOf(activeTab);
  const noteKey = current.kind === "home" ? null : noteKeyOf(current.url);
  // Modo leitura da guia ativa (cobre só a área da página).
  const activeReader = readers[activeTab.id] ?? null;
  // 4.6: guias cuja página (nesta URL) tem artigo legível: o caderno aparece na barra.
  const [readableTabs, setReadableTabs] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!desktop) return;
    return desktop.onTabEvent((event) => {
      if (event.type !== "readable") return;
      setReadableTabs((current) => {
        const known = current[event.id] === event.url;
        if (event.readable === known) return current;
        const next = { ...current };
        if (event.readable) next[event.id] = event.url;
        else delete next[event.id];
        return next;
      });
    });
  }, [desktop]);
  const readerButton =
    desktop &&
    current.kind === "page" &&
    (activeReader !== null || readableTabs[activeTab.id] === current.url)
      ? { active: activeReader !== null, onToggle: () => void toggleReader(activeTab.id) }
      : null;
  const nav = navState(state, desktop !== null);
  // A barra mostra só as guias do workspace ativo.
  const orderedTabs = useMemo(
    () => workspaceTabs({ tabs: state.tabs, activeWorkspaceId: state.activeWorkspaceId }),
    [state.tabs, state.activeWorkspaceId],
  );
  const activeWorkspace =
    state.workspaces.find((item) => item.id === state.activeWorkspaceId) ?? state.workspaces[0]!;
  // Configurações → Apps (4.1.3): "este site" é a última guia da web que esteve ativa.
  const lastWebTab = useRef<number | null>(null);
  if (!activeTab.private && /^https?:/.test(current.url)) lastWebTab.current = activeTab.id;
  const siteTabs = useMemo(() => {
    const list = orderedTabs
      .filter((tab) => !tab.private && /^https?:/.test(entryOf(tab).url))
      .map((tab) => ({ id: tab.id, url: entryOf(tab).url, title: entryOf(tab).title }));
    const last = list.findIndex((tab) => tab.id === lastWebTab.current);
    return last > 0 ? [list[last]!, ...list.slice(0, last), ...list.slice(last + 1)] : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderedTabs, activeTab.id]);
  // Grupo em edição (balão ao lado do chip) e o formulário de workspace novo.
  const [groupEdit, setGroupEdit] = useState<{
    groupId: number;
    anchor: { x: number; y: number } | null;
  } | null>(null);
  const [workspaceCreate, setWorkspaceCreate] = useState(false);
  // Painel lateral aberto nesta janela (2.0).
  const [sidePanel, setSidePanel] = useState<string | null>(null);
  // 5.5.8: serviços Agzos. Os fixados entram no fim da barra lateral com o id `svc-<slug>`
  // (a URL só chega pela ponte ao abrir; prefs.sidePanels não os guarda).
  const services = useAgzosServices(desktop);
  const [svcPanel, setSvcPanel] = useState<SidePanelApp | null>(null);
  const pinnedServices = prefs.agzosServices.pinned;
  const serviceApps = useMemo<SidePanelApp[]>(() => {
    if (!services.enabled || !services.list?.loggedIn) return [];
    return pinnedServices.flatMap((slug) => {
      const item = services.list?.items.find((entry) => entry.slug === slug);
      if (!item || item.locked) return [];
      return [
        {
          id: `svc-${slug}`,
          name: item.name,
          url: "",
          color: "#5f6368",
          ...(validServiceIcon(item.icon) ? { icon: item.icon } : {}),
        },
      ];
    });
  }, [services.enabled, services.list, pinnedServices]);
  const sideApps = useMemo(
    () => [...prefs.sidePanels.flatMap((id) => sidePanelApp(id) ?? []), ...serviceApps],
    [prefs.sidePanels, serviceApps],
  );
  // 4.6.1: side_panel de uma extensão (abre pelo ícone dela; não entra na barra lateral).
  const [extSidePanel, setExtSidePanel] = useState<SidePanelApp | null>(null);
  const openSideApp =
    (svcPanel && svcPanel.id === sidePanel ? svcPanel : null) ??
    sideApps.find((app) => app.id === sidePanel) ??
    (extSidePanel && extSidePanel.id === sidePanel ? extSidePanel : null);
  // 4.5: atalho expandido para a área principal. Só vale para o app aberto: trocar ou fechar
  // o painel volta ao tamanho menor, e nunca há duas superfícies do mesmo atalho.
  const [expandedPanel, setExpandedPanel] = useState<string | null>(null);
  const sideExpanded = openSideApp !== null && expandedPanel === openSideApp.id;
  useEffect(() => {
    setExpandedPanel((current) => (current === sidePanel ? current : null));
  }, [sidePanel]);

  // Notas e Agzos AI dividem o lado direito: abrir um fecha o outro (a página não some
  // espremida entre os dois).
  const rightDock = useRef({ notes: prefs.notesOpen, ai: prefs.aiOpen });
  useEffect(() => {
    const before = rightDock.current;
    rightDock.current = { notes: prefs.notesOpen, ai: prefs.aiOpen };
    if (prefs.notesOpen && prefs.aiOpen) {
      if (!before.notes) setPrefs({ aiOpen: false });
      else if (!before.ai) setPrefs({ notesOpen: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.notesOpen, prefs.aiOpen]);

  // Modo leitura: a guia lida fica coberta no main (a página continua viva por baixo).
  const coveredRef = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!desktop) return;
    const next = new Set(Object.keys(readers).map(Number));
    for (const id of next) if (!coveredRef.current.has(id)) void desktop.tabCover(id, true);
    for (const id of coveredRef.current) if (!next.has(id)) void desktop.tabCover(id, false);
    coveredRef.current = next;
  }, [desktop, readers]);
  // Fechou a última guia do Música (ou saiu do endereço): a reprodução para.
  useEffect(() => {
    syncMusicTabs(state.tabs.filter((tab) => isMusicUrl(entryOf(tab).url)).map((tab) => tab.id));
  }, [state.tabs]);
  // Navegou ou fechou a guia: sai do modo leitura dela.
  useEffect(() => {
    setReaders((current) => {
      let changed = false;
      const next = { ...current };
      for (const [id, reader] of Object.entries(current)) {
        const tab = state.tabs.find((item) => item.id === Number(id));
        if (!tab || entryOf(tab).url !== reader.url) {
          delete next[Number(id)];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [state.tabs]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  // Caixinha "Mais" da barra lateral (3.1.1): os apps que não couberam.
  const [sideMore, setSideMore] = useState<{ anchor: SideMoreAnchor; ids: string[] } | null>(null);
  // "Mudar para esta guia" na omnibox: as outras abas normais.
  const switchableTabs = useMemo(
    () => state.tabs.filter((tab) => tab.id !== state.activeId && !tab.private),
    [state.tabs, state.activeId],
  );

  const currentHost = hostOf(current.url);
  const privacyHost = currentHost ?? "inicio";
  const paused = prefs.pausedHosts.includes(privacyHost);
  const protectedNow = prefs.shield && !paused;
  const pageBlocked = state.blocked[activeTab.id];
  const blockedCount = protectedNow ? (pageBlocked?.count ?? 0) : 0;
  const blockedToday = prefs.shield ? (state.adblock?.today ?? 0) : null;
  const downloadBatch = useMemo(() => batchProgress(state.downloads), [state.downloads]);

  // Chave do site atual (host), para resetar o popup de autofill ao trocar de página.
  const currentHostKey = hostOf(current.url) ?? current.url;
  // Autofill de formulários em geral (perfis de preenchimento, use-form-fill.ts).
  const formFill = useFormFill({ desktop, activeTabId: activeTab.id, currentUrl: current.url });
  const formOfferRef = useRef(formFill.offer);
  formOfferRef.current = formFill.offer;
  const formDismissRef = useRef(formFill.dismiss);
  formDismissRef.current = formFill.dismiss;
  // Um popup por vez: o formulário de dados fecha o de login (e o contrário, abaixo).
  useEffect(() => {
    if (formFill.offer) setAutofillOpen(false);
  }, [formFill.offer]);
  const autofillHostRef = useRef(currentHostKey);
  autofillHostRef.current = currentHostKey;

  // Credenciais do cofre que servem para o site aberto (base do popup de autofill). Só as
  // exatas: a sugestão, o TOTP e o salvar/atualizar. Outros subdomínios do site vão à parte.
  const vaultMatches = useMemo(
    () =>
      current.kind === "page" && vault.state.unlocked
        ? matchesForUrl(vault.entries, current.url)
        : [],
    [current.kind, current.url, vault.entries, vault.state.unlocked],
  );
  const vaultRelated = useMemo(
    () =>
      current.kind === "page" && vault.state.unlocked
        ? relatedForUrl(vault.entries, current.url)
        : [],
    [current.kind, current.url, vault.entries, vault.state.unlocked],
  );
  const vaultStatus: AutofillStatus = !vault.state.paired
    ? "unpaired"
    : !vault.state.unlocked
      ? "locked"
      : vault.loading && vault.entries.length === 0
        ? "loading"
        : "ready";
  // O popup some ao navegar (outra página ou outro site) e pode voltar na página nova.
  useEffect(() => {
    setAutofillOpen(false);
    setPanel((open) => (open === "login" ? null : open));
  }, [current.url]);
  const canAutofill =
    current.kind === "page" &&
    (autofillOpen === "focus" ||
      (autofillOpen === "auto" && vaultMatches.length > 0 && autofillDismissed !== currentHostKey));
  // Web (sem páginas de verdade para observar): mostra o popup quando o site tem credencial.
  useEffect(() => {
    if (!desktop && vaultMatches.length > 0 && autofillDismissed !== currentHostKey)
      setAutofillOpen("auto");
  }, [desktop, currentHostKey, vaultMatches.length, autofillDismissed]);

  const vaultRef = useRef(vault);
  vaultRef.current = vault;
  const lastVaultSync = useRef(0);
  // O cofre pode ter mudado desde a última leitura (senha nova no Agzos Key, desbloqueio em
  // outra janela): ao achar um login, relê do main, no máximo a cada 45 s.
  const syncVaultSoon = useCallback(() => {
    const current = vaultRef.current;
    if (current.loading) return;
    if (current.state.unlocked && Date.now() - lastVaultSync.current < 45_000) return;
    lastVaultSync.current = Date.now();
    void current.refresh();
  }, []);

  /** Abre a barrinha do MFA para um login com Authenticator. */
  const openKeyBar = useCallback((tabId: number, entry: VaultEntry) => {
    if (!entry.totpSecret) return;
    setKeyBar((bar) =>
      bar && bar.tabId === tabId && bar.secret === entry.totpSecret
        ? bar
        : {
            tabId,
            title: entry.username ? `${entry.username} · ${entry.title}` : entry.title,
            secret: entry.totpSecret!,
            copiedAt: null,
          },
    );
  }, []);

  // Formulário de login na guia (page-preload): à vista ou com um campo clicado.
  const onLoginForm = useCallback(
    (payload: {
      id: number;
      url: string;
      focused: boolean;
      field: "password" | "username" | "otp";
    }) => {
      if (payload.id !== stateRef.current.activeId) return;
      const host = hostOf(payload.url);
      if (!host) return;
      setLoginForm({ tabId: payload.id, host, url: payload.url, field: payload.field });
      syncVaultSoon();
      const unlocked = vaultRef.current.state.unlocked;
      const matches = unlocked ? matchesForUrl(vaultRef.current.entries, payload.url) : [];
      if (payload.field === "otp") {
        // Tela do código: a barrinha com o Authenticator do site, se houver.
        const withTotp = matches.find((entry) => entry.totpSecret);
        if (withTotp) openKeyBar(payload.id, withTotp);
        if (!payload.focused || withTotp) return;
      }
      // Só à vista (sem clique): quem sugere é o efeito abaixo, uma vez por página.
      if (!payload.focused) return;
      formDismissRef.current();
      // O próprio preenchimento foca os campos: não reabre o popup logo depois.
      if (Date.now() - filledAtRef.current < 2000) return;
      // Clique num campo de login: sempre busca no cofre (e pede o desbloqueio se preciso).
      // Fechado com o X neste site e nada salvo para ele: não insiste.
      if (matches.length === 0 && unlocked && dismissedHostRef.current === host) return;
      setAutofillOpen("focus");
    },
    [openKeyBar, syncVaultSoon],
  );
  const filledAtRef = useRef(0);
  const dismissedHostRef = useRef(autofillDismissed);
  dismissedHostRef.current = autofillDismissed;
  // Página de login já aberta e o cofre só agora com credencial para ela (desbloqueou,
  // sincronizou): sugere sem esperar outro clique no campo.
  const loginFormHere =
    loginForm !== null &&
    loginForm.tabId === activeTab.id &&
    loginForm.host === currentHostKey &&
    samePage(loginForm.url, current.url);
  // Uma vez por página de login (não na tela do código MFA, que tem a barrinha).
  const autoShownRef = useRef<string | null>(null);
  useEffect(() => {
    if (!loginFormHere || !loginForm || loginForm.field === "otp") return;
    if (vaultMatches.length === 0) return;
    const page = `${loginForm.tabId}|${loginForm.url}`;
    if (autoShownRef.current === page) return;
    autoShownRef.current = page;
    setAutofillOpen((open) => open || "auto");
  }, [loginFormHere, loginForm, vaultMatches.length]);
  // Saiu da página: voltando a ela (outra visita), o popup pode subir de novo.
  useEffect(() => {
    if (autoShownRef.current && !autoShownRef.current.endsWith(`|${current.url}`))
      autoShownRef.current = null;
  }, [current.url]);

  // Login detectado numa página: oferecer salvar/atualizar no cofre (só se mudou algo).
  const onLoginDetected = useCallback(
    (payload: { id: number; url: string; username: string; password: string }) => {
      if (!vault.state.unlocked) return;
      const existing = matchesForUrl(vault.entries, payload.url).find(
        (entry) => !payload.username || entry.username === payload.username,
      );
      if (existing && existing.password === payload.password) {
        // Mesma senha: só falta a URL do login no cofre? Coleta e sincroniza.
        const linked = withLoginUrl(existing, payload.url);
        if (linked) void vault.add(linked);
        return;
      }
      setSaveCandidate({
        url: payload.url,
        username: payload.username,
        password: payload.password,
        update: Boolean(existing),
      });
    },
    [vault],
  );

  const saveDetectedCredential = useCallback(() => {
    const candidate = saveCandidate;
    if (!candidate) return;
    const host = hostOf(candidate.url) ?? candidate.url;
    const existing = matchesForUrl(vault.entries, candidate.url).find(
      (entry) => !candidate.username || entry.username === candidate.username,
    );
    void vault.add({
      ...existing,
      id: existing?.id ?? crypto.randomUUID(),
      type: "login",
      title: existing?.title ?? host,
      url: existing?.url?.trim() || loginUrlOf(candidate.url) || `https://${host}`,
      username: candidate.username || existing?.username || "",
      password: candidate.password,
      category: existing?.category ?? "Pessoal",
      passwordUpdatedAt: Date.now(),
      updatedAt: Date.now(),
    });
    setSaveCandidate(null);
  }, [saveCandidate, vault]);

  // Login que não achou campos para preencher (a página não tem formulário de login à
  // vista): o popup fica aberto e avisa, em vez de fechar sem fazer nada.
  const [fillMiss, setFillMiss] = useState<string | null>(null);
  const fillCredential = useCallback(
    (entry: VaultEntry) => {
      const tabId = activeTab.id;
      const pageUrl = current.url;
      filledAtRef.current = Date.now();
      const done = () => {
        setFillMiss(null);
        setAutofillOpen(false);
        setPanel((open) => (open === "login" ? null : open));
        // Login usado aqui e ainda sem URL no cofre: guarda a URL do site (sincroniza). Login
        // de outro subdomínio já tem URL, e withLoginUrl nunca troca a de outro site.
        const linked = withLoginUrl(entry, pageUrl);
        if (linked) void vault.add(linked);
        // Tem Authenticator: a barrinha do Key já abre com o código.
        openKeyBar(tabId, entry);
      };
      if (!desktop) {
        done();
        return;
      }
      const fill = () => desktop.autofill(tabId, entry.username ?? "", entry.password ?? "");
      void (async () => {
        let result = await fill();
        // Nenhum campo achado (página montando o formulário): tenta mais uma vez.
        if (result.ok && result.filled === false) {
          await new Promise((resolve) => window.setTimeout(resolve, 700));
          result = await fill();
        }
        filledAtRef.current = Date.now();
        if (result.ok && result.filled === false) setFillMiss(entry.id);
        else done();
      })();
    },
    [desktop, activeTab.id, current.url, vault, openKeyBar],
  );
  useEffect(() => setFillMiss(null), [current.url, panel, autofillOpen]);

  const saveQuickLogin = useCallback(
    (login: QuickLogin) => {
      const now = Date.now();
      const host = hostOf(current.url) ?? current.url;
      void vault.add({
        id: crypto.randomUUID(),
        type: "login",
        title: login.title || host,
        url: loginUrlOf(current.url) ?? `https://${host}`,
        username: login.username,
        password: login.password,
        category: "Pessoal",
        passwordUpdatedAt: now,
        updatedAt: now,
      });
      setPanel((open) => (open === "login" ? null : open));
    },
    [current.url, vault],
  );

  // Barrinha do Key: copiou o código e não está fixada (tachinha) -> some depois de um
  // tempo para colar com calma. Fixada, fica até o X.
  useEffect(() => {
    if (!keyBar?.copiedAt || prefs.keyBarPinned) return;
    const timer = window.setTimeout(
      () => setKeyBar((bar) => (bar?.copiedAt === keyBar.copiedAt ? null : bar)),
      15_000,
    );
    return () => window.clearTimeout(timer);
  }, [keyBar?.copiedAt, prefs.keyBarPinned]);

  // PWA (4.1.1): o main avisa quando a guia tem manifesto + service worker.
  const [pwaTabs, setPwaTabs] = useState<Record<number, PwaTabState>>({});
  useEffect(
    () => desktop?.onPwaState(({ tabId, pwa }) => setPwaTabs((map) => ({ ...map, [tabId]: pwa }))),
    [desktop],
  );
  const activePwa = activeTab.private ? null : (pwaTabs[activeTab.id] ?? null);

  // Terminal (4.0): montado na primeira abertura e mantido (esconder não mata os shells).
  const [terminalMounted, setTerminalMounted] = useState(false);
  useEffect(() => {
    if (prefs.terminalOpen && desktop) setTerminalMounted(true);
  }, [prefs.terminalOpen, desktop]);
  // 4.1: o main precisa dos aliases e da opção da Groq; o terminal flutuante, do resto.
  const terminalRuntime = JSON.stringify({
    ...prefs.terminal,
    shell: prefs.terminalShell,
    cwd: prefs.terminalCwd,
  });
  useEffect(() => {
    void desktop?.terminalConfig(JSON.parse(terminalRuntime));
  }, [desktop, terminalRuntime]);
  // Janela flutuante (PiP): aberta enquanto o terminal está à vista nesse modo.
  const terminalPip = prefs.terminal.dock === "window" && prefs.terminalOpen;
  useEffect(() => {
    void desktop?.terminalPip(terminalPip);
  }, [desktop, terminalPip]);
  useEffect(
    () =>
      desktop?.onTerminalPip(({ open, dock }) => {
        const now = ctxRef.current.state.prefs;
        if (dock) {
          dispatch({
            type: "prefs/set",
            patch: { terminal: { ...now.terminal, dock }, terminalOpen: true },
          });
        } else if (open === false) {
          dispatch({ type: "prefs/set", patch: { terminalOpen: false } });
        }
      }),
    [desktop],
  );

  const setPrefs = useCallback(
    (patch: Partial<Prefs>) => dispatch({ type: "prefs/set", patch }),
    [],
  );

  const flash = useCallback(() => {
    setLoading(true);
    window.setTimeout(() => setLoading(false), 500);
  }, []);

  const copyText = useCallback(async (id: string, value: string) => {
    await writeClipboard(value);
    setCopied(id);
    window.setTimeout(() => setCopied(null), 1400);
  }, []);

  // Aba fixada só fecha no segundo clique (em até 2,6 s).
  const confirmingRef = useRef(confirmingClose);
  confirmingRef.current = confirmingClose;
  const tabsRef = useRef(state.tabs);
  tabsRef.current = state.tabs;
  const requestClose = useCallback((id: number) => {
    const tab = tabsRef.current.find((item) => item.id === id);
    if (tab?.pinned && confirmingRef.current !== id) {
      setConfirmingClose(id);
      window.setTimeout(() => setConfirmingClose((value) => (value === id ? null : value)), 2600);
      return;
    }
    setConfirmingClose(null);
    dispatch({ type: "tab/close", id });
  }, []);

  const reload = useCallback(
    (id: number, hard = false) => {
      flash();
      if (desktop) void desktop.reload(id, hard);
    },
    [desktop, flash],
  );

  // 5.4: com a interface oculta, a barra entra antes do foco (useV54Shell).
  const beforeOmniboxRef = useRef<() => void>(() => {});
  const focusOmnibox = useCallback(() => {
    beforeOmniboxRef.current();
    omniboxRef.current?.focus();
    omniboxRef.current?.select();
  }, []);

  const openFind = useCallback(() => {
    dispatch({ type: "find/open" });
    setFindFocus((value) => value + 1);
  }, []);

  const stateRef = useRef(state);
  stateRef.current = state;

  // Clique fora que fechou o painel e seguiu para a casca: se o clique cair no botão do
  // próprio painel (⋯, downloads, estrela…), ele não reabre. Vale uma vez, logo em seguida.
  const dismissedRef = useRef<{ kind: Panel; at: number; downs: number } | null>(null);
  useEffect(() => {
    // O 1º clique depois do aviso é o repassado; do 2º em diante o usuário clicou de novo.
    const onDown = () => {
      const dismissed = dismissedRef.current;
      if (dismissed && ++dismissed.downs > 1) dismissedRef.current = null;
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, []);
  const justDismissed = useCallback((target: Panel) => {
    const dismissed = dismissedRef.current;
    dismissedRef.current = null;
    return dismissed?.kind === target && Date.now() - dismissed.at < 400;
  }, []);
  // Painel mais recente (inclusive o que ainda vai renderizar): o aviso da camada e o
  // clique repassado chegam em qualquer ordem e decidem por ele, não por um setState adiado.
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const autofillProps = {
    host: currentHostKey,
    status: vaultStatus,
    entries: vaultMatches,
    related: vaultRelated,
    vault: vault.entries,
    copied,
    canFill: desktop !== null,
    onCopy: (id: string, value: string) => void copyText(id, value),
    onFill: fillCredential,
    missed: fillMiss,
    onSave: saveQuickLogin,
    // Desbloquear: o painel do Key; fechado ele, o popup volta já com os logins.
    onUnlock: () => {
      setKeySection("logins");
      setPanel("key");
    },
    onOpenVault: () => {
      setAutofillOpen(false);
      setKeySection("logins");
      setPanel("key");
    },
    onClose: () => {
      setAutofillOpen(false);
      setAutofillDismissed(currentHostKey);
      setPanel((open) => (open === "login" ? null : open));
    },
  };
  // Chave da barra de endereço: abre o popup do site, com o que já foi digitado na página.
  const toggleSiteKey = () => {
    if (justDismissed("login")) return;
    if (panelRef.current === "login") {
      panelRef.current = null;
      setPanel(null);
      return;
    }
    const open = (capture: { username: string; password: string } | null) => {
      setLoginCapture(capture);
      setAutofillOpen(false);
      panelRef.current = "login";
      setPanel("login");
    };
    syncVaultSoon();
    if (!desktop) {
      open(null);
      return;
    }
    void desktop
      .loginFields(activeTab.id)
      .catch(() => null)
      .then(open);
  };
  const siteKeyVisible =
    current.kind === "page" &&
    !activeTab.private &&
    /^https?:/i.test(current.url) &&
    (panel === "login" || vaultMatches.length > 0 || saveCandidate !== null || loginFormHere);

  const onOverlayDismissed = useCallback(
    ({ kind, click }: { kind?: Panel | "autofill"; click?: "shell" | "page" | false }) => {
      // Popup de autofill (na camada, fora do `panel`). Clique fora (na página, em geral
      // no próprio campo) só fecha; Esc dispensa neste site.
      if (kind === "autofill" && formOfferRef.current) {
        formDismissRef.current();
        return;
      }
      if (kind === "autofill") {
        setAutofillOpen(false);
        if (!click) setAutofillDismissed(autofillHostRef.current);
        return;
      }
      // O clique repassado já foi tratado (trocou de painel ou fechou este): nada a fazer.
      if (kind && panelRef.current !== kind) return;
      if (kind && click === "shell") dismissedRef.current = { kind, at: Date.now(), downs: 0 };
      panelRef.current = null;
      setPanel((open) => (kind && open !== kind ? open : null));
    },
    [],
  );

  const editBookmark = useCallback((id: string, added = false) => {
    setEditing({ id, added });
    setPanel("bookmark");
  }, []);

  // Estrela / Ctrl+D: favorita na barra e abre a edição; se já é favorito, só edita.
  const bookmarkPage = useCallback(() => {
    const current = stateRef.current;
    const tab = activeTabOf(current);
    const entry = entryOf(tab);
    if (tab.private || entry.kind !== "page") return;
    // Estrela clicada com o editor aberto: só fecha (o clique fora já fechou).
    if (justDismissed("bookmark")) return;
    const existing = currentBookmark(current);
    if (existing) {
      editBookmark(existing.id);
      return;
    }
    const node: BookmarkNode = {
      id: newBookmarkId(),
      parentId: BOOKMARK_BAR,
      kind: "url",
      title: entry.title || hostOf(entry.url) || entry.url,
      url: entry.url,
      icon: tab.favicon,
      createdAt: Date.now(),
    };
    dispatch({ type: "bookmarks/add", nodes: [node] });
    editBookmark(node.id, true);
  }, [editBookmark, justDismissed]);

  const bookmarkAllTabs = useCallback(() => {
    const now = Date.now();
    const pages = workspaceTabs(stateRef.current).filter(
      (tab) => !tab.private && entryOf(tab).kind === "page",
    );
    if (!pages.length) return;
    const folder: BookmarkNode = {
      id: newBookmarkId(),
      parentId: BOOKMARK_BAR,
      kind: "folder",
      title: `Guias ${new Date(now).toLocaleDateString("pt-BR")}`,
      createdAt: now,
    };
    dispatch({
      type: "bookmarks/add",
      nodes: [
        folder,
        ...pages.map((tab): BookmarkNode => {
          const entry = entryOf(tab);
          return {
            id: newBookmarkId(),
            parentId: folder.id,
            kind: "url",
            title: entry.title,
            url: entry.url,
            icon: tab.favicon,
            createdAt: now,
          };
        }),
      ],
    });
    editBookmark(folder.id, true);
  }, [editBookmark]);

  const pictureInPicture = useCallback(
    (tabId: number) => {
      if (!desktop) return;
      void desktop.pictureInPicture(tabId, prefs.pipMode).then(({ ok, active }) => {
        if (ok) dispatch({ type: "view/pip", id: tabId, active });
      });
    },
    [desktop, prefs.pipMode],
  );

  // 5.0.3: endereço na guia ativa. O main recebe a navegação direto (vale também com página
  // de erro ou guia travada na tela, onde a página da guia não está montada); sem view ainda,
  // o tab:attach da página carrega o endereço.
  const navigateActive = useCallback(
    (entry: Entry) => {
      const id = stateRef.current.activeId;
      dispatch({ type: "nav/push", entry });
      if (desktop && entry.kind === "page") void desktop.navigate(id, entry.url);
    },
    [desktop],
  );

  const openUrl = useCallback(
    (url: string, newTab: boolean) => {
      const entry: Entry = { title: hostOf(url) ?? url, url, kind: "page" };
      if (newTab) {
        dispatch({ type: "tab/open-page", entry });
        return;
      }
      flash();
      navigateActive(entry);
    },
    [flash, navigateActive],
  );

  // "+" (ou clique direito) na barra lateral: quais painéis aparecem.
  const manageSidePanels = (event: MouseEvent) => {
    event.preventDefault();
    const enabled = new Set(prefs.sidePanels);
    const items: NativeMenuItem[] = [
      ...SIDE_PANEL_APPS.map((app) => ({
        id: `toggle:${app.id}`,
        label: `${enabled.has(app.id) ? "✓  " : "     "}${app.name}`,
      })),
      { separator: true },
      { id: "hide", label: "Ocultar barra lateral" },
    ];
    void showMenu(event.clientX, event.clientY, items).then((choice) => {
      if (choice === "hide") {
        setPrefs({ sidebar: false });
        setSidePanel(null);
        return;
      }
      const id = choice?.startsWith("toggle:") ? choice.slice("toggle:".length) : null;
      if (!id) return;
      if (enabled.has(id)) {
        setPrefs({ sidePanels: prefs.sidePanels.filter((item) => item !== id) });
        if (sidePanel === id) setSidePanel(null);
        void desktop?.sidePanelUnload(id);
      } else {
        setPrefs({ sidePanels: [...prefs.sidePanels, id] });
      }
    });
  };

  const openInternal = useCallback((url: string, title: string) => {
    dispatch({ type: "nav/open-internal", entry: { title, url, kind: "internal" } });
  }, []);

  // 5.5.8: abrir um serviço. Em modo painel o main devolve o painel e a casca o abre (o
  // mesmo caminho do side_panel de extensão); guia e PWA o main já resolveu.
  const openService = useCallback(
    async (slug: string, mode?: ServiceOpenMode): Promise<ServicesOpenResult> => {
      const bridge = services.bridge;
      if (!bridge) return { ok: false, error: "unsupported" };
      // Bloqueado (Premium): nem chama a ponte.
      if (services.list?.items.find((entry) => entry.slug === slug)?.locked) {
        return { ok: false, error: "locked" };
      }
      const result = await bridge.open(slug, mode);
      const panel = result.ok ? result.panel : undefined;
      if (panel) {
        if (!prefs.sidebar) setPrefs({ sidebar: true });
        setSvcPanel({
          id: panel.id,
          name: panel.name,
          url: panel.url,
          color: "#5f6368",
          ...(validServiceIcon(panel.icon) ? { icon: panel.icon } : {}),
        });
        setSidePanel(panel.id);
      }
      return result;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [services.bridge, services.list, prefs.sidebar],
  );
  // Painel de serviço aberto que deixou de valer (flag desligada, saiu da conta, serviço
  // removido ou bloqueado): fecha. Vale também para o aberto sem estar fixado.
  const liveServiceIds = useMemo(
    () =>
      services.enabled && services.list?.loggedIn
        ? services.list.items.filter((item) => !item.locked).map((item) => `svc-${item.slug}`)
        : [],
    [services.enabled, services.list],
  );
  useEffect(() => {
    if (staleServicePanel(sidePanel, liveServiceIds)) setSidePanel(null);
  }, [sidePanel, liveServiceIds]);
  const selectSidePanel = (id: string, toggle: boolean) => {
    if (id.startsWith("svc-")) {
      if (toggle && sidePanel === id) {
        setSidePanel(null);
        return;
      }
      const slug = id.slice(4);
      const item = services.list?.items.find((entry) => entry.slug === slug);
      void openService(slug, item?.allowPanel ? "panel" : undefined);
      return;
    }
    setSidePanel(toggle ? (open) => (open === id ? null : id) : id);
  };
  const servicesUi = useMemo<ServicesUi | null>(
    () =>
      services.bridge
        ? {
            bridge: services.bridge,
            enabled: services.enabled,
            list: services.list,
            failed: services.failed,
            pinned: pinnedServices,
            onPin: (slug) => setPrefs({ agzosServices: togglePinned(prefs.agzosServices, slug) }),
            onOpen: openService,
            onReload: services.reload,
            onOpenLink: (url) => openUrl(url, true),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [services, pinnedServices, prefs.agzosServices, openService, openUrl],
  );
  const openServicesPage = () => {
    requestAccountSection("services");
    openInternal(ACCOUNT_URL, "Conta Agzos");
  };

  // 4.7: Ctrl+J abre o gerenciador; no gerenciador, fecha (volta à página anterior).
  const toggleDownloadsManager = useCallback(() => {
    const current = stateRef.current;
    const active = current.tabs.find((tab) => tab.id === current.activeId);
    if (active && entryOf(active).url === DOWNLOADS_URL) {
      if (active.index > 0) dispatch({ type: "nav/step", delta: -1 });
      else dispatch({ type: "tab/close", id: active.id });
      return;
    }
    openInternal(DOWNLOADS_URL, "Downloads");
  }, [openInternal]);

  // Menu nativo no app; na web, o menu da casca (pastas reabrem o menu com o conteúdo).
  const openContextMenu = tabMenu.open;
  const showMenu = useCallback(
    (x: number, y: number, items: NativeMenuItem[]) =>
      new Promise<string | null>((resolve) => {
        if (desktop) {
          void desktop.showMenu(items).then(resolve, () => resolve(null));
          return;
        }
        const open = (list: NativeMenuItem[]) =>
          openContextMenu(x, y, webMenuGroups(list, resolve, open));
        open(items);
      }),
    [desktop, openContextMenu],
  );

  const openBookmarkChoice = useCallback(
    (choice: string | null) => {
      if (!choice) return;
      const nodes = stateRef.current.bookmarks;
      if (choice.startsWith("open:")) {
        // Favorito da barra/pasta: sempre numa guia nova, sem trocar a página aberta.
        const node = nodes.find((item) => item.id === choice.slice("open:".length));
        if (node?.url) openUrl(node.url, true);
      } else if (choice.startsWith("open-all:")) {
        for (const node of childrenOf(nodes, choice.slice("open-all:".length))) {
          if (node.url) openUrl(node.url, true);
        }
      }
    },
    [openUrl],
  );

  const openFolderMenu = (event: MouseEvent<HTMLElement>, folderId: string) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (desktop) {
      // Clique na mesma pasta com o menu aberto: o clique fora já fechou, só não reabre.
      if (justDismissed("folder")) return;
      // Os chips das outras pastas: com o menu aberto, o hover neles troca de pasta.
      const siblings = Array.from(
        document.querySelectorAll<HTMLElement>(".bookmarks-bar [data-folder-id]"),
      ).map((chip) => ({ folderId: chip.dataset["folderId"] ?? "", anchor: anchorOf(chip) }));
      setFolderOpen({ folderId, anchor: anchorOf(event.currentTarget), siblings, enterFrom: null });
      setPanel("folder");
      return;
    }
    void showMenu(rect.left, rect.bottom + 4, folderMenu(state.bookmarks, folderId)).then(
      openBookmarkChoice,
    );
  };

  const openBookmarkMenu = (event: MouseEvent<HTMLElement>, node: BookmarkNode | null) => {
    event.preventDefault();
    const items: NativeMenuItem[] = node
      ? node.kind === "url"
        ? [
            { id: "open-tab", label: "Abrir em nova guia" },
            { id: "open", label: "Abrir nesta guia" },
            { separator: true },
            { id: "edit", label: "Editar…" },
            { id: "remove", label: "Excluir" },
          ]
        : [
            { id: "open-all", label: "Abrir todos em novas guias" },
            { separator: true },
            { id: "edit", label: "Renomear…" },
            { id: "remove", label: "Excluir pasta" },
          ]
      : [
          { id: "add-page", label: "Adicionar esta página", enabled: current.kind === "page" },
          { id: "new-folder", label: "Nova pasta" },
          { separator: true },
          { id: "manager", label: "Gerenciar favoritos" },
          { id: "hide-bar", label: "Ocultar barra de favoritos" },
        ];
    void showMenu(event.clientX, event.clientY, items).then((choice) => {
      switch (choice) {
        case "open":
          if (node?.url) openUrl(node.url, false);
          return;
        case "open-tab":
          if (node?.url) openUrl(node.url, true);
          return;
        case "open-all":
          if (node) openBookmarkChoice(`open-all:${node.id}`);
          return;
        case "edit":
          if (node) editBookmark(node.id);
          return;
        case "remove":
          if (node) dispatch({ type: "bookmarks/remove", id: node.id });
          return;
        case "add-page":
          bookmarkPage();
          return;
        case "new-folder": {
          const folder: BookmarkNode = {
            id: newBookmarkId(),
            parentId: BOOKMARK_BAR,
            kind: "folder",
            title: "Nova pasta",
            createdAt: Date.now(),
          };
          dispatch({ type: "bookmarks/add", nodes: [folder] });
          editBookmark(folder.id, true);
          return;
        }
        case "manager":
          openInternal(BOOKMARKS_URL, "Favoritos");
          return;
        case "hide-bar":
          setPrefs({ bookmarksBar: false });
      }
    });
  };

  const bookmarkActions: BookmarkActions = useMemo(
    () => ({
      add: (nodes, index) =>
        dispatch(
          index === undefined
            ? { type: "bookmarks/add", nodes }
            : { type: "bookmarks/add", nodes, index },
        ),
      update: (id, changes) => dispatch({ type: "bookmarks/update", id, ...changes }),
      move: (id, parentId, index) =>
        dispatch(
          index === undefined
            ? { type: "bookmarks/move", id, parentId }
            : { type: "bookmarks/move", id, parentId, index },
        ),
      remove: (id) => dispatch({ type: "bookmarks/remove", id }),
    }),
    [],
  );

  // Web (preview): a casca registra as visitas. No app quem registra é o main.
  const requested = state.requestedUrl;
  useEffect(() => {
    if (desktop || !historyStore || !requested || !/^https?:/i.test(requested.url)) return;
    const tab = stateRef.current.tabs.find((item) => item.id === requested.id);
    if (!tab || tab.private) return;
    const entry = entryOf(tab);
    void historyStore.add({
      url: requested.url,
      title: entry.url === requested.url && entry.title !== requested.url ? entry.title : "",
    });
  }, [desktop, historyStore, requested]);

  // Página de configurações aberta: permissões e pasta de downloads atualizadas.
  const onSettingsPage = current.url === SETTINGS_URL;
  useEffect(() => {
    if (!desktop || !onSettingsPage) return;
    void refreshPermissionsRef.current();
    void desktop
      .downloadsDir()
      .then(setDownloadsDir)
      .catch(() => {});
  }, [desktop, onSettingsPage]);

  const refreshPermissions = useCallback(async () => {
    if (desktop) setSitePermissions(await desktop.permissionsList().catch(() => []));
  }, [desktop]);
  const refreshPermissionsRef = useRef(refreshPermissions);
  refreshPermissionsRef.current = refreshPermissions;
  useEffect(() => {
    if (panel === "site") void refreshPermissions();
  }, [panel, refreshPermissions]);

  // Primeiro início depois de uma atualização: aviso com as novidades e confetes.
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [downloadsDir, setDownloadsDir] = useState<string | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop
      .appVersion()
      .then(setAppVersion)
      .catch(() => {});
    void desktop
      .whatsNew()
      .then((info) => info && setWhatsNew({ ...info, celebrate: true }))
      .catch(() => {});
  }, [desktop]);

  // Fechamento inesperado na execução anterior: aviso na primeira janela restaurada.
  useEffect(() => {
    if (!desktop) return;
    void desktop
      .windowStartup()
      .then(setStartupInfo)
      .catch(() => {});
  }, [desktop]);

  // Título da janela (barra de tarefas, Alt+Tab) segue a guia ativa, como no Chrome.
  const windowTitle = current.kind === "home" ? "Nova aba" : current.title;
  useEffect(() => {
    if (!desktop) return;
    document.title = windowTitle ? `${windowTitle} - Agzos Browser` : "Agzos Browser";
  }, [desktop, windowTitle]);

  useEffect(() => {
    if (!desktop) return;
    void desktop
      .updateState()
      .then(setUpdate)
      .catch(() => {});
    return desktop.onUpdate(setUpdate);
  }, [desktop]);

  // 4.5: Configurações já na seção pedida (numa guia de configurações, aberta ou nova).
  const openSettingsAt = (id: SettingsSectionId) => {
    setSettingsRequest({ id, at: Date.now() });
    const open = state.tabs.find((tab) => entryOf(tab).url === SETTINGS_URL);
    if (open) dispatch({ type: "tab/activate", id: open.id });
    else openInternal(SETTINGS_URL, "Configurações");
  };

  // 5.0.3: Agzos Imagem. Com grant abre a imagem que a casca pediu (captura, página, menu).
  const openImagem = useCallback(
    (grant?: string | null) => {
      openInternal(grant ? `${IMAGEM_URL}?grant=${grant}` : IMAGEM_URL, "Agzos Imagem");
    },
    [openInternal],
  );
  // A captura vai para o editor: a casca manda o PNG e o main devolve o grant.
  const editCapture = async (png: string) => {
    setCapture(null);
    const grant = desktop ? await desktop.imagemStage(png, "Captura") : null;
    if (grant) openImagem(grant);
  };

  // 4.7: downloads, tema da página, ColorTools e PDF Tools (v47-shell.tsx).
  const [pdfRequest, setPdfRequest] = useState<PdfRequest | null>(null);
  const openPdfPage = useCallback(
    (request: PdfRequest | null) => {
      if (request) setPdfRequest(request);
      openInternal(PDF_URL, "PDF Tools");
    },
    [openInternal],
  );
  const openPdfTools = (request: Omit<PdfRequest, "at"> | null = null) =>
    openPdfPage(request ? { ...request, at: Date.now() } : null);
  // 5.3.0: cadeias de comandos (atalho, gesto, barra e busca). O contexto de comandos só
  // existe mais abaixo; o ref é preenchido depois dele.
  const chainCtxRef = useRef<CommandContext | null>(null);
  const chains = useCommandChains({
    desktop,
    chains: prefs.chains,
    ctxRef: chainCtxRef,
    setNotice,
  });
  const chainComboRef = useRef(chains.chainForCombo);
  chainComboRef.current = chains.chainForCombo;
  const chainRunRef = useRef(chains.run);
  chainRunRef.current = chains.run;
  const v47 = useV47Shell({
    desktop,
    extraCombos: chains.combos,
    dispatch,
    prefs,
    colors: state.colors,
    activeTabId: activeTab.id,
    activeUrl: current.url,
    activeIsPage: current.kind === "page",
    activePrivate: Boolean(activeTab.private),
    isMac,
    colorsOpen: panel === "colors",
    setColorsOpen: (open) => {
      panelRef.current = open ? "colors" : panelRef.current === "colors" ? null : panelRef.current;
      setPanel((currentPanel) =>
        open ? "colors" : currentPanel === "colors" ? null : currentPanel,
      );
    },
    setNotice,
    openPdfPage,
    openSettings: () => openSettingsAt("recursos"),
  });
  const setFeatures = v47.setFeatures;
  // Tradução: ícone da barra de URL, popup da página e bolha do trecho selecionado.
  const translate = useTranslateShell({
    desktop,
    prefs: prefs.features.translate,
    setPrefs: (next) => setFeatures({ translate: next }),
    dark: prefs.dark,
    shortcut: prefs.features.shortcuts["page.translate"]
      ? comboLabel(prefs.features.shortcuts["page.translate"], isMac)
      : "",
    activeTabId: activeTab.id,
    activeUrl: current.url,
    activeIsPage: current.kind === "page",
    tabInfo: (tabId) => {
      const tab = state.tabs.find((item) => item.id === tabId);
      if (!tab) return null;
      const entry = entryOf(tab);
      return { url: entry.url, private: Boolean(tab.private), page: entry.kind === "page" };
    },
    panel,
    setPanel: (kind: TranslatePanelKind | null) => {
      const mine = (value: Panel | null) => value === "translate" || value === "translation";
      panelRef.current = kind ?? (mine(panelRef.current) ? null : panelRef.current);
      setPanel((currentPanel) => kind ?? (mine(currentPanel) ? null : currentPanel));
    },
    setNotice,
    openSettings: () => openSettingsAt("traducao"),
    openAi: () => setPrefs({ aiOpen: true }),
  });
  // 6.0: controle da transmissão para Chromecast da guia ativa.
  const castShell = useCastShell({
    desktop,
    panel,
    setPanel: (kind: CastPanelKind | null) => {
      panelRef.current = kind ?? (panelRef.current === "cast" ? null : panelRef.current);
      setPanel((currentPanel) => kind ?? (currentPanel === "cast" ? null : currentPanel));
    },
    activeTabId: activeTab.id,
    openTabIds: state.tabs.map((tab) => tab.id),
  });
  // 5.0: yt-dlp (botão da barra, popup de qualidade, clique direito na página).
  const ytdlp = useYtdlpShell({
    desktop,
    panel,
    setPanel: (kind: YtdlpPanelKind | null) => {
      panelRef.current = kind ?? (panelRef.current === "ytdlp" ? null : panelRef.current);
      setPanel((currentPanel) => kind ?? (currentPanel === "ytdlp" ? null : currentPanel));
    },
    activeUrl: current.url,
    activeIsPage: current.kind === "page",
    activeTabId: activeTab.id,
    tabInfo: (tabId) => {
      const tab = state.tabs.find((item) => item.id === tabId);
      if (!tab) return null;
      const entry = entryOf(tab);
      return { url: entry.url, private: Boolean(tab.private), page: entry.kind === "page" };
    },
    setNotice,
    openDownloads: () => openInternal(DOWNLOADS_URL, "Downloads"),
  });
  // Enviar ao Flix: estado configurado e avisos do main.
  const flix = useFlixShell({ desktop, setNotice });
  // 4.8: flags por bloco e DevTools encaixado.
  const v48 = useV48Shell({
    desktop,
    activeTabId: activeTab.id,
    workspaceId: state.activeWorkspaceId,
    setNotice,
  });
  // 5.5: editor de cookies da guia ativa (flag cookie_editor).
  const cookieEditor = useCookieEditorShell({
    desktop,
    enabled: v48.flags?.cookie_editor ?? true,
    panel,
    setPanel: (kind: CookiePanelKind | null) => {
      panelRef.current = kind ?? (panelRef.current === "cookies" ? null : panelRef.current);
      setPanel((currentPanel) => kind ?? (currentPanel === "cookies" ? null : currentPanel));
    },
    activeTabId: activeTab.id,
    activeUrl: current.url,
  });
  // 5.5: volume por guia (0 % a 600 %): indicador nas guias, botão da barra e painel.
  const volume = useVolumeShell({
    desktop,
    enabled: v48.flags?.volume_boost ?? false,
    panel,
    setPanel: (kind: VolumePanelKind | null) => {
      panelRef.current = kind ?? (panelRef.current === "volume" ? null : panelRef.current);
      setPanel((currentPanel) => kind ?? (currentPanel === "volume" ? null : currentPanel));
    },
    activeTabId: activeTab.id,
    activePlaying: state.audioPlaying.includes(activeTab.id),
    activeMuted: Boolean(activeTab.muted),
    activeIsPage: current.kind === "page",
  });
  // 5.4: painel lateral de Feeds ou da Agenda (divide o lado direito com os outros).
  const [dailyDock, setDailyDock] = useState<DailyDock>(null);
  // 5.3: Sessões salvas e Foco.
  const v53 = useV53Shell({
    desktop,
    flags: v48.flags,
    state,
    dispatch,
    setNotice,
    openInternal,
    closeOtherDocks: () => {
      setPrefs({ notesOpen: false, aiOpen: false });
      setDailyDock(null);
    },
    otherDockOpen: prefs.notesOpen || prefs.aiOpen || dailyDock !== null,
  });
  // 5.4: Feeds e Agenda.
  const v54f = useV54FeedsShell({
    desktop,
    flags: v48.flags,
    activeTabId: activeTab.id,
    activePrivate: Boolean(activeTab.private),
    activeUrl: current.kind === "page" && /^https?:\/\//i.test(current.url) ? current.url : null,
    dock: dailyDock,
    setDock: setDailyDock,
    setNotice,
    openInternal,
    closeOtherDocks: () => {
      setPrefs({ notesOpen: false, aiOpen: false });
      v53.setFocusOpen(false);
    },
    otherDockOpen: prefs.notesOpen || prefs.aiOpen || v53.focusOpen,
  });
  // 5.5: grupos de abas 2.0 e renomear guia.
  const v55 = useV55Groups({ desktop, flags: v48.flags, state, dispatch, setNotice });
  // 5.3: pilhas de guias (flag tab_stacks; na web, sempre). Com os grupos 2.0 ligados, a
  // interface não oferece pilhas (as que existiam viram grupos em useV55Groups).
  const stacksOn = (!desktop || (v48.flags?.tab_stacks ?? true)) && !v55.groupsV2;
  // 5.4: barra de status, ocultar a interface e personalizar a barra.
  const v54 = useV54Shell({
    desktop,
    flags: v48.flags,
    prefs,
    setPrefs,
    activeTabId: activeTab.id,
    fullscreen: state.fullscreen,
    pinTop: panel !== null || omniboxOpen,
    setNotice,
  });
  beforeOmniboxRef.current = v54.beforeOmniboxFocus;
  // 5.4: tema ativo (flag theme_share): variáveis CSS na casca e na camada.
  const toggleDark = () => {
    switchPresetMode(!prefs.dark);
    setPrefs({ dark: !prefs.dark });
  };
  const themeShell = useThemeShell({
    desktop,
    flags: v48.flags,
    prefs,
    hydrated: state.hydrated,
    setPrefs,
  });
  // 5.4: Painel na página inicial (flag dashboard; na web, sempre). Os widgets do Foco
  // respeitam a flag focus_tools.
  const dashboardOn = !desktop || (v48.flags?.dashboard ?? true);
  const focusOn = !desktop || (v48.flags?.focus_tools ?? true);
  // 4.7: API interna agzos.downloads (só na casca, nunca nas páginas).
  useEffect(() => {
    if (!desktop) return;
    const host = window as unknown as { agzos?: Record<string, unknown> };
    host.agzos = { ...(host.agzos ?? {}), downloads: createDownloadsApi(desktop) };
  }, [desktop]);
  const featureComboRef = useRef(v47.featureForCombo);
  featureComboRef.current = v47.featureForCombo;

  // 4.5: mira de elemento, com aviso na casca (ligou, desligou ou não dá nesta guia).
  const inspect = async (tabId: number) => {
    if (!desktop) return;
    // 4.8: com o DevTools aberto na guia, Ctrl+Shift+C é o seletor de elemento dele.
    if (v48.isDevtoolsOpen(tabId)) {
      void v48.run(tabId, "inspect");
      return;
    }
    const tab = state.tabs.find((item) => item.id === tabId);
    if (!tab || entryOf(tab).kind !== "page") {
      setNotice(
        "A mira funciona em sites: abra uma página e use Ctrl+Shift+C ou Ferramentas → Mira.",
      );
      return;
    }
    const result = await desktop.inspectorToggle(tabId);
    if (!result.ok) setNotice("Não foi possível ligar a mira nesta página.");
    else if (result.active) {
      setNotice("Mira ligada: passe o mouse e clique num elemento da página. Esc sai.");
    } else setNotice("Mira desligada.");
  };

  // 4.5: Ferramentas da página inicial, do Discador e da barra. Mira e modo leitura usam a
  // guia de site aberta (ou a última de site, se a atual for a página inicial).
  const runTool = (id: ToolId) => {
    // 5.5: o editor de cookies abre na guia ativa (sem site, o painel diz o que fazer).
    if (id === "cookies.editor") {
      cookieEditor.toggle();
      return;
    }
    if (id === "page.inspect" || id === "page.reader" || id === "devtools.toggle") {
      const target =
        current.kind === "page"
          ? activeTab.id
          : state.tabs.find((tab) => tab.id === lastWebTab.current && entryOf(tab).kind === "page")
              ?.id;
      if (target === undefined) {
        setNotice(
          id === "page.inspect"
            ? "Abra um site primeiro: a mira mostra as cores e as classes de um elemento da página."
            : id === "devtools.toggle"
              ? "Abra um site primeiro: o DevTools inspeciona a página da guia."
              : "Abra um artigo primeiro: o modo leitura mostra só o texto dele.",
        );
        return;
      }
      if (target !== activeTab.id) {
        dispatch({ type: "tab/activate", id: target });
        window.setTimeout(() => runCommandRef.current(id, target), 400);
      } else runCommandRef.current(id, target);
      return;
    }
    runCommandRef.current(id, activeTab.id);
  };

  // 5.0.3: Recarregar (clique direito ou segurar) com o DevTools aberto na guia.
  const openReloadMenu = (anchor: DOMRect) => {
    setReloadAnchor({ left: Math.round(anchor.left), top: Math.round(anchor.bottom + 4) });
    togglePanel("reload");
  };

  // 4.6: menu Ferramentas (barra lateral), no visual do app (não é menu nativo).
  const openToolsMenu = (anchor: DOMRect) => {
    setToolsAnchor({ left: Math.round(anchor.right + 8), top: Math.round(anchor.top) });
    togglePanel("tools");
  };

  // 4.6: quebra-cabeça da barra: pop-up com as extensões (não abre guia).
  const openExtensionsMenu = (anchor: DOMRect) => {
    setExtAnchor(rectOfDom(anchor));
    void refreshExtensions();
    togglePanel("extensions");
  };

  // Menu de uma extensão (clique direito no ícone fixado ou "…" na lista).
  // 4.6.1: dicas da barra pelo app (o tooltip nativo cortava o atalho).
  const darkRef = useRef(prefs.dark);
  darkRef.current = prefs.dark;
  const barTooltips = useMemo(
    () =>
      desktop
        ? {
            show: (text: string, anchor: Rect) =>
              void desktop.tooltipShow(text, anchor, darkRef.current),
            hide: () => void desktop.tooltipHide(),
          }
        : null,
    [desktop],
  );

  const openExtensionMenu = (dir: string, anchor: Rect, activeOnly = false) => {
    setExtMenu({ dir, anchor, activeOnly });
    panelRef.current = "extmenu";
    setPanel("extmenu");
  };

  const openExtensionSidePanel = (info: ExtensionInfo) => {
    if (!info.sidePanel || !info.id) return;
    if (!prefs.sidebar) setPrefs({ sidebar: true });
    setExtSidePanel({
      id: `ext-${info.id.slice(0, 26)}`,
      name: info.name,
      url: info.sidePanel,
      color: "#5f6368",
      ...(info.icon ? { icon: info.icon } : {}),
    });
    setSidePanel(`ext-${info.id.slice(0, 26)}`);
  };

  /**
   * 4.6.1: o clique no ícone segue o manifest (como no Chrome): pop-up ancorado, painel
   * lateral, opções numa guia ou, sem janela nenhuma, o menu dela avisando que está ativa.
   * `popupAnchor`: onde o pop-up se alinha; `itemAnchor`: o item clicado (para o menu).
   */
  const openExtensionPopup = (dir: string, popupAnchor: Rect | null, itemAnchor?: Rect) => {
    setPanel(null);
    panelRef.current = null;
    const info = extensionList.find((item) => item.dir === dir);
    if (!info) return;
    switch (info.kind) {
      case "popup":
        void desktop?.extensionsPopup(dir, popupAnchor ?? extAnchor);
        return;
      case "sidepanel":
        openExtensionSidePanel(info);
        return;
      case "options":
        if (info.options) openUrl(info.options, true);
        return;
      default: {
        const anchor = itemAnchor ?? popupAnchor ?? extAnchor;
        if (anchor) openExtensionMenu(dir, anchor, true);
        else setNotice(`${info.name} está ativa: roda sozinha nas páginas.`);
      }
    }
  };

  const runExtensionAction = (dir: string, action: ExtensionMenuAction) => {
    if (!desktop) return;
    const info = extensionList.find((item) => item.dir === dir);
    if (!info) return;
    switch (action) {
      case "allow":
      case "block":
        void desktop.extensionsSiteAccess(dir, activeTab.id, action === "allow").then((result) => {
          if (result.ok) {
            setNotice(
              action === "allow"
                ? `${info.name} pode ler e alterar este site.`
                : `${info.name} não tem mais acesso a este site.`,
            );
          }
        });
        return;
      case "options":
        if (info.options) openUrl(info.options, true);
        return;
      case "sidepanel":
        openExtensionSidePanel(info);
        return;
      case "update":
        void desktop
          .extensionsUpdate(dir)
          .then((result) =>
            setNotice(
              result.ok
                ? `${info.name} atualizada.`
                : `Não foi possível atualizar ${info.name} agora.`,
            ),
          );
        return;
      case "pin":
      case "unpin":
        void desktop.extensionsPin(dir, action === "pin");
        return;
      case "manage":
        openSettingsAt("extensoes");
        return;
      case "inspect":
        void desktop.extensionsInspect(dir, extMenu?.anchor ?? extAnchor);
        return;
      case "remove":
        void desktop.extensionsRemove(dir).then(() => setNotice(`${info.name} foi removida.`));
        return;
    }
  };

  // 4.5: captura. As fotos (guia e janela inteira) saem antes do diálogo aparecer.
  const captureShots = async (desktop: DesktopBridge) => {
    const [tab, win] = await Promise.all([
      desktop.captureTake("tab").catch(() => ({ ok: false as const, layers: undefined })),
      desktop.captureTake("window").catch(() => ({ ok: false as const, layers: undefined })),
    ]);
    const [tabPng, windowPng] = await Promise.all([
      tab.ok && tab.layers ? composeLayers(tab.layers).catch(() => null) : null,
      win.ok && win.layers ? composeLayers(win.layers).catch(() => null) : null,
    ]);
    return { tab: tabPng, window: windowPng, page: null };
  };
  const takeCapture = async () => {
    if (!desktop || capture) return;
    const shots = await captureShots(desktop);
    if (!shots.tab && !shots.window) {
      setNotice("Não foi possível capturar a tela.");
      return;
    }
    setCapture(shots);
  };
  // 4.9.7: página inteira. A guia precisa estar à vista (o diálogo a esconde): o diálogo
  // sai da frente, o main rola a página e as faixas viram um PNG só.
  const capturingPage = useRef(false);
  const captureFullPage = async () => {
    if (!desktop || capturingPage.current) return;
    capturingPage.current = true;
    const previous = capture;
    try {
      if (previous) {
        setCapture(null);
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }
      setNotice("Capturando a página inteira…");
      const page = await desktop
        .captureTake("page")
        .catch(() => ({ ok: false, layers: undefined, size: undefined, truncated: false }));
      const png =
        page.ok && page.layers && page.size
          ? await composeStrips(page.layers, page.size).catch(() => null)
          : null;
      if (!png) {
        setNotice("Não foi possível capturar a página inteira. Abra um site e tente de novo.");
        if (previous) setCapture(previous);
        return;
      }
      setNotice(
        page.truncated
          ? "A página é maior que o limite de uma imagem: a captura vai até onde cabe."
          : null,
      );
      const shots = previous ?? (await captureShots(desktop));
      setCapture({ ...shots, page: png, initial: "page" });
    } finally {
      capturingPage.current = false;
    }
  };

  // 4.5: modo leitura. Entrar extrai o artigo da guia; sair (ou navegar) devolve a página.
  const toggleReader = async (tabId: number) => {
    if (!desktop) return;
    if (readers[tabId]) {
      setReaders(({ [tabId]: _closed, ...rest }) => rest);
      return;
    }
    const tab = state.tabs.find((item) => item.id === tabId);
    if (!tab) return;
    if (entryOf(tab).kind !== "page") {
      setNotice("O modo leitura abre em sites: abra um artigo e tente de novo.");
      return;
    }
    const result = await desktop.readerExtract(tabId);
    if (!result.ok) {
      setNotice(
        result.reason === "empty"
          ? "Não achei um artigo para ler nesta página."
          : "O modo leitura só abre em páginas da web.",
      );
      return;
    }
    setReaders((current) => ({
      ...current,
      [tabId]: { article: result.article, url: entryOf(tab).url },
    }));
  };

  // 5.5 (flag reader_clean): leitura automática por site e página limpa.
  const readerCleanOn = desktop !== null && (v48.flags?.reader_clean ?? true);
  const readerClean = useReaderClean({
    desktop,
    enabled: readerCleanOn,
    activeTabId: activeTab.id,
    isReading: (tabId) => Boolean(readers[tabId]),
    openReader: (tabId) => void toggleReader(tabId),
    notice: setNotice,
  });
  const activeClean = readerClean.infoOf(activeTab.id);
  const cleanPageButton =
    readerCleanOn &&
    current.kind === "page" &&
    activeReader === null &&
    (activeClean.page || readableTabs[activeTab.id] === current.url)
      ? {
          active: activeClean.page,
          hidden: activeClean.hidden,
          onToggle: () => void readerClean.togglePage(activeTab.id),
        }
      : null;

  const ctx: CommandContext = {
    state,
    dispatch,
    desktop,
    ui: {
      focusOmnibox,
      reload,
      requestClose,
      copy: (id, value) => void copyText(id, value),
      step: (delta) => step(delta),
      openFind,
      toggleDownloads: () => toggleDownloadsManager(),
      eyedropper: (tabId) => v47.eyedropper(tabId),
      toggleColors: () => v47.toggleColors(),
      toggleCookies: () => cookieEditor.toggle(),
      cookiesEnabled: () => cookieEditor.enabled,
      openPdfTools: () => openPdfTools(),
      openImagem: (grant) => openImagem(grant ?? null),
      togglePageTheme: (tabId) => v47.togglePageTheme(tabId),
      translatePage: (tabId) => translate.togglePage(tabId),
      openYtdlp: (tabId) => ytdlp.openTab(tabId, null),
      ytdlpQuick: (tabId, mode) => ytdlp.quick(tabId, mode),
      sendToFlix: (tabId, mode) => flix.send(tabId, mode),
      flixConfigured: () => flix.configured,
      openEditor: () =>
        openInternal(editorUrlOf({ session: newEditorSession() }), "Editor de texto"),
      devtools: (tabId, action) => void v48.run(tabId, action),
      devtoolsEnabled: () => v48.devtoolsEnabled,
      tilingEnabled: () => !desktop || v48.flags?.tab_tiling !== false,
      devtoolsSide: (side) => v48.setSide(side),
      openKey: (section) => {
        setKeySection(section);
        setPanel("key");
      },
      openAutofillSettings: () => openSettingsAt("preenchimento"),
      sessionsEnabled: () => v53.sessionsEnabled,
      focusEnabled: () => v53.focusEnabled,
      openSavedSessions: v53.openSavedSessions,
      saveSession: v53.saveSession,
      toggleFocus: v53.toggleFocus,
      toggleFocusTimer: v53.toggleFocusTimer,
      togglePauseMode: v53.togglePauseMode,
      feedsEnabled: () => v54f.feedsEnabled,
      calendarEnabled: () => v54f.calendarEnabled,
      openFeeds: v54f.openFeeds,
      toggleFeedsPanel: v54f.toggleFeedsPanel,
      openAgenda: v54f.openAgenda,
      toggleAgendaPanel: v54f.toggleAgendaPanel,
      volumeEnabled: () => volume.enabled,
      toggleVolume: (tabId) => {
        const anchor = document.querySelector(
          tabId === null
            ? ".omnibox-action.volume-button"
            : `.browser-tab[data-tab-id="${tabId}"] .tab-volume`,
        );
        volume.toggle(anchor ? rectOfDom(anchor.getBoundingClientRect()) : null, tabId);
      },
      notice: (text) => setNotice(text),
      stacksEnabled: () => stacksOn,
      groupsV2: () => v55.groupsV2,
      tabRenameEnabled: () => v55.renameEnabled,
      renameTab: v55.renameTab,
      closeGroup: v55.closeGroup,
      statusBarEnabled: () => v54.statusBarEnabled,
      toggleStatusBar: v54.toggleStatusBar,
      autoHideEnabled: () => v54.autoHideEnabled,
      uiHidden: () => v54.hidden,
      toggleAutoHide: v54.toggleAutoHide,
      toolbarEditorEnabled: () => v54.editorEnabled,
      customizeToolbar: v54.startCustomize,
      bookmarkPage,
      bookmarkAllTabs,
      pictureInPicture,
      showWhatsNew: () => {
        if (appVersion) setWhatsNew({ from: null, to: appVersion, celebrate: false });
      },
      openPalette: () => setPanel("palette"),
      editGroup: (groupId) => {
        setGroupEdit({ groupId, anchor: null });
        setPanel("group");
      },
      openWorkspaces: (create = false) => {
        setWorkspaceCreate(create);
        setPanel("workspaces");
      },
      toggleSidebar: () => {
        if (prefs.sidebar) setSidePanel(null);
        setPrefs({ sidebar: !prefs.sidebar });
      },
      toggleControl: () => {
        if (sidePanel === CONTROL_PANEL) {
          setSidePanel(null);
          return;
        }
        setPrefs({ sidebar: true });
        setSidePanel(CONTROL_PANEL);
      },
      togglePorts: () => {
        if (sidePanel === PORTS_PANEL) {
          setSidePanel(null);
          return;
        }
        setPrefs({ sidebar: true });
        setSidePanel(PORTS_PANEL);
      },
      capture: () => void takeCapture(),
      captureFullPage: () => void captureFullPage(),
      toggleReader: (tabId) => void toggleReader(tabId),
      readerCleanEnabled: () => readerCleanOn,
      toggleCleanPage: (tabId) => void readerClean.togglePage(tabId),
      toggleNotes: () => setPrefs({ notesOpen: !prefs.notesOpen }),
      inspect: (tabId) => void inspect(tabId),
      openExtensions: () => openSettingsAt("extensoes"),
      openScratchpad: (tabId) => {
        setScratchTarget(tabId);
        const open = state.tabs.find((tab) => entryOf(tab).url === SCRATCHPAD_URL);
        if (open) dispatch({ type: "tab/activate", id: open.id });
        else openInternal(SCRATCHPAD_URL, "API Scratchpad");
      },
    },
  };
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  chainCtxRef.current = ctx;

  // Gestos (4.0): a ação de cada gesto vem das preferências; a superfície, do main.
  const gestureRef = useRef<(event: GestureEvent) => void>(() => {});
  gestureRef.current = (event) => {
    const now = ctxRef.current;
    runGesture(event, now.state.prefs.gestures, {
      activeId: now.state.activeId,
      step: (delta) => now.ui.step(delta),
      navigate: (tabId, delta) =>
        void (delta < 0 ? desktop?.goBack(tabId) : desktop?.goForward(tabId)),
      zoom: (tabId, direction) => {
        const tab = now.state.tabs.find((item) => item.id === tabId);
        if (desktop && tab && entryOf(tab).kind === "page") void desktop.zoom(tabId, direction);
      },
      panelZoom: (app, direction) => void desktop?.sidePanelZoom(app, direction),
      panelNav: (app, action) => void desktop?.sidePanelNav(app, action),
      command: (id, tabId) => runCommand(now, id, tabId, "keyboard"),
      chain: (id) => void chainRunRef.current(id),
    });
  };
  useGestures(desktop, prefs.gestures, gestureRef);

  const runCommandRef = useRef((id: string, tabId: number | null) => {
    // Ações com parâmetro do menu da guia (2.0): "group.add:3", "workspace.move:2".
    const [name, value] = id.split(":");
    const target = tabId ?? ctxRef.current.state.activeId;
    if (name === "group.add" && value) {
      // 5.5: com seleção múltipla, todas as marcadas entram no grupo.
      const current = ctxRef.current;
      if (current.ui.groupsV2?.()) {
        const ids = tabSelection(current.state, target);
        dispatch({ type: "group/add-tabs", ids, groupId: Number(value) });
        return;
      }
      dispatch({ type: "group/add", id: target, groupId: Number(value) });
      return;
    }
    if (name === "workspace.move" && value) {
      dispatch({ type: "tab/move-to-workspace", id: target, workspaceId: Number(value) });
      return;
    }
    // 5.3: "Mover pilha para workspace" (a pilha da guia do menu).
    if (name === "stack.workspace" && value) {
      const groupId = ctxRef.current.state.tabs.find((tab) => tab.id === target)?.groupId;
      if (groupId !== undefined) {
        dispatch({ type: "stack/move-to-workspace", groupId, workspaceId: Number(value) });
      }
      return;
    }
    runCommand(ctxRef.current, id, tabId);
  });
  // Ctrl+Tab com o foco na página: seletor na camada do main, acima da página, que continua
  // à vista e com o foco (o "soltar o Ctrl" chega sempre; ver switcher-layer.cjs).
  const [switcherLayer, setSwitcherLayer] = useState(false);
  const runHotkeyRef = useRef(
    (input: {
      key: string;
      shift: boolean;
      alt: boolean;
      meta: boolean;
      ctrl: boolean;
      layer?: boolean;
      fromPage?: boolean;
    }) => {
      const command = commandForKey(input);
      if (!command) {
        // 4.7: atalhos configuráveis (ColorTools, PDF Tools, tema da página).
        const combo = comboOfHotkey(input);
        const feature = featureComboRef.current(combo);
        if (feature) runCommand(ctxRef.current, feature, null, "keyboard");
        else {
          // 5.3.0: atalho de uma cadeia de comandos.
          const chain = chainComboRef.current(combo);
          if (chain) void chainRunRef.current(chain.id);
        }
        return;
      }
      // Ctrl+N vindo da página é sempre janela nova: antes, o foco que a casca devolvia ao
      // Agzos AI (aberto ao lado) transformava o atalho em "conversa nova" e nada abria.
      if (command.id === "window.new" && !input.fromPage && aiNewChat()) return;
      if (input.layer && ctxRef.current.state.switcher === null) setSwitcherLayer(true);
      runCommand(ctxRef.current, command.id, null, "keyboard");
    },
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const input = {
        key: event.key,
        code: event.code,
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        shift: event.shiftKey,
        alt: event.altKey,
      };
      // Terminal com o foco: as teclas são do shell, menos as do navegador (Ctrl+Tab…).
      if (
        event.target instanceof Element &&
        event.target.closest(".terminal-dock") &&
        !terminalKeepsBrowserKey(
          shortcutCombo({
            key: shortcutKey(input),
            shift: input.shift,
            alt: input.alt,
            mod: input.ctrl || input.meta,
          }),
          { mac: isMacPlatform(), meta: input.meta },
        )
      ) {
        return;
      }
      const command = commandForKey(input);
      if (!command) {
        // 4.7: atalho configurável. Sem Ctrl/⌘ ele não tira a tecla de um campo de texto.
        const combo = comboOfHotkey({ ...input, key: shortcutKey(input) });
        const editable =
          event.target instanceof HTMLElement &&
          Boolean(event.target.closest("input, textarea, select, [contenteditable='true']"));
        const feature =
          combo.startsWith("mod+") || !editable ? featureComboRef.current(combo) : null;
        const featureCommand = feature ? commands.find((item) => item.id === feature) : undefined;
        if (!featureCommand) {
          // 5.3.0: atalho de uma cadeia de comandos (mesma regra dos campos de texto).
          const chain = combo.startsWith("mod+") || !editable ? chainComboRef.current(combo) : null;
          if (!chain) return;
          event.preventDefault();
          void chainRunRef.current(chain.id);
          return;
        }
        if (!isEnabled(ctxRef.current, featureCommand)) return;
        event.preventDefault();
        runCommand(ctxRef.current, featureCommand.id, null, "keyboard");
        return;
      }
      // Atalho desabilitado (ex.: Ctrl+F na web) fica com o navegador.
      if (!isEnabled(ctxRef.current, command)) return;
      event.preventDefault();
      if (command.id === "window.new" && aiNewChat()) return;
      runCommand(ctxRef.current, command.id, null, "keyboard");
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const switcherOpen = state.switcher !== null;
  useEffect(() => {
    if (!switcherOpen) {
      setSwitcherVisible(false);
      setSwitcherLayer(false);
      return;
    }
    const timer = window.setTimeout(() => setSwitcherVisible(true), 140);
    const commit = () => dispatch({ type: "switcher/commit" });
    // Mesmas teclas com o foco na casca ou na página (o main repassa: agzos:switcher-key).
    const handleKey = (key: string, index?: number) => {
      if (key === "commit")
        dispatch({ type: "switcher/commit", ...(index != null ? { index } : {}) });
      else if (key === "Escape") dispatch({ type: "switcher/cancel" });
      else if (key === "Enter") commit();
      else if (key === "ArrowRight" || key === "ArrowDown") {
        dispatch({ type: "switcher/step", delta: 1 });
      } else if (key === "ArrowLeft" || key === "ArrowUp") {
        dispatch({ type: "switcher/step", delta: -1 });
      } else return false;
      return true;
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Control" || event.key === "Meta") commit();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (handleKey(event.key)) event.preventDefault();
    };
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("keydown", onKeyDown);
    // Perdeu o foco com o Ctrl ainda apertado (ex.: Alt+Tab do sistema): confirma.
    window.addEventListener("blur", commit);
    void desktop?.setSwitcherOpen(true);
    const offKey = desktop?.onSwitcherKey(({ key, index }) => void handleKey(key, index));
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", commit);
      offKey?.();
      void desktop?.setSwitcherOpen(false);
    };
  }, [switcherOpen, desktop]);

  // Seletor na camada: os cartões vão ao abrir e de novo quando chega uma miniatura (a foto
  // da guia ativa é tirada na abertura e chega logo depois); no resto, só o índice.
  const layerShown = useRef(false);
  const switcherIds = state.switcher?.ids.join(",") ?? "";
  const switcherIndex = state.switcher?.index ?? 0;
  const switcherThumbs = switcherIds
    .split(",")
    .map((id) => state.thumbnails[Number(id)] ?? "")
    .join("|");
  const sentThumbs = useRef("");
  useEffect(() => {
    if (!desktop) return;
    if (!switcherLayer || !switcherVisible || !switcherIds) {
      if (layerShown.current) void desktop.renderSwitcher(null);
      layerShown.current = false;
      return;
    }
    const current = stateRef.current;
    if (!layerShown.current || sentThumbs.current !== switcherThumbs) {
      layerShown.current = true;
      sentThumbs.current = switcherThumbs;
      const cards = switcherIds.split(",").flatMap((id) => {
        const tab = current.tabs.find((item) => item.id === Number(id));
        if (!tab) return [];
        const entry = entryOf(tab);
        const title = entry.kind === "home" ? "Nova aba" : entry.title;
        const image = current.thumbnails[tab.id];
        return [
          {
            title,
            letter: (hostOf(entry.url) ?? title).slice(0, 1).toUpperCase(),
            ...(image ? { image } : {}),
            ...(tab.favicon ? { icon: tab.favicon } : {}),
          },
        ];
      });
      void desktop.renderSwitcher({ cards, index: switcherIndex, dark: current.prefs.dark });
      return;
    }
    void desktop.renderSwitcher({ index: switcherIndex });
  }, [desktop, switcherLayer, switcherVisible, switcherIds, switcherIndex, switcherThumbs]);

  const openAddress = useCallback(
    (raw: string) => {
      const entry = resolveInput(raw, prefs.engine);
      if (!entry) return;
      if (entry.kind === "internal") {
        dispatch({ type: "nav/open-internal", entry });
        return;
      }
      flash();
      navigateActive(entry);
    },
    [flash, prefs.engine, navigateActive],
  );

  function step(delta: -1 | 1) {
    if (delta < 0 ? !nav.canBack : !nav.canForward) return;
    flash();
    if (nav.viewDriven && desktop) {
      void (delta < 0 ? desktop.goBack(activeTab.id) : desktop.goForward(activeTab.id));
      return;
    }
    dispatch({ type: "nav/step", delta });
  }

  const openTabMenu = (event: MouseEvent, tab: Tab) => {
    event.preventDefault();
    event.stopPropagation();
    if (desktop) {
      void desktop.showTabMenu({
        kind: "tab",
        tabId: tab.id,
        pinned: Boolean(tab.pinned),
        muted: Boolean(tab.muted),
        audio: state.audioPlaying.includes(tab.id),
        hasClosed: state.closedTabs.length > 0,
        orientation: prefs.orientation,
        url: entryOf(tab).url,
        tabCount: state.tabs.length,
        active: tab.id === state.activeId,
        groupId: tab.groupId ?? null,
        groups: state.groups.map((group) => ({ id: group.id, title: group.title })),
        workspaceId: tab.workspaceId ?? 1,
        workspaces: state.workspaces,
        inSplit: splitShownIds(state).includes(tab.id),
        // 5.3: pilhas e seleção múltipla.
        stacks: stacksOn,
        stack: stacksOn
          ? (state.groups
              .filter((group) => group.id === tab.groupId && isStack(group))
              .map((group) => ({ id: group.id, title: group.title }))[0] ?? null)
          : null,
        stackCount: stackSelection(ctx, tab.id).length,
        // 5.5: grupos 2.0 e renomear guia.
        selection: v55.groupsV2 ? tabSelection(state, tab.id).length : 1,
        customTitle: Boolean(tab.customTitle),
        groupShortcuts: {
          "group.new-tab": prefs.features.shortcuts["group.new-tab"],
          "group.close": prefs.features.shortcuts["group.close"],
        },
      });
      return;
    }
    tabMenu.open(event.clientX, event.clientY, buildMenu(TAB_MENU, ctx, tab.id, isMac));
  };

  const openStripMenu = (event: MouseEvent) => {
    event.preventDefault();
    if (desktop) {
      void desktop.showTabMenu({
        kind: "strip",
        hasClosed: state.closedTabs.length > 0,
        orientation: prefs.orientation,
      });
      return;
    }
    tabMenu.open(event.clientX, event.clientY, buildMenu(STRIP_MENU, ctx, activeTab.id, isMac));
  };

  // Travou de novo depois de "Esperar": a faixa volta.
  const unresponsiveKey = state.unresponsive.join(",");
  useEffect(() => {
    setWaitingId((id) => (id !== null && state.unresponsive.includes(id) ? id : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unresponsiveKey]);

  const errorActions: ErrorActions = {
    canBack: nav.canBack,
    onRetry: (id) => reload(id),
    onBack: (id) => {
      flash();
      void desktop?.goBack(id);
    },
    onAllowCertificate: (id) => {
      flash();
      void desktop?.allowCertificate(id);
    },
    onAllowSite: (id) => {
      const failure = state.failed[id];
      const host = failure ? hostOf(failure.url) : null;
      if (!host || !desktop) return;
      const pausedHosts = [...prefs.pausedHosts.filter((item) => item !== host), host];
      dispatch({ type: "prefs/pause-host", host, pause: true });
      // O escudo muda antes de recarregar (o prefs/set grava com atraso).
      void desktop.adblockConfig({ shield: prefs.shield, pausedHosts }).then(() => reload(id));
    },
    onSearch: (text) => openUrl(engineOf(prefs.engine).search(text), false),
  };

  const preview = useTabPreview({
    desktop,
    cardOf: (tabId) => {
      const tab = stateRef.current.tabs.find((item) => item.id === tabId);
      return tab ? tabCardOf(stateRef.current, tab, { desktop: desktop !== null }) : null;
    },
    side: prefs.orientation === "vertical" ? "right" : "below",
    // Um overlay por vez: painel, seletor, omnibox ou aviso abertos desligam a prévia.
    disabled:
      panel !== null ||
      omniboxOpen ||
      whatsNew !== null ||
      state.switcher !== null ||
      tabMenu.menu !== null,
  });

  const tabHandlers: TabHandlers = {
    onActivate: (tab, event) => {
      // 5.3: Ctrl/⌘+clique marca a guia; Shift+clique marca da ativa até ela.
      if (event && (event.ctrlKey || event.metaKey)) {
        dispatch({ type: "tab/select", id: tab.id, mode: "toggle" });
        return;
      }
      if (event?.shiftKey) {
        dispatch({ type: "tab/select", id: tab.id, mode: "range" });
        return;
      }
      dispatch({ type: "tab/activate", id: tab.id });
    },
    onContextMenu: (event, tab) => {
      preview.onHoverEnd(true);
      openTabMenu(event, tab);
    },
    onHoverStart: (tab, element) => preview.onHoverStart(tab.id, element),
    onHoverEnd: preview.onHoverEnd,
    onTogglePin: (id) => dispatch({ type: "tab/toggle-pin", id }),
    onClose: requestClose,
    // 5.5: ícone de som da guia abre o volume dela.
    ...(volume.enabled
      ? {
          onVolume: (tab: Tab, element: HTMLElement) => {
            preview.onHoverEnd(true);
            if (justDismissed("volume")) return;
            volume.toggle(rectOfDom(element.getBoundingClientRect()), tab.id);
          },
        }
      : {}),
    onRenameEnd: v55.onRenameEnd,
  };

  // 5.3: guia arrastada da barra para a área das páginas: borda de um pane divide, o
  // centro troca. Enquanto dura, o main esconde as páginas e a casca mostra a prévia.
  const tilingEnabled = !desktop || v48.flags?.tab_tiling !== false;
  const tileDragActive = useRef(false);
  const tileDropRef = useRef<TileDrop | null>(null);
  const setTileDragActive = (active: boolean) => {
    if (tileDragActive.current === active) return;
    tileDragActive.current = active;
    void desktop?.setTileDrag(active);
  };
  const tileDrag = {
    move: (id: number, point: { x: number; y: number }) => {
      if (!tilingEnabled) return false;
      setTileDragActive(true);
      const found = tileDropAt(point);
      // A própria guia sozinha na tela não tem onde cair.
      const next =
        found && !(found.target === id && splitShownIds(state).length === 0) ? found : null;
      const same =
        next?.target === tileDropRef.current?.target && next?.edge === tileDropRef.current?.edge;
      if (!same) {
        tileDropRef.current = next;
        setTileDrop(next);
      }
      return next !== null;
    },
    end: (id: number, commit: boolean) => {
      const drop = tileDropRef.current;
      tileDropRef.current = null;
      setTileDrop(null);
      setTileDragActive(false);
      if (!commit || !drop || drop.target === id) return false;
      dispatch({ type: "tile/insert", id, target: drop.target, edge: drop.edge });
      return true;
    },
    leave: () => {
      if (tileDropRef.current) {
        tileDropRef.current = null;
        setTileDrop(null);
      }
      setTileDragActive(false);
    },
  };
  // 5.3: guia (ou pilha) arrastada para fora da barra: vai para a janela sob o ponteiro ou
  // para uma janela nova ali. Só sai daqui depois que o main levou as páginas.
  function detachFromStrip(target: DragTarget, point: { x: number; y: number }) {
    if (!desktop) return;
    const now = stateRef.current;
    if (target.kind === "stack") {
      moveStackToWindow({ state: now, dispatch, desktop }, target.groupId, point);
      return;
    }
    const tab = now.tabs.find((item) => item.id === target.id);
    if (!tab) return;
    void desktop
      .moveTabsToWindow({
        ids: [tab.id],
        tabs: [tab],
        activeId: tab.id,
        point,
        all: now.tabs.length === 1,
      })
      .then(({ ok }) => {
        if (ok) dispatch({ type: "tabs/detach", ids: [tab.id] });
      });
  }

  const activeStack = stacksOn ? activeStackOf(state) : null;
  const stackBar =
    activeStack && prefs.stackMode === "two-level" && prefs.orientation === "horizontal" ? (
      <StackBar
        group={activeStack}
        members={stackMembers(state, activeStack.id)}
        activeId={state.activeId}
        audioPlaying={state.audioPlaying}
        hibernated={state.hibernated}
        confirmingClose={confirmingClose}
        handlers={tabHandlers}
        selected={state.selected}
        volumeLevels={volume.levels}
        onReorder={(id, before) => dispatch({ type: "stack/reorder", id, before })}
        onNewTab={() => {
          const last = stackMembers(state, activeStack.id).at(-1);
          dispatch(last ? { type: "tab/new", rightOf: last.id } : { type: "tab/new" });
          setTimeout(focusOmnibox, 50);
        }}
        onMenu={(event) => openTabMenu(event, activeTab)}
        onDetach={desktop ? detachFromStrip : undefined}
      />
    ) : null;

  const listProps = {
    tabs: orderedTabs,
    volumeLevels: volume.levels,
    activeId: state.activeId,
    audioPlaying: state.audioPlaying,
    hibernated: state.hibernated,
    confirmingClose,
    handlers: tabHandlers,
    onNewTab: () => {
      dispatch({ type: "tab/new" });
      setTimeout(focusOmnibox, 50);
    },
    onNewPrivateTab: () => {
      dispatch({ type: "tab/new", private: true });
      setTimeout(focusOmnibox, 50);
    },
    onNewSessionTab: desktop ? () => runCommandRef.current("tab.new-session", null) : undefined,
    onStripMenu: openStripMenu,
    onMoveTab: (id: number, before: number | null) =>
      dispatch({ type: "tab/move-before", id, before }),
    // 5.3: pilhas de guias, seleção múltipla e destacar para outra janela.
    stacksEnabled: stacksOn,
    stackMode: prefs.stackMode,
    stackLeadOf: (groupId: number) => stackLead(state, groupId),
    selected: state.selected,
    onStackDrop: (id: number, onto: number) => dispatch({ type: "stack/drop", id, onto }),
    onMoveStack: (groupId: number, before: number | null) =>
      dispatch({ type: "stack/move-before", groupId, before }),
    onStackClick: (group: TabGroup) => {
      if (prefs.stackMode === "accordion") {
        dispatch({ type: "group/update", groupId: group.id, collapsed: !group.collapsed });
        return;
      }
      const lead = stackLead(state, group.id);
      if (lead) dispatch({ type: "tab/activate", id: lead.id });
    },
    onStackMenu: (event: MouseEvent, group: TabGroup) => {
      const lead = stackLead(state, group.id);
      if (lead) openTabMenu(event, lead);
    },
    onDetach: desktop ? detachFromStrip : undefined,
    tileDrag,
    groups: state.groups,
    // 5.5: grupos 2.0 (moldura e chip com contagem) e a guia em edição do nome.
    groupsV2: v55.groupsV2,
    renamingId: v55.renamingId,
    splitIds: state.split ? tileIds(state.split.root) : null,
    onGroupToggle: (groupId: number) => {
      const group = state.groups.find((item) => item.id === groupId);
      if (group) dispatch({ type: "group/update", groupId, collapsed: !group.collapsed });
    },
    onGroupMenu: (_event: MouseEvent, group: { id: number }) => ctx.ui.editGroup(group.id),
    leading: (
      <WorkspaceButton
        workspace={activeWorkspace}
        open={panel === "workspaces"}
        compact={prefs.orientation === "horizontal" && state.workspaces.length < 2}
        onClick={() => togglePanel("workspaces")}
      />
    ),
  };

  // Balão do grupo: ao lado do chip (que pode ter acabado de nascer).
  useLayoutEffect(() => {
    if (panel !== "group" || !groupEdit || groupEdit.anchor) return;
    const chip = document.querySelector(`[data-group-id="${groupEdit.groupId}"]`);
    if (!chip) return;
    const rect = chip.getBoundingClientRect();
    const anchor =
      prefs.orientation === "vertical"
        ? { x: Math.round(rect.right + 8), y: Math.round(rect.top) }
        : { x: Math.round(rect.left), y: Math.round(rect.bottom + 6) };
    setGroupEdit({ groupId: groupEdit.groupId, anchor });
  }, [panel, groupEdit, state.groups, prefs.orientation]);

  // Esc fecha o painel aberto (rota de saída de qualquer painel).
  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setPanel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  const closeWhatsNew = useCallback(() => setWhatsNew(null), []);

  // Clique fora fecha o painel e segue para o que está embaixo. Se era o próprio botão do
  // painel (⋯, downloads…), ele só fecha: o clique repassado não reabre.
  const togglePanel = (target: Panel) => {
    if (justDismissed(target)) return;
    const next = panelRef.current === target ? null : target;
    panelRef.current = next;
    setPanel(next);
  };

  const settingsButton = (
    <>
      {v53.focusEnabled && <FocusIndicator onOpen={v53.toggleFocus} />}
      <AccountButton
        state={account.state}
        windowProfile={account.windowProfile}
        onOpen={() => openInternal(ACCOUNT_URL, "Conta Agzos")}
      />
      <Button
        variant={panel === "menu" ? "default" : "ghost"}
        size="icon"
        title="Menu do Agzos"
        aria-label="Menu do Agzos"
        aria-haspopup="menu"
        aria-expanded={panel === "menu"}
        onClick={() => togglePanel("menu")}
      >
        <MoreHorizontal />
      </Button>
    </>
  );

  const setTerminal = (patch: Partial<Prefs["terminal"]>) =>
    setPrefs({ terminal: { ...prefs.terminal, ...patch } });
  const terminalBottom = prefs.terminal.dock !== "right";
  // 4.8: a aba Terminal do DevTools mostra o terminal da janela; enquanto isso o dock do
  // terminal sai (um TerminalView por vez: o outro remonta com terminal:list).
  const devtoolsSide = state.fullscreen ? null : v48.dockedSide;
  // Muda quando algo acima da página entra ou sai (a página e o dock remedem).
  const frameLayout = [
    prefs.bookmarksBar ? "b" : "",
    permission ? "p" : "",
    saveCandidate ? "sv" : "",
    state.find && state.find.id === activeTab.id ? "f" : "",
    startupInfo ? "s" : "",
    state.unresponsive.includes(activeTab.id) ? "u" : "",
    prefs.orientation,
    v54.signature,
  ].join("|");
  const devtoolsTerminal = devtoolsSide !== null && v48.tab === "terminal";
  const terminalDock =
    desktop && terminalMounted && prefs.terminal.dock !== "window" && !devtoolsTerminal ? (
      <TerminalDock
        key={prefs.terminal.dock}
        desktop={desktop}
        hidden={!prefs.terminalOpen || state.fullscreen}
        height={prefs.terminalHeight}
        onHeight={(terminalHeight) => setPrefs({ terminalHeight })}
        settings={prefs.terminal}
        onSettings={setTerminal}
        onDock={(dock) => setTerminal({ dock })}
        defaultShell={prefs.terminalShell}
        defaultCwd={prefs.terminalCwd}
        isMac={isMac}
        onClose={() => setPrefs({ terminalOpen: false })}
      />
    ) : null;

  const devtoolsDock =
    desktop && devtoolsSide ? (
      <DevtoolsDock
        // Chave própria: o terminal encaixado no mesmo lado usa key igual, e chaves repetidas
        // no mesmo filho fazem o React perder o nó do DevTools ao fechar (fica na tela).
        key={`devtools-${devtoolsSide}`}
        desktop={desktop}
        side={devtoolsSide}
        size={devtoolsSide === "right" ? v48.dock.width : v48.dock.height}
        tab={v48.tab}
        layout={frameLayout}
        hidden={false}
        onTab={v48.setTab}
        onSide={v48.setSide}
        onSize={(size) =>
          v48.setDock(devtoolsSide === "right" ? { width: size } : { height: size })
        }
        onClose={() => void v48.run(activeTab.id, "close")}
        onAction={(action) => void v48.run(activeTab.id, action)}
        terminal={() => (
          <TerminalView
            desktop={desktop}
            settings={prefs.terminal}
            defaultShell={prefs.terminalShell}
            defaultCwd={prefs.terminalCwd}
            isMac={isMac}
            mode={devtoolsSide}
            onHide={() => v48.setTab("devtools")}
            onDock={(dock) => {
              v48.setTab("devtools");
              setTerminal({ dock });
              setPrefs({ terminalOpen: true });
              setTerminalMounted(true);
            }}
            onSettings={setTerminal}
          />
        )}
      />
    ) : null;

  const openSettings = () => openInternal(SETTINGS_URL, "Configurações");
  // 5.3.0: endereços, documentos e cartões do Agzos Key para o campo clicado (só os que
  // servem para o endereço da página; os valores só saem no clique em "Preencher").
  const walletOffer = formFill.offer
    ? walletCandidates(
        vault.entries,
        formFill.offer.url,
        walletKindsFor(formFill.offer.kind, formFill.offer.field),
      )
    : [];
  const fillWallet = (id: string) => {
    const entry = walletOffer.find((item) => item.id === id);
    if (!entry) return;
    formFill.fillValues(walletValues(entry), walletKindOf(entry) === "card");
  };
  // Campo de formulário de dados clicado: o popup do Key oferece os perfis (na camada).
  const formFillSpec: PanelSpec | null =
    desktop && panel === null && !canAutofill && formFill.offer && current.kind === "page"
      ? {
          kind: "autofill",
          key: `form:${currentHostKey}`,
          props: {
            ...autofillProps,
            form: {
              kind: formFill.offer.kind,
              field: formFill.offer.field,
              fillable: formFill.offer.fillable,
              profiles: formFill.state.profiles.map((profile) => ({
                id: profile.id,
                name: profile.name,
                summary: profileSummary(profile),
              })),
              missed: formFill.missed,
              available: formFill.state.available,
              vault: walletOffer.map((entry) => ({
                id: entry.id,
                kind: walletKindOf(entry) ?? "address",
                name: entry.title,
                summary: walletSummary(entry),
              })),
              vaultLocked: !vault.state.unlocked,
            },
            onFillProfile: formFill.fill,
            onFillVault: fillWallet,
            onOpenKey: () => {
              formFill.dismiss();
              setKeySection(
                walletKindsFor(formFill.offer?.kind ?? null, formFill.offer?.field ?? null)[0] ??
                  "logins",
              );
              setPanel("key");
            },
            onNeverSite: formFill.never,
            onOpenSettings: () => {
              formFill.dismiss();
              openSettingsAt("preenchimento");
            },
            onClose: formFill.dismiss,
          },
        }
      : null;
  const runMenuAction = (action: AppMenuAction) => {
    switch (action) {
      case "settings.open":
        openSettings();
        return;
      case "whats-new":
        if (appVersion) setWhatsNew({ from: null, to: appVersion, celebrate: false });
        return;
      case "update.install":
        void desktop?.updateInstall();
        return;
      case "app.quit":
        void desktop?.quitApp();
        return;
      case "downloads.toggle":
        // 4.7: o item Downloads do menu abre o gerenciador (como o Ctrl+J).
        openInternal(DOWNLOADS_URL, "Downloads");
        return;
      default:
        runCommand(ctx, action, null, "menu");
    }
  };

  const closePanel = () => setPanel(null);
  const editedGroup = groupEdit
    ? state.groups.find((group) => group.id === groupEdit.groupId)
    : undefined;
  // Item escolhido na busca de comandos (Ctrl+K).
  const runPaletteItem = (id: string) => {
    const [kind, ...rest] = id.split(":");
    const value = rest.join(":");
    if (kind === "tab") dispatch({ type: "tab/activate", id: Number(value) });
    else if (kind === "ws") dispatch({ type: "workspace/switch", id: Number(value) });
    else if (kind === "panel") {
      setPrefs({ sidebar: true });
      setSidePanel(value);
    } else if (kind === "url") openUrl(value, true);
    else if (kind === "chain") {
      // 5.3.0: depois de o painel fechar, como os comandos.
      window.setTimeout(() => void chainRunRef.current(value), 0);
    } else if (kind === "cmd") {
      // Depois de o painel fechar: comandos que abrem outro painel (downloads) não brigam.
      window.setTimeout(() => runCommand(ctxRef.current, value, null, "menu"), 0);
    }
  };
  const stageClasses = [
    prefs.dark && "dark",
    prefs.uiBlur && "ui-glass",
    // 5.5.5: logo depois do vidro, antes que o limite de classes da camada corte.
    prefs.uiBlur && glassOpacityClass(prefs.glassOpacity),
    state.fullscreen && "fs",
    // App do Mac sem barra de título nativa: a casca desenha a área de arrastar.
    desktop && isMac && "mac-frameless",
    prefs.orientation === "vertical" && "vertical-tabs",
    ...v54.stageClasses,
    // 4.5: a camada dos painéis (overlay) também recebe a cor de acento.
    prefs.accentColor !== defaultPrefs.accentColor &&
      /^#[0-9a-f]{6}$/i.test(prefs.accentColor) &&
      `accent-${prefs.accentColor.slice(1).toLowerCase()}`,
    themeShell.vars && "agz-themed",
  ].filter((name): name is string => typeof name === "string");
  const bookmarkNode =
    panel === "bookmark" && editing
      ? state.bookmarks.find((item) => item.id === editing.id)
      : undefined;
  // Painel aberto: no app vai para a camada acima da página (a página segue viva); na web
  // (ou se a camada falhar) é desenhado aqui mesmo.
  const basePanelSpec: PanelSpec | null =
    panel === "privacy"
      ? {
          kind: "privacy",
          props: {
            host: currentHost,
            shield: prefs.shield,
            setShield: (shield) => setPrefs({ shield }),
            paused,
            onPauseChange: (pause) =>
              dispatch({ type: "prefs/pause-host", host: privacyHost, pause }),
            count: blockedCount,
            trackers: protectedNow ? (pageBlocked?.trackers ?? []) : [],
            protectedNow,
            desktop: desktop !== null,
            stats: state.adblock,
            onUpdateLists: async () => {
              if (!desktop) return;
              await desktop.adblockUpdate();
              dispatch({ type: "adblock/stats", stats: await desktop.adblockStats() });
            },
            onClose: closePanel,
          },
        }
      : panel === "downloads"
        ? {
            kind: "downloads",
            props: {
              downloads: state.downloads,
              desktop: desktop !== null,
              onAction: (id, action) => {
                if (!desktop) return;
                void desktop.downloadAction(id, action).then(async ({ ok }) => {
                  if (ok && action === "remove") {
                    dispatch({ type: "downloads/set", list: await desktop.downloadsList() });
                  }
                });
              },
              onClear: () => {
                if (!desktop) return;
                void desktop
                  .downloadsClear()
                  .then((list) => dispatch({ type: "downloads/set", list }));
              },
              onOpenManager: () => {
                closePanel();
                openInternal(DOWNLOADS_URL, "Downloads");
              },
              onClose: closePanel,
            },
          }
        : panel === "menu"
          ? {
              kind: "menu",
              props: {
                desktop: desktop !== null,
                isMac,
                appVersion,
                updateReady: update?.status === "ready" ? update.version : null,
                zoom: state.zoom[activeTab.id] ?? 1,
                canZoom: desktop !== null && current.kind === "page",
                canFind: desktop !== null && current.kind === "page",
                dark: prefs.dark,
                closed: recentlyClosedItems(state.closedTabs),
                historyPeriods,
                sessions: v53.sessionsEnabled,
                focus: v53.focusEnabled,
                ui: {
                  customize: v54.editorEnabled,
                  statusBar: v54.statusBarEnabled,
                  statusBarOn: prefs.statusBar,
                  autoHide: v54.autoHideEnabled,
                  hidden: v54.hidden,
                  autoHideShortcut: prefs.features.shortcuts["ui.autohide"]
                    ? comboLabel(prefs.features.shortcuts["ui.autohide"], isMac)
                    : undefined,
                },
                feeds: v54f.feedsEnabled,
                calendar: v54f.calendarEnabled,
                tabGroups: v55.groupsV2
                  ? {
                      entries: v55.menuEntries,
                      createShortcut: prefs.features.shortcuts["group.create"]
                        ? comboLabel(prefs.features.shortcuts["group.create"], isMac)
                        : undefined,
                      canMove: desktop !== null,
                    }
                  : null,
                onTabGroup: v55.onTabGroup,
                services:
                  services.enabled && services.list?.loggedIn && prefs.agzosServices.showIn.menu
                    ? services.list.items.map((item) => ({
                        slug: item.slug,
                        name: item.name,
                        icon: validServiceIcon(item.icon) ? item.icon : null,
                        locked: item.locked,
                        pinned: pinnedServices.includes(item.slug),
                      }))
                    : null,
                onService: (slug: string, action: "open" | "manage") => {
                  if (action === "manage") openServicesPage();
                  else void openService(slug);
                },
                onAction: runMenuAction,
                onSubmenu: (id) => {
                  if (id === "history") setHistoryWanted(true);
                },
                onReopenClosed: (index) => reopenClosed(ctx, index),
                onOpenUrl: (url) => openUrl(url, true),
                onZoom: (direction) => void desktop?.zoom(activeTab.id, direction),
                onFullscreen: () => void desktop?.toggleFullscreen(),
                onToggleDark: () => toggleDark(),
                onClose: closePanel,
              },
            }
          : panel === "bookmark" && editing && bookmarkNode
            ? {
                kind: "bookmark",
                key: bookmarkNode.id,
                props: {
                  node: bookmarkNode,
                  nodes: state.bookmarks,
                  added: editing.added,
                  onSave: ({ title, url, parentId }) => {
                    dispatch({
                      type: "bookmarks/update",
                      id: bookmarkNode.id,
                      title,
                      ...(url ? { url } : {}),
                    });
                    if (parentId !== bookmarkNode.parentId) {
                      dispatch({ type: "bookmarks/move", id: bookmarkNode.id, parentId });
                    }
                    setPanel(null);
                  },
                  onRemove: () => {
                    dispatch({ type: "bookmarks/remove", id: bookmarkNode.id });
                    setPanel(null);
                  },
                  onClose: closePanel,
                },
              }
            : panel === "site"
              ? {
                  kind: "site",
                  props: {
                    url: current.url,
                    privateTab: Boolean(activeTab.private),
                    permissions: sitePermissions,
                    zoom: state.zoom[activeTab.id] ?? 1,
                    onChange: (type, value) => {
                      const origin = originOf(current.url);
                      if (!desktop || !origin) return;
                      void desktop.permissionsSet(origin, type, value).then(refreshPermissions);
                    },
                    onReset: () => {
                      const origin = originOf(current.url);
                      if (!desktop || !origin) return;
                      void desktop.permissionsReset(origin).then(refreshPermissions);
                    },
                    onResetZoom: () => void desktop?.zoom(activeTab.id, 0),
                    // 5.5: atalho para o editor de cookies do site.
                    ...(cookieEditor.enabled && current.kind === "page"
                      ? { onCookies: () => cookieEditor.toggle() }
                      : {}),
                    // 5.4.0: avisos de cookies por site (flag cookie_notices + opção global).
                    cookieNotices:
                      desktop &&
                      (v48.flags?.cookie_notices ?? true) &&
                      prefs.cookieNotices &&
                      cookieNoticeHostOf(current.url)
                        ? { hidden: cookieNoticesHidden(prefs, current.url) }
                        : null,
                    onCookieNotices: (hide) => {
                      const host = cookieNoticeHostOf(current.url);
                      if (!desktop || !host) return;
                      const cookieNoticeHosts = withCookieNoticeHost(
                        prefs.cookieNoticeHosts,
                        host,
                        hide,
                      );
                      dispatch({ type: "prefs/set", patch: { cookieNoticeHosts } });
                      // Muda antes de recarregar (o prefs/set grava com atraso).
                      const tabId = activeTab.id;
                      void desktop
                        .adblockConfig({
                          shield: prefs.shield,
                          pausedHosts: prefs.pausedHosts,
                          cookieNotices: prefs.cookieNotices,
                          cookieNoticeHosts,
                        })
                        .then(() => reload(tabId));
                    },
                    onClose: closePanel,
                  },
                }
              : panel === "workspaces"
                ? {
                    kind: "workspaces",
                    key: workspaceCreate ? "create" : "list",
                    props: {
                      workspaces: state.workspaces,
                      activeId: state.activeWorkspaceId,
                      counts: Object.fromEntries(
                        state.workspaces.map((item) => [
                          item.id,
                          workspaceTabs(state, item.id).length,
                        ]),
                      ),
                      startCreating: workspaceCreate,
                      onSwitch: (id) => dispatch({ type: "workspace/switch", id }),
                      onCreate: (name, icon) => dispatch({ type: "workspace/create", name, icon }),
                      onUpdate: (id, name, icon) =>
                        dispatch({ type: "workspace/update", id, name, icon }),
                      onRemove: (id) => dispatch({ type: "workspace/remove", id }),
                      onClose: closePanel,
                    },
                  }
                : panel === "group" && groupEdit?.anchor && editedGroup
                  ? {
                      kind: "group",
                      key: String(editedGroup.id),
                      props: {
                        group: editedGroup,
                        anchor: groupEdit.anchor,
                        onRename: (title) =>
                          dispatch({ type: "group/update", groupId: editedGroup.id, title }),
                        onColor: (color) =>
                          dispatch({ type: "group/update", groupId: editedGroup.id, color }),
                        onNewTab: () => {
                          const last = [...state.tabs]
                            .reverse()
                            .find((tab) => tab.groupId === editedGroup.id);
                          if (last) dispatch({ type: "tab/new", rightOf: last.id });
                        },
                        onUngroup: () =>
                          dispatch({ type: "group/ungroup", groupId: editedGroup.id }),
                        onCloseGroup: () =>
                          v55.groupsV2
                            ? v55.closeGroup(editedGroup.id)
                            : dispatch({ type: "group/close", groupId: editedGroup.id }),
                        onClose: closePanel,
                        // 5.5: o menu do chip como no Comet.
                        v2: v55.groupsV2,
                        shortcuts: {
                          newTab: prefs.features.shortcuts["group.new-tab"]
                            ? comboLabel(prefs.features.shortcuts["group.new-tab"], isMac)
                            : undefined,
                          close: prefs.features.shortcuts["group.close"]
                            ? comboLabel(prefs.features.shortcuts["group.close"], isMac)
                            : undefined,
                        },
                        onMoveToWindow: desktop
                          ? () => moveStackToWindow(ctx, editedGroup.id, null)
                          : undefined,
                        onTogglePin: () =>
                          dispatch({
                            type: "group/update",
                            groupId: editedGroup.id,
                            pinned: !editedGroup.pinned,
                          }),
                        onToggleShowName: () =>
                          dispatch({
                            type: "group/update",
                            groupId: editedGroup.id,
                            hideName: !editedGroup.hideName,
                          }),
                        onDelete: () => dispatch({ type: "group/close", groupId: editedGroup.id }),
                      },
                    }
                  : panel === "palette"
                    ? {
                        kind: "palette",
                        props: {
                          items: paletteItems(ctx, {
                            mac: isMac,
                            chains: chains.enabled ? prefs.chains : [],
                            runningChain: chains.running,
                          }),
                          onRun: runPaletteItem,
                          onClose: closePanel,
                        },
                      }
                    : panel === "key"
                      ? {
                          kind: "key",
                          key: `key:${keySection}`,
                          props: {
                            section: keySection,
                            state: vault.state,
                            entries: vault.entries,
                            loading: vault.loading,
                            error: vault.error,
                            copied,
                            onCopy: (id, value) => void copyText(id, value),
                            onPair: (code) => void vault.pair(code),
                            onUnlock: (password) => void vault.unlock(password),
                            bio: vault.bio,
                            onBioUnlock: () => void vault.unlockBio(),
                            onLock: vault.lock,
                            onUnpair: () => void vault.unpair(),
                            onAdd: (entry) => void vault.add(entry),
                            onRemove: (id) => void vault.remove(id),
                            onClose: closePanel,
                            onClearError: vault.clearError,
                          },
                        }
                      : panel === "folder" && folderOpen
                        ? {
                            kind: "folder",
                            key: folderOpen.folderId,
                            props: {
                              folderId: folderOpen.folderId,
                              nodes: state.bookmarks,
                              anchor: folderOpen.anchor,
                              siblings: folderOpen.siblings,
                              enterFrom: folderOpen.enterFrom,
                              onOpen: (node) => node.url && openUrl(node.url, true),
                              onSwitch: (folderId, anchor) =>
                                setFolderOpen((open) =>
                                  open && open.folderId !== folderId
                                    ? {
                                        ...open,
                                        folderId,
                                        anchor,
                                        enterFrom: anchor.x < open.anchor.x ? "left" : "right",
                                      }
                                    : open,
                                ),
                              onClose: closePanel,
                            },
                          }
                        : panel === "sideapps" && sideMore
                          ? {
                              kind: "sideapps",
                              props: {
                                apps: sideMore.ids.flatMap(
                                  (id) => sideApps.find((app) => app.id === id) ?? [],
                                ),
                                open: sidePanel,
                                anchor: sideMore.anchor,
                                onPick: (id) => selectSidePanel(id, false),
                                onClose: closePanel,
                              },
                            }
                          : // Popup de autofill: no app vai para a camada (a página nativa
                            // cobriria um popup desenhado na casca); na web fica na casca.
                            desktop && panel === null && canAutofill
                            ? { kind: "autofill", key: currentHostKey, props: autofillProps }
                            : formFillSpec
                              ? formFillSpec
                              : panel === "login"
                                ? {
                                    kind: "login",
                                    key: currentHostKey,
                                    props: {
                                      ...autofillProps,
                                      mode: "site",
                                      capture: loginCapture,
                                    },
                                  }
                                : null;
  // 4.6: Ferramentas, extensões e o menu de cada extensão (camada acima da página).
  const extMenuInfo = extMenu ? extensionList.find((item) => item.dir === extMenu.dir) : null;
  const activeHost = current.kind === "page" ? hostOf(current.url) : null;
  // Tradução e yt-dlp (um por vez) ficam na frente dos painéis da casca.
  const shellSpec =
    translate.spec ?? ytdlp.spec ?? castShell.spec ?? cookieEditor.spec ?? volume.spec;
  const panelSpec: PanelSpec | null = shellSpec
    ? shellSpec
    : panel === "colors" && v47.colorsSpec
      ? v47.colorsSpec
      : panel === "tools" && desktop
        ? {
            kind: "tools",
            props: {
              left: toolsAnchor.left,
              top: toolsAnchor.top,
              mac: isMac,
              hidden: cookieEditor.enabled ? [] : ["cookies.editor"],
              onRun: (id) => runTool(id),
              onClose: closePanel,
            },
          }
        : panel === "extensions" && desktop
          ? {
              kind: "extensions",
              props: {
                extensions: extensionList.map((item) => ({
                  dir: item.dir,
                  name: item.name,
                  icon: item.icon,
                  summary: item.access.summary,
                  pinned: item.pinned,
                  enabled: item.enabled && item.loaded,
                  kind: item.kind,
                  update: item.update,
                })),
                right: extAnchor
                  ? Math.max(8, Math.round(window.innerWidth - extAnchor.x - extAnchor.width))
                  : 12,
                onOpen: (dir, anchor) => openExtensionPopup(dir, extAnchor, anchor),
                onPin: (dir, pinned) => void desktop.extensionsPin(dir, pinned),
                onMore: (dir, anchor) => openExtensionMenu(dir, anchor),
                onManage: () => {
                  closePanel();
                  openSettingsAt("extensoes");
                },
                onGetMore: () => {
                  closePanel();
                  openUrl("https://chromewebstore.google.com/category/extensions", true);
                },
                onAdd: () => {
                  closePanel();
                  void desktop.extensionsAddUnpacked().then((result) => {
                    if (result.ok) setNotice("Extensão carregada.");
                  });
                },
                onClose: closePanel,
              },
            }
          : panel === "extmenu" && desktop && extMenu && extMenuInfo
            ? {
                kind: "extmenu",
                key: extMenu.dir,
                props: {
                  data: {
                    dir: extMenuInfo.dir,
                    name: extMenuInfo.name,
                    icon: extMenuInfo.icon,
                    summary: extMenuInfo.access.summary,
                    hosts: extMenuInfo.access.hosts,
                    permissions: extMenuInfo.access.permissions,
                    pinned: extMenuInfo.pinned,
                    hasPopup: Boolean(extMenuInfo.popup),
                    hasOptions: Boolean(extMenuInfo.options),
                    hasSidePanel: Boolean(extMenuInfo.sidePanel),
                    update: extMenuInfo.update,
                    activeOnly: extMenu.activeOnly === true,
                    host: activeHost,
                    blockedHere: activeHost !== null && extMenuInfo.blocked.includes(activeHost),
                    blocked: extMenuInfo.blocked,
                  },
                  left: Math.max(
                    8,
                    Math.round(Math.min(extMenu.anchor.x, window.innerWidth - 312)),
                  ),
                  top: Math.round(extMenu.anchor.y + extMenu.anchor.height + 4),
                  onAction: (action) => runExtensionAction(extMenu.dir, action),
                  onClose: closePanel,
                },
              }
            : panel === "reload" && desktop
              ? {
                  kind: "reload",
                  props: {
                    left: reloadAnchor.left,
                    top: reloadAnchor.top,
                    onRun: (mode: ReloadMode) => {
                      const options = reloadOptionsOf(mode);
                      flash();
                      void desktop.reload(activeTab.id, options.ignoreCache, options.emptyCache);
                    },
                    onClose: closePanel,
                  },
                }
              : basePanelSpec;

  const overlayStatus = useLiveOverlay(
    desktop,
    panelSpec,
    stageClasses,
    onOverlayDismissed,
    themeShell.vars,
  );
  const panelInline = panelSpec !== null && overlayStatus === "inline";

  // O WebContentsView fica por cima da casca: com seletor, omnibox ou aviso aberto (ou um
  // painel no plano B) ele sai da frente e uma foto da página entra no lugar (senão a área
  // fica preta). Painéis no app vão para a camada acima da página: nada de foto.
  const overlay =
    panelInline ||
    (switcherVisible && !switcherLayer) ||
    omniboxOpen ||
    whatsNew !== null ||
    account.picker !== null ||
    linkDialog !== null ||
    capture !== null ||
    // 5.3: modo pausa (a tela de pausa cobre a janela; as guias saem de cena, vivas).
    v53.pauseSince !== null;

  const [viewHidden, setViewHidden] = useState(false);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const activeIdRef = useRef(state.activeId);
  activeIdRef.current = state.activeId;
  useEffect(() => {
    if (!overlay) {
      setViewHidden(false);
      // A página nativa volta por cima; a foto sai logo depois, sem piscar.
      const timer = window.setTimeout(() => setSnapshot(null), 150);
      return () => window.clearTimeout(timer);
    }
    if (!desktop) {
      setViewHidden(true);
      return;
    }
    let cancelled = false;
    void desktop
      .snapshotTab(activeIdRef.current)
      .catch(() => null)
      .then((image) => {
        if (cancelled) return;
        setSnapshot(image);
        setViewHidden(true);
      });
    return () => {
      cancelled = true;
    };
  }, [overlay, desktop]);

  useDesktopSync({
    desktop,
    state,
    dispatch,
    panelOpen: viewHidden,
    runCommandRef,
    runHotkeyRef,
    onPermission: setPermission,
    onLoginDetected,
    onLoginForm,
  });

  return (
    <main
      className={cn("browser-stage", ...stageClasses)}
      style={
        {
          ...(prefs.accentColor !== defaultPrefs.accentColor
            ? { "--primary": prefs.accentColor }
            : {}),
          ...themeShell.vars,
        } as React.CSSProperties
      }
      data-ready={state.hydrated ? "true" : undefined}
    >
      <section className="browser-window" aria-label="Agzos Browser">
        {/* Guias verticais: sem a faixa de cima (o "⋯" vai para a toolbar), mais página. */}
        {prefs.orientation === "horizontal" && (
          <header className="titlebar">
            <TabStrip {...listProps} />
            {settingsButton}
          </header>
        )}
        {stackBar}

        <Toolbar
          ref={omniboxRef}
          address={state.address}
          privateTab={Boolean(activeTab.private)}
          canBack={nav.canBack}
          canForward={nav.canForward}
          loading={loading}
          favorite={currentBookmark(state) !== undefined}
          blockedCount={blockedCount}
          zoom={state.zoom[activeTab.id] ?? 1}
          pip={
            desktop &&
            current.kind === "page" &&
            (state.audioPlaying.includes(activeTab.id) || state.pip.includes(activeTab.id))
              ? {
                  active: state.pip.includes(activeTab.id),
                  onToggle: () => pictureInPicture(activeTab.id),
                }
              : null
          }
          downloads={{
            visible: desktop !== null && state.downloads.length > 0,
            open: panel === "downloads",
            active: downloadBatch.active,
            fraction: downloadBatch.fraction,
          }}
          keyOpen={panel === "key"}
          siteKey={
            siteKeyVisible
              ? { saved: vaultMatches.length > 0, open: panel === "login", onToggle: toggleSiteKey }
              : null
          }
          feed={v54f.feedButton}
          pwa={
            activePwa && desktop
              ? {
                  name: activePwa.name,
                  installed: activePwa.installed,
                  onClick: () =>
                    void (activePwa.installed
                      ? desktop.pwaOpen(activePwa.id)
                      : desktop.pwaInstall(activeTab.id).then((result) => {
                          if (result.unsigned) setNotice(PWA_UNSIGNED_NOTICE);
                        })),
                }
              : null
          }
          dark={prefs.dark}
          aiOpen={prefs.aiOpen}
          isMac={isMac}
          onBack={() => step(-1)}
          onForward={() => step(1)}
          onReload={(hard) => reload(activeTab.id, hard)}
          onReloadMenu={desktop && v48.isDevtoolsOpen(activeTab.id) ? openReloadMenu : undefined}
          onAddressChange={(value) => dispatch({ type: "address/set", value })}
          onSubmit={openAddress}
          onToggleFavorite={bookmarkPage}
          onTogglePrivacy={() => togglePanel("privacy")}
          onResetZoom={() => void desktop?.zoom(activeTab.id, 0)}
          onToggleDownloads={() => togglePanel("downloads")}
          onToggleKey={() => {
            setKeySection("logins");
            togglePanel("key");
          }}
          onToggleDark={() => toggleDark()}
          onToggleAi={() => setPrefs({ aiOpen: !prefs.aiOpen })}
          onExtensionsMenu={desktop ? (anchor) => void openExtensionsMenu(anchor) : undefined}
          reader={readerButton}
          cleanPage={cleanPageButton}
          pageTheme={v47.pageThemeButton}
          chains={chains.toolbar.map((chain) => ({
            id: chain.id,
            name: chain.name,
            icon: chain.icon,
            running: chains.running === chain.id,
          }))}
          onChainClick={(id) => void chains.run(id)}
          pdf={v47.pdfButton}
          translate={
            translate.urlButton
              ? {
                  ...translate.urlButton,
                  onToggle: (anchor) => {
                    if (justDismissed("translate")) return;
                    translate.urlButton?.onToggle(rectOfDom(anchor));
                  },
                }
              : null
          }
          volume={
            volume.urlButton
              ? {
                  ...volume.urlButton,
                  onToggle: (anchor) => {
                    if (justDismissed("volume")) return;
                    volume.urlButton?.onToggle(rectOfDom(anchor));
                  },
                }
              : null
          }
          cast={
            castShell.urlButton
              ? {
                  ...castShell.urlButton,
                  onToggle: (anchor) => {
                    if (justDismissed("cast")) return;
                    castShell.urlButton?.onToggle(rectOfDom(anchor));
                  },
                }
              : null
          }
          ytdlp={
            ytdlp.urlButton
              ? {
                  ...ytdlp.urlButton,
                  onToggle: (anchor) => {
                    if (justDismissed("ytdlp")) return;
                    ytdlp.urlButton?.onToggle(rectOfDom(anchor));
                  },
                }
              : null
          }
          colors={
            desktop
              ? {
                  open: panel === "colors",
                  onToggle: (anchor) => {
                    if (justDismissed("colors")) return;
                    v47.toggleColors(rectOfDom(anchor));
                  },
                }
              : null
          }
          extensionsOpen={panel === "extensions" || panel === "extmenu"}
          pinnedExtensions={extensionList
            .filter((item) => item.pinned && item.enabled && item.loaded)
            .map((item) => ({ dir: item.dir, name: item.name, icon: item.icon }))}
          onExtensionClick={(dir, anchor) => openExtensionPopup(dir, rectOfDom(anchor))}
          extensionUpdates={extensionList.filter((item) => item.update).length}
          tooltips={barTooltips}
          mac={isMac}
          onExtensionContextMenu={(dir, anchor) => openExtensionMenu(dir, rectOfDom(anchor))}
          trailing={prefs.orientation === "vertical" ? settingsButton : null}
          omnibox={{
            currentUrl: current.url,
            engine: prefs.engine,
            remoteSuggestions: prefs.searchSuggestions,
            bookmarks: state.bookmarks,
            tabs: switchableTabs,
            history: historyStore,
            suggest: desktop ? (text) => desktop.suggest(prefs.engine, text) : null,
            onSwitchTab: (id) => dispatch({ type: "tab/activate", id }),
            onOpenChange: setOmniboxOpen,
            services: services.enabled && services.list?.loggedIn ? services.list.items : undefined,
            serviceShowIn: prefs.agzosServices.showIn,
            onOpenService: (slug) => void openService(slug),
          }}
          siteInfo={{
            available: desktop !== null && originOf(current.url) !== null,
            open: panel === "site",
            onToggle: () => togglePanel("site"),
          }}
          shareUrl={current.kind === "page" ? current.url : null}
          onBarMenu={openStripMenu}
          onCopyLink={(url) => writeClipboard(url)}
          updateReady={update?.status === "ready" ? update.version : null}
          onInstallUpdate={() => void desktop?.updateInstall()}
          layout={v54.editorEnabled ? prefs.toolbarLayout : undefined}
          editing={v54.editing}
          onHome={() => dispatch({ type: "nav/home" })}
        />
        {v54.editing && (
          <ToolbarEditorBar
            editing={v54.editing}
            sideBar={prefs.sidebar && !state.fullscreen}
            onDone={v54.endCustomize}
          />
        )}

        {prefs.bookmarksBar && (
          <BookmarksBar
            nodes={state.bookmarks}
            onOpen={(node) => node.url && openUrl(node.url, true)}
            onFolder={openFolderMenu}
            openFolderId={panel === "folder" ? (folderOpen?.folderId ?? null) : null}
            onContextMenu={openBookmarkMenu}
            onMove={bookmarkActions.move}
            folderPanel={desktop !== null}
          />
        )}

        {/* Faixa abaixo da barra de endereço (a página nativa cobriria algo flutuando). */}
        {saveCandidate && (
          <SavePrompt
            candidate={saveCandidate}
            onSave={saveDetectedCredential}
            onDismiss={() => setSaveCandidate(null)}
          />
        )}
        {formFill.learn && (
          <LearnPrompt
            learn={formFill.learn}
            onRemember={formFill.remember}
            onDismiss={formFill.dismissLearn}
          />
        )}
        {keyBar && (prefs.keyBarPinned || keyBar.tabId === activeTab.id) && (
          <KeyBar
            key={keyBar.secret}
            title={keyBar.title}
            secret={keyBar.secret}
            pinned={prefs.keyBarPinned}
            canFill={desktop !== null}
            onCopied={(code) => {
              void writeClipboard(code);
              setKeyBar((bar) => (bar ? { ...bar, copiedAt: Date.now() } : bar));
            }}
            onFill={(code) => void desktop?.autofillOtp(activeTab.id, code)}
            onPin={() => setPrefs({ keyBarPinned: !prefs.keyBarPinned })}
            onClose={() => setKeyBar(null)}
          />
        )}
        {!desktop && canAutofill && <AutofillPopup {...autofillProps} />}

        {permission && (
          <PermissionBar
            key={permission.id}
            request={permission}
            onAnswer={(allow, remember) => {
              void desktop?.respondPermission(permission.id, allow, remember);
              setPermission(null);
            }}
          />
        )}

        {state.unresponsive.includes(activeTab.id) &&
          !state.crashed.includes(activeTab.id) &&
          waitingId !== activeTab.id && (
            <UnresponsiveBar
              onWait={() => setWaitingId(activeTab.id)}
              onKill={() => {
                setWaitingId(null);
                void desktop?.killTab(activeTab.id);
              }}
            />
          )}

        {startupInfo && <StartupNotice info={startupInfo} onClose={() => setStartupInfo(null)} />}

        {state.find && state.find.id === activeTab.id && (
          <FindBar
            result={state.find}
            focusSignal={findFocus}
            onSearch={(text, options) => {
              if (!desktop) return;
              if (text) void desktop.findStart(activeTab.id, text, options);
              else {
                void desktop.findStop(activeTab.id);
                dispatch({ type: "view/find", id: activeTab.id, active: 0, total: 0 });
              }
            }}
            onClose={() => dispatch({ type: "find/clear" })}
          />
        )}

        <div className="browser-body">
          {prefs.sidebar && !state.fullscreen && (
            <SideBar
              apps={sideApps}
              open={sidePanel}
              moreOpen={panel === "sideapps"}
              onToggle={(id) => selectSidePanel(id, true)}
              onManage={manageSidePanels}
              onTools={desktop ? (anchor) => openToolsMenu(anchor) : undefined}
              onMore={(anchor, hidden) => {
                setSideMore({ anchor, ids: hidden.map((app) => app.id) });
                togglePanel("sideapps");
              }}
              width={prefs.sideBarWidth}
              layout={v54.editorEnabled ? prefs.toolbarLayout : undefined}
              editing={v54.editing}
            />
          )}
          {prefs.sidebar && !state.fullscreen && (
            <SideBarResize
              width={prefs.sideBarWidth}
              desktop={desktop}
              onResize={(sideBarWidth) => setPrefs({ sideBarWidth })}
            />
          )}
          {openSideApp && prefs.sidebar && !state.fullscreen && (
            <SidePanel
              key={openSideApp.id}
              app={openSideApp}
              width={panelWidthOf(prefs, openSideApp.id)}
              desktop={desktop}
              expanded={sideExpanded && !state.fullscreen}
              onClose={() => setSidePanel(null)}
              onOpenInTab={(url) => {
                setSidePanel(null);
                openUrl(url, true);
              }}
              onExpand={(expanded) => setExpandedPanel(expanded ? openSideApp.id : null)}
              onResize={(width) =>
                setPrefs({
                  sidePanelWidths: { ...prefs.sidePanelWidths, [openSideApp.id]: width },
                })
              }
            />
          )}
          {sidePanel === CONTROL_PANEL && prefs.sidebar && !state.fullscreen && (
            <Suspense fallback={null}>
              <ControlPanel
                desktop={desktop}
                tabs={state.tabs.map((tab) => {
                  const entry = entryOf(tab);
                  return {
                    id: tab.id,
                    title: entry.kind === "home" ? "Nova aba" : entry.title,
                    url: entry.url,
                    favicon: tab.favicon,
                    active: tab.id === state.activeId,
                    hibernated: state.hibernated.includes(tab.id),
                  };
                })}
                limits={prefs}
                onLimits={setPrefs}
                onCloseTab={(id) => dispatch({ type: "tab/close", id })}
                onActivateTab={(id) => dispatch({ type: "tab/activate", id })}
                onClose={() => setSidePanel(null)}
              />
            </Suspense>
          )}
          {sidePanel === PORTS_PANEL && prefs.sidebar && !state.fullscreen && (
            <PortsPanel
              desktop={desktop}
              onClose={() => setSidePanel(null)}
              onOpenUrl={(url) => openUrl(url, true)}
            />
          )}
          {prefs.orientation === "vertical" && (
            <TabRail
              {...listProps}
              collapsed={prefs.railCollapsed}
              onToggleCollapsed={() => setPrefs({ railCollapsed: !prefs.railCollapsed })}
            />
          )}
          <div className={cn("workspace", sideExpanded && "behind-panel")}>
            <div className="workspace-main">
              <div className="viewport-stack">
                <Viewport
                  state={state}
                  tab={activeTab}
                  loading={loading}
                  blockedToday={blockedToday}
                  snapshot={viewHidden ? snapshot : null}
                  desktop={desktop}
                  layoutSignature={frameLayout}
                  onOpen={openAddress}
                  onRequestAddLink={() => setLinkDialog("home")}
                  onRemoveLink={(url) => dispatch({ type: "links/remove", url })}
                  onOpenDial={() => openInternal(DIAL_URL, "Discador")}
                  servicesStrip={
                    servicesUi && prefs.agzosServices.showIn.newtab ? (
                      <ServicesStrip ui={servicesUi} />
                    ) : undefined
                  }
                  homeDashboard={
                    dashboardOn ? (
                      <DashboardContext.Provider
                        value={{
                          notes: state.notes,
                          dial: state.dial,
                          openUrl: openAddress,
                          openNote: (note) => {
                            openAddress(note.url);
                            setPrefs({ notesOpen: true });
                          },
                          focusEnabled: focusOn,
                        }}
                      >
                        <DashboardView
                          layout={prefs.dashboard}
                          onChange={(dashboard) => setPrefs({ dashboard })}
                        />
                      </DashboardContext.Provider>
                    ) : undefined
                  }
                  onHomeMode={(homeMode) => setPrefs({ homeMode })}

                  internal={(pageUrl) =>
                    pageUrl === HISTORY_URL ? (
                      <HistoryPage
                        store={historyStore}
                        onOpen={openUrl}
                        stats={!desktop || (v48.flags?.history_stats ?? true)}
                      />
                    ) : pageUrl === BOOKMARKS_URL ? (
                      <BookmarksManager
                        nodes={state.bookmarks}
                        actions={bookmarkActions}
                        onOpen={openUrl}
                      />
                    ) : pageUrl === DIAL_URL ? (
                      <DialPage
                        links={state.dial}
                        engineName={engineOf(prefs.engine).name}
                        onOpen={openAddress}
                        onSearchWeb={(text) => openUrl(engineOf(prefs.engine).search(text), false)}
                        onRequestAdd={() => setLinkDialog("dial")}
                        onRemove={(url) => dispatch({ type: "dial/remove", url })}
                        onMove={(url, index) => dispatch({ type: "dial/move", url, index })}
                        onHome={() => dispatch({ type: "nav/home" })}
                      />
                    ) : pageUrl === SETTINGS_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo…</p>}>
                        <SettingsPage
                          prefs={prefs}
                          setPrefs={setPrefs}
                          onUnpauseHost={(host) =>
                            dispatch({ type: "prefs/pause-host", host, pause: false })
                          }
                          desktop={desktop !== null}
                          isMac={isMac}
                          permissions={desktop ? sitePermissions : null}
                          onPermissionChange={(origin, type, value) => {
                            if (!desktop) return;
                            void desktop
                              .permissionsSet(origin, type, value)
                              .then(refreshPermissions);
                          }}
                          update={update}
                          onCheckUpdate={() => void desktop?.updateCheck()}
                          onInstallUpdate={() => void desktop?.updateInstall()}
                          appVersion={appVersion}
                          onShowWhatsNew={
                            appVersion
                              ? () => setWhatsNew({ from: null, to: appVersion, celebrate: false })
                              : null
                          }
                          downloadsDir={downloadsDir}
                          onOpenDownloadsDir={
                            desktop ? () => void desktop.openDownloadsDir() : null
                          }
                          onOpenHistory={() => openInternal(HISTORY_URL, "Histórico")}
                          onOpenBookmarks={() => openInternal(BOOKMARKS_URL, "Favoritos")}
                          onReset={() => dispatch({ type: "tabs/reset" })}
                          siteTabs={siteTabs}
                          onOpenUrl={(url) => openUrl(url, true)}
                          requestedSection={settingsRequest}
                          servicesAdmin={{
                            onManage: openServicesPage,
                            pinned:
                              servicesUi?.list?.items.filter((item) =>
                                pinnedServices.includes(item.slug),
                              ) ?? [],
                            onUnpin: (slug) =>
                              setPrefs({
                                agzosServices: togglePinned(prefs.agzosServices, slug),
                              }),
                          }}
                          onNotice={setNotice}
                          chains={
                            chains.enabled
                              ? {
                                  running: chains.running,
                                  onTest: (chain) => void chains.run(chain),
                                  onCancel: chains.cancel,
                                }
                              : null
                          }
                        />
                      </Suspense>
                    ) : pageUrl === ACCOUNT_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo…</p>}>
                        <AccountPage
                          bridge={account.bridge}
                          state={account.state}
                          desktop={desktop}
                          services={servicesUi}
                          onNotice={setNotice}
                        />
                      </Suspense>
                    ) : pageUrl === SAVED_SESSIONS_URL ? (
                      <SavedSessionsPage
                        desktop={desktop}
                        current={state}
                        onOpen={v53.openSession}
                        onNotice={setNotice}
                      />
                    ) : pageUrl === FEEDS_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo os feeds…</p>}>
                        <FeedsPage
                          desktop={desktop}
                          onOpenUrl={(url) => openUrl(url, true)}
                          watchEnabled={Boolean(desktop) && (v48.flags?.page_watch ?? true)}
                          onOpenForTeach={(url) => {
                            // O id da guia nova é o próximo do reducer (a ação é síncrona).
                            const id = stateRef.current.nextId;
                            openUrl(url, true);
                            return id;
                          }}
                          onNotice={setNotice}
                        />
                      </Suspense>
                    ) : pageUrl === CALENDAR_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo a Agenda…</p>}>
                        <CalendarPage desktop={desktop} onNotice={setNotice} />
                      </Suspense>
                    ) : pageUrl === DOWNLOADS_URL ? (
                      <DownloadsManager
                        downloads={state.downloads}
                        desktop={desktop}
                        browserDark={prefs.dark}
                        theme={prefs.features.downloadsTheme}
                        onTheme={(downloadsTheme) => setFeatures({ downloadsTheme })}
                        onOpenPdf={(record) => openPdfTools({ path: record.path })}
                        onOpenSettings={() => openSettingsAt("recursos")}
                        onNotice={setNotice}
                      />
                    ) : isEditorUrl(pageUrl) ? (
                      <Suspense fallback={<p className="library-empty">Abrindo o editor…</p>}>
                        {/* key pela URL: cada arquivo (sessão) tem a sua instância do editor. */}
                        <EditorPage
                          key={pageUrl}
                          desktop={desktop}
                          url={pageUrl}
                          dark={prefs.dark}
                          onNotice={setNotice}
                        />
                      </Suspense>
                    ) : pageUrl.startsWith(IMAGEM_URL) ? (
                      <Suspense fallback={<p className="library-empty">Abrindo o Agzos Imagem…</p>}>
                        <ImageStudioPage
                          desktop={desktop}
                          dark={prefs.dark}
                          grant={imageGrantOf(pageUrl)}
                        />
                      </Suspense>
                    ) : pageUrl === PDF_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo o PDF Tools…</p>}>
                        <PdfToolsPage
                          desktop={desktop}
                          prefs={prefs.features.pdf}
                          dark={prefs.dark}
                          request={pdfRequest}
                          onOpenHelp={() => openInternal(PDF_HELP_URL, "Ajuda do PDF Tools")}
                          onOpenSettings={() => openSettingsAt("recursos")}
                          onOpenAiSettings={() => openSettingsAt("ia")}
                          onNotice={setNotice}
                        />
                      </Suspense>
                    ) : pageUrl === PDF_HELP_URL ? (
                      <PdfHelpPage onOpenUrl={(url) => openUrl(url, true)} version={appVersion} />
                    ) : pageUrl === SCRATCHPAD_URL ? (
                      <Suspense fallback={<p className="library-empty">Abrindo…</p>}>
                        <ScratchpadPage
                          desktop={desktop}
                          tabs={state.tabs
                            .filter((tab) => entryOf(tab).kind === "page")
                            .map((tab) => ({
                              id: tab.id,
                              title: entryOf(tab).title,
                              url: entryOf(tab).url,
                            }))}
                          target={scratchTarget}
                        />
                      </Suspense>
                    ) : isVideosUrl(pageUrl) ? (
                      <Suspense fallback={<p className="library-empty">Abrindo Vídeos…</p>}>
                        <VideosPage url={pageUrl} />
                      </Suspense>
                    ) : isMusicUrl(pageUrl) ? (
                      <Suspense fallback={<p className="library-empty">Abrindo Músicas…</p>}>
                        <MusicPage
                          url={pageUrl}
                          tabId={activeTab.id}
                          onNotice={setNotice}
                          crossfade={prefs.features.music.crossfade}
                          onCrossfade={(seconds) => setFeatures({ music: { crossfade: seconds } })}
                        />
                      </Suspense>
                    ) : null
                  }
                  errors={errorActions}
                  onTileResize={(path, index, position) =>
                    dispatch({ type: "tile/resize", path, index, position })
                  }
                  onActivatePane={(id) => dispatch({ type: "tab/activate", id })}
                  onClosePane={(id) => dispatch({ type: "tile/remove", id })}
                  onCloseSplit={() => dispatch({ type: "split/close" })}
                  tileDrop={tileDrop}
                  onRecover={(id) => {
                    dispatch({ type: "view/recovered", id });
                    void desktop?.reload(id);
                    void desktop?.activateTab(id);
                    flash();
                  }}
                />
                {state.videoWindow.includes(activeTab.id) && (
                  <div className="video-window-placeholder" role="status">
                    <strong>Vídeo na janela flutuante</strong>
                    <span>Os controles ficam na própria janela de vídeo.</span>
                    <Button size="sm" onClick={() => pictureInPicture(activeTab.id)}>
                      Trazer de volta
                    </Button>
                  </div>
                )}
                {activeReader && (
                  <div className="reader-layer">
                    <ReaderView
                      article={activeReader.article}
                      fontSize={prefs.readerFontSize}
                      onFontSize={(readerFontSize) => setPrefs({ readerFontSize })}
                      onExit={() => void toggleReader(activeTab.id)}
                      onOpenUrl={(url) => openUrl(url, true)}
                      autoReader={
                        readerCleanOn && activeClean.domain
                          ? {
                              on: activeClean.reader,
                              domain: activeClean.domain,
                              onToggle: () => void readerClean.toggleAuto(activeTab.id),
                            }
                          : null
                      }
                    />
                  </div>
                )}
              </div>
              {devtoolsSide === "bottom" && devtoolsDock}
              {terminalBottom && terminalDock}
            </div>
            {devtoolsSide === "right" && devtoolsDock}
            {!terminalBottom && terminalDock}
            {v53.focusOpen && !state.fullscreen && (
              <FocusPanel
                page={
                  current.kind === "page" && !activeTab.private
                    ? { url: current.url, title: current.title }
                    : null
                }
                onPauseMode={v53.togglePauseMode}
                onOpenUrl={(url) => openUrl(url, true)}
                onClose={() => v53.setFocusOpen(false)}
              />
            )}
            {v54f.feedsPanelOpen && !state.fullscreen && (
              <FeedsPanel
                desktop={desktop}
                onOpenUrl={(url) => openUrl(url, true)}
                onOpenPage={v54f.openFeeds}
                onClose={v54f.closeDock}
              />
            )}
            {v54f.agendaPanelOpen && !state.fullscreen && (
              <AgendaPanel onOpenPage={v54f.openAgenda} onClose={v54f.closeDock} />
            )}
            {prefs.notesOpen && !state.fullscreen && (
              <NotesPanel
                pageKey={activeTab.private ? null : noteKey}
                pageTitle={current.title}
                pageUrl={current.url}
                notes={state.notes}
                onChange={({ key, url, title, text }) =>
                  dispatch({ type: "notes/set", key, url, title, text, now: Date.now() })
                }
                onDelete={(key) => dispatch({ type: "notes/delete", key })}
                onOpen={(url) => openUrl(url, true)}
                onClose={() => setPrefs({ notesOpen: false })}
              />
            )}
            {prefs.aiOpen && !state.fullscreen && (
              <Suspense fallback={null}>
                <AiPanel
                  desktop={desktop}
                  tab={{
                    id: activeTab.id,
                    url: current.url,
                    title: current.title,
                    private: Boolean(activeTab.private),
                    page: current.kind === "page",
                  }}
                  model={prefs.aiModel}
                  onModel={(aiModel) => setPrefs({ aiModel })}
                  sidebar={prefs.aiSidebar}
                  onSidebar={(aiSidebar) => setPrefs({ aiSidebar })}
                  chatWidth={prefs.aiChatWidth}
                  onChatWidth={(aiChatWidth) => setPrefs({ aiChatWidth })}
                  onClose={() => setPrefs({ aiOpen: false })}
                  onOpenUrl={(url) => openUrl(url, true)}
                />
              </Suspense>
            )}
          </div>
        </div>

        {v54.statusBarShown && (
          <StatusBar
            loading={v54.statusLoading || loading}
            link={v54.statusLink}
            tabCount={workspaceTabs(state).length}
            zoom={state.zoom[activeTab.id] ?? 1}
            zoomEnabled={desktop !== null && current.kind === "page"}
            onZoom={(factor) => v54.zoomTo(activeTab.id, factor)}
            tooltips={barTooltips}
          />
        )}

        {panelInline && panelSpec && <PanelView spec={panelSpec} />}
      </section>
      {state.switcher && switcherVisible && !switcherLayer && (
        <TabSwitcher
          tabs={state.switcher.ids.flatMap((id) => state.tabs.filter((tab) => tab.id === id))}
          index={state.switcher.index}
          thumbnails={state.thumbnails}
          onSelect={(index) => dispatch({ type: "switcher/select", index })}
          onCommit={(index) => dispatch({ type: "switcher/commit", index })}
          onCancel={() => dispatch({ type: "switcher/cancel" })}
        />
      )}
      {linkDialog && (
        <LinkDialog
          title={linkDialog === "home" ? "Novo atalho na página inicial" : "Novo site no Discador"}
          existing={(linkDialog === "home" ? state.links : state.dial).map((link) => link.url)}
          categories={categoriesOf([...state.dial, ...state.links])}
          onCancel={() => setLinkDialog(null)}
          onSave={(link) => {
            dispatch({ type: linkDialog === "home" ? "links/add" : "dial/add", link });
            setLinkDialog(null);
          }}
        />
      )}
      {capture && (
        <CaptureDialog
          desktop={desktop}
          sources={capture}
          onEdit={(png) => void editCapture(png)}
          onFullPage={() => void captureFullPage()}
          onClose={() => setCapture(null)}
        />
      )}
      {notice && (
        <div className="agzos-notice" role="status">
          {notice}
        </div>
      )}
      {whatsNew && (
        <WhatsNew
          from={whatsNew.from}
          to={whatsNew.to}
          celebrate={whatsNew.celebrate}
          onClose={closeWhatsNew}
        />
      )}
      {v53.pauseSince !== null && <PauseScreen since={v53.pauseSince} onResume={v53.endPause} />}
      {account.bridge && <ConnectNotice bridge={account.bridge} />}
      {account.picker && account.bridge && !whatsNew && (
        <ProfilePicker
          bridge={account.bridge}
          profiles={account.picker}
          onClose={account.closePicker}
        />
      )}
      {preview.webCard && <TabPreviewCard {...preview.webCard} />}
      {tabMenu.menu && (
        <ContextMenu
          x={tabMenu.menu.x}
          y={tabMenu.menu.y}
          groups={tabMenu.menu.groups}
          onClose={tabMenu.close}
        />
      )}
    </main>
  );
}
