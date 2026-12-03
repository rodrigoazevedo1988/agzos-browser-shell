// 5.3: leitura e gravação de uma seção do BrowserStore que não vem no snapshot da casca
// (sessões salvas, Foco), como a biblioteca de mídia: SQLite no app, a chave agzos-state do
// localStorage na web. Cada gravação relê antes, para não desfazer outra janela.

import { desktopBridge } from "../desktop";
import { STATE_KEY } from "./store";

export type OwnSection =
  | "savedSessions"
  | "focus"
  | "themes"
  | "feeds"
  | "calendar"
  // 5.5: grupos de abas salvos (src/features/browser/tab-groups.ts).
  | "tabGroups";

export async function loadSection(key: OwnSection): Promise<unknown> {
  try {
    const bridge = desktopBridge();
    if (bridge) {
      const result = await bridge.stateLoad();
      return result.available ? result.sections[key] : undefined;
    }
    const stored = JSON.parse(window.localStorage.getItem(STATE_KEY) ?? "null") as Record<
      string,
      unknown
    > | null;
    return stored?.[key];
  } catch {
    return undefined;
  }
}

export async function saveSection(key: OwnSection, value: unknown): Promise<boolean> {
  try {
    const bridge = desktopBridge();
    if (bridge) return (await bridge.stateSave({ [key]: value })).ok;
    const stored = (JSON.parse(window.localStorage.getItem(STATE_KEY) ?? "null") ?? {}) as Record<
      string,
      unknown
    >;
    window.localStorage.setItem(STATE_KEY, JSON.stringify({ ...stored, [key]: value }));
    return true;
  } catch {
    // Sem armazenamento (modo privado, cota): segue sem gravar.
    return false;
  }
}

/** Mudanças que outra janela gravou nesta seção (só no app). */
export function onSectionSync(key: OwnSection, callback: (value: unknown) => void): () => void {
  const bridge = desktopBridge();
  if (!bridge) return () => {};
  return bridge.onStateSync((sections) => {
    if (sections && typeof sections === "object" && key in sections) {
      callback((sections as Record<string, unknown>)[key]);
    }
  });
}
