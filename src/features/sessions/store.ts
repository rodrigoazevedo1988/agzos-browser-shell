// 5.3 Sessões salvas: leitura e gravação da seção "savedSessions" do BrowserStore. Cada
// gravação relê a lista antes (outra janela pode ter salvo no meio tempo).

import { useCallback, useEffect, useState } from "react";

import {
  loadSection,
  onSectionSync,
  saveSection,
} from "@/features/browser/persistence/section-store";

import { emptySavedSessions, parseSavedSessions, type SavedSessions } from "./model";

export async function loadSavedSessions(): Promise<SavedSessions> {
  return parseSavedSessions(await loadSection("savedSessions"));
}

/** Aplica `change` à lista atual e grava; devolve a lista nova (ou null se não gravou). */
export async function updateSavedSessions(
  change: (library: SavedSessions) => SavedSessions,
): Promise<SavedSessions | null> {
  const next = change(await loadSavedSessions());
  return (await saveSection("savedSessions", next)) ? next : null;
}

/** Lista para a página agzos://sessoes, atualizada quando outra janela grava. */
export function useSavedSessions() {
  const [library, setLibrary] = useState<SavedSessions | null>(null);
  useEffect(() => {
    let alive = true;
    void loadSavedSessions().then((value) => {
      if (alive) setLibrary(value);
    });
    const off = onSectionSync("savedSessions", (value) => setLibrary(parseSavedSessions(value)));
    return () => {
      alive = false;
      off();
    };
  }, []);
  const update = useCallback(async (change: (library: SavedSessions) => SavedSessions) => {
    const next = await updateSavedSessions(change);
    if (next) setLibrary(next);
    return next !== null;
  }, []);
  return { library: library ?? emptySavedSessions(), loaded: library !== null, update };
}
