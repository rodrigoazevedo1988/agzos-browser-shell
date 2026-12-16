import {
  AppWindow,
  Blocks,
  Camera,
  ChevronRight,
  CreditCard,
  Download,
  IdCard,
  KeyRound,
  MapPin,
  Settings2,
  History,
  Languages,
  LogOut,
  Maximize2,
  Minus,
  PartyPopper,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquarePlus,
  Star,
  UserRound,
  VenetianMask,
  Sparkles,
  SquareTerminal,
  Layers,
  Timer,
  PanelBottom,
  EyeOff,
  Eye,
  LayoutTemplate,
  Rss,
  CalendarDays,
  LayoutGrid,
  ChevronDown,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { ServiceIcon } from "@/features/account/services-view";
import symbolUrl from "@/assets/agzos-symbol-red.svg";
import type { ClosedMenuItem } from "@/features/browser/closed-tabs";
import type { GroupMenuEntry } from "@/features/browser/tab-groups";
import { GROUP_COLORS } from "@/features/browser/ui/group-colors";
import { BookmarkIcon } from "@/features/browser/ui/bookmark-icon";
import type { HistoryPeriod } from "@/features/history/periods";
import { cn } from "@/lib/utils";

export type AppMenuAction =
  | "tab.new"
  | "window.new"
  | "tab.new-private"
  | "history.open"
  | "downloads.toggle"
  | "bookmarks.manager"
  | "page.find"
  | "page.translate"
  | "page.capture"
  | "ai.toggle"
  | "terminal.toggle"
  | "sessions.open"
  // 5.5: menu › Grupos de abas › Criar novo grupo de abas.
  | "group.create"
  | "focus.toggle"
  // 5.4: personalizar a barra, barra de status e ocultar a interface.
  | "ui.customize"
  | "ui.statusbar"
  | "ui.autohide"
  | "feeds.open"
  | "calendar.open"
  | "settings.open"
  | "account.open"
  // 5.3.0: Senhas e preenchimento automático (seções do Agzos Key e as configurações).
  | "key.manager"
  | "key.cards"
  | "key.addresses"
  | "key.documents"
  | "autofill.settings"
  | "whats-new"
  | "update.install"
  | "app.quit";

type Item = {
  action: AppMenuAction;
  label: string;
  icon: LucideIcon;
  shortcut?: string | undefined;
  hidden?: boolean;
  disabled?: boolean;
  accent?: boolean;
};

type Submenu = "history" | "key" | "groups" | "services";

/** 5.5.8: serviços Agzos do submenu (só dados de exibição). */
export type MenuService = {
  slug: string;
  name: string;
  icon: string | null;
  locked: boolean;
  pinned: boolean;
};

/** 5.5: ação num grupo da lista (aberto nesta janela ou salvo). */
export type TabGroupMenuAction = "focus" | "open" | "close" | "window" | "delete";

/** Pausa do mouse antes de abrir um submenu e antes de fechá-lo (como no Chrome). */
const OPEN_DELAY_MS = 180;
const CLOSE_DELAY_MS = 320;

const enabledItems = (root: HTMLElement | null, selector: string) => [
  ...(root?.querySelectorAll<HTMLElement>(`${selector}:not(:disabled)`) ?? []),
];

/** Setas ↑/↓ entre os itens (em volta), a partir do que tem o foco. */
function moveFocus(items: HTMLElement[], delta: 1 | -1) {
  if (!items.length) return;
  const index = items.indexOf(document.activeElement as HTMLElement);
  const next = index < 0 ? (delta === 1 ? 0 : items.length - 1) : index + delta;
  items[(next + items.length) % items.length]?.focus();
}

/**
 * Menu do "⋯" (como o do Comet/Chrome): o essencial à mão e "Configurações", que abre a
 * página completa (agzos://configuracoes). Setas navegam, Esc fecha. 5.3.0: "Histórico" e
 * "Senhas e preenchimento automático" abrem um submenu ao pausar o mouse ou com → (← e
 * Esc voltam ao menu, que continua aberto).
 */
export function AppMenu({
  desktop,
  isMac,
  appVersion,
  updateReady,
  zoom,
  canZoom,
  canFind,
  dark,
  closed = [],
  historyPeriods = [],
  sessions = false,
  focus = false,
  ui,
  feeds = false,
  calendar = false,
  tabGroups = null,
  onTabGroup,
  services = null,
  onService,
  onAction,
  onReopenClosed,
  onOpenUrl,
  onSubmenu,
  onZoom,
  onFullscreen,
  onToggleDark,
  onClose,
}: {
  desktop: boolean;
  isMac: boolean;
  appVersion: string | null;
  /** Versão baixada esperando reiniciar. */
  updateReady: string | null;
  zoom: number;
  canZoom: boolean;
  canFind: boolean;
  dark: boolean;
  /** 5.3.0: guias e janelas fechadas recentemente (a mais nova primeiro). */
  closed?: ClosedMenuItem[];
  /** 5.3.0: sites mais visitados por período (Hoje, Ontem, Últimos 7 dias, Mais antigo). */
  historyPeriods?: HistoryPeriod[];
  /** 5.3: Sessões salvas e Foco (flags named_sessions e focus_tools). */
  sessions?: boolean;
  focus?: boolean;
  /** 5.4: itens da interface (cada um só com a flag dele) e o estado atual. */
  ui?: {
    customize: boolean;
    statusBar: boolean;
    statusBarOn: boolean;
    autoHide: boolean;
    hidden: boolean;
    autoHideShortcut?: string | undefined;
  };
  /** 5.4: Feeds e Agenda (flags feeds e calendar). */
  feeds?: boolean;
  calendar?: boolean;
  /** 5.5 (tab_groups_v2): Grupos de abas (abertos nesta janela e salvos). */
  tabGroups?: {
    entries: GroupMenuEntry[];
    createShortcut?: string | undefined;
    /** "Mover grupo para nova janela" só no app. */
    canMove: boolean;
  } | null;
  onTabGroup?: (key: string, action: TabGroupMenuAction) => void;
  /** 5.5.8: Serviços Agzos (flag ligada e "Menu" ativo nas Configurações); null esconde. */
  services?: MenuService[] | null;
  /** `slug` vazio com "manage": abre a seção Serviços da Conta Agzos. */
  onService?: (slug: string, action: "open" | "manage") => void;
  onAction: (action: AppMenuAction) => void;
  onReopenClosed?: (index: number) => void;
  onOpenUrl?: (url: string) => void;
  /** Um submenu abriu (a casca lê o histórico só então). */
  onSubmenu?: (id: Submenu) => void;
  onZoom: (direction: -1 | 0 | 1) => void;
  onFullscreen: () => void;
  onToggleDark: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const subRef = useRef<HTMLDivElement | null>(null);
  const timer = useRef<number | null>(null);
  const focusSub = useRef(false);
  const [sub, setSub] = useState<{ id: Submenu; top: number; right: number } | null>(null);
  // 5.5: grupo aberto no submenu Grupos de abas (as ações dele aparecem logo abaixo).
  const [groupOpen, setGroupOpen] = useState<string | null>(null);
  const mod = isMac ? "⌘" : "Ctrl+";
  const shift = isMac ? "⇧" : "Shift+";

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-level="0"]:not(:disabled)')?.focus();
  }, []);

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);

  // Aberto pelo teclado: o foco vai para o primeiro item do submenu.
  useEffect(() => {
    if (!sub || !focusSub.current) return;
    focusSub.current = false;
    subRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus();
  }, [sub]);

  const parentOf = (id: Submenu) =>
    ref.current?.querySelector<HTMLElement>(`[data-submenu="${id}"]`) ?? null;
  const openSub = (id: Submenu, focus: boolean) => {
    clearTimer();
    const rect = parentOf(id)?.getBoundingClientRect();
    if (!rect) return;
    focusSub.current = focus;
    if (sub?.id !== id) onSubmenu?.(id);
    // Abre do lado esquerdo do menu (ele fica colado na borda direita da janela).
    setSub({
      id,
      top: Math.max(8, Math.round(rect.top) - 6),
      right: Math.max(8, Math.round(window.innerWidth - rect.left) + 4),
    });
  };
  const closeSub = (refocus: boolean) => {
    clearTimer();
    const id = sub?.id;
    setSub(null);
    if (refocus && id) parentOf(id)?.focus();
  };
  const later = (work: () => void, ms: number) => {
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      work();
    }, ms);
  };

  const groups: Item[][] = [
    [
      { action: "tab.new", label: "Nova guia", icon: SquarePlus, shortcut: `${mod}T` },
      {
        action: "window.new",
        label: "Nova janela",
        icon: AppWindow,
        shortcut: `${mod}N`,
        hidden: !desktop,
      },
      {
        action: "tab.new-private",
        label: "Nova guia anônima",
        icon: VenetianMask,
        shortcut: `${mod}${shift}N`,
      },
    ],
    [
      {
        action: "downloads.toggle",
        label: "Downloads",
        icon: Download,
        shortcut: `${mod}J`,
        hidden: !desktop,
      },
      {
        action: "bookmarks.manager",
        label: "Favoritos",
        icon: Star,
        shortcut: `${mod}${shift}O`,
      },
      {
        action: "page.find",
        label: "Buscar na página",
        icon: Search,
        shortcut: `${mod}F`,
        hidden: !desktop,
        disabled: !canFind,
      },
      {
        action: "page.translate",
        label: "Traduzir página",
        icon: Languages,
        shortcut: isMac ? "⌥⇧T" : "Alt+Shift+T",
        hidden: !desktop,
        disabled: !canFind,
      },
      {
        action: "page.capture",
        label: "Capturar tela",
        icon: Camera,
        shortcut: `${mod}${shift}S`,
        hidden: !desktop,
      },
    ],
    [
      { action: "ai.toggle", label: "Agzos AI", icon: Sparkles, shortcut: `${mod}${shift}A` },
      {
        action: "terminal.toggle",
        label: "Terminal",
        icon: SquareTerminal,
        shortcut: isMac ? "⌘⌥T" : "Ctrl+Alt+T",
        hidden: !desktop,
      },
      { action: "sessions.open", label: "Sessões salvas", icon: Layers, hidden: !sessions },
      {
        action: "focus.toggle",
        label: "Foco (Pomodoro e tarefas)",
        icon: Timer,
        hidden: !focus,
      },
      { action: "feeds.open", label: "Feeds", icon: Rss, hidden: !feeds },
      { action: "calendar.open", label: "Agenda", icon: CalendarDays, hidden: !calendar },
    ],
    [
      {
        action: "ui.customize",
        label: "Personalizar barra de ferramentas",
        icon: LayoutTemplate,
        hidden: !ui?.customize,
      },
      {
        action: "ui.statusbar",
        label: ui?.statusBarOn ? "Ocultar a barra de status" : "Mostrar a barra de status",
        icon: PanelBottom,
        hidden: !ui?.statusBar,
      },
      {
        action: "ui.autohide",
        label: ui?.hidden ? "Mostrar a interface" : "Ocultar a interface",
        icon: ui?.hidden ? Eye : EyeOff,
        shortcut: ui?.autoHideShortcut,
        hidden: !ui?.autoHide,
      },
    ],
  ];
  const footer: Item[] = [
    {
      action: "update.install",
      label: `Reiniciar para atualizar (${updateReady ?? ""})`,
      icon: RefreshCw,
      hidden: !updateReady,
      accent: true,
    },
    {
      action: "whats-new",
      label: "Novidades desta versão",
      icon: PartyPopper,
      hidden: !desktop || !appVersion,
    },
    { action: "account.open", label: "Conta Agzos", icon: UserRound, hidden: !desktop },
    { action: "settings.open", label: "Configurações", icon: Settings, shortcut: `${mod},` },
    {
      action: "app.quit",
      label: "Sair",
      icon: LogOut,
      hidden: !desktop,
      shortcut: isMac ? "⌘Q" : undefined,
    },
  ];

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    const submenu = target.dataset["submenu"] as Submenu | undefined;
    if (event.key === "ArrowRight" && submenu) {
      event.preventDefault();
      openSub(submenu, true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    if (sub) closeSub(false);
    moveFocus(enabledItems(ref.current, '[data-level="0"]'), event.key === "ArrowDown" ? 1 : -1);
  };

  const onSubKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft" || event.key === "Escape") {
      // Volta ao menu: o Esc não chega a fechar o menu inteiro.
      event.preventDefault();
      event.stopPropagation();
      closeSub(true);
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    event.stopPropagation();
    moveFocus(
      enabledItems(subRef.current, '[role="menuitem"]'),
      event.key === "ArrowDown" ? 1 : -1,
    );
  };

  // Pausar o mouse num item comum fecha o submenu (com a mesma folga do Chrome).
  const hoverPlain = () => {
    if (sub) later(() => setSub(null), CLOSE_DELAY_MS);
    else clearTimer();
  };

  const renderItem = (item: Item) =>
    item.hidden ? null : (
      <button
        key={item.action}
        type="button"
        role="menuitem"
        data-level="0"
        className={cn("app-menu-item", item.accent && "accent")}
        disabled={item.disabled}
        onMouseEnter={hoverPlain}
        onClick={() => {
          onAction(item.action);
          onClose();
        }}
      >
        <item.icon aria-hidden="true" />
        <span>{item.label}</span>
        {item.shortcut && <kbd>{item.shortcut}</kbd>}
      </button>
    );

  const renderParent = (id: Submenu, label: string, Icon: LucideIcon) => (
    <button
      key={id}
      type="button"
      role="menuitem"
      data-level="0"
      data-submenu={id}
      aria-haspopup="menu"
      aria-expanded={sub?.id === id}
      className={cn("app-menu-item app-menu-parent", sub?.id === id && "open")}
      onMouseEnter={() => {
        if (sub?.id === id) clearTimer();
        else later(() => openSub(id, false), OPEN_DELAY_MS);
      }}
      onMouseLeave={() => {
        if (sub?.id === id) later(() => setSub(null), CLOSE_DELAY_MS);
        else clearTimer();
      }}
      // Clique (ou Enter/Espaço) também abre; pelo teclado o foco entra no submenu.
      onClick={(event) => openSub(id, event.detail === 0)}
    >
      <Icon aria-hidden="true" />
      <span>{label}</span>
      <ChevronRight aria-hidden="true" className="app-menu-chevron" />
    </button>
  );

  // Fecha antes de agir: na camada as duas chamadas vão em ordem para a casca, e o painel
  // que a ação abre (o Agzos Key) não é fechado pelo fim do menu.
  const run = (work: () => void) => {
    onClose();
    work();
  };
  const subItem = (
    key: string,
    label: string,
    icon: React.ReactNode,
    onClick: () => void,
    options: { shortcut?: string | undefined; title?: string | undefined; disabled?: boolean } = {},
  ) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      className="app-menu-item"
      title={options.title}
      disabled={options.disabled}
      onClick={() => run(onClick)}
    >
      {icon}
      <span>{label}</span>
      {options.shortcut && <kbd>{options.shortcut}</kbd>}
    </button>
  );

  const keySubmenu = (
    <>
      <div className="app-menu-group first">
        {subItem("key", "Agzos Key", <KeyRound aria-hidden="true" />, () =>
          onAction("key.manager"),
        )}
      </div>
      <div className="app-menu-group">
        {subItem("cards", "Métodos de pagamento", <CreditCard aria-hidden="true" />, () =>
          onAction("key.cards"),
        )}
        {subItem("addresses", "Endereços e contatos", <MapPin aria-hidden="true" />, () =>
          onAction("key.addresses"),
        )}
        {subItem("documents", "Documentos de identificação", <IdCard aria-hidden="true" />, () =>
          onAction("key.documents"),
        )}
      </div>
      <div className="app-menu-group">
        {subItem(
          "autofill",
          "Configurações de preenchimento",
          <Settings2 aria-hidden="true" />,
          () => onAction("autofill.settings"),
        )}
      </div>
    </>
  );

  const favicon = (node: { url: string; icon: string | null; title: string }) => (
    <BookmarkIcon node={node} />
  );
  const historySubmenu = (
    <>
      <div className="app-menu-group first">
        {subItem(
          "history-page",
          "Abrir página de histórico",
          <History aria-hidden="true" />,
          () => onAction("history.open"),
          { shortcut: `${mod}H` },
        )}
      </div>
      <div className="app-menu-group" role="group" aria-label="Guias fechadas recentemente">
        <p className="app-menu-label" aria-hidden="true">
          Guias fechadas recentemente
        </p>
        {closed.length === 0 && (
          <p className="app-menu-empty">Nenhuma guia fechada nesta sessão.</p>
        )}
        {closed.map((item, position) =>
          subItem(
            `closed-${item.index}`,
            item.title,
            item.kind === "window" && !item.favicon ? (
              <AppWindow aria-hidden="true" />
            ) : (
              favicon({ url: item.detail, icon: item.favicon, title: item.title })
            ),
            () => onReopenClosed?.(item.index),
            {
              title: item.detail,
              shortcut: position === 0 ? `${mod}${shift}T` : undefined,
            },
          ),
        )}
      </div>
      {historyPeriods.map((period) => (
        <div className="app-menu-group" role="group" aria-label={period.label} key={period.id}>
          <p className="app-menu-label" aria-hidden="true">
            {period.label}
          </p>
          {period.sites.map((site) =>
            subItem(
              `${period.id}-${site.host}`,
              site.title,
              favicon({ url: site.url, icon: site.icon, title: site.title }),
              () => onOpenUrl?.(site.url),
              { title: `${site.url} · ${site.visits} ${site.visits === 1 ? "visita" : "visitas"}` },
            ),
          )}
        </div>
      ))}
    </>
  );

  const servicesSubmenu = (
    <>
      <div className="app-menu-group first" role="group" aria-label="Serviços Agzos">
        {(services ?? []).map((service) =>
          subItem(
            `svc-${service.slug}`,
            service.locked ? `${service.name} (Premium)` : service.name,
            <ServiceIcon service={service} size={18} />,
            () => onService?.(service.slug, "open"),
            { disabled: service.locked, title: service.pinned ? "Fixado" : undefined },
          ),
        )}
      </div>
      <div className="app-menu-group">
        {subItem("svc-manage", "Gerenciar serviços", <Settings2 aria-hidden="true" />, () =>
          onService?.("", "manage"),
        )}
      </div>
    </>
  );

  const groupAction = (key: string, action: TabGroupMenuAction) =>
    run(() => onTabGroup?.(key, action));
  const groupsSubmenu = (
    <>
      <div className="app-menu-group first">
        {subItem(
          "group-create",
          "Criar novo grupo de abas",
          <SquarePlus aria-hidden="true" />,
          () => onAction("group.create"),
          { shortcut: tabGroups?.createShortcut },
        )}
      </div>
      {tabGroups && tabGroups.entries.length > 0 && (
        <div className="app-menu-group" role="group" aria-label="Seus grupos de abas">
          {tabGroups.entries.map((entry) => {
            const expanded = groupOpen === entry.key;
            const actions: [TabGroupMenuAction, string][] = entry.open
              ? [
                  ["focus", "Ir para o grupo"],
                  ["close", "Fechar grupo"],
                  ...(tabGroups.canMove
                    ? [["window", "Mover grupo para nova janela"] as [TabGroupMenuAction, string]]
                    : []),
                  ["delete", "Excluir grupo"],
                ]
              : [
                  ["open", "Abrir grupo"],
                  ["delete", "Excluir grupo"],
                ];
            const guias = `${entry.count} ${entry.count === 1 ? "guia" : "guias"}`;
            return (
              <div key={entry.key} className={cn("app-menu-tabgroup", expanded && "open")}>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={expanded}
                  className="app-menu-item"
                  title={`${entry.title}: ${guias}${entry.open ? " (aberto)" : " (salvo)"}`}
                  onClick={() => setGroupOpen(expanded ? null : entry.key)}
                >
                  <LayoutGrid
                    aria-hidden="true"
                    style={{ color: GROUP_COLORS[entry.color] }}
                    className="app-menu-group-icon"
                  />
                  <span>{entry.title}</span>
                  <small className="app-menu-group-count">{entry.count}</small>
                  {expanded ? (
                    <ChevronDown aria-hidden="true" className="app-menu-chevron" />
                  ) : (
                    <ChevronRight aria-hidden="true" className="app-menu-chevron" />
                  )}
                </button>
                {expanded && (
                  <div
                    className="app-menu-tabgroup-actions"
                    role="group"
                    aria-label={`Ações de ${entry.title}`}
                  >
                    {actions.map(([action, label]) => (
                      <button
                        key={action}
                        type="button"
                        role="menuitem"
                        className={cn("app-menu-item", action === "delete" && "danger")}
                        onClick={() => groupAction(entry.key, action)}
                      >
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <>
      <div
        ref={ref}
        className="app-menu"
        role="menu"
        aria-label="Menu do Agzos"
        onKeyDown={onKeyDown}
      >
        <div className="app-menu-head">
          <img src={symbolUrl} alt="" />
          <span>
            <strong>Agzos Browser</strong>
            {appVersion && <small>Versão {appVersion}</small>}
          </span>
        </div>
        <div className="app-menu-group">{groups[0]!.map(renderItem)}</div>
        <div className="app-menu-group">
          {renderParent("history", "Histórico", History)}
          {tabGroups && renderParent("groups", "Grupos de abas", LayoutGrid)}
          {services && services.length > 0 && renderParent("services", "Serviços Agzos", Blocks)}
          {renderParent("key", "Senhas e preenchimento automático", KeyRound)}
          {groups[1]!.map(renderItem)}
        </div>
        <div className="app-menu-group">{groups[2]!.map(renderItem)}</div>
        {groups[3]!.some((item) => !item.hidden) && (
          <div className="app-menu-group">{groups[3]!.map(renderItem)}</div>
        )}
        <div className="app-menu-group">
          <div className="app-menu-row">
            <span>Zoom</span>
            <div className="app-menu-zoom">
              <button
                type="button"
                aria-label="Diminuir zoom"
                disabled={!canZoom}
                onClick={() => onZoom(-1)}
              >
                <Minus />
              </button>
              <button
                type="button"
                className="app-menu-zoom-value"
                aria-label="Zoom padrão"
                disabled={!canZoom}
                onClick={() => onZoom(0)}
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="Aumentar zoom"
                disabled={!canZoom}
                onClick={() => onZoom(1)}
              >
                <Plus />
              </button>
              {desktop && (
                <button type="button" aria-label="Tela cheia" onClick={onFullscreen}>
                  <Maximize2 />
                </button>
              )}
            </div>
          </div>
          <label className="app-menu-row">
            <span>Tema escuro</span>
            <button
              type="button"
              role="switch"
              aria-checked={dark}
              aria-label="Tema escuro"
              className={cn("switch", dark && "on")}
              onClick={onToggleDark}
            >
              <i />
            </button>
          </label>
        </div>
        <div className="app-menu-group">{footer.map(renderItem)}</div>
      </div>
      {sub && (
        // Fora do .app-menu: ele rola (overflow) e o submenu precisa sair do lado.
        <div
          ref={subRef}
          className="app-menu app-submenu"
          role="menu"
          aria-label={
            sub.id === "history"
              ? "Histórico"
              : sub.id === "groups"
                ? "Grupos de abas"
                : sub.id === "services"
                  ? "Serviços Agzos"
                  : "Senhas e preenchimento automático"
          }
          style={{ top: sub.top, right: sub.right, maxHeight: `calc(100vh - ${sub.top + 12}px)` }}
          onKeyDown={onSubKeyDown}
          onMouseEnter={clearTimer}
          onMouseLeave={() => later(() => setSub(null), CLOSE_DELAY_MS)}
        >
          {sub.id === "history"
            ? historySubmenu
            : sub.id === "groups"
              ? groupsSubmenu
              : sub.id === "services"
                ? servicesSubmenu
                : keySubmenu}
        </div>
      )}
    </>
  );
}
