import type { Dispatch } from "react";

import type { DesktopBridge } from "./desktop";
import type { BrowserAction } from "./store/reducer";
import {
  activeTabOf,
  entryOf,
  splitShown,
  splitShownIds,
  stackLead,
  stackMembers,
  workspaceTabs,
} from "./store/selectors";
import {
  BOOKMARKS_URL,
  DIAL_URL,
  HISTORY_URL,
  SETTINGS_URL,
  type BrowserState,
} from "./store/state";
import { hibernateSummary } from "./hibernate-reasons";
import { isStack, newTabSession, type Tab } from "./types";
import { tabSelection } from "./tab-groups";
import { ACCOUNT_URL } from "@/features/account/model";
import { VIDEOS_URL } from "@/features/media/video/model";
import { MUSIC_URL } from "@/features/media/audio/model";

/** Id de uma sessão nova (partição "persist:agzos-session-<id>"). */
function newSessionId() {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return random.toLowerCase();
}

/**
 * Registro único de comandos do navegador. Atalhos de teclado, o menu de contexto da
 * versão web e o menu nativo do Electron (electron/main.cjs) disparam os mesmos IDs.
 */
export type CommandId =
  | "tab.new"
  | "window.new"
  | "tab.move-to-window"
  | "tab.hibernate"
  | "tab.move-left"
  | "tab.move-right"
  | "page.pip"
  | "settings.open"
  | "account.open"
  | "music.open"
  | "help.whats-new"
  | "tabs.hibernate-others"
  | "stack.create"
  | "stack.rename"
  | "stack.hibernate"
  | "stack.move-to-window"
  | "stack.ungroup"
  | "stack.close"
  | "tab.new-private"
  | "tab.new-session"
  | "page.inspect"
  | "devtools.toggle"
  | "devtools.console"
  | "devtools.inspect"
  | "devtools.device"
  | "devtools.dock-right"
  | "devtools.dock-bottom"
  | "devtools.dock-window"
  | "page.capture"
  | "page.capture-full"
  | "page.reader"
  | "page.clean"
  | "page.translate"
  | "ytdlp.download"
  | "ytdlp.downloadNow"
  | "ytdlp.enqueue"
  | "flix.sendPage"
  | "flix.sendLink"
  | "flix.sendMedia"
  | "notes.toggle"
  | "sessions.open"
  | "sessions.save"
  | "focus.toggle"
  | "focus.timer"
  | "focus.pause"
  | "feeds.open"
  | "feeds.panel"
  | "calendar.open"
  | "calendar.panel"
  | "ports.open"
  | "scratchpad.open"
  | "scratchpad.capture"
  | "extensions.open"
  | "colors.eyedropper"
  | "colors.panel"
  | "pdf.open"
  | "imagem.open"
  | "videos.open"
  | "page-theme.toggle"
  | "tab.new-right"
  | "tab.reopen-closed"
  | "tab.duplicate"
  | "tab.toggle-pin"
  | "tab.toggle-mute"
  // 5.5: volume por guia (painel da camada; o da barra tem atalho configurável).
  | "tab.volume"
  | "volume.panel"
  | "tab.reload"
  | "tab.copy-url"
  | "tab.close"
  | "tab.close-others"
  | "tab.close-right"
  | "tab.close-left"
  | "tabs.bookmark-all"
  | "tabs.vertical"
  | "tabs.horizontal"
  | "tab.next"
  | "tab.previous"
  | "tab.switch-recent"
  | "tab.switch-recent-back"
  | `tab.select-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | "tab.select-last"
  | "nav.back"
  | "nav.forward"
  | "tab.reload-hard"
  | "window.fullscreen"
  | "page.favorite"
  | "page.find"
  | "downloads.toggle"
  | "zoom.in"
  | "zoom.out"
  | "zoom.reset"
  | "omnibox.focus"
  | "palette.open"
  | "group.new"
  | "group.leave"
  // 5.5: grupos de abas 2.0 (tab_groups_v2) e renomear guia (tab_rename).
  | "group.create"
  | "group.new-tab"
  | "group.close"
  | "tabs.split-selection"
  | "tab.rename"
  | "tab.restore-title"
  | "split.new"
  | "split.with-tab"
  | "split.close"
  | "split.swap"
  | "tile.vertical"
  | "tile.horizontal"
  | "tile.grid"
  | "tile.undo"
  | "tile.close-pane"
  | "tile.focus-left"
  | "tile.focus-right"
  | "tile.focus-up"
  | "tile.focus-down"
  | "workspaces.open"
  | "workspace.new"
  | "workspace.next"
  | "workspace.previous"
  | "sidepanels.toggle"
  | "control.open"
  | "ai.toggle"
  | "terminal.toggle"
  | "file.open"
  | "editor.open"
  | "dial.open"
  | "history.open"
  | "bookmarks.manager"
  | "bookmarks.toggle-bar"
  // 5.3.0: ⋯ › Senhas e preenchimento automático (seções do Agzos Key).
  | "key.manager"
  | "key.cards"
  | "key.addresses"
  | "key.documents"
  | "autofill.settings"
  // 5.4: barra de status, ocultar a interface e personalizar a barra.
  | "ui.statusbar"
  | "ui.autohide"
  | "ui.customize"
  // 5.5: editor de cookies da guia (flag cookie_editor).
  | "cookies.editor";

/**
 * `key` é o `KeyboardEvent.key` em minúsculas. `mod` (Ctrl ou ⌘) vale true quando omitido.
 * O main (electron/main.cjs, FORWARDED_SHORTCUTS) repassa exatamente estes atalhos.
 */
export type Shortcut = { key: string; shift?: boolean; alt?: boolean; mod?: boolean };
/** De onde veio o comando: atalho de teclado ou menu/botão. */
export type CommandSource = "keyboard" | "menu";

export type CommandContext = {
  state: BrowserState;
  dispatch: Dispatch<BrowserAction>;
  desktop: DesktopBridge | null;
  ui: {
    focusOmnibox: () => void;
    reload: (tabId: number) => void;
    requestClose: (tabId: number) => void;
    copy: (id: string, value: string) => void;
    /** delta -1 volta, 1 avança (histórico da aba ativa). */
    step: (delta: -1 | 1) => void;
    openFind: () => void;
    toggleDownloads: () => void;
    /** Favorita a página atual (se ainda não for) e abre a edição do favorito. */
    bookmarkPage: () => void;
    /** Salva as guias abertas numa pasta nova da barra de favoritos. */
    bookmarkAllTabs: () => void;
    /** Liga/desliga o picture-in-picture do vídeo da guia. */
    pictureInPicture: (tabId: number) => void;
    /** Aviso com as novidades da versão atual (sem confetes). */
    showWhatsNew: () => void;
    /** Busca de comandos (Ctrl+K). */
    openPalette: () => void;
    /** Abre a edição do grupo (nome e cor), ao lado do chip dele. */
    editGroup: (groupId: number) => void;
    /** Painel de workspaces; `create` já abre o formulário de um novo. */
    openWorkspaces: (create?: boolean) => void;
    /** Mostra ou esconde a barra lateral dos painéis (WhatsApp, Telegram…). */
    toggleSidebar: () => void;
    /** Abre ou fecha o GX Control (painel de CPU, RAM, rede e limpeza). */
    toggleControl: () => void;
    /** 4.5: painel de portas (processos escutando no PC, matar e expor por túnel). */
    togglePorts: () => void;
    /** 4.5: captura de tela (guia, região ou janela do app). */
    capture: () => void;
    /** 4.9.7: captura da página inteira (rolando a guia) direto no editor. */
    captureFullPage: () => void;
    /** 4.5: modo leitura da guia (entra ou sai). */
    toggleReader: (tabId: number) => void;
    /** 5.5 (flag reader_clean): página limpa do site da guia (liga ou desliga). */
    readerCleanEnabled?: () => boolean;
    toggleCleanPage?: (tabId: number) => void;
    /** 4.5: notas da página atual, no painel ao lado. */
    toggleNotes: () => void;
    /** 4.5: API Scratchpad; com `tabId`, já capturando as requisições daquela guia. */
    openScratchpad: (tabId: number | null) => void;
    /** 4.5: liga/desliga a mira na guia (avisa quando a guia não é um site). */
    inspect: (tabId: number) => void;
    /** 4.5: Configurações → Extensões. */
    openExtensions: () => void;
    /** 4.7: ColorTools (conta-gotas na guia e o painel), PDF Tools e tema da página. */
    eyedropper: (tabId: number) => void;
    toggleColors: () => void;
    /** 5.5: editor de cookies da guia ativa (flag cookie_editor). */
    toggleCookies?: () => void;
    cookiesEnabled?: () => boolean;
    openPdfTools: () => void;
    /** 5.0.3: Agzos Imagem (agzos://imagem), vazio ou com a imagem de um grant. */
    openImagem: (grant?: string | null) => void;
    togglePageTheme: (tabId: number) => void;
    /** Tradução: traduz a página da guia ou volta ao original. */
    translatePage: (tabId: number) => void;
    /** 5.0: baixar o vídeo da guia com o yt-dlp (popup de qualidade). */
    openYtdlp: (tabId: number) => void;
    /** 5.1: baixa agora ou põe na fila a página da guia, na qualidade da configuração. */
    ytdlpQuick: (tabId: number, mode: "now" | "queue") => void;
    /** Enviar ao Flix: a página da guia, o link ou o vídeo do último clique direito. */
    sendToFlix: (tabId: number, mode: "page" | "link" | "media") => void;
    /** O Flix tem endereço e token (Configurações > Ferramentas). */
    flixConfigured: () => boolean;
    /** 5.0.3: editor de texto e código (agzos://editor), numa guia nova. */
    openEditor: () => void;
    /** 4.8: DevTools encaixado da guia (abrir/fechar, Console, seletor, modo dispositivo). */
    devtools: (tabId: number, action: "toggle" | "console" | "inspect" | "device") => void;
    /** 4.8: flag devtools ligada (Configurações → Recursos). */
    devtoolsEnabled: () => boolean;
    /** 4.8: lado do DevTools no workspace (move o da guia ativa, se aberto). */
    devtoolsSide: (side: "right" | "bottom" | "window") => void;
    /** 5.3.0: Agzos Key na seção pedida (senhas, cartões, endereços, documentos). */
    openKey: (section: "logins" | "card" | "address" | "document") => void;
    /** 5.3.0: Configurações › Preenchimento automático. */
    openAutofillSettings: () => void;
    /** 5.3: flag tab_tiling (sem ela, a tela dividida volta a ter só 2 panes). */
    tilingEnabled?: () => boolean;
    /** 5.3: flags named_sessions e focus_tools (Configurações → Recursos). */
    sessionsEnabled: () => boolean;
    focusEnabled: () => boolean;
    /** 5.3: agzos://sessoes e "salvar esta janela" direto, com o nome padrão. */
    openSavedSessions: () => void;
    saveSession: () => void;
    /** 5.3 Foco: painel, iniciar/pausar o Pomodoro e o modo pausa (entra ou sai). */
    toggleFocus: () => void;
    toggleFocusTimer: () => void;
    togglePauseMode: () => void;
    /** 5.3: aviso curto na casca (ex.: guia que não pôde hibernar e por quê). */
    notice: (text: string) => void;
    /** 5.3: flag tab_stacks (no web vale sempre). */
    stacksEnabled: () => boolean;
    /** 5.5: flag tab_groups_v2 (sem a função: desligado; no web, ligado pela casca). */
    groupsV2?: () => boolean;
    /** 5.5: flag tab_rename e a edição do nome na própria guia. */
    tabRenameEnabled?: () => boolean;
    renameTab?: (tabId: number) => void;
    /** 5.5: "Fechar grupo": guarda o grupo em Grupos de abas e fecha as guias dele. */
    closeGroup?: (groupId: number) => void;
    /** 5.4: flags status_bar, auto_hide_ui e toolbar_editor (sem a função: desligado). */
    statusBarEnabled?: () => boolean;
    toggleStatusBar?: () => void;
    autoHideEnabled?: () => boolean;
    /** Interface oculta agora nesta janela (o rótulo do comando muda). */
    uiHidden?: () => boolean;
    toggleAutoHide?: () => void;
    toolbarEditorEnabled?: () => boolean;
    customizeToolbar?: () => void;
    /** 5.4: flags feeds e calendar; páginas agzos://feeds e agzos://agenda e os painéis. */
    feedsEnabled?: () => boolean;
    calendarEnabled?: () => boolean;
    openFeeds?: () => void;
    toggleFeedsPanel?: () => void;
    openAgenda?: () => void;
    toggleAgendaPanel?: () => void;
    /** 5.5: flag volume_boost; painel de volume da guia (null = guia ativa). */
    volumeEnabled?: () => boolean;
    toggleVolume?: (tabId: number | null) => void;
  };
};

export type Command = {
  id: CommandId;
  label: string | ((ctx: CommandContext, tabId: number) => string);
  shortcuts?: Shortcut[];
  enabled?: (ctx: CommandContext, tabId: number) => boolean;
  visible?: (ctx: CommandContext, tabId: number) => boolean;
  run: (ctx: CommandContext, tabId: number, source: CommandSource) => void;
};

/**
 * Reabre uma entrada de "fechadas recentemente" (sem `index`: a última). Janela fechada no
 * app volta numa janela nova, com as guias dela; na web (uma janela só), nesta janela.
 */
export function reopenClosed(
  ctx: Pick<CommandContext, "state" | "dispatch" | "desktop">,
  index?: number,
) {
  const at = index ?? ctx.state.closedTabs.length - 1;
  const entry = ctx.state.closedTabs[at];
  if (!entry) return;
  if (entry.tabs?.length && ctx.desktop) {
    void ctx.desktop.newWindow({
      pages: entry.tabs.map(({ title, url }) => ({ title, url })),
      activeUrl: entry.url,
    });
    ctx.dispatch({ type: "closed/forget", index: at });
    return;
  }
  ctx.dispatch({ type: "tab/reopen-closed", index: at });
}
/** 5.3: tiling com mais de 2 panes (flag tab_tiling; na web, sempre). */
const tilingOn = (ctx: CommandContext) => ctx.ui.tilingEnabled?.() ?? true;

const tabById = (ctx: CommandContext, tabId: number) =>
  ctx.state.tabs.find((tab) => tab.id === tabId);

/** Recursos que só existem com um WebContentsView de verdade (app desktop, aba com página). */
const onDesktopPage = (ctx: CommandContext, tabId: number) => {
  const tab = tabById(ctx, tabId);
  return ctx.desktop !== null && tab !== undefined && entryOf(tab).kind === "page";
};

/** Sem Flix configurado o rótulo diz onde configurar (o comando fica desabilitado). */
const flixLabel = (text: string) => (ctx: CommandContext) =>
  ctx.ui.flixConfigured() ? text : `${text} (configure em Configurações)`;

/** 5.3: pilha da guia (só com a flag ligada). */
const stackOfTab = (ctx: CommandContext, tabId: number) => {
  if (!ctx.ui.stacksEnabled()) return undefined;
  const groupId = tabById(ctx, tabId)?.groupId;
  return ctx.state.groups.find((group) => group.id === groupId && isStack(group));
};

/** Guias para "Empilhar": as selecionadas mais a do menu, na ordem da barra. */
export function stackSelection(ctx: Pick<CommandContext, "state">, tabId: number): number[] {
  const ids = new Set([...ctx.state.selected, tabId]);
  return workspaceTabs(ctx.state)
    .filter((tab) => ids.has(tab.id))
    .map((tab) => tab.id);
}

/** 5.5: grupos 2.0 ligados (tab_groups_v2). */
const groupsV2 = (ctx: CommandContext) => ctx.ui.groupsV2?.() ?? false;
const renameOn = (ctx: CommandContext) => ctx.ui.tabRenameEnabled?.() ?? false;

/** 5.5: grupo (não pilha) da guia. */
const groupOfTab = (ctx: CommandContext, tabId: number) => {
  const groupId = tabById(ctx, tabId)?.groupId;
  return ctx.state.groups.find((group) => group.id === groupId && !isStack(group));
};

/** 5.5: quantas guias o menu da guia atinge (seleção múltipla com a guia do menu). */
const selectionSize = (ctx: CommandContext, tabId: number) =>
  groupsV2(ctx) ? tabSelection(ctx.state, tabId).length : 1;

/** Hiberna as guias uma a uma e avisa as que não puderam (e por quê). */
function hibernateMany(desktop: DesktopBridge | null, ui: CommandContext["ui"], tabs: Tab[]) {
  if (!desktop || !tabs.length) return;
  void Promise.all(
    tabs.map((tab) =>
      desktop
        .hibernateTab(tab.id)
        .then((result) => ({ title: entryOf(tab).title, result }))
        .catch(() => ({ title: entryOf(tab).title, result: { ok: false } })),
    ),
  ).then((results) => {
    const text = hibernateSummary(results);
    if (text) ui.notice(text);
  });
}

/**
 * 5.3: leva a pilha inteira (páginas vivas) para outra janela. `point`: onde foi solta ao
 * destacar (tela); null abre uma janela nova.
 */
export function moveStackToWindow(
  ctx: Pick<CommandContext, "state" | "dispatch" | "desktop">,
  groupId: number,
  point: { x: number; y: number } | null,
) {
  const { state, desktop, dispatch } = ctx;
  const stack = state.groups.find((group) => group.id === groupId);
  const members = stackMembers(state, groupId);
  if (!desktop || !stack || !members.length) return;
  const ids = members.map((tab) => tab.id);
  const lead = stackLead(state, groupId);
  void desktop
    .moveTabsToWindow({
      ids,
      tabs: members,
      activeId: lead?.id ?? null,
      stack: { title: stack.title, color: stack.color },
      point,
    })
    .then(({ ok }) => {
      if (ok) dispatch({ type: "tabs/detach", ids });
    });
}

const selectCommands: Command[] = ([1, 2, 3, 4, 5, 6, 7, 8] as const).map((n) => ({
  id: `tab.select-${n}` as const,
  label: `Ir para a guia ${n}`,
  shortcuts: [{ key: String(n) }],
  run: ({ dispatch }) => dispatch({ type: "tab/activate-index", index: n - 1 }),
}));

export const commands: Command[] = [
  {
    id: "tab.new",
    label: "Nova guia",
    shortcuts: [{ key: "t" }],
    run: ({ dispatch, ui }) => {
      dispatch({ type: "tab/new" });
      setTimeout(ui.focusOmnibox, 50);
    },
  },
  {
    id: "window.new",
    label: "Nova janela",
    shortcuts: [{ key: "n" }],
    // Na web o Ctrl+N fica com o próprio navegador.
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ desktop }) => void desktop?.newWindow(),
  },
  {
    id: "tab.move-to-window",
    label: "Mover para nova janela",
    visible: ({ desktop }) => desktop !== null,
    enabled: ({ state }) => state.tabs.length > 1,
    run: ({ state, dispatch, desktop }, tabId) => {
      const tab = state.tabs.find((item) => item.id === tabId);
      if (!desktop || !tab) return;
      // A guia só sai daqui depois que o main levou a página para a outra janela.
      void desktop.moveTabToWindow(tabId, tab).then(({ ok }) => {
        if (ok) dispatch({ type: "tab/detach", id: tabId });
      });
    },
  },
  {
    id: "tab.hibernate",
    label: "Hibernar guia",
    visible: ({ desktop }) => desktop !== null,
    enabled: ({ state }, tabId) => {
      const tab = state.tabs.find((item) => item.id === tabId);
      return (
        tab !== undefined &&
        tabId !== state.activeId &&
        !state.hibernated.includes(tabId) &&
        entryOf(tab).kind === "page"
      );
    },
    run: ({ desktop, ui, state }, tabId) => {
      if (!desktop) return;
      const tab = state.tabs.find((item) => item.id === tabId);
      const title = tab ? entryOf(tab).title : "";
      // 5.3: as regras da automática valem aqui também; quando não pode, diz por quê.
      void desktop.hibernateTab(tabId).then((result) => {
        const text = hibernateSummary([{ title, result }]);
        if (text) ui.notice(text);
      });
    },
  },
  {
    id: "tab.new-private",
    label: "Nova guia anônima",
    shortcuts: [{ key: "n", shift: true }],
    run: ({ dispatch, ui }) => {
      dispatch({ type: "tab/new", private: true });
      setTimeout(ui.focusOmnibox, 50);
    },
  },
  {
    id: "tab.new-session",
    label: "Nova Session Tab (sessão isolada)",
    // 4.5: cookies e storage só desta guia (logins diferentes do mesmo site lado a lado).
    shortcuts: [{ key: "n", alt: true }],
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ state, dispatch, ui }) => {
      dispatch({
        type: "tab/new",
        session: newTabSession(state.tabs, newSessionId()),
      });
      setTimeout(ui.focusOmnibox, 50);
    },
  },
  {
    id: "tab.new-right",
    label: "Nova guia à direita",
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/new", rightOf: tabId }),
  },
  {
    id: "tab.reopen-closed",
    label: "Reabrir guia fechada",
    shortcuts: [{ key: "t", shift: true }],
    enabled: ({ state }) => state.closedTabs.length > 0,
    run: (ctx) => reopenClosed(ctx),
  },
  {
    id: "tab.duplicate",
    label: "Duplicar",
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/duplicate", id: tabId }),
  },
  {
    id: "tab.toggle-pin",
    label: (ctx, tabId) => {
      const pinned = Boolean(tabById(ctx, tabId)?.pinned);
      const count = selectionSize(ctx, tabId);
      // 5.5: com várias guias marcadas, "Fixar 3 guias" (como no Comet).
      if (count > 1) return `${pinned ? "Desfixar" : "Fixar"} ${count} guias`;
      return pinned ? "Desfixar" : "Fixar";
    },
    run: (ctx, tabId) => {
      if (selectionSize(ctx, tabId) > 1) {
        const pinned = !tabById(ctx, tabId)?.pinned;
        ctx.dispatch({ type: "tabs/pin", ids: tabSelection(ctx.state, tabId), pinned });
        return;
      }
      ctx.dispatch({ type: "tab/toggle-pin", id: tabId });
    },
  },
  {
    id: "tab.rename",
    label: "Renomear guia",
    visible: (ctx) => renameOn(ctx) && ctx.ui.renameTab !== undefined,
    run: (ctx, tabId) => ctx.ui.renameTab?.(tabId),
  },
  {
    id: "tab.restore-title",
    label: "Restaurar nome do site",
    visible: (ctx, tabId) => renameOn(ctx) && Boolean(tabById(ctx, tabId)?.customTitle),
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/rename", id: tabId, title: null }),
  },
  {
    id: "tab.toggle-mute",
    label: (ctx, tabId) =>
      tabById(ctx, tabId)?.muted ? "Ativar som do site" : "Desativar som do site",
    visible: (ctx, tabId) =>
      ctx.desktop !== null &&
      (ctx.state.audioPlaying.includes(tabId) || Boolean(tabById(ctx, tabId)?.muted)),
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/toggle-mute", id: tabId }),
  },
  {
    id: "tab.volume",
    label: "Volume da guia…",
    visible: (ctx, tabId) => (ctx.ui.volumeEnabled?.() ?? false) && onDesktopPage(ctx, tabId),
    enabled: (ctx, tabId) => (ctx.ui.volumeEnabled?.() ?? false) && onDesktopPage(ctx, tabId),
    run: ({ ui }, tabId) => ui.toggleVolume?.(tabId),
  },
  {
    // Atalho configurável (Configurações → Atalhos; padrão Alt+Shift+V): fica em feature-prefs.
    id: "volume.panel",
    label: "Volume da guia (0 % a 600 %)",
    visible: ({ ui }) => ui.volumeEnabled?.() ?? false,
    enabled: ({ ui }) => ui.volumeEnabled?.() ?? false,
    run: ({ ui }) => ui.toggleVolume?.(null),
  },
  {
    id: "tab.reload",
    label: "Recarregar",
    shortcuts: [{ key: "r" }, { key: "f5", mod: false }],
    run: ({ ui }, tabId) => ui.reload(tabId),
  },
  // 5.0.3: Ctrl+Shift+R, Ctrl+F5, Shift+F5 (e ⌘⇧R no Mac): recarrega sem usar o cache.
  {
    id: "tab.reload-hard",
    label: "Recarregar ignorando o cache",
    shortcuts: [{ key: "r", shift: true }, { key: "f5" }, { key: "f5", shift: true, mod: false }],
    run: ({ desktop, ui }, tabId) =>
      desktop ? void desktop.reload(tabId, true) : ui.reload(tabId),
  },
  {
    id: "tab.copy-url",
    label: "Copiar endereço",
    run: (ctx, tabId) => {
      const tab = tabById(ctx, tabId);
      if (tab) ctx.ui.copy("copy-url", entryOf(tab).url);
    },
  },
  {
    id: "tab.close",
    label: "Fechar",
    shortcuts: [{ key: "w" }],
    // Como na 1.3: Ctrl+W fecha direto; pelo menu, aba fixada pede um segundo clique.
    run: ({ dispatch, ui }, tabId, source) =>
      source === "keyboard" ? dispatch({ type: "tab/close", id: tabId }) : ui.requestClose(tabId),
  },
  {
    id: "tab.close-others",
    label: "Fechar outras guias",
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/close-others", id: tabId }),
  },
  {
    id: "tab.close-right",
    label: "Fechar guias à direita",
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/close-side", id: tabId, direction: 1 }),
  },
  {
    id: "tab.close-left",
    label: "Fechar guias à esquerda",
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/close-side", id: tabId, direction: -1 }),
  },
  {
    id: "tabs.bookmark-all",
    label: "Adicionar todas as guias aos favoritos…",
    shortcuts: [{ key: "d", shift: true }],
    run: ({ ui }) => ui.bookmarkAllTabs(),
  },
  {
    id: "tabs.vertical",
    label: "Mostrar guias verticalmente",
    visible: ({ state }) => state.prefs.orientation === "horizontal",
    run: ({ dispatch }) => dispatch({ type: "prefs/set", patch: { orientation: "vertical" } }),
  },
  {
    id: "tabs.horizontal",
    label: "Mostrar guias horizontalmente",
    visible: ({ state }) => state.prefs.orientation === "vertical",
    run: ({ dispatch }) => dispatch({ type: "prefs/set", patch: { orientation: "horizontal" } }),
  },
  {
    // Como no Opera/Vivaldi: ordem de uso. Toque rápido volta para a última aba; segurando
    // o Ctrl abre o seletor com miniaturas, e soltar confirma (switcher/commit).
    id: "tab.switch-recent",
    label: "Alternar para a última guia usada",
    shortcuts: [{ key: "tab" }],
    run: ({ dispatch }) => dispatch({ type: "switcher/step", delta: 1 }),
  },
  {
    id: "tab.switch-recent-back",
    label: "Voltar no seletor de guias",
    shortcuts: [{ key: "tab", shift: true }],
    run: ({ dispatch }) => dispatch({ type: "switcher/step", delta: -1 }),
  },
  {
    id: "tab.next",
    label: "Próxima guia",
    shortcuts: [{ key: "pagedown" }],
    run: ({ dispatch }) => dispatch({ type: "tab/activate-relative", delta: 1 }),
  },
  {
    id: "tab.move-left",
    label: "Mover guia para trás",
    shortcuts: [{ key: "pageup", shift: true }],
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/move-relative", id: tabId, delta: -1 }),
  },
  {
    id: "tab.move-right",
    label: "Mover guia para frente",
    shortcuts: [{ key: "pagedown", shift: true }],
    run: ({ dispatch }, tabId) => dispatch({ type: "tab/move-relative", id: tabId, delta: 1 }),
  },
  {
    id: "page.pip",
    label: "Picture-in-picture",
    shortcuts: [{ key: "p", shift: true }],
    // Vídeo de qualquer player (YouTube ou outro) numa janela flutuante; só no app.
    enabled: onDesktopPage,
    run: ({ ui }, tabId) => ui.pictureInPicture(tabId),
  },
  {
    id: "tab.previous",
    label: "Guia anterior",
    shortcuts: [{ key: "pageup" }],
    run: ({ dispatch }) => dispatch({ type: "tab/activate-relative", delta: -1 }),
  },
  ...selectCommands,
  {
    id: "tab.select-last",
    label: "Ir para a última guia",
    shortcuts: [{ key: "9" }],
    run: ({ dispatch }) => dispatch({ type: "tab/activate-index", index: -1 }),
  },
  {
    id: "nav.back",
    label: "Voltar",
    shortcuts: [{ key: "arrowleft", alt: true, mod: false }, { key: "[" }],
    run: ({ ui }) => ui.step(-1),
  },
  {
    id: "nav.forward",
    label: "Avançar",
    shortcuts: [{ key: "arrowright", alt: true, mod: false }, { key: "]" }],
    run: ({ ui }) => ui.step(1),
  },
  {
    id: "window.fullscreen",
    label: "Tela cheia",
    shortcuts: [{ key: "f11", mod: false }],
    // Na web o F11 fica com o próprio navegador.
    enabled: ({ desktop }) => desktop !== null,
    run: ({ desktop }) => void desktop?.toggleFullscreen(),
  },
  {
    id: "page.favorite",
    label: "Adicionar aos favoritos",
    shortcuts: [{ key: "d" }],
    enabled: ({ state }) => {
      const tab = activeTabOf(state);
      return !tab.private && entryOf(tab).kind === "page";
    },
    run: ({ ui }) => ui.bookmarkPage(),
  },
  {
    id: "history.open",
    label: "Histórico",
    // ⌘Y é o do Safari/Chrome no Mac (⌘H esconde o app).
    shortcuts: [{ key: "h" }, { key: "y" }],
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Histórico", url: HISTORY_URL, kind: "internal" },
      }),
  },
  {
    id: "key.manager",
    label: "Agzos Key (senhas)",
    run: ({ ui }) => ui.openKey("logins"),
  },
  {
    id: "key.cards",
    label: "Métodos de pagamento",
    run: ({ ui }) => ui.openKey("card"),
  },
  {
    id: "key.addresses",
    label: "Endereços e contatos",
    run: ({ ui }) => ui.openKey("address"),
  },
  {
    id: "key.documents",
    label: "Documentos de identificação",
    run: ({ ui }) => ui.openKey("document"),
  },
  {
    id: "autofill.settings",
    label: "Configurações de preenchimento",
    run: ({ ui }) => ui.openAutofillSettings(),
  },
  {
    id: "bookmarks.manager",
    label: "Gerenciar favoritos",
    shortcuts: [{ key: "o", shift: true }],
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Favoritos", url: BOOKMARKS_URL, kind: "internal" },
      }),
  },
  {
    id: "settings.open",
    label: "Configurações",
    // ⌘, é o atalho de preferências de todo app do Mac; no Windows/Linux, Ctrl+,.
    shortcuts: [{ key: "," }],
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Configurações", url: SETTINGS_URL, kind: "internal" },
      }),
  },
  {
    // Conta Agzos (entrar, contas Google, Serviços Agzos): só no app para computador.
    id: "account.open",
    label: "Conta Agzos",
    visible: ({ desktop }) => desktop !== null,
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Conta Agzos", url: ACCOUNT_URL, kind: "internal" },
      }),
  },
  {
    // 5.1: Músicas (agzos://musica): biblioteca de áudio das pastas do computador.
    id: "music.open",
    label: "Músicas",
    visible: ({ desktop }) => desktop !== null,
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Músicas", url: MUSIC_URL, kind: "internal" },
      }),
  },
  {
    id: "help.whats-new",
    label: "Novidades desta versão",
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.showWhatsNew(),
  },
  {
    id: "tabs.hibernate-others",
    label: "Hibernar outras guias",
    visible: ({ desktop }) => desktop !== null,
    enabled: ({ state }) =>
      state.tabs.some(
        (tab) =>
          tab.id !== state.activeId &&
          !state.hibernated.includes(tab.id) &&
          entryOf(tab).kind === "page",
      ),
    run: ({ state, desktop, ui }, tabId) => {
      // Do menu da guia: todas menos ela (e a ativa, que está à vista).
      const keep = new Set([state.activeId, tabId]);
      const targets = state.tabs.filter(
        (tab) =>
          !keep.has(tab.id) && !state.hibernated.includes(tab.id) && entryOf(tab).kind === "page",
      );
      hibernateMany(desktop, ui, targets);
    },
  },
  // --- Pilhas de guias (5.3) ---
  {
    id: "stack.create",
    label: "Empilhar guias selecionadas",
    visible: (ctx) => ctx.ui.stacksEnabled(),
    // A guia do menu entra junto com as selecionadas (Ctrl/Shift+clique).
    enabled: (ctx, tabId) => stackSelection(ctx, tabId).length > 1,
    run: (ctx, tabId) => ctx.dispatch({ type: "stack/create", ids: stackSelection(ctx, tabId) }),
  },
  {
    id: "stack.rename",
    label: "Renomear pilha…",
    visible: (ctx, tabId) => stackOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const stack = stackOfTab(ctx, tabId);
      if (stack) ctx.ui.editGroup(stack.id);
    },
  },
  {
    id: "stack.hibernate",
    label: "Hibernar pilha",
    visible: (ctx, tabId) => ctx.desktop !== null && stackOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const stack = stackOfTab(ctx, tabId);
      if (!stack) return;
      const { state } = ctx;
      const targets = stackMembers(state, stack.id).filter(
        (tab) =>
          tab.id !== state.activeId &&
          !state.hibernated.includes(tab.id) &&
          entryOf(tab).kind === "page",
      );
      if (!targets.length) {
        ctx.ui.notice("Nenhuma guia da pilha pode hibernar agora (a ativa fica sempre carregada).");
        return;
      }
      hibernateMany(ctx.desktop, ctx.ui, targets);
    },
  },
  {
    id: "stack.move-to-window",
    label: "Mover pilha para nova janela",
    visible: (ctx, tabId) => ctx.desktop !== null && stackOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const stack = stackOfTab(ctx, tabId);
      if (stack) moveStackToWindow(ctx, stack.id, null);
    },
  },
  {
    id: "stack.ungroup",
    label: "Desfazer pilha",
    visible: (ctx, tabId) => stackOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const stack = stackOfTab(ctx, tabId);
      if (stack) ctx.dispatch({ type: "group/ungroup", groupId: stack.id });
    },
  },
  {
    id: "stack.close",
    label: "Fechar pilha",
    visible: (ctx, tabId) => stackOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const stack = stackOfTab(ctx, tabId);
      if (stack) ctx.dispatch({ type: "group/close", groupId: stack.id });
    },
  },
  {
    id: "bookmarks.toggle-bar",
    label: ({ state }) =>
      state.prefs.bookmarksBar ? "Ocultar barra de favoritos" : "Mostrar barra de favoritos",
    shortcuts: [{ key: "b", shift: true }],
    run: ({ state, dispatch }) =>
      dispatch({ type: "prefs/set", patch: { bookmarksBar: !state.prefs.bookmarksBar } }),
  },
  {
    id: "page.find",
    label: "Buscar na página",
    shortcuts: [{ key: "f" }],
    // Na web o Ctrl+F fica com o próprio navegador (o iframe não deixa buscar dentro).
    enabled: onDesktopPage,
    run: ({ ui }) => ui.openFind(),
  },
  {
    id: "downloads.toggle",
    label: "Downloads",
    shortcuts: [{ key: "j" }],
    run: ({ ui }) => ui.toggleDownloads(),
  },
  {
    id: "zoom.in",
    label: "Aumentar zoom",
    shortcuts: [{ key: "=" }, { key: "+" }, { key: "=", shift: true }, { key: "+", shift: true }],
    enabled: onDesktopPage,
    run: ({ desktop }, tabId) => void desktop?.zoom(tabId, 1),
  },
  {
    id: "zoom.out",
    label: "Diminuir zoom",
    shortcuts: [{ key: "-" }],
    enabled: onDesktopPage,
    run: ({ desktop }, tabId) => void desktop?.zoom(tabId, -1),
  },
  {
    id: "zoom.reset",
    label: "Tamanho padrão",
    shortcuts: [{ key: "0" }],
    enabled: onDesktopPage,
    run: ({ desktop }, tabId) => void desktop?.zoom(tabId, 0),
  },
  {
    id: "omnibox.focus",
    label: "Ir para a barra de endereço",
    shortcuts: [{ key: "l" }],
    run: ({ ui }) => ui.focusOmnibox(),
  },
  {
    id: "palette.open",
    label: "Buscar comandos",
    shortcuts: [{ key: "k" }],
    run: ({ ui }) => ui.openPalette(),
  },
  // --- Grupos de guias (2.0) ---
  {
    id: "group.new",
    label: (ctx, tabId) => {
      const count = selectionSize(ctx, tabId);
      return count > 1 ? `Adicionar ${count} guias a novo grupo` : "Adicionar guia a novo grupo";
    },
    shortcuts: [{ key: "g", shift: true }],
    enabled: (ctx, tabId) => !tabById(ctx, tabId)?.private,
    run: (ctx, tabId) => {
      const { state, dispatch, ui } = ctx;
      // 5.5: com seleção múltipla, todas as marcadas (anônimas ficam de fora).
      const ids = groupsV2(ctx)
        ? tabSelection(state, tabId).filter((id) => !tabById(ctx, id)?.private)
        : [tabId];
      dispatch({ type: "group/create", ids });
      // O grupo novo recebe o próximo id: a edição abre depois do render.
      ui.editGroup(Math.max(0, ...state.groups.map((group) => group.id)) + 1);
    },
  },
  {
    id: "group.leave",
    label: (ctx, tabId) =>
      isStack(ctx.state.groups.find((group) => group.id === tabById(ctx, tabId)?.groupId))
        ? "Tirar da pilha"
        : "Remover do grupo",
    visible: (ctx, tabId) => tabById(ctx, tabId)?.groupId !== undefined,
    run: ({ dispatch }, tabId) => dispatch({ type: "group/leave", id: tabId }),
  },
  // --- Grupos de abas 2.0 (5.5); atalhos configuráveis (feature shortcuts) ---
  {
    id: "group.create",
    label: "Criar novo grupo de abas",
    visible: groupsV2,
    // Uma guia nova já dentro de um grupo novo; o menu do chip abre para dar o nome.
    run: ({ state, dispatch, ui }) => {
      const tabId = state.nextId;
      dispatch({ type: "tab/new" });
      dispatch({ type: "group/create", ids: [tabId] });
      ui.editGroup(Math.max(0, ...state.groups.map((group) => group.id)) + 1);
    },
  },
  {
    id: "group.new-tab",
    label: "Nova guia no grupo",
    visible: (ctx, tabId) => groupsV2(ctx) && groupOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const group = groupOfTab(ctx, tabId);
      if (!group) {
        ctx.ui.notice("A guia atual não está em um grupo.");
        return;
      }
      const last = [...ctx.state.tabs].reverse().find((tab) => tab.groupId === group.id);
      if (last) ctx.dispatch({ type: "tab/new", rightOf: last.id });
      setTimeout(ctx.ui.focusOmnibox, 50);
    },
  },
  {
    id: "group.close",
    label: "Fechar grupo",
    visible: (ctx, tabId) => groupsV2(ctx) && groupOfTab(ctx, tabId) !== undefined,
    run: (ctx, tabId) => {
      const group = groupOfTab(ctx, tabId);
      if (!group) {
        ctx.ui.notice("A guia atual não está em um grupo.");
        return;
      }
      if (ctx.ui.closeGroup) ctx.ui.closeGroup(group.id);
      else ctx.dispatch({ type: "group/close", groupId: group.id });
    },
  },
  {
    id: "tabs.split-selection",
    label: "Abrir em tela dividida",
    visible: (ctx, tabId) => selectionSize(ctx, tabId) > 1,
    enabled: (ctx, tabId) => {
      const count = selectionSize(ctx, tabId);
      return count >= 2 && count <= (tilingOn(ctx) ? 9 : 2);
    },
    // A primeira marcada fica ativa e as outras entram como panes ao lado.
    run: (ctx, tabId) => {
      const ids = tabSelection(ctx.state, tabId);
      const [first, ...rest] = ids;
      if (first === undefined) return;
      ctx.dispatch({ type: "tab/activate", id: first });
      for (const id of rest) ctx.dispatch({ type: "split/open", id, add: tilingOn(ctx) });
    },
  },
  // --- Tela dividida (2.0) e tiling (5.3) ---
  {
    id: "split.new",
    label: "Dividir tela (nova guia ao lado)",
    shortcuts: [{ key: "s", shift: true, alt: true }],
    // Com tiling, a guia nova vira mais um pane; sem, um par novo (2.0).
    run: (ctx) => ctx.dispatch({ type: "split/open", add: tilingOn(ctx) }),
  },
  {
    id: "split.with-tab",
    label: "Abrir em tela dividida com a guia atual",
    visible: ({ state }, tabId) => tabId !== state.activeId,
    run: (ctx, tabId) => ctx.dispatch({ type: "split/open", id: tabId, add: tilingOn(ctx) }),
  },
  ...(
    [
      ["tile.vertical", "Tile vertical (lado a lado)", "vertical"],
      ["tile.horizontal", "Tile horizontal (empilhadas)", "horizontal"],
      ["tile.grid", "Tile em grade", "grid"],
    ] as const
  ).map(([id, label, preset]): Command => ({
    id,
    label,
    visible: tilingOn,
    enabled: tilingOn,
    run: ({ dispatch }) => dispatch({ type: "tile/preset", preset }),
  })),
  {
    id: "tile.undo",
    label: "Desfazer tile",
    visible: (ctx) => tilingOn(ctx) && splitShown(ctx.state) !== null,
    enabled: ({ state }) => splitShown(state) !== null,
    run: ({ dispatch }) => dispatch({ type: "split/close" }),
  },
  {
    id: "tile.close-pane",
    label: "Fechar pane",
    visible: (ctx, tabId) => tilingOn(ctx) && splitShownIds(ctx.state).includes(tabId),
    enabled: ({ state }) => splitShown(state) !== null,
    // Pelo menu da guia: o pane dela; pela paleta/atalho: o pane ativo.
    run: ({ state, dispatch }, tabId) =>
      dispatch({
        type: "tile/remove",
        id: splitShownIds(state).includes(tabId) ? tabId : state.activeId,
      }),
  },
  ...(
    [
      ["tile.focus-left", "Foco no pane à esquerda", "arrowleft", "left"],
      ["tile.focus-right", "Foco no pane à direita", "arrowright", "right"],
      ["tile.focus-up", "Foco no pane acima", "arrowup", "up"],
      ["tile.focus-down", "Foco no pane abaixo", "arrowdown", "down"],
    ] as const
  ).map(([id, label, key, direction]): Command => ({
    id,
    label,
    shortcuts: [{ key, shift: true, alt: true }],
    visible: (ctx) => tilingOn(ctx) && splitShown(ctx.state) !== null,
    enabled: ({ state }) => splitShown(state) !== null,
    run: ({ dispatch }) => dispatch({ type: "tile/focus", direction }),
  })),
  {
    id: "split.swap",
    label: "Trocar os lados da tela dividida",
    visible: ({ state }) => splitShown(state) !== null,
    enabled: ({ state }) => splitShown(state) !== null,
    run: ({ dispatch }) => dispatch({ type: "split/swap" }),
  },
  {
    id: "split.close",
    label: "Desfazer tela dividida",
    visible: ({ state }) => splitShown(state) !== null,
    enabled: ({ state }) => splitShown(state) !== null,
    run: ({ dispatch }) => dispatch({ type: "split/close" }),
  },
  // --- Workspaces (2.0) ---
  {
    id: "workspaces.open",
    label: "Workspaces",
    run: ({ ui }) => ui.openWorkspaces(),
  },
  {
    id: "workspace.new",
    label: "Novo workspace…",
    run: ({ ui }) => ui.openWorkspaces(true),
  },
  {
    id: "workspace.next",
    label: "Próximo workspace",
    shortcuts: [{ key: "arrowdown", alt: true }],
    enabled: ({ state }) => state.workspaces.length > 1,
    run: ({ state, dispatch }) =>
      dispatch({ type: "workspace/switch", id: stepWorkspace(state, 1) }),
  },
  {
    id: "sidepanels.toggle",
    label: ({ state }) =>
      state.prefs.sidebar ? "Ocultar painéis laterais" : "Mostrar painéis laterais",
    run: ({ ui }) => ui.toggleSidebar(),
  },
  {
    id: "ports.open",
    label: "Portas em uso (matar processo, expor por túnel)",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.togglePorts(),
  },
  {
    id: "scratchpad.open",
    label: "Abrir o API Scratchpad",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.openScratchpad(null),
  },
  {
    id: "scratchpad.capture",
    label: "Capturar requisições desta guia no Scratchpad",
    enabled: onDesktopPage,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.openScratchpad(tabId),
  },
  {
    id: "page.inspect",
    label: "Mira de elemento (cores, fonte e classes Tailwind)",
    shortcuts: [{ key: "c", shift: true }],
    // Sempre habilitado no app: fora de um site, a casca explica em vez de não fazer nada.
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.inspect(tabId),
  },
  // 4.8 (Fase 1): DevTools do Chromium encaixado na janela. Ctrl+Shift+C continua sendo
  // a mira; com o DevTools aberto na guia, ela vira o seletor de elemento dele.
  {
    id: "devtools.toggle",
    label: "Ferramentas do desenvolvedor (DevTools)",
    shortcuts: [
      { key: "f12", mod: false },
      { key: "i", shift: true },
    ],
    enabled: onDesktopPage,
    visible: ({ desktop, ui }) => desktop !== null && ui.devtoolsEnabled(),
    run: ({ ui }, tabId) => ui.devtools(tabId, "toggle"),
  },
  {
    id: "devtools.console",
    label: "DevTools: Console",
    shortcuts: [{ key: "j", shift: true }],
    enabled: onDesktopPage,
    visible: ({ desktop, ui }) => desktop !== null && ui.devtoolsEnabled(),
    run: ({ ui }, tabId) => ui.devtools(tabId, "console"),
  },
  {
    id: "devtools.inspect",
    label: "DevTools: selecionar elemento na página",
    enabled: onDesktopPage,
    visible: ({ desktop, ui }) => desktop !== null && ui.devtoolsEnabled(),
    run: ({ ui }, tabId) => ui.devtools(tabId, "inspect"),
  },
  {
    id: "devtools.device",
    label: "DevTools: modo dispositivo (celular e tablet)",
    enabled: onDesktopPage,
    visible: ({ desktop, ui }) => desktop !== null && ui.devtoolsEnabled(),
    run: ({ ui }, tabId) => ui.devtools(tabId, "device"),
  },
  ...(
    [
      ["right", "DevTools: encaixar à direita"],
      ["bottom", "DevTools: encaixar embaixo"],
      ["window", "DevTools: abrir em janela separada"],
    ] as const
  ).map(([side, label]): Command => ({
    id: `devtools.dock-${side}`,
    label,
    visible: ({ desktop, ui }) => desktop !== null && ui.devtoolsEnabled(),
    run: ({ ui }) => ui.devtoolsSide(side),
  })),
  // 4.7: atalhos configuráveis (Configurações > Recursos), por isso sem `shortcuts` aqui.
  {
    id: "colors.eyedropper",
    label: "ColorTools: conta-gotas",
    enabled: onDesktopPage,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.eyedropper(tabId),
  },
  {
    id: "colors.panel",
    label: "ColorTools (paleta, gradiente e histórico)",
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.toggleColors(),
  },
  // 5.5: atalho configurável (Configurações > Recursos).
  {
    id: "cookies.editor",
    label: "Editor de cookies",
    enabled: onDesktopPage,
    visible: ({ desktop, ui }) => desktop !== null && (ui.cookiesEnabled?.() ?? false),
    run: ({ ui }) => ui.toggleCookies?.(),
  },
  {
    id: "pdf.open",
    label: "PDF Tools",
    run: ({ ui }) => ui.openPdfTools(),
  },
  {
    id: "imagem.open",
    label: "Agzos Imagem",
    shortcuts: [{ key: "i", alt: true, mod: true }],
    run: ({ ui }) => ui.openImagem(null),
  },
  {
    // 5.1: biblioteca de vídeos (pastas do computador): só no app.
    id: "videos.open",
    label: "Vídeos",
    visible: ({ desktop }) => desktop !== null,
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Vídeos", url: VIDEOS_URL, kind: "internal" },
      }),
  },
  {
    id: "page-theme.toggle",
    label: "Tema da página: Dark ou Lightning",
    enabled: onDesktopPage,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.togglePageTheme(tabId),
  },
  {
    id: "extensions.open",
    label: "Extensões",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.openExtensions(),
  },
  {
    id: "page.capture",
    label: "Capturar tela (guia, região ou janela)",
    shortcuts: [{ key: "s", shift: true }],
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.capture(),
  },
  {
    id: "page.capture-full",
    label: "Capturar a página inteira",
    shortcuts: [{ key: "f", shift: true, alt: true }],
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }) => ui.captureFullPage(),
  },
  {
    id: "page.reader",
    label: "Modo leitura",
    shortcuts: [{ key: "r", alt: true }],
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.toggleReader(tabId),
  },
  // 5.5: página limpa (esconde anúncios e distrações do site, sem o modo leitura).
  {
    id: "page.clean",
    label: "Página limpa",
    enabled: ({ desktop, ui }) => desktop !== null && ui.readerCleanEnabled?.() === true,
    visible: ({ desktop, ui }) => desktop !== null && ui.readerCleanEnabled?.() === true,
    run: ({ ui }, tabId) => ui.toggleCleanPage?.(tabId),
  },
  // Atalho configurável (Configurações > Recursos, padrão Alt+Shift+T): sem `shortcuts`.
  {
    id: "page.translate",
    label: "Traduzir página / mostrar original",
    enabled: onDesktopPage,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.translatePage(tabId),
  },
  // 5.0: yt-dlp (página, vídeo ou link). Desligado pela flag `ytdlp` some do menu nativo.
  {
    id: "ytdlp.download",
    label: "Baixar vídeo com yt-dlp",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.openYtdlp(tabId),
  },
  {
    id: "ytdlp.downloadNow",
    label: "Baixar agora (yt-dlp)",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.ytdlpQuick(tabId, "now"),
  },
  {
    id: "ytdlp.enqueue",
    label: "Adicionar à fila de downloads",
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.ytdlpQuick(tabId, "queue"),
  },
  // Enviar ao Flix: sendLink e sendMedia usam o alvo do último clique direito na guia (main).
  {
    id: "flix.sendPage",
    label: flixLabel("Enviar página ao Flix"),
    enabled: (ctx, tabId) => onDesktopPage(ctx, tabId) && ctx.ui.flixConfigured(),
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.sendToFlix(tabId, "page"),
  },
  {
    id: "flix.sendLink",
    label: flixLabel("Enviar link ao Flix"),
    enabled: (ctx, tabId) => onDesktopPage(ctx, tabId) && ctx.ui.flixConfigured(),
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.sendToFlix(tabId, "link"),
  },
  {
    id: "flix.sendMedia",
    label: flixLabel("Enviar vídeo ao Flix"),
    enabled: (ctx, tabId) => onDesktopPage(ctx, tabId) && ctx.ui.flixConfigured(),
    visible: ({ desktop }) => desktop !== null,
    run: ({ ui }, tabId) => ui.sendToFlix(tabId, "media"),
  },
  {
    id: "notes.toggle",
    label: "Notas desta página",
    shortcuts: [{ key: "m", shift: true }],
    run: ({ ui }) => ui.toggleNotes(),
  },
  {
    id: "sessions.open",
    label: "Sessões salvas",
    visible: ({ ui }) => ui.sessionsEnabled(),
    enabled: ({ ui }) => ui.sessionsEnabled(),
    run: ({ ui }) => ui.openSavedSessions(),
  },
  {
    id: "sessions.save",
    label: "Salvar as guias desta janela como sessão",
    visible: ({ ui }) => ui.sessionsEnabled(),
    enabled: ({ ui, state }) => ui.sessionsEnabled() && state.tabs.some((tab) => !tab.private),
    run: ({ ui }) => ui.saveSession(),
  },
  {
    id: "ui.statusbar",
    label: ({ state }) =>
      state.prefs.statusBar ? "Ocultar a barra de status" : "Mostrar a barra de status",
    visible: ({ ui }) => ui.statusBarEnabled?.() ?? false,
    enabled: ({ ui }) => ui.statusBarEnabled?.() ?? false,
    run: ({ ui }) => ui.toggleStatusBar?.(),
  },
  {
    // Atalho configurável (Configurações → Atalhos; padrão Ctrl+F11): fica em feature-prefs.
    id: "ui.autohide",
    label: ({ ui }) => (ui.uiHidden?.() ? "Mostrar a interface" : "Ocultar a interface"),
    visible: ({ ui }) => ui.autoHideEnabled?.() ?? false,
    enabled: ({ ui }) => ui.autoHideEnabled?.() ?? false,
    run: ({ ui }) => ui.toggleAutoHide?.(),
  },
  {
    id: "ui.customize",
    label: "Personalizar barra de ferramentas",
    visible: ({ ui }) => ui.toolbarEditorEnabled?.() ?? false,
    enabled: ({ ui }) => ui.toolbarEditorEnabled?.() ?? false,
    run: ({ ui }) => ui.customizeToolbar?.(),
  },
  {
    id: "focus.toggle",
    label: "Foco (Pomodoro e tarefas)",
    visible: ({ ui }) => ui.focusEnabled(),
    enabled: ({ ui }) => ui.focusEnabled(),
    run: ({ ui }) => ui.toggleFocus(),
  },
  {
    id: "focus.timer",
    label: "Iniciar ou pausar o Pomodoro",
    visible: ({ ui }) => ui.focusEnabled(),
    enabled: ({ ui }) => ui.focusEnabled(),
    run: ({ ui }) => ui.toggleFocusTimer(),
  },
  {
    id: "focus.pause",
    label: "Modo pausa",
    // Pausa a mídia de todas as guias e cobre a janela; o mesmo atalho (ou Esc) volta.
    shortcuts: [{ key: "p", alt: true, shift: true }],
    visible: ({ ui }) => ui.focusEnabled(),
    enabled: ({ ui }) => ui.focusEnabled(),
    run: ({ ui }) => ui.togglePauseMode(),
  },
  {
    id: "feeds.open",
    label: "Feeds (RSS, Atom, YouTube e podcasts)",
    visible: ({ ui }) => ui.feedsEnabled?.() ?? false,
    enabled: ({ ui }) => ui.feedsEnabled?.() ?? false,
    run: ({ ui }) => ui.openFeeds?.(),
  },
  {
    id: "feeds.panel",
    label: "Painel de feeds",
    visible: ({ ui }) => ui.feedsEnabled?.() ?? false,
    enabled: ({ ui }) => ui.feedsEnabled?.() ?? false,
    run: ({ ui }) => ui.toggleFeedsPanel?.(),
  },
  {
    id: "calendar.open",
    label: "Agenda (calendário)",
    visible: ({ ui }) => ui.calendarEnabled?.() ?? false,
    enabled: ({ ui }) => ui.calendarEnabled?.() ?? false,
    run: ({ ui }) => ui.openAgenda?.(),
  },
  {
    id: "calendar.panel",
    label: "Painel da agenda (próximos eventos)",
    visible: ({ ui }) => ui.calendarEnabled?.() ?? false,
    enabled: ({ ui }) => ui.calendarEnabled?.() ?? false,
    run: ({ ui }) => ui.toggleAgendaPanel?.(),
  },
  {
    id: "control.open",
    label: "GX Control (CPU, RAM, rede e limpeza)",
    run: ({ ui }) => ui.toggleControl(),
  },
  {
    id: "ai.toggle",
    label: ({ state }) => (state.prefs.aiOpen ? "Fechar o Agzos AI" : "Abrir o Agzos AI"),
    shortcuts: [{ key: "a", shift: true }],
    run: ({ state, dispatch }) =>
      dispatch({ type: "prefs/set", patch: { aiOpen: !state.prefs.aiOpen } }),
  },
  {
    id: "terminal.toggle",
    label: ({ state }) => (state.prefs.terminalOpen ? "Fechar o terminal" : "Abrir o terminal"),
    // Ctrl+Alt+T como nos terminais do Linux (o Ctrl+` é tecla morta no ABNT2).
    shortcuts: [{ key: "t", alt: true }],
    // Shell de verdade só no app (node-pty no processo principal).
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ state, dispatch }) =>
      dispatch({ type: "prefs/set", patch: { terminalOpen: !state.prefs.terminalOpen } }),
  },
  {
    id: "file.open",
    label: "Abrir arquivo…",
    // 4.1.1: HTML, SVG, PDF, imagens, código ou qualquer outro arquivo numa guia.
    shortcuts: [{ key: "o" }],
    enabled: ({ desktop }) => desktop !== null,
    visible: ({ desktop }) => desktop !== null,
    run: ({ desktop }) => void desktop?.filesPick(),
  },
  // 5.0.3: editor de texto e código (Monaco). Abrir arquivos de texto pelo sistema também vai para ele.
  {
    id: "editor.open",
    label: "Editor de texto",
    run: ({ ui }) => ui.openEditor(),
  },
  {
    id: "dial.open",
    label: "Abrir o Discador",
    run: ({ dispatch }) =>
      dispatch({
        type: "nav/open-internal",
        entry: { title: "Discador", url: DIAL_URL, kind: "internal" },
      }),
  },
  {
    id: "workspace.previous",
    label: "Workspace anterior",
    shortcuts: [{ key: "arrowup", alt: true }],
    enabled: ({ state }) => state.workspaces.length > 1,
    run: ({ state, dispatch }) =>
      dispatch({ type: "workspace/switch", id: stepWorkspace(state, -1) }),
  },
];

/** Workspace vizinho do ativo, dando a volta. */
function stepWorkspace(state: BrowserState, delta: 1 | -1) {
  const list = state.workspaces;
  const index = list.findIndex((item) => item.id === state.activeWorkspaceId);
  return list[(index + delta + list.length) % list.length]!.id;
}

const byId = new Map(commands.map((command) => [command.id, command]));

export function commandById(id: string): Command | undefined {
  return byId.get(id as CommandId);
}

export type KeyInput = {
  key: string;
  /** Tecla física (KeyboardEvent.code), reserva quando `key` não é a letra. */
  code?: string;
  ctrl: boolean;
  meta: boolean;
  shift: boolean;
  alt: boolean;
};

/** Mesma regra do main (shortcutKey em electron/main.cjs). */
export function shortcutKey(input: Pick<KeyInput, "key" | "code">): string {
  const key = input.key ?? "";
  if (key.length > 1 || /^[\x21-\x7e]$/.test(key)) return key.toLowerCase();
  const code = /^(?:Key([A-Z])|Digit(\d))$/.exec(input.code ?? "");
  return code ? (code[1] ?? code[2]!).toLowerCase() : key.toLowerCase();
}

/** Forma canônica do atalho ("mod+shift+t"), a mesma de FORWARDED_SHORTCUTS no main. */
export function shortcutCombo(shortcut: Shortcut): string {
  const parts = [];
  if (shortcut.mod !== false) parts.push("mod");
  if (shortcut.alt) parts.push("alt");
  if (shortcut.shift) parts.push("shift");
  parts.push(shortcut.key);
  return parts.join("+");
}

/** Resolve a tecla pressionada para um comando, com os modificadores exatos. */
export function commandForKey(input: KeyInput): Command | undefined {
  const combo = shortcutCombo({
    key: shortcutKey(input),
    shift: input.shift,
    alt: input.alt,
    mod: input.ctrl || input.meta,
  });
  return commands.find((command) =>
    command.shortcuts?.some((shortcut) => shortcutCombo(shortcut) === combo),
  );
}

const KEY_LABELS: Record<string, string> = {
  tab: "Tab",
  pagedown: "PgDn",
  pageup: "PgUp",
  arrowleft: "←",
  arrowright: "→",
  arrowup: "↑",
  arrowdown: "↓",
};

export function shortcutLabel(command: Command, mac: boolean): string | undefined {
  const shortcut = command.shortcuts?.[0];
  if (!shortcut) return undefined;
  const parts = [
    shortcut.mod === false ? null : mac ? "⌘" : "Ctrl",
    shortcut.alt ? (mac ? "⌥" : "Alt") : null,
    shortcut.shift ? "Shift" : null,
    KEY_LABELS[shortcut.key] ?? shortcut.key.toUpperCase(),
  ];
  return parts.filter(Boolean).join(mac ? " " : "+");
}

/** Comando habilitado para o alvo (atalho desabilitado não deve engolir a tecla). */
export function isEnabled(ctx: CommandContext, command: Command, tabId?: number | null) {
  const target = tabId ?? activeTabOf(ctx.state).id;
  return !command.enabled || command.enabled(ctx, target);
}

export function runCommand(
  ctx: CommandContext,
  id: string,
  tabId?: number | null,
  source: CommandSource = "menu",
) {
  const command = commandById(id);
  if (!command) return false;
  const target = tabId ?? activeTabOf(ctx.state).id;
  if (command.enabled && !command.enabled(ctx, target)) return false;
  command.run(ctx, target, source);
  return true;
}

export function labelOf(command: Command, ctx: CommandContext, tabId: number) {
  return typeof command.label === "function" ? command.label(ctx, tabId) : command.label;
}
