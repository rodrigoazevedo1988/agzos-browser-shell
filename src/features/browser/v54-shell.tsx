/**
 * 5.4 (bloco U) na casca: barra de status, "Ocultar a interface" e o modo "Personalizar
 * barra". Fica fora de chrome.tsx só pelo tamanho; o layout continua no fluxo da casca, e
 * a página (guias, tiling, painéis laterais, DevTools) se mede pelo DOM, então encolhe
 * junto com as barras.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { NO_REVEAL, nextReveal, sameReveal, type RevealState } from "./auto-hide";
import type { DesktopBridge } from "./desktop";
import type { FeatureFlags } from "./desktop-v48";
import type { Prefs } from "./store/state";
import type { ToolbarEditing } from "./ui/toolbar-editor";

type Point = { x: number; y: number } | null;

const NO_PIN = Object.freeze({ top: false, left: false, bottom: false });

/** Até onde vai cada faixa da casca agora (px a partir da borda dela). */
function measureExtent() {
  const body = document.querySelector<HTMLElement>(".browser-body");
  const top = body ? Math.max(0, Math.round(body.getBoundingClientRect().top)) : 0;
  let left = 0;
  for (const element of document.querySelectorAll<HTMLElement>(
    ".side-bar, .side-bar-resize, .tabs-rail",
  )) {
    const box = element.getBoundingClientRect();
    if (box.width > 0) left = Math.max(left, Math.round(box.right));
  }
  const status = document.querySelector<HTMLElement>(".status-bar");
  const bottom = status ? Math.round(status.getBoundingClientRect().height) : 0;
  return { top, left, bottom };
}

export function useV54Shell({
  desktop,
  flags,
  prefs,
  setPrefs,
  activeTabId,
  fullscreen,
  pinTop,
  setNotice,
}: {
  desktop: DesktopBridge | null;
  flags: FeatureFlags | null;
  prefs: Prefs;
  setPrefs: (patch: Partial<Prefs>) => void;
  activeTabId: number;
  /** Página em tela cheia (HTML): as barras já saem; nada de bordas. */
  fullscreen: boolean;
  /** Algo aberto a partir da barra de cima (painel, omnibox com sugestões). */
  pinTop: boolean;
  setNotice: (text: string) => void;
}) {
  // Na web não há flags: os três recursos ficam ligados.
  const statusBarEnabled = !desktop || (flags?.status_bar ?? true);
  const autoHideEnabled = !desktop || (flags?.auto_hide_ui ?? true);
  const editorEnabled = !desktop || (flags?.toolbar_editor ?? true);

  // --- Barra de status: carregamento e link sob o cursor, por guia (eventos do main) ---
  const [loadingTabs, setLoadingTabs] = useState<ReadonlySet<number>>(() => new Set());
  const [link, setLink] = useState<{ id: number; url: string } | null>(null);
  useEffect(() => {
    if (!desktop) return;
    return desktop.onTabEvent((event) => {
      if (event.type === "loading") {
        setLoadingTabs((current) => {
          if (current.has(event.id) === event.loading) return current;
          const next = new Set(current);
          if (event.loading) next.add(event.id);
          else next.delete(event.id);
          return next;
        });
      } else if (event.type === "link-hover") {
        setLink(event.url ? { id: event.id, url: event.url } : null);
      }
    });
  }, [desktop]);
  const statusBarShown = statusBarEnabled && prefs.statusBar && !fullscreen;
  const toggleStatusBar = useCallback(
    () => setPrefs({ statusBar: !prefs.statusBar }),
    [prefs.statusBar, setPrefs],
  );
  const zoomTo = useCallback(
    (tabId: number, factor: number) => void desktop?.zoomTo(tabId, factor),
    [desktop],
  );

  // --- Personalizar barra ---
  const [editingOn, setEditingOn] = useState(false);
  useEffect(() => {
    if (!editorEnabled) setEditingOn(false);
  }, [editorEnabled]);
  const editing: ToolbarEditing | null = useMemo(
    () =>
      editingOn && editorEnabled
        ? {
            layout: prefs.toolbarLayout,
            onChange: (toolbarLayout) => setPrefs({ toolbarLayout }),
          }
        : null,
    [editingOn, editorEnabled, prefs.toolbarLayout, setPrefs],
  );
  const startCustomize = useCallback(() => setEditingOn(true), []);
  const endCustomize = useCallback(() => setEditingOn(false), []);

  // --- Ocultar a interface (por janela; não fica salvo) ---
  const [hiddenOn, setHiddenOn] = useState(false);
  const hidden = hiddenOn && autoHideEnabled;
  const [reveal, setReveal] = useState<RevealState>(NO_REVEAL);
  const [omniboxFocused, setOmniboxFocused] = useState(false);
  useEffect(() => {
    if (!autoHideEnabled) setHiddenOn(false);
  }, [autoHideEnabled]);

  const hiddenRef = useRef(hiddenOn);
  hiddenRef.current = hiddenOn;
  const toggleAutoHide = useCallback(() => {
    const on = !hiddenRef.current;
    hiddenRef.current = on;
    setHiddenOn(on);
    setReveal(NO_REVEAL);
    if (on) {
      setNotice(
        "Interface oculta: encoste o mouse numa borda para ver as barras (o mesmo atalho mostra de novo).",
      );
    }
  }, [setNotice]);

  const available = useMemo(
    () => ({
      top: true,
      left: prefs.sidebar || prefs.orientation === "vertical",
      bottom: statusBarShown,
    }),
    [prefs.sidebar, prefs.orientation, statusBarShown],
  );
  const pinned = useMemo(
    () => ({
      top: omniboxFocused || pinTop || editing !== null,
      left: editing !== null,
      bottom: false,
    }),
    [omniboxFocused, pinTop, editing],
  );
  const inputsRef = useRef({ available, pinned });
  inputsRef.current = { available, pinned };

  const onPoint = useCallback((point: Point) => {
    setReveal((current) => {
      // Faixa presa conta como aberta (fica enquanto o ponteiro está nela), mas a trava em
      // si não é guardada: soltou (ex.: saiu do endereço) e o ponteiro está fora, ela some.
      const { available, pinned } = inputsRef.current;
      const next = nextReveal(
        {
          top: current.top || pinned.top,
          left: current.left || pinned.left,
          bottom: current.bottom || pinned.bottom,
        },
        {
          point,
          size: { width: window.innerWidth, height: window.innerHeight },
          extent: measureExtent(),
          available,
          pinned: NO_PIN,
        },
      );
      return sameReveal(current, next) ? current : next;
    });
  }, []);

  const watching = hidden && !fullscreen;
  useEffect(() => {
    if (!watching) {
      setReveal(NO_REVEAL);
      return;
    }
    // Por cima das páginas a casca não recebe o mouse: no app quem segue o cursor é o main.
    const onMove = (event: MouseEvent) => onPoint({ x: event.clientX, y: event.clientY });
    const onLeave = () => onPoint(null);
    window.addEventListener("mousemove", onMove);
    document.documentElement.addEventListener("mouseleave", onLeave);
    let off = () => {};
    if (desktop) {
      off = desktop.onUiPointer(onPoint);
      void desktop.uiPointerWatch(true);
    }
    return () => {
      window.removeEventListener("mousemove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      off();
      void desktop?.uiPointerWatch(false);
    };
  }, [watching, desktop, onPoint]);

  // Foco na barra de endereço (Ctrl+L, clique) mantém a barra de cima à vista.
  useEffect(() => {
    if (!watching) return;
    const inBar = (target: EventTarget | null) =>
      target instanceof Element && target.closest(".toolbar") !== null;
    setOmniboxFocused(inBar(document.activeElement));
    // No focusout o activeElement ainda é o campo: vale para onde o foco vai.
    const onIn = (event: FocusEvent) => setOmniboxFocused(inBar(event.target));
    const onOut = (event: FocusEvent) => setOmniboxFocused(inBar(event.relatedTarget));
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    return () => {
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
    };
  }, [watching]);

  /** Antes de focar a omnibox escondida: a barra entra já (um campo oculto não recebe foco). */
  const beforeOmniboxFocus = useCallback(() => {
    if (watching) flushSync(() => setOmniboxFocused(true));
  }, [watching]);

  const shown: RevealState = {
    top: reveal.top || (watching && pinned.top),
    left: reveal.left || (watching && pinned.left),
    bottom: reveal.bottom,
  };
  const stageClasses = watching
    ? [
        "ui-hidden",
        shown.top && "reveal-top",
        shown.left && "reveal-left",
        shown.bottom && "reveal-bottom",
      ].filter((name): name is string => typeof name === "string")
    : [];
  // Muda quando uma faixa entra ou sai: a página e o dock do DevTools remedem.
  const signature = [
    statusBarShown ? "sb" : "",
    editing ? "ed" : "",
    watching ? `h${shown.top ? "t" : ""}${shown.left ? "l" : ""}${shown.bottom ? "b" : ""}` : "",
  ].join("");

  return {
    statusBarEnabled,
    statusBarShown,
    toggleStatusBar,
    statusLoading: loadingTabs.has(activeTabId),
    statusLink: link && link.id === activeTabId ? link.url : "",
    zoomTo,
    autoHideEnabled,
    hidden,
    toggleAutoHide,
    beforeOmniboxFocus,
    stageClasses,
    signature,
    editorEnabled,
    editing,
    startCustomize,
    endCustomize,
  };
}
