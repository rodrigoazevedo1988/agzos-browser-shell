/**
 * 4.8 (Fase 0): flags por bloco do PRD v4.8 e capacidades medidas do runtime
 * (electron/feature-flags.cjs, electron/capabilities.cjs).
 */
export type FeatureFlagName =
  | "devtools"
  | "print_shield"
  | "scroll_stitch"
  | "copilot"
  | "rewind"
  | "kiosk"
  | "pwa_mac_apps"
  | "default_browser"
  | "command_chains"
  // 5.3: tiling de guias (até 9 panes).
  | "tab_tiling"
  // 5.3: Sessões salvas e Foco.
  | "named_sessions"
  | "focus_tools"
  // 5.3: pilhas de guias.
  | "tab_stacks"
  // 5.4.0: navegação espacial (Shift+setas).
  | "spatial_nav"
  // 5.4: barra de status, ocultar a interface e barras de ferramentas editáveis.
  | "status_bar"
  | "auto_hide_ui"
  | "toolbar_editor"
  // 5.4: temas compartilháveis.
  | "theme_share"
  // 5.4: leitor de feeds e calendário.
  | "feeds"
  | "calendar"
  // 5.4: Painel na página inicial.
  | "dashboard"
  // 5.4.0: avisos de cookies e estatísticas do histórico.
  | "cookie_notices"
  | "history_stats"
  // 5.5: editor de cookies nativo.
  | "cookie_editor"
  // 5.5: leitura limpa (bloco R).
  | "reader_clean"
  // 5.5: volume por guia de 0 % a 600 %.
  | "volume_boost"
  // 5.5: grupos de abas 2.0 e renomear guia.
  | "tab_groups_v2"
  | "tab_rename"
  // 5.5.6: monitor de páginas sem RSS (assinaturas com `watch`).
  | "page_watch"
  // 5.5.8: Serviços Agzos (catálogo remoto).
  | "agzos_services";

export type FeatureFlags = Record<FeatureFlagName, boolean>;

export type RuntimeCapabilities = {
  schema: number;
  key: string;
  measuredAt: string;
  versions: {
    electron: string | null;
    chrome: string | null;
    node: string | null;
    v8: string | null;
  };
  cdp: { attached: boolean; runtimeEvaluate: boolean };
  printToPdf: {
    available: boolean;
    taggedPdf: boolean;
    documentOutline: boolean;
    error: string | null;
  };
  cdpPrintToPdf: { available: boolean; returnAsStream: boolean; error: string | null };
  /** Medido na guia na tela (Fase 3); até lá maxHeight 0 e vale safeCap. */
  capture: { measured: boolean; maxHeight: number; safeCap: number };
};

/** 4.8 (Fase 1): onde o DevTools fica: encaixado à direita, embaixo ou numa janela. */
export type DevtoolsSide = "right" | "bottom" | "window";

export type DevtoolsDock = { side: DevtoolsSide; width: number; height: number };

/** Ações do DevTools de uma guia ("inspect-at" usa x/y da página). */
export type DevtoolsAction =
  "toggle" | "open" | "close" | "console" | "elements" | "inspect" | "device" | "inspect-at";

export type DevtoolsResult = {
  ok: boolean;
  open: boolean;
  side: DevtoolsSide | null;
  reason?: "tab" | "disabled" | "action";
};

export type DefaultBrowserState =
  | { enabled: false }
  | {
      enabled: true;
      platform: string;
      /** Dá para pedir (app empacotado e, no Linux, xdg-settings presente). */
      supported: boolean;
      /** null quando não dá para saber. */
      isDefault: boolean | null;
      /** Windows: o app está em RegisteredApplications. */
      registered: boolean;
      current: string | null;
      /** Mostrar o aviso único "Tornar padrão?". */
      offer: boolean;
    };

export type DefaultBrowserResult =
  { ok: true; action: "settings" | "system" | "done" } | { ok: false; error: string };

type Rect = { x: number; y: number; width: number; height: number };

export type DesktopV48 = {
  featureFlags(): Promise<FeatureFlags>;
  /** null volta ao padrão do build. */
  setFeatureFlag(name: FeatureFlagName, value: boolean | null): Promise<FeatureFlags>;
  /** Medidas na primeira vez (alguns segundos); null se a sonda falhou. */
  runtimeCapabilities(): Promise<RuntimeCapabilities | null>;
  /** 5.3: navegador padrão (electron/default-browser.cjs). null fora da casca. */
  defaultBrowserState(): Promise<DefaultBrowserState | null>;
  /** Windows abre Apps padrão; macOS mostra o diálogo do sistema; Linux usa xdg-settings. */
  makeDefaultBrowser(): Promise<DefaultBrowserResult>;
  /** Nunca mais mostrar o aviso "Tornar padrão?". */
  dismissDefaultBrowser(): Promise<boolean>;
  onFeatureFlags(callback: (flags: FeatureFlags) => void): () => void;
  devtools(
    id: number,
    action: DevtoolsAction,
    options?: { side?: DevtoolsSide; x?: number; y?: number },
  ): Promise<DevtoolsResult>;
  /** Área do dock na janela; null esconde. */
  devtoolsBounds(rect: Rect | null): Promise<void>;
  /** Lado e tamanho por workspace ("default" sem workspace). */
  devtoolsDocks(): Promise<Record<string, DevtoolsDock>>;
  setDevtoolsDock(
    workspace: number | null,
    dock: DevtoolsDock,
  ): Promise<Record<string, DevtoolsDock>>;
  onDevtools(
    callback: (event: { id: number; open: boolean; side: DevtoolsSide }) => void,
  ): () => void;
  /** Pedido vindo do main: menu "Inspecionar", mira ou tecla no próprio DevTools. */
  onDevtoolsRequest(
    callback: (event: { id: number; action: DevtoolsAction; x?: number; y?: number }) => void,
  ): () => void;
};
