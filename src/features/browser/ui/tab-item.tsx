import { Pin, PinOff, VenetianMask, Volume2, VolumeX, X } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";

import symbolUrl from "@/assets/agzos-symbol-red.svg";
import { cn } from "@/lib/utils";

import { volumeBadge } from "@/features/volume/bridge";

import { entryOf } from "../store/selectors";
import type { Tab } from "../types";

export type TabHandlers = {
  /** `event`: Ctrl/⌘ ou Shift no clique marcam a guia (seleção múltipla, 5.3). */
  onActivate: (tab: Tab, event?: MouseEvent) => void;
  onContextMenu: (event: MouseEvent, tab: Tab) => void;
  onTogglePin: (id: number) => void;
  onClose: (id: number) => void;
  /** Mouse parou na guia (prévia). */
  onHoverStart?: (tab: Tab, element: HTMLElement) => void;
  /** Saiu da guia; `immediate` ao clicar ou começar a arrastar. */
  onHoverEnd?: (immediate?: boolean) => void;
  /** 5.5: clique no ícone de som da guia abre o volume dela (flag volume_boost). */
  onVolume?: (tab: Tab, element: HTMLElement) => void;
};

export function TabItem({
  tab,
  active,
  playing,
  hibernated = false,
  dropMark = null,
  confirmingClose,
  handlers,
  groupColor = null,
  inSplit = false,
  selected = false,
  stackId = null,
  dropOnto = false,
  volumeLevel,
}: {
  tab: Tab;
  active: boolean;
  playing: boolean;
  hibernated?: boolean;
  /** Arrastando outra guia: ela cai antes/depois desta. */
  dropMark?: "before" | "after" | null;
  confirmingClose: boolean;
  handlers: TabHandlers;
  /** Cor do grupo da guia (2.0). */
  groupColor?: string | null;
  /** Uma das duas guias da tela dividida. */
  inSplit?: boolean;
  /** 5.3: marcada com Ctrl/Shift+clique. */
  selected?: boolean;
  /** 5.3: pilha da guia (aparece dentro dela: segunda barra ou acordeão). */
  stackId?: number | null;
  /** 5.3: arrastando outra guia parada em cima desta: soltar empilha. */
  dropOnto?: boolean;
  /** 5.5: volume da guia quando não é 100 % (indicador ao lado do ícone de som). */
  volumeLevel?: number | undefined;
}) {
  const entry = entryOf(tab);
  const badge = volumeBadge(volumeLevel);
  const audioIcon =
    tab.muted || volumeLevel === 0 ? (
      <VolumeX aria-hidden="true" className="tab-audio muted" />
    ) : playing || badge ? (
      <Volume2 aria-hidden="true" className="tab-audio" />
    ) : null;
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      title={hibernated ? `${entry.title} (hibernada para economizar memória)` : entry.title}
      // O título some nas fixadas (só o ícone): o nome acessível não pode depender dele.
      aria-label={[
        entry.title,
        tab.pinned && "fixada",
        tab.private && "anônima",
        tab.session && "Session Tab (sessão isolada)",
        playing && !tab.muted && "tocando áudio",
        tab.muted && "sem som",
        badge && `volume ${badge}`,
        hibernated && "hibernada",
      ]
        .filter(Boolean)
        .join(", ")}
      data-tab-id={tab.id}
      data-stack-member={stackId ?? undefined}
      data-selected={selected ? "true" : undefined}
      onClick={(event) => handlers.onActivate(tab, event)}
      // Botão do meio fecha a aba, como em todo navegador.
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        handlers.onClose(tab.id);
      }}
      onContextMenu={(event) => handlers.onContextMenu(event, tab)}
      onMouseEnter={(event) => handlers.onHoverStart?.(tab, event.currentTarget)}
      onMouseLeave={() => handlers.onHoverEnd?.()}
      onPointerDown={() => handlers.onHoverEnd?.(true)}
      className={cn(
        "browser-tab",
        active && "active",
        tab.pinned && "pinned",
        tab.private && "private",
        tab.session && "session-tab",
        hibernated && "hibernated",
        dropMark && `drop-${dropMark}`,
        groupColor && "grouped",
        inSplit && "in-split",
        selected && "selected",
        stackId !== null && "in-stack",
        dropOnto && "drop-onto",
      )}
      style={
        groupColor || tab.session
          ? ({
              ...(groupColor ? { "--group-color": groupColor } : {}),
              ...(tab.session ? { "--session-color": tab.session.color } : {}),
            } as CSSProperties)
          : undefined
      }
      data-session={tab.session?.id}
    >
      {tab.private ? (
        <VenetianMask aria-hidden="true" />
      ) : tab.favicon ? (
        <img
          src={tab.favicon}
          alt=""
          onError={(event) => {
            event.currentTarget.src = symbolUrl;
          }}
        />
      ) : (
        <img src={symbolUrl} alt="" />
      )}
      {tab.pinned && (
        <span className="pin-badge" aria-hidden="true">
          <Pin />
        </span>
      )}
      <span className="tab-title">{entry.title}</span>
      {handlers.onVolume && audioIcon ? (
        <span
          className={cn("tab-volume", (volumeLevel ?? 100) > 100 && "boost")}
          role="button"
          aria-label={`Volume de ${entry.title}${badge ? ` (${badge})` : ""}`}
          title={badge ? `Volume da guia: ${badge}` : "Volume da guia"}
          onClick={(event) => {
            event.stopPropagation();
            handlers.onVolume?.(tab, event.currentTarget);
          }}
        >
          {audioIcon}
          {badge && <span className="tab-volume-level">{badge}</span>}
        </span>
      ) : (
        <>
          {playing && !tab.muted && <Volume2 aria-hidden="true" className="tab-audio" />}
          {tab.muted && <VolumeX aria-hidden="true" className="tab-audio muted" />}
        </>
      )}
      <span
        className="tab-pin"
        role="button"
        aria-label={tab.pinned ? `Desafixar ${entry.title}` : `Fixar ${entry.title}`}
        title={tab.pinned ? "Desafixar aba" : "Fixar aba"}
        onClick={(event) => {
          event.stopPropagation();
          handlers.onTogglePin(tab.id);
        }}
      >
        {tab.pinned ? <PinOff /> : <Pin />}
      </span>
      <span
        className={cn("tab-close", confirmingClose && "confirm")}
        role="button"
        aria-label={`Fechar ${entry.title}`}
        title={tab.pinned ? "Clique novamente para fechar" : undefined}
        onClick={(event) => {
          event.stopPropagation();
          handlers.onClose(tab.id);
        }}
      >
        <X />
      </span>
    </button>
  );
}
