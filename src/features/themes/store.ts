// 5.4 temas: a biblioteca vive aqui, fora do React (a casca, a página inicial e as
// Configurações leem o mesmo estado). Grava na seção "themes" do BrowserStore; as outras
// janelas recebem a mudança pela sincronização do estado.

import { useEffect, useState, useSyncExternalStore } from "react";

import {
  loadSection,
  onSectionSync,
  saveSection,
} from "@/features/browser/persistence/section-store";

import { presetInMode } from "./presets";
import {
  emptyThemeLibrary,
  parseThemeLibrary,
  resolveTheme,
  setActiveTheme,
  type Result,
  type Theme,
  type ThemeLibrary,
} from "./theme";

type Snapshot = { library: ThemeLibrary; loaded: boolean; enabled: boolean };

let snapshot: Snapshot = { library: emptyThemeLibrary(), loaded: false, enabled: true };
const listeners = new Set<() => void>();
let started = false;

function emit() {
  for (const listener of listeners) listener();
}

function set(patch: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...patch };
  emit();
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  void loadSection("themes").then((value) => {
    set({ library: parseThemeLibrary(value), loaded: true });
  });
  onSectionSync("themes", (value) => set({ library: parseThemeLibrary(value), loaded: true }));
}

function subscribe(listener: () => void) {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => snapshot;

export function useThemeStore(): Snapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** A casca liga/desliga pela flag theme_share (desligada, nenhum tema vale). */
export function setThemesEnabled(enabled: boolean) {
  if (snapshot.enabled !== enabled) set({ enabled });
}

/** Aplica a mudança e grava; devolve o erro (limite, validação) sem mudar nada. */
export async function updateThemes(
  change: (library: ThemeLibrary) => Result<ThemeLibrary> | ThemeLibrary,
): Promise<Result<ThemeLibrary>> {
  start();
  const result = change(snapshot.library);
  const next = "ok" in result ? result : ({ ok: true, value: result } as const);
  if (!next.ok) return next;
  const previous = snapshot.library;
  set({ library: next.value });
  if (!(await saveSection("themes", next.value))) {
    set({ library: previous });
    return { ok: false, error: "Não foi possível gravar o tema" };
  }
  return next;
}

/** Claro/Escuro escolhido à mão: um tema pronto passa para a outra versão da família. */
export function switchPresetMode(dark: boolean) {
  const { library, enabled } = snapshot;
  const id = presetInMode(library.activeId, dark ? "dark" : "light");
  if (!enabled || id === null || id === library.activeId) return;
  void updateThemes((current) => setActiveTheme(current, id));
}

/**
 * Tema que vale agora (ativo ou do horário). Com o agendamento ligado, reavalia a cada
 * 30 s para trocar na virada do horário.
 */
export function useActiveTheme(): Theme | null {
  const { library, enabled } = useThemeStore();
  const [now, setNow] = useState(() => Date.now());
  const scheduled = enabled && library.schedule.enabled;
  useEffect(() => {
    if (!scheduled) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [scheduled]);
  if (!enabled) return null;
  return resolveTheme(library, new Date(now));
}
