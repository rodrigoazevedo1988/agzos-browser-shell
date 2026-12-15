import {
  ChevronDown,
  Layers,
  LayoutGrid,
  Pin,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  VenetianMask,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import symbolUrl from "@/assets/agzos-symbol-red.svg";

import { entryOf } from "../store/selectors";
import type { StackMode } from "../store/state";
import { isStack, type Tab, type TabGroup } from "../types";
import { GROUP_COLORS } from "./group-colors";
import { TabItem, type TabHandlers } from "./tab-item";

type ListProps = {
  tabs: Tab[];
  activeId: number;
  audioPlaying: number[];
  /** Guias sem página carregada (hibernadas): aparecem esmaecidas. */
  hibernated?: number[];
  confirmingClose: number | null;
  handlers: TabHandlers;
  onNewTab: () => void;
  onNewPrivateTab: () => void;
  /** 4.5: Session Tab (login separado); só no app. */
  onNewSessionTab?: (() => void) | undefined;
  onStripMenu: (event: MouseEvent) => void;
  /** Guia arrastada para antes de `before` (null: fim), na ordem do workspace. */
  onMoveTab: (id: number, before: number | null) => void;
  /** Grupos de guias (2.0): o chip do grupo aparece antes das guias dele. */
  groups?: TabGroup[];
  /** Guias da tela dividida (marcadas na barra). */
  splitIds?: readonly number[] | null;
  onGroupToggle?: (groupId: number) => void;
  onGroupMenu?: (event: MouseEvent, group: TabGroup) => void;
  /** Botão do workspace, no começo da barra. */
  leading?: ReactNode;
  // --- 5.3: pilhas, seleção múltipla e destacar ---
  /** Flag tab_stacks: soltar uma guia parada sobre outra empilha. */
  stacksEnabled?: boolean;
  stackMode?: StackMode;
  /** Guia que representa a pilha (a ativa ou a usada por último). */
  stackLeadOf?: (groupId: number) => Tab | undefined;
  selected?: readonly number[];
  onStackDrop?: (id: number, onto: number) => void;
  onMoveStack?: (groupId: number, before: number | null) => void;
  /** Clique no chip da pilha (duas barras: vai para a guia dela; acordeão: abre/fecha). */
  onStackClick?: (group: TabGroup) => void;
  onStackMenu?: (event: MouseEvent, group: TabGroup) => void;
  /** Arrastou para fora da barra/janela e soltou: `point` em coordenadas da tela. */
  onDetach?: ((target: DragTarget, point: { x: number; y: number }) => void) | undefined;
  /** 5.3: guia arrastada para fora da barra, sobre os panes do tiling. */
  tileDrag?: TileDragHandlers | undefined;
  /** 5.5: volume das guias fora dos 100 % (indicador na guia). */
  volumeLevels?: Record<number, number>;
  /** 5.5 (tab_groups_v2): chip com ícone e contagem e as guias numa moldura da cor. */
  groupsV2?: boolean;
  /** 5.5 (tab_rename): guia com o nome em edição. */
  renamingId?: number | null;
};

export type DragTarget = { kind: "tab"; id: number } | { kind: "stack"; groupId: number };

const DRAG_THRESHOLD = 6;
/** Parado em cima de outra guia por este tempo, soltar empilha (5.3). */
const STACK_DWELL_MS = 450;
/** Distância além da barra (px) a partir da qual a guia é destacada. */
const DETACH_DISTANCE = 48;

/** Distância além da barra a partir da qual o arraste passa a mirar os panes (5.3). */
const TILE_DRAG_MARGIN = 16;

/**
 * 5.3: arrastar uma guia para fora da barra mira o tiling. `move` diz se há um pane sob
 * o ponteiro, `end` solta (true quando a guia foi para o tiling) e `leave` volta à barra.
 * Fora da barra e longe de qualquer pane, soltar destaca a guia para outra janela.
 */
export type TileDragHandlers = {
  move: (id: number, point: { x: number; y: number }) => boolean;
  end: (id: number, commit: boolean) => boolean;
  leave: () => void;
};

type Drop = { id: number; index: number; before: number | null };

type DragOptions = {
  vertical: boolean;
  onMove: (id: number, before: number | null) => void;
  onMoveStack?: ((groupId: number, before: number | null) => void) | undefined;
  onStackDrop?: ((id: number, onto: number) => void) | undefined;
  onDetach?: ((target: DragTarget, point: { x: number; y: number }) => void) | undefined;
  tileDrag?: TileDragHandlers | undefined;
};

/**
 * Arrastar para reordenar (ponteiro, não o drag-and-drop do HTML: sem imagem fantasma e
 * igual no Electron). A guia segue o mouse e uma linha mostra onde ela vai cair; soltar
 * move, Esc cancela. O clique que termina o arraste não ativa a guia.
 * 5.3: parada sobre outra guia, soltar empilha; arrastada para fora da barra (ou da
 * janela), soltar destaca a guia (ou a pilha) para outra janela.
 */
function useTabDrag({
  vertical,
  onMove,
  onMoveStack,
  onStackDrop,
  onDetach,
  tileDrag,
}: DragOptions) {
  const [drop, setDrop] = useState<Drop | null>(null);
  const [onto, setOnto] = useState<number | null>(null);
  const [detaching, setDetaching] = useState(false);
  const suppressClick = useRef(false);
  const options = useRef<DragOptions>({
    vertical,
    onMove,
    onMoveStack,
    onStackDrop,
    onDetach,
    tileDrag,
  });
  options.current = { vertical, onMove, onMoveStack, onStackDrop, onDetach, tileDrag };

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const element = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    // Botões dentro da guia (fechar, fixar) não arrastam.
    if (!element || (event.target as HTMLElement).closest("[data-no-drag], .tab-close, .tab-pin"))
      return;
    const list = event.currentTarget;
    const stackId = element.dataset["stackId"] ? Number(element.dataset["stackId"]) : null;
    const id = Number(element.dataset["tabId"]);
    const target: DragTarget =
      stackId !== null ? { kind: "stack", groupId: stackId } : { kind: "tab", id };
    const pointerId = event.pointerId;
    const start = vertical ? event.clientY : event.clientX;
    let dragging = false;
    let current: Drop | null = null;
    let hover: number | null = null;
    let stackOnto: number | null = null;
    let outside = false;
    // 5.3: fora da barra mirando o tiling; `overPane` quando há um pane sob o ponteiro.
    let tileOut = false;
    let overPane = false;
    let dwellTimer: number | null = null;

    // A pilha arrastada leva junto as guias dela que estiverem à vista (acordeão).
    const isMine = (item: HTMLElement) =>
      item === element || (stackId !== null && item.dataset["stackMember"] === String(stackId));
    const others = () =>
      [...list.querySelectorAll<HTMLElement>('[role="tab"]')].filter((item) => !isMine(item));

    const targetOf = (position: number): Drop => {
      const items = others();
      let index = 0;
      for (const item of items) {
        const rect = item.getBoundingClientRect();
        const middle = vertical ? rect.top + rect.height / 2 : rect.left + rect.width / 2;
        if (position > middle) index += 1;
      }
      const before = items[index] ? Number(items[index]!.dataset["tabId"]) : null;
      return { id, index, before };
    };

    /** Guia sob o ponteiro, no miolo dela: candidata a empilhar (pilha: a que a representa). */
    const ontoAt = (x: number, y: number): number | null => {
      if (target.kind !== "tab" || !options.current.onStackDrop) return null;
      for (const item of others()) {
        const rect = item.getBoundingClientRect();
        const inside = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
        if (!inside) continue;
        const [from, size, at] = vertical ? [rect.top, rect.height, y] : [rect.left, rect.width, x];
        if (at < from + size * 0.25 || at > from + size * 0.75) return null;
        return Number(item.dataset["leadId"] ?? item.dataset["tabId"]);
      }
      return null;
    };

    const isOutside = (x: number, y: number) => {
      if (!options.current.onDetach) return false;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return true;
      const rect = list.getBoundingClientRect();
      return vertical
        ? x > rect.right + DETACH_DISTANCE || x < rect.left - DETACH_DISTANCE
        : y > rect.bottom + DETACH_DISTANCE || y < rect.top - DETACH_DISTANCE;
    };

    const clearDwell = () => {
      if (dwellTimer !== null) window.clearTimeout(dwellTimer);
      dwellTimer = null;
    };

    const finish = (commit: boolean, point?: { x: number; y: number }) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      clearDwell();
      try {
        if (element.hasPointerCapture?.(pointerId)) element.releasePointerCapture(pointerId);
      } catch {
        // Ponteiro já solto.
      }
      element.style.transform = "";
      element.classList.remove("dragging", "detaching");
      if (dragging) {
        suppressClick.current = true;
        window.setTimeout(() => (suppressClick.current = false), 0);
        const opts = options.current;
        const tiled = tileOut ? (opts.tileDrag?.end(id, commit && overPane) ?? false) : false;
        if (tiled) {
          // A guia foi para o tiling.
        } else if (commit && outside && point) opts.onDetach?.(target, point);
        else if (commit && stackOnto !== null && target.kind === "tab") {
          opts.onStackDrop?.(target.id, stackOnto);
        } else if (commit && current) {
          if (target.kind === "stack") opts.onMoveStack?.(target.groupId, current.before);
          else opts.onMove(target.id, current.before);
        }
      }
      setDrop(null);
      setOnto(null);
      setDetaching(false);
    };
    const move = (moveEvent: PointerEvent) => {
      const position = vertical ? moveEvent.clientY : moveEvent.clientX;
      if (!dragging) {
        const cross = vertical
          ? moveEvent.clientX - event.clientX
          : moveEvent.clientY - event.clientY;
        if (Math.abs(position - start) < DRAG_THRESHOLD && Math.abs(cross) < DRAG_THRESHOLD) return;
        dragging = true;
        element.classList.add("dragging");
        // Fora da janela o ponteiro continua chegando aqui (destacar a guia).
        try {
          element.setPointerCapture?.(pointerId);
        } catch {
          // Sem captura: o arraste segue enquanto o ponteiro estiver na janela.
        }
      }
      const offset = position - start;
      element.style.transform = vertical ? `translateY(${offset}px)` : `translateX(${offset}px)`;
      const tiles = target.kind === "tab" ? options.current.tileDrag : undefined;
      const box = list.getBoundingClientRect();
      const away =
        moveEvent.clientX < box.left - TILE_DRAG_MARGIN ||
        moveEvent.clientX > box.right + TILE_DRAG_MARGIN ||
        moveEvent.clientY < box.top - TILE_DRAG_MARGIN ||
        moveEvent.clientY > box.bottom + TILE_DRAG_MARGIN;
      if (away && tiles) {
        tileOut = true;
        overPane = tiles.move(id, { x: moveEvent.clientX, y: moveEvent.clientY });
      } else if (tileOut) {
        tileOut = false;
        overPane = false;
        options.current.tileDrag?.leave();
      }
      // Sobre um pane, soltar vai para o tiling; fora da barra e longe dos panes, destaca.
      outside = !overPane && isOutside(moveEvent.clientX, moveEvent.clientY);
      element.classList.toggle("detaching", outside);
      setDetaching(outside);
      if (outside || overPane) {
        clearDwell();
        hover = null;
        stackOnto = null;
        current = null;
        setOnto(null);
        setDrop(null);
        return;
      }
      // Parada sobre outra guia: depois de um instante, soltar empilha.
      const candidate = ontoAt(moveEvent.clientX, moveEvent.clientY);
      if (candidate === null) {
        clearDwell();
        hover = null;
        if (stackOnto !== null) {
          stackOnto = null;
          setOnto(null);
        }
      } else if (hover !== candidate) {
        clearDwell();
        hover = candidate;
        stackOnto = null;
        setOnto(null);
        dwellTimer = window.setTimeout(() => {
          stackOnto = candidate;
          setOnto(candidate);
          setDrop(null);
        }, STACK_DWELL_MS);
      }
      current = targetOf(position);
      if (stackOnto !== null) return;
      setDrop((previous) =>
        previous?.index === current!.index && previous.before === current!.before
          ? previous
          : current,
      );
    };
    const up = (upEvent: PointerEvent) => finish(true, { x: upEvent.screenX, y: upEvent.screenY });
    const cancel = () => finish(false);
    const key = (keyEvent: globalThis.KeyboardEvent) => {
      if (keyEvent.key !== "Escape" || !dragging) return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      finish(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };

  const onClickCapture = (event: MouseEvent) => {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  return { drop, onto, detaching, dragProps: { onPointerDown, onClickCapture } };
}

/**
 * Teclado na lista de abas (padrão WAI-ARIA de tabs): setas movem o foco, Home/End vão
 * às pontas, Delete fecha a aba focada. Enter/Espaço ativam (é um botão).
 */
function tabsKeyDown(
  event: KeyboardEvent<HTMLElement>,
  vertical: boolean,
  onClose: (id: number) => void,
) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const current = items.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return;
  const next = vertical ? "ArrowDown" : "ArrowRight";
  const previous = vertical ? "ArrowUp" : "ArrowLeft";
  let target: number | null = null;
  if (event.key === next) target = (current + 1) % items.length;
  else if (event.key === previous) target = (current - 1 + items.length) % items.length;
  else if (event.key === "Home") target = 0;
  else if (event.key === "End") target = items.length - 1;
  else if (event.key === "Delete") {
    // A pilha não fecha pelo Delete (fechar a pilha fica no menu dela).
    if (items[current]!.dataset["stackId"]) return;
    event.preventDefault();
    const id = Number(items[current]!.dataset["tabId"]);
    (items[current + 1] ?? items[current - 1])?.focus();
    onClose(id);
    return;
  }
  if (target === null) return;
  event.preventDefault();
  items[target]!.focus();
}

type DragView = { drop: Drop | null; onto: number | null };

function dropMarkOf(tabs: Tab[], tab: Tab, drop: Drop | null) {
  if (!drop || drop.id === tab.id) return null;
  if (drop.before === tab.id) return "before" as const;
  return drop.before === null && tab === lastOther(tabs, drop.id) ? ("after" as const) : null;
}

function renderTabs(props: ListProps, view: DragView, vertical: boolean) {
  const {
    tabs,
    activeId,
    audioPlaying,
    hibernated = [],
    confirmingClose,
    handlers,
    groups = [],
    splitIds = null,
    onGroupToggle,
    onGroupMenu,
    stackMode = "two-level",
    stackLeadOf,
    selected = [],
    volumeLevels,
    groupsV2 = false,
    renamingId = null,
  } = props;
  const { drop, onto } = view;
  const byId = new Map(groups.map((group) => [group.id, group]));
  const items: ReactNode[] = [];
  let previous: number | undefined;
  const item = (tab: Tab, group: TabGroup | undefined, stackId: number | null) => (
    <TabItem
      key={tab.id}
      tab={tab}
      active={tab.id === activeId}
      playing={audioPlaying.includes(tab.id)}
      hibernated={hibernated.includes(tab.id)}
      confirmingClose={confirmingClose === tab.id}
      handlers={handlers}
      groupColor={group ? GROUP_COLORS[group.color] : null}
      inSplit={splitIds?.includes(tab.id) ?? false}
      selected={selected.includes(tab.id)}
      stackId={stackId}
      volumeLevel={volumeLevels?.[tab.id]}
      dropOnto={onto === tab.id}
      dropMark={dropMarkOf(tabs, tab, drop)}
      renaming={renamingId === tab.id}
    />
  );
  // 5.5: grupos 2.0. As guias seguidas de um grupo ficam numa moldura com o chip na frente.
  if (groupsV2) {
    let frame: { group: TabGroup; children: ReactNode[] } | null = null;
    const flush = () => {
      if (!frame) return;
      const { group, children } = frame;
      const count = tabs.filter((tab) => tab.groupId === group.id).length;
      items.push(
        <div
          key={`frame-${group.id}`}
          className={cn("tab-group-frame", group.collapsed && "collapsed")}
          style={{ "--group-color": GROUP_COLORS[group.color] } as CSSProperties}
          data-group-frame={group.id}
        >
          <GroupChip
            group={group}
            count={count}
            onToggle={() => onGroupToggle?.(group.id)}
            onMenu={(event) => onGroupMenu?.(event, group)}
          />
          {children}
        </div>,
      );
      frame = null;
    };
    for (const tab of tabs) {
      const group = tab.groupId !== undefined ? byId.get(tab.groupId) : undefined;
      if (!group) {
        flush();
        items.push(item(tab, undefined, null));
        continue;
      }
      if (frame?.group.id !== group.id) {
        flush();
        frame = { group, children: [] };
      }
      // Recolhido: só o chip (a guia ativa continua à vista).
      if (!group.collapsed || tab.id === activeId) frame.children.push(item(tab, group, null));
    }
    flush();
    return items;
  }
  for (const tab of tabs) {
    const group = tab.groupId !== undefined ? byId.get(tab.groupId) : undefined;
    if (group && isStack(group)) {
      const members = tabs.filter((member) => member.groupId === group.id);
      const activeInside = members.some((member) => member.id === activeId);
      // Acordeão aberto (ou, na vertical, a pilha da guia ativa): as guias logo abaixo.
      const expanded = stackMode === "accordion" ? !group.collapsed : vertical && activeInside;
      if (group.id !== previous) {
        const lead = stackLeadOf?.(group.id) ?? members[0]!;
        items.push(
          <StackChip
            key={`stack-${group.id}`}
            group={group}
            lead={lead}
            firstId={members[0]!.id}
            count={members.length}
            active={activeInside}
            expanded={expanded}
            accordion={stackMode === "accordion"}
            dropOnto={onto === lead.id}
            dropMark={dropMarkOf(tabs, members[0]!, drop)}
            onClick={() => props.onStackClick?.(group)}
            onMenu={(event) => props.onStackMenu?.(event, group)}
          />,
        );
      }
      previous = group.id;
      if (expanded) items.push(item(tab, group, group.id));
      continue;
    }
    if (group && group.id !== previous) {
      items.push(
        <button
          key={`group-${group.id}`}
          type="button"
          className={cn("tab-group-chip", group.collapsed && "collapsed", !group.title && "dot")}
          style={{ "--group-color": GROUP_COLORS[group.color] } as CSSProperties}
          data-group-id={group.id}
          aria-expanded={!group.collapsed}
          aria-label={`Grupo ${group.title || "sem nome"}${group.collapsed ? ", recolhido" : ""}`}
          title={`${group.title || "Grupo"}: clique para ${group.collapsed ? "abrir" : "recolher"}, botão direito para editar`}
          onClick={() => onGroupToggle?.(group.id)}
          onContextMenu={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onGroupMenu?.(event, group);
          }}
        >
          {group.title && <span>{group.title}</span>}
        </button>,
      );
    }
    previous = group?.id;
    // Grupo recolhido: só o chip (a guia ativa continua à vista).
    if (group?.collapsed && tab.id !== activeId) continue;
    items.push(item(tab, group, null));
  }
  return items;
}

/**
 * 5.5: chip do grupo (como no Comet): ícone na cor do grupo, o nome (se "Sempre mostrar
 * nome do grupo") e, recolhido, quantas guias tem. Clique recolhe/abre; botão direito (ou
 * Shift+F10) abre o menu do grupo. Na barra vertical recolhida fica só o ícone com a
 * contagem, e o nome vai para a dica.
 */
function GroupChip({
  group,
  count,
  onToggle,
  onMenu,
}: {
  group: TabGroup;
  count: number;
  onToggle: () => void;
  onMenu: (event: MouseEvent) => void;
}) {
  const name = group.title.trim();
  const showName = Boolean(name) && !group.hideName;
  const guias = `${count} ${count === 1 ? "guia" : "guias"}`;
  return (
    <button
      type="button"
      className={cn(
        "tab-group-chip v2",
        group.collapsed && "collapsed",
        !showName && "no-name",
        group.pinned && "pinned",
      )}
      style={{ "--group-color": GROUP_COLORS[group.color] } as CSSProperties}
      data-group-id={group.id}
      aria-expanded={!group.collapsed}
      aria-label={`Grupo ${name || "sem nome"}, ${guias}${group.collapsed ? ", recolhido" : ""}`}
      title={`${name || "Grupo sem nome"} (${guias}): clique para ${group.collapsed ? "abrir" : "recolher"}, botão direito para o menu`}
      onClick={onToggle}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onMenu(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
          event.preventDefault();
          onMenu(event as unknown as MouseEvent);
        }
      }}
    >
      <span className="group-avatar" aria-hidden="true">
        <LayoutGrid />
        {group.collapsed && <span className="group-count">{count}</span>}
      </span>
      {showName && <span className="group-name">{name}</span>}
      {group.pinned && <Pin aria-hidden="true" className="group-pin" />}
    </button>
  );
}

/**
 * 5.3: a pilha na barra, como uma guia só: ícone e título da guia que a representa, o
 * nome da pilha e quantas guias tem. Arrastar leva a pilha inteira.
 */
function StackChip({
  group,
  lead,
  firstId,
  count,
  active,
  expanded,
  accordion,
  dropOnto,
  dropMark,
  onClick,
  onMenu,
}: {
  group: TabGroup;
  lead: Tab;
  firstId: number;
  count: number;
  active: boolean;
  expanded: boolean;
  accordion: boolean;
  dropOnto: boolean;
  dropMark: "before" | "after" | null;
  onClick: () => void;
  onMenu: (event: MouseEvent) => void;
}) {
  const entry = entryOf(lead);
  const name = group.title || "Pilha";
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      aria-expanded={accordion ? expanded : undefined}
      aria-label={`Pilha ${name}, ${count} ${count === 1 ? "guia" : "guias"}${active ? `, ${entry.title}` : ""}`}
      title={`${name} (${count}): ${entry.title}`}
      data-tab-id={firstId}
      data-stack-id={group.id}
      // O balão de renomear (o mesmo do grupo) se ancora no chip por este atributo.
      data-group-id={group.id}
      data-lead-id={lead.id}
      className={cn(
        "browser-tab tab-stack",
        active && "active",
        expanded && "expanded",
        dropOnto && "drop-onto",
        dropMark && `drop-${dropMark}`,
      )}
      style={{ "--group-color": GROUP_COLORS[group.color] } as CSSProperties}
      onClick={onClick}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onMenu(event);
      }}
    >
      <span className="stack-icon" aria-hidden="true">
        <img
          src={lead.favicon && !lead.private ? lead.favicon : symbolUrl}
          alt=""
          onError={(event) => {
            event.currentTarget.src = symbolUrl;
          }}
        />
      </span>
      <span className="tab-title">
        <span className="stack-name">{name}</span>
        <span className="stack-lead">{entry.title}</span>
      </span>
      <span className="stack-count" aria-hidden="true">
        {count}
      </span>
      {accordion && (
        <ChevronDown aria-hidden="true" className={cn("stack-chevron", expanded && "open")} />
      )}
    </button>
  );
}

/**
 * 5.3: segunda barra (modo duas barras, guias na horizontal): as guias da pilha da guia
 * ativa, logo abaixo da barra principal. Arrastar reordena dentro da pilha; para fora,
 * destaca a guia.
 */
export function StackBar({
  group,
  members,
  activeId,
  audioPlaying,
  hibernated = [],
  confirmingClose,
  handlers,
  selected = [],
  onReorder,
  onNewTab,
  onMenu,
  onDetach,
  volumeLevels,
}: {
  group: TabGroup;
  members: Tab[];
  activeId: number;
  audioPlaying: number[];
  hibernated?: number[];
  confirmingClose: number | null;
  handlers: TabHandlers;
  selected?: readonly number[];
  onReorder: (id: number, before: number | null) => void;
  onNewTab: () => void;
  /** 5.5: volume das guias fora dos 100 %. */
  volumeLevels?: Record<number, number>;
  onMenu: (event: MouseEvent) => void;
  onDetach?: ((target: DragTarget, point: { x: number; y: number }) => void) | undefined;
}) {
  const { drop, detaching, dragProps } = useTabDrag({
    vertical: false,
    onMove: onReorder,
    onDetach,
  });
  const name = group.title || "Pilha";
  return (
    <div
      className="stack-bar"
      style={{ "--group-color": GROUP_COLORS[group.color] } as CSSProperties}
    >
      <button
        type="button"
        className="stack-bar-name"
        title={`${name}: renomear, hibernar, mover ou desfazer`}
        aria-label={`Ações da pilha ${name}`}
        onClick={onMenu}
        onContextMenu={(event) => {
          event.preventDefault();
          onMenu(event);
        }}
      >
        <Layers aria-hidden="true" />
        <span>{name}</span>
      </button>
      <div
        {...dragProps}
        className={cn("stack-bar-tabs", drop && "reordering", detaching && "detaching")}
        role="tablist"
        aria-label={`Guias da pilha ${name}`}
        onKeyDown={(event) => tabsKeyDown(event, false, handlers.onClose)}
      >
        {members.map((tab) => (
          <TabItem
            key={tab.id}
            tab={tab}
            active={tab.id === activeId}
            playing={audioPlaying.includes(tab.id)}
            hibernated={hibernated.includes(tab.id)}
            confirmingClose={confirmingClose === tab.id}
            handlers={handlers}
            selected={selected.includes(tab.id)}
            stackId={group.id}
            volumeLevel={volumeLevels?.[tab.id]}
            dropMark={dropMarkOf(members, tab, drop)}
          />
        ))}
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={onNewTab}
        title="Nova guia nesta pilha"
        aria-label="Nova guia nesta pilha"
        className="new-tab"
      >
        <Plus />
      </Button>
    </div>
  );
}

function lastOther(tabs: Tab[], id: number) {
  const others = tabs.filter((tab) => tab.id !== id);
  return others[others.length - 1];
}

function dragOptions(props: ListProps, vertical: boolean): DragOptions {
  return {
    vertical,
    onMove: props.onMoveTab,
    onMoveStack: props.onMoveStack,
    onStackDrop: props.stacksEnabled ? props.onStackDrop : undefined,
    onDetach: props.onDetach,
    tileDrag: props.tileDrag,
  };
}

/** Rola a fileira só o necessário para a aba caber inteira. Não usa scrollIntoView: ele
 *  rolaria o pai também. */
function keepTabInView(box: HTMLElement, tab: HTMLElement) {
  const boxRect = box.getBoundingClientRect();
  const tabRect = tab.getBoundingClientRect();
  const left = tabRect.left - boxRect.left + box.scrollLeft;
  const right = left + tabRect.width;
  if (left < box.scrollLeft) box.scrollLeft = left;
  else if (right > box.scrollLeft + box.clientWidth) box.scrollLeft = right - box.clientWidth;
}

// Duração da transição de largura da aba no hover (flex/min-width, cerca de 0,24 s) com folga.
const HOVER_GROW_MS = 400;

export function TabStrip(props: ListProps) {
  const { drop, onto, detaching, dragProps } = useTabDrag(dragOptions(props, false));
  const scroller = useRef<HTMLDivElement | null>(null);
  const growFrame = useRef(0);
  // 5.0.1: com muitas abas a fileira rola por dentro (os botões de nova aba ficam à mão) e a
  // aba ativa volta à vista ao trocar.
  useEffect(() => {
    const box = scroller.current;
    const tab = box?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (box && tab) keepTabInView(box, tab);
  }, [props.activeId]);
  useEffect(() => () => cancelAnimationFrame(growFrame.current), []);
  // 5.5.5: no hover a aba volta à largura cheia (e só então mostra o fechar). Com a fileira
  // rolando, a última aba crescia para fora da área visível e o x ficava cortado; segue o
  // crescimento e rola junto. A aba continua sob o cursor, pois cresce do lado do x.
  const followHoverGrow = (event: MouseEvent<HTMLDivElement>) => {
    const box = event.currentTarget;
    if (box.scrollWidth <= box.clientWidth) return;
    const tab = (event.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    if (!tab || !box.contains(tab)) return;
    cancelAnimationFrame(growFrame.current);
    const until = performance.now() + HOVER_GROW_MS;
    const step = () => {
      keepTabInView(box, tab);
      if (performance.now() < until) growFrame.current = requestAnimationFrame(step);
    };
    growFrame.current = requestAnimationFrame(step);
  };
  return (
    <div
      {...dragProps}
      className={cn("tabs", drop && "reordering", detaching && "detaching")}
      role="tablist"
      aria-label="Abas abertas"
      onContextMenu={props.onStripMenu}
      onKeyDown={(event) => tabsKeyDown(event, false, props.handlers.onClose)}
      // Duplo clique no espaço vazio da barra abre uma aba nova.
      onDoubleClick={(event) => {
        const target = event.target as HTMLElement;
        if (target === event.currentTarget || target.classList.contains("tabs-scroll")) {
          props.onNewTab();
        }
      }}
    >
      <div
        ref={scroller}
        className="tabs-scroll"
        onMouseOver={followHoverGrow}
        // Roda do mouse sobre a fileira anda de lado (só quando há o que rolar).
        onWheel={(event) => {
          const box = event.currentTarget;
          if (box.scrollWidth <= box.clientWidth || Math.abs(event.deltaY) < Math.abs(event.deltaX))
            return;
          box.scrollLeft += event.deltaY;
        }}
      >
        {props.leading}
        {renderTabs(props, { drop, onto }, false)}
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={props.onNewTab}
        title="Nova aba (Ctrl/⌘ T)"
        aria-label="Nova aba"
        className="new-tab"
      >
        <Plus />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={props.onNewPrivateTab}
        title="Nova aba anônima"
        aria-label="Nova aba anônima"
        className="new-tab"
      >
        <VenetianMask />
      </Button>
      {props.onNewSessionTab && (
        <Button
          variant="ghost"
          size="icon"
          onClick={props.onNewSessionTab}
          title="Nova Session Tab: login separado só nesta guia (Ctrl/⌘ Alt N)"
          aria-label="Nova Session Tab"
          className="new-tab session-new"
        >
          <Layers />
        </Button>
      )}
    </div>
  );
}

/** Barra recolhida: pausar o mouse sobre ela abre uma espiada (sem mudar a preferência). */
const PEEK_OPEN_MS = 260;
const PEEK_CLOSE_MS = 320;

export function TabRail({
  collapsed,
  onToggleCollapsed,
  ...props
}: ListProps & { collapsed: boolean; onToggleCollapsed: () => void }) {
  const [peek, setPeek] = useState(false);
  const timer = useRef<number | null>(null);
  const schedule = (open: boolean) => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setPeek(open), open ? PEEK_OPEN_MS : PEEK_CLOSE_MS);
  };
  useEffect(() => {
    setPeek(false);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [collapsed]);
  const expanded = !collapsed || peek;
  const { drop, onto, detaching, dragProps } = useTabDrag(dragOptions(props, true));

  return (
    <aside
      className={cn("tabs-rail", collapsed && "collapsed", peek && "peek")}
      onContextMenu={props.onStripMenu}
      onMouseEnter={() => collapsed && schedule(true)}
      onMouseLeave={() => collapsed && schedule(false)}
    >
      <div className="rail-head">
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleCollapsed}
          title={collapsed ? "Expandir barra de guias" : "Recolher barra de guias"}
          aria-label="Alternar barra de guias"
          className="rail-toggle"
        >
          {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </Button>
        {expanded && (
          <>
            {props.leading ?? <span className="rail-title">Guias</span>}
            <div className="rail-actions">
              <Button
                variant="ghost"
                size="icon"
                onClick={props.onNewTab}
                title="Nova aba (Ctrl/⌘ T)"
                aria-label="Nova aba"
              >
                <Plus />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={props.onNewPrivateTab}
                title="Nova aba anônima"
                aria-label="Nova aba anônima"
              >
                <VenetianMask />
              </Button>
              {props.onNewSessionTab && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={props.onNewSessionTab}
                  title="Nova Session Tab: login separado só nesta guia"
                  aria-label="Nova Session Tab"
                >
                  <Layers />
                </Button>
              )}
            </div>
          </>
        )}
      </div>
      <div
        {...dragProps}
        className={cn("rail-tabs", drop && "reordering", detaching && "detaching")}
        role="tablist"
        aria-label="Abas verticais"
        aria-orientation="vertical"
        onKeyDown={(event) => tabsKeyDown(event, true, props.handlers.onClose)}
        onDoubleClick={(event) => {
          if (event.target === event.currentTarget) props.onNewTab();
        }}
      >
        {renderTabs(props, { drop, onto }, true)}
      </div>
    </aside>
  );
}
