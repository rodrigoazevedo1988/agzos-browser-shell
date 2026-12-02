// 5.4 Feeds: leitura e gravação da seção "feeds" do BrowserStore (assinaturas, pastas e
// lidos) e os itens que o main guarda (meta feedCache). Cada gravação relê antes (outra
// janela pode ter mudado no meio tempo).

import { useCallback, useEffect, useState } from "react";

import { desktopBridge } from "@/features/browser/desktop";
import {
  loadSection,
  onSectionSync,
  saveSection,
} from "@/features/browser/persistence/section-store";

import type { FeedsSnapshot } from "./bridge";
import { emptyFeedsLibrary, parseFeedsLibrary, type FeedsLibrary } from "./model";

/** Telas desta janela que mostram a biblioteca (a página, o painel e a barra). */
const listeners = new Set<(library: FeedsLibrary) => void>();

export async function loadFeedsLibrary(): Promise<FeedsLibrary> {
  return parseFeedsLibrary(await loadSection("feeds"));
}

/** Aplica `change` à biblioteca atual e grava; devolve a nova (ou null se não gravou). */
export async function updateFeedsLibrary(
  change: (library: FeedsLibrary) => FeedsLibrary,
): Promise<FeedsLibrary | null> {
  const next = change(await loadFeedsLibrary());
  if (!(await saveSection("feeds", next))) return null;
  // As outras janelas recebem pelo agzos:state-sync; esta, por aqui.
  for (const listener of listeners) listener(next);
  return next;
}

export function useFeedsLibrary() {
  const [library, setLibrary] = useState<FeedsLibrary | null>(null);
  useEffect(() => {
    let alive = true;
    void loadFeedsLibrary().then((value) => {
      if (alive) setLibrary(value);
    });
    const off = onSectionSync("feeds", (value) => setLibrary(parseFeedsLibrary(value)));
    listeners.add(setLibrary);
    return () => {
      alive = false;
      off();
      listeners.delete(setLibrary);
    };
  }, []);
  const update = useCallback(
    (change: (library: FeedsLibrary) => FeedsLibrary) => updateFeedsLibrary(change),
    [],
  );
  return { library: library ?? emptyFeedsLibrary(), loaded: library !== null, update };
}

const EMPTY: FeedsSnapshot = { feeds: {}, items: [] };

/** Itens que o main tem (vazio na web, que não busca feeds). */
export async function loadFeedItems(): Promise<FeedsSnapshot> {
  const bridge = desktopBridge();
  if (!bridge) return EMPTY;
  try {
    return await bridge.feedsItems();
  } catch {
    return EMPTY;
  }
}

/** Itens ao vivo: recarrega quando o main atualiza ou quando as assinaturas mudam. */
export function useFeedItems(signature: string) {
  const [snapshot, setSnapshot] = useState<FeedsSnapshot>(EMPTY);
  const reload = useCallback(() => {
    void loadFeedItems().then(setSnapshot);
  }, []);
  useEffect(() => {
    reload();
  }, [reload, signature]);
  useEffect(() => desktopBridge()?.onFeedsUpdated(() => reload()), [reload]);
  return { snapshot, reload };
}
