/**
 * Volume por guia na casca (5.5): guarda o resumo que o main manda de cada página
 * (`agzos:volume`), monta o indicador das guias, o botão da barra e o painel da camada.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";
import type { PanelSpec } from "@/features/browser/overlay/panels";

import { VOLUME_DEFAULT, clampVolume, type VolumeItem } from "./bridge";
import "./volume.css";

type Rect = { x: number; y: number; width: number; height: number };
export type VolumePanelKind = "volume";

/** Intervalo mínimo entre dois envios do slider para a mesma página. */
const SEND_EVERY_MS = 60;
/** Largura do painel (volume.css). */
const PANEL_WIDTH = 340;

export function useVolumeShell({
  desktop,
  enabled,
  panel,
  setPanel,
  activeTabId,
  activePlaying,
  activeMuted,
  activeIsPage,
}: {
  desktop: DesktopBridge | null;
  /** Flag volume_boost. */
  enabled: boolean;
  panel: string | null;
  setPanel: (kind: VolumePanelKind | null) => void;
  activeTabId: number;
  activePlaying: boolean;
  activeMuted: boolean;
  activeIsPage: boolean;
}) {
  const on = Boolean(desktop?.onVolume) && enabled;
  const [items, setItems] = useState<Record<number, VolumeItem>>({});
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [panelTab, setPanelTab] = useState<number | null>(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const open = panel === "volume" && on;

  const upsert = useCallback((item: VolumeItem) => {
    setItems((current) => ({ ...current, [item.contentsId]: item }));
  }, []);

  useEffect(() => {
    if (!desktop?.onVolume || !enabled) return;
    return desktop.onVolume((payload) => {
      if ("gone" in payload) {
        setItems(({ [payload.contentsId]: _gone, ...rest }) => rest);
        return;
      }
      upsert(payload);
    });
  }, [desktop, enabled, upsert]);

  // Painel aberto: a guia escolhida (mesmo sem tocar) e o que está tocando agora.
  const targetTab = panelTab ?? activeTabId;
  useEffect(() => {
    if (!open || !desktop) return;
    let alive = true;
    void desktop
      .volumeGet(targetTab)
      .then((item) => {
        if (alive && item) upsert(item);
      })
      .catch(() => {});
    void desktop
      .volumeList()
      .then((result) => {
        if (!alive) return;
        setItems((current) => {
          const next = { ...current };
          for (const item of result.items) next[item.contentsId] = item;
          return next;
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, desktop, targetTab, upsert]);

  // Envio do slider com ritmo limitado (o último valor sempre chega).
  const pending = useRef(new Map<number, { level: number; timer: number | null; at: number }>());
  const send = useCallback(
    (target: number, level: number) => {
      if (!desktop) return;
      const clean = clampVolume(level);
      setItems((current) =>
        current[target] ? { ...current, [target]: { ...current[target], level: clean } } : current,
      );
      const slot = pending.current.get(target) ?? { level: clean, timer: null, at: 0 };
      slot.level = clean;
      pending.current.set(target, slot);
      if (slot.timer !== null) return;
      const flush = () => {
        slot.timer = null;
        slot.at = Date.now();
        void desktop
          .volumeSet(target, slot.level)
          .then((item) => {
            if (item && !pending.current.get(target)?.timer) upsert(item);
          })
          .catch(() => {});
      };
      const wait = SEND_EVERY_MS - (Date.now() - slot.at);
      if (wait <= 0) flush();
      else slot.timer = window.setTimeout(flush, wait);
    },
    [desktop, upsert],
  );

  const all = Object.values(items);
  const tabItem = (tabId: number) => all.find((item) => item.tabId === tabId) ?? null;
  const current = open ? tabItem(targetTab) : null;
  const others = open
    ? all.filter(
        (item) => item.audible && item.contentsId !== current?.contentsId && item.title !== "",
      )
    : [];

  /** Nível de cada guia desta janela (o indicador da guia só aparece fora dos 100 %). */
  const levels: Record<number, number> = {};
  if (on) {
    for (const item of all) {
      if (item.tabId !== null && item.level !== VOLUME_DEFAULT) levels[item.tabId] = item.level;
    }
  }

  const toggle = useCallback(
    (rect: Rect | null, tabId: number | null = null) => {
      if (!on) return;
      if (panelRef.current === "volume" && (tabId === null || tabId === panelTab)) {
        setPanel(null);
        return;
      }
      setAnchor(rect);
      setPanelTab(tabId);
      setPanel("volume");
    },
    [on, panelTab, setPanel],
  );

  const activeLevel = tabItem(activeTabId)?.level ?? VOLUME_DEFAULT;
  const urlButton =
    on && activeIsPage && (activePlaying || activeMuted || activeLevel !== VOLUME_DEFAULT)
      ? {
          open,
          level: activeLevel,
          muted: activeMuted,
          onToggle: (rect: Rect) => toggle(rect),
        }
      : null;

  const spec: PanelSpec | null =
    open && desktop
      ? {
          kind: "volume",
          key: "volume",
          props: {
            // Alinha à direita do ícone, sem sair da janela (a guia pode estar bem à esquerda).
            right: anchor
              ? Math.max(
                  8,
                  Math.min(
                    window.innerWidth - PANEL_WIDTH - 8,
                    Math.round(window.innerWidth - anchor.x - anchor.width),
                  ),
                )
              : 12,
            top: anchor ? Math.round(anchor.y + anchor.height + 6) : 52,
            current,
            others,
            onSet: send,
            onMute: (target, muted) => {
              setItems((now) =>
                now[target] ? { ...now, [target]: { ...now[target], muted } } : now,
              );
              void desktop.volumeMute(target, muted);
            },
            onRemember: (target, remember) => {
              setItems((now) =>
                now[target] ? { ...now, [target]: { ...now[target], remembered: remember } } : now,
              );
              void desktop
                .volumeRemember(target, remember)
                .then(() => desktop.volumeGet(targetTab).then((item) => item && upsert(item)));
            },
            onFocus: (target) => {
              void desktop.volumeFocus(target);
              setPanel(null);
            },
            onClose: () => setPanel(null),
          },
        }
      : null;

  return { enabled: on, levels, urlButton, spec, toggle };
}
