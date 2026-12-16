import { DEFAULT_AGZOS_SERVICES, type AgzosServicesPrefs } from "@/features/account/services-model";
import type {
  AdblockStats,
  BlockedTracker,
  CrashReason,
  DownloadRecord,
  LoadFailure,
} from "../desktop";
import type {
  BookmarkNode,
  ClosedTab,
  EngineId,
  Entry,
  QuickLink,
  SplitView,
  Tab,
  TabGroup,
  TabOrientation,
  PageNote,
  Workspace,
} from "../types";

import { DEFAULT_LIMITS } from "../control/limits";
import { DEFAULT_SIDE_PANELS, SIDE_BAR_WIDTH, SIDE_PANEL_WIDTH } from "../side-panels";
import { DEFAULT_SOUND_TICK, type SoundTick } from "@/features/sounds/sounds";
import { DEFAULT_GESTURES, type GesturePrefs } from "@/features/gestures/gestures";
import type { CommandChain } from "@/features/chains/model";
import { TERMINAL_HEIGHT } from "@/features/terminal/model";
import { DEFAULT_TERMINAL, type TerminalSettings } from "@/features/terminal/config";
import { defaultFeaturePrefs, type FeaturePrefs } from "../feature-prefs";
import { emptyColorLibrary, type ColorLibrary } from "@/features/colors/color";
import { defaultToolbarLayout, type ToolbarLayout } from "../toolbar-layout";
import {
  DEFAULT_DASHBOARD,
  type DashboardLayout,
  type HomeMode,
} from "@/features/dashboard/layout";

export const HOME_URL = "agzos://inicio";
export const HISTORY_URL = "agzos://historico";
export const BOOKMARKS_URL = "agzos://favoritos";
export const SETTINGS_URL = "agzos://configuracoes";
/** Discador (3.0): grade de sites ao lado da página inicial. */
export const DIAL_URL = "agzos://discador";
/** API Scratchpad (4.5): reenviar requisições capturadas da guia. */
export const SCRATCHPAD_URL = "agzos://scratchpad";
/** 4.7: gerenciador de downloads (Ctrl+J), PDF Tools e a ajuda dele. */
export const DOWNLOADS_URL = "agzos://downloads";
export const PDF_URL = "agzos://pdf";
export const PDF_HELP_URL = "agzos://ajuda/pdf-tools";
/** 5.0.3: Agzos Imagem; com grant (?grant=…) abre a imagem que a casca pediu. */
export const IMAGEM_URL = "agzos://imagem";
export const homeEntry: Entry = { title: "Nova aba", url: HOME_URL, kind: "home" };
export const CLOSED_TABS_LIMIT = 20;
/** Workspace de toda guia sem `workspaceId` (o primeiro, que não pode ser apagado). */
export const DEFAULT_WORKSPACE_ID = 1;
export const defaultWorkspaces: Workspace[] = [
  { id: DEFAULT_WORKSPACE_ID, name: "Pessoal", icon: "🏠" },
];

export const defaultLinks: QuickLink[] = [
  { name: "GitHub", url: "github.com" },
  { name: "Figma", url: "figma.com" },
  { name: "Notion", url: "notion.so" },
  { name: "Linear", url: "linear.app" },
];

/** Cards do Discador num perfil novo. */
export const defaultDial: QuickLink[] = [
  { name: "YouTube", url: "youtube.com" },
  { name: "Gmail", url: "mail.google.com" },
  { name: "WhatsApp", url: "web.whatsapp.com" },
  { name: "Wikipédia", url: "pt.wikipedia.org" },
  { name: "GitHub", url: "github.com" },
  { name: "ChatGPT", url: "chatgpt.com" },
  { name: "Claude", url: "claude.ai" },
  { name: "Reddit", url: "reddit.com" },
];

export type PasskeyMode = "block" | "click" | "allow";
/** 5.3: pilhas de guias em duas barras (a do stack ativo logo abaixo) ou em acordeão. */
export type StackMode = "two-level" | "accordion";
export const STACK_MODES: readonly StackMode[] = ["two-level", "accordion"];

export type Prefs = {
  dark: boolean;
  engine: EngineId;
  shield: boolean;
  aiOpen: boolean;
  /** Barra de conversas do Agzos AI (4.1.3) aberta ao lado do chat. */
  aiSidebar: boolean;
  /** Largura da coluna do chat do Agzos AI (alça na borda esquerda, como no terminal). */
  aiChatWidth: number;
  /** Painel de notas (4.5) aberto ao lado da página. */
  notesOpen: boolean;
  /** Tamanho da letra do modo leitura (4.5), em px. */
  readerFontSize: number;
  /** Picture-in-Picture (4.9): janela de vídeo do Agzos (com controles) ou a do Chromium. */
  pipMode: PipMode;
  orientation: TabOrientation;
  /** 5.3: como a barra mostra as pilhas de guias. */
  stackMode: StackMode;
  railCollapsed: boolean;
  pausedHosts: string[];
  /** 5.4.0: ocultar avisos de cookies (lista anti-aviso do adblock). Nasce desligado. */
  cookieNotices: boolean;
  /** 5.4.0: sites onde os avisos de cookies aparecem mesmo com a opção ligada. */
  cookieNoticeHosts: string[];
  /** 6.0: sites https que podem usar a ponte de Chromecast (window.agzosCast). */
  castOrigins: string[];
  /** 5.1: passkeys/WebAuthn do sistema (Windows Hello, chave de segurança): bloquear, só com clique ou liberar. */
  passkeys: PasskeyMode;
  /** Barra de favoritos abaixo da barra de endereço. */
  bookmarksBar: boolean;
  /** Sugestões do motor de busca na omnibox (o texto digitado vai para o buscador). */
  searchSuggestions: boolean;
  /** Hibernar guias sem uso (o main fecha a página e a recria ao voltar). */
  hibernate: boolean;
  /** Minutos sem uso antes de hibernar (ver HIBERNATE_MINUTES). */
  hibernateMinutes: number;
  /** Barra lateral com os painéis (WhatsApp, Telegram…), 2.0. */
  sidebar: boolean;
  /** Painéis que aparecem na barra lateral (ids de side-panels.ts), na ordem. */
  sidePanels: string[];
  /** Apps que o perfil já conhece (os novos de uma versão entram uma vez na barra). */
  sidePanelsSeen: string[];
  /** GX Control (3.0): teto de memória do navegador (hiberna as guias mais pesadas). */
  ramLimitOn: boolean;
  ramLimitMB: number;
  /** GX Control: teto de CPU (%); acima dele as guias em segundo plano são desaceleradas. */
  cpuLimitOn: boolean;
  cpuLimitPercent: number;
  /** GX Control: limite de rede (kbit/s) das páginas. */
  netLimitOn: boolean;
  netDownKbps: number;
  netUpKbps: number;
  /** Largura padrão do painel lateral (px): a de quem ainda não tem largura própria. */
  sidePanelWidth: number;
  /** Largura da barra lateral (4.6), arrastando a borda. */
  sideBarWidth: number;
  /** 5.5.8: serviços Agzos fixados (≤ 20 slugs) e onde aparecem (menu, nova guia, omnibox). */
  agzosServices: AgzosServicesPrefs;
  /** Largura de cada painel (3.1.1), por id do app. */
  sidePanelWidths: Record<string, number>;
  /** Sons da interface (3.1.1): geral, hover, teclado, qual tick e volume (0–100). */
  sounds: boolean;
  soundHover: boolean;
  soundKeys: boolean;
  soundTick: SoundTick;
  soundVolume: number;
  /** Cor de acento (hex). */
  accentColor: string;
  /** Papel de parede da página inicial (URL ou data-url). */
  backgroundImage: string;
  /** Intensidade do blur do papel de parede (0 a 20). */
  backgroundBlur: number;
  /** Opacidade da imagem de fundo (0 a 100). */
  backgroundOpacity: number;
  /** Efeito de glassmorphism na interface. */
  uiBlur: boolean;
  /** 5.5.5: opacidade do fundo dos menus translúcidos (40 a 100 %), com o vidro ligado. */
  glassOpacity: number;
  /** Barra do Agzos Key (código MFA) fixada pela tachinha: não some depois de copiar. */
  keyBarPinned: boolean;
  /** Agzos AI (4.0): modelo da Groq escolhido ("" = automático). */
  aiModel: string;
  /** Gestos de trackpad e mouse (4.0): ligado e ação de cada um. */
  gestures: GesturePrefs;
  /** 5.3.0: cadeias de comandos (macros), validadas contra o registro de comandos. */
  chains: CommandChain[];
  /** Terminal (4.0): painel aberto, altura (px), shell e pasta inicial ("" = padrão). */
  terminalOpen: boolean;
  terminalHeight: number;
  terminalShell: string;
  terminalCwd: string;
  /** Terminal 4.1: posição, aparência, aliases, IA, SSH e voz. */
  terminal: TerminalSettings;
  /** 4.7: Configurações > Recursos (downloads, tema da página, ColorTools, PDF Tools). */
  features: FeaturePrefs;
  /** 5.4: barra de status embaixo da janela (zoom, link sob o cursor, guias, relógio). */
  statusBar: boolean;
  /** 5.4: ordem dos botões da barra de endereço e da barra lateral (toolbar-layout.ts). */
  toolbarLayout: ToolbarLayout;
  /** 5.4: página inicial com a discagem ou o Painel de widgets (flag dashboard). */
  homeMode: HomeMode;
  /** 5.4: widgets do Painel na ordem do usuário, com a largura (1 ou 2 colunas). */
  dashboard: DashboardLayout;
};

/** Mesma lista de electron/hibernate.cjs (o primeiro é o padrão). */
export type PipMode = "agzos" | "nativo";

export const HIBERNATE_MINUTES = [30, 15, 60, 120] as const;

/** Coluna do chat do Agzos AI: limites da alça. */
export const AI_CHAT_WIDTH = { min: 320, max: 1200, initial: 420 } as const;

export const defaultPrefs: Prefs = {
  dark: true,
  notesOpen: false,
  readerFontSize: 19,
  pipMode: "agzos",
  engine: "duckduckgo",
  shield: true,
  aiOpen: true,
  aiSidebar: true,
  aiChatWidth: AI_CHAT_WIDTH.initial,
  orientation: "horizontal",
  stackMode: "two-level",
  railCollapsed: false,
  pausedHosts: [],
  cookieNotices: false,
  cookieNoticeHosts: [],
  castOrigins: ["https://flix.rsolutionsbr.com"],
  passkeys: "click",
  bookmarksBar: true,
  searchSuggestions: true,
  hibernate: true,
  hibernateMinutes: 30,
  sidebar: true,
  sidePanels: DEFAULT_SIDE_PANELS,
  sidePanelsSeen: DEFAULT_SIDE_PANELS,
  ...DEFAULT_LIMITS,
  sidePanelWidth: SIDE_PANEL_WIDTH.initial,
  sideBarWidth: SIDE_BAR_WIDTH.initial,
  agzosServices: DEFAULT_AGZOS_SERVICES,
  sidePanelWidths: {},
  sounds: true,
  soundHover: true,
  soundKeys: true,
  soundTick: DEFAULT_SOUND_TICK,
  soundVolume: 40,
  accentColor: "#D10A11",
  backgroundImage: "",
  backgroundBlur: 0,
  backgroundOpacity: 100,
  uiBlur: true,
  glassOpacity: 70,
  keyBarPinned: false,
  aiModel: "",
  gestures: DEFAULT_GESTURES,
  chains: [],
  terminalOpen: false,
  terminalHeight: TERMINAL_HEIGHT.initial,
  terminalShell: "",
  terminalCwd: "",
  terminal: DEFAULT_TERMINAL,
  features: defaultFeaturePrefs,
  statusBar: false,
  toolbarLayout: defaultToolbarLayout(),
  homeMode: "dial",
  dashboard: DEFAULT_DASHBOARD,
};

export type ViewNav = { canBack: boolean; canForward: boolean };
export type PageBlocked = { count: number; trackers: BlockedTracker[] };
export type FindResult = { id: number; active: number; total: number };

export type BrowserState = {
  // Persistido (ver persistence/snapshot.ts).
  tabs: Tab[];
  activeId: number;
  /** Grupos de guias (2.0). */
  groups: TabGroup[];
  /** Workspaces (2.0): a barra mostra só as guias do ativo. */
  workspaces: Workspace[];
  activeWorkspaceId: number;
  /** Tela dividida (2.0): aparece quando a guia ativa é uma das duas. */
  split: SplitView | null;
  closedTabs: ClosedTab[];
  links: QuickLink[];
  /** Cards do Discador (3.0), na ordem do usuário. */
  dial: QuickLink[];
  /** Notas por página (4.5), pela chave de noteKeyOf. */
  notes: Record<string, PageNote>;
  /** 4.7: ColorTools (histórico e paletas). */
  colors: ColorLibrary;
  bookmarks: BookmarkNode[];
  prefs: Prefs;
  // Só em memória.
  nextId: number;
  address: string;
  /** O usuário mexeu na barra: a página carregando não sobrescreve o texto (como no Chrome). */
  addressEdited: boolean;
  hydrated: boolean;
  viewNav: ViewNav | null;
  audioPlaying: number[];
  crashed: number[];
  /** Por que a página caiu (falta de memória, encerrada…). */
  crashReasons: Record<number, CrashReason>;
  /** Página que não carregou (sem internet, endereço inexistente, certificado…). */
  failed: Record<number, LoadFailure>;
  /** Guias sem página carregada no momento (hibernadas ou ainda não abertas). */
  hibernated: number[];
  /** Página travada (loop): a casca oferece esperar ou encerrar. */
  unresponsive: number[];
  /** Guias com vídeo em picture-in-picture. */
  pip: number[];
  /** Guias cuja página está na janela de vídeo (4.9): a casca mostra o aviso no lugar. */
  videoWindow: number[];
  loginRejected: Record<number, string>;
  requestedUrl: { id: number; url: string } | null;
  fullscreen: boolean;
  /** Bloqueios reais do adblock na página atual de cada aba (desktop). */
  blocked: Record<number, PageBlocked>;
  /** Zoom de cada aba (1 = 100 %). */
  zoom: Record<number, number>;
  find: FindResult | null;
  downloads: DownloadRecord[];
  adblock: AdblockStats | null;
  /** Abas em ordem de uso, a mais recente primeiro (Ctrl+Tab). */
  recent: number[];
  /** Seletor do Ctrl+Tab aberto: abas em ordem de uso e a selecionada. */
  switcher: { ids: number[]; index: number } | null;
  /** Miniatura (data URL) da última vez que cada aba esteve visível (desktop). */
  thumbnails: Record<number, string>;
  /** Última guia ativa de cada workspace (voltar a ele reabre nela). */
  workspaceActive: Record<number, number>;
  /** 5.3: guias marcadas com Ctrl/Shift+clique (empilhar as selecionadas). */
  selected: number[];
  /**
   * 5.3: guias que vieram de outra janela (destacar/soltar na barra): ids que o reducer deu
   * a elas, para a casca avisar o main (que liga cada página ao id novo).
   */
  adopted: { token: string; ids: number[] } | null;
};

export const initialState: BrowserState = {
  tabs: [{ id: 1, history: [homeEntry], index: 0 }],
  activeId: 1,
  groups: [],
  workspaces: defaultWorkspaces,
  activeWorkspaceId: DEFAULT_WORKSPACE_ID,
  split: null,
  closedTabs: [],
  links: defaultLinks,
  dial: defaultDial,
  notes: {},
  colors: emptyColorLibrary,
  bookmarks: [],
  prefs: defaultPrefs,
  nextId: 2,
  address: HOME_URL,
  addressEdited: false,
  hydrated: false,
  viewNav: null,
  audioPlaying: [],
  crashed: [],
  crashReasons: {},
  failed: {},
  hibernated: [],
  unresponsive: [],
  pip: [],
  videoWindow: [],
  loginRejected: {},
  requestedUrl: null,
  fullscreen: false,
  blocked: {},
  zoom: {},
  find: null,
  downloads: [],
  adblock: null,
  recent: [1],
  switcher: null,
  thumbnails: {},
  workspaceActive: {},
  selected: [],
  adopted: null,
};
