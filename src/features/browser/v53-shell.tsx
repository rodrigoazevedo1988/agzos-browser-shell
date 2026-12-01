/**
 * 5.3 na casca: Sessões salvas (agzos://sessoes) e Foco (Pomodoro, modo pausa e tarefas).
 * Fica fora de chrome.tsx só pelo tamanho.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";

import { initFocus, focusActions } from "@/features/focus/store";
import {
  SAVED_SESSIONS_TITLE,
  SAVED_SESSIONS_URL,
  addSession,
  defaultSessionName,
  newSavedSessionId,
  savedWindowOf,
  type SavedWindow,
} from "@/features/sessions/model";
import type { SessionOpenMode } from "@/features/sessions/page";
import { updateSavedSessions } from "@/features/sessions/store";

import type { DesktopBridge } from "./desktop";
import type { FeatureFlags } from "./desktop-v48";
import type { BrowserAction } from "./store/reducer";
import type { BrowserState } from "./store/state";

export function useV53Shell({
  desktop,
  flags,
  state,
  dispatch,
  setNotice,
  openInternal,
  closeOtherDocks,
  otherDockOpen,
}: {
  desktop: DesktopBridge | null;
  flags: FeatureFlags | null;
  state: BrowserState;
  dispatch: Dispatch<BrowserAction>;
  setNotice: (text: string) => void;
  openInternal: (url: string, title: string) => void;
  /** Notas e Agzos AI dividem o lado direito com o Foco: abrir um fecha os outros. */
  closeOtherDocks: () => void;
  otherDockOpen: boolean;
}) {
  // Na web não há flags: os dois recursos ficam ligados.
  const sessionsEnabled = !desktop || (flags?.named_sessions ?? true);
  const focusEnabled = !desktop || (flags?.focus_tools ?? true);

  useEffect(() => {
    if (focusEnabled) initFocus();
  }, [focusEnabled]);

  const stateRef = useRef(state);
  stateRef.current = state;

  const saveSession = useCallback(() => {
    const current = stateRef.current;
    const window = savedWindowOf(current);
    if (!window) {
      setNotice("Não há guias para salvar (guias anônimas não entram).");
      return;
    }
    const now = Date.now();
    const name = defaultSessionName(now);
    void updateSavedSessions((library) =>
      addSession(library, { id: newSavedSessionId(), name, now, windows: [window] }),
    ).then((saved) =>
      setNotice(
        saved
          ? `Sessão "${name}" salva. Renomeie em Sessões salvas.`
          : "Não foi possível salvar a sessão.",
      ),
    );
  }, [setNotice]);

  const openSavedSessions = useCallback(
    () => openInternal(SAVED_SESSIONS_URL, SAVED_SESSIONS_TITLE),
    [openInternal],
  );

  /** "Abrir em nova janela" (uma janela por janela salva) ou "Substituir esta janela". */
  const openSession = useCallback(
    (windows: SavedWindow[], mode: SessionOpenMode) => {
      if (!windows.length) return;
      if (mode === "replace") {
        const [first, ...rest] = windows;
        dispatch({ type: "session/open", window: first!, mode: "replace" });
        // As outras janelas da sessão abrem como janelas novas (na web, entram nesta).
        for (const window of rest) {
          if (desktop) void desktop.newWindow({ session: window });
          else dispatch({ type: "session/open", window, mode: "append" });
        }
        return;
      }
      if (desktop) {
        for (const window of windows) void desktop.newWindow({ session: window });
        return;
      }
      // Web: sem janelas novas, as guias entram nesta.
      for (const window of windows) dispatch({ type: "session/open", window, mode: "append" });
    },
    [desktop, dispatch],
  );

  const [focusOpen, setFocusOpen] = useState(false);
  const focusOpenRef = useRef(focusOpen);
  focusOpenRef.current = focusOpen;
  const toggleFocus = useCallback(() => {
    const open = focusOpenRef.current;
    if (!open) closeOtherDocks();
    setFocusOpen(!open);
  }, [closeOtherDocks]);
  // Notas ou Agzos AI abriram: o Foco sai (a página não fica espremida entre painéis).
  useEffect(() => {
    if (otherDockOpen) setFocusOpen(false);
  }, [otherDockOpen]);
  useEffect(() => {
    if (!focusEnabled) setFocusOpen(false);
  }, [focusEnabled]);

  // Modo pausa: hora em que começou (null = fora).
  const [pauseSince, setPauseSince] = useState<number | null>(null);
  const pauseRef = useRef(pauseSince);
  pauseRef.current = pauseSince;
  const togglePauseMode = useCallback(() => {
    if (pauseRef.current !== null) {
      setPauseSince(null);
      return;
    }
    void desktop?.focusPauseMedia().catch(() => null);
    setPauseSince(Date.now());
  }, [desktop]);
  const endPause = useCallback(() => setPauseSince(null), []);

  return {
    sessionsEnabled,
    focusEnabled,
    saveSession,
    openSavedSessions,
    openSession,
    focusOpen: focusOpen && focusEnabled,
    setFocusOpen,
    toggleFocus,
    toggleFocusTimer: () => focusActions.toggle(),
    pauseSince: focusEnabled ? pauseSince : null,
    togglePauseMode,
    endPause,
  };
}
