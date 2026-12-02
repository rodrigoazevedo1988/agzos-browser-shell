// 5.4 temas na casca: o tema que vale agora vira variáveis CSS no <html> (portais do
// Radix) e no .browser-stage (a casca põe `style`/classe; a camada recebe `vars`). O modo
// claro/escuro do tema passa para prefs.dark quando o tema (ou o horário) muda, para o
// resto da casca (miniaturas, tradutor, ColorTools) seguir o mesmo modo.

import { useEffect, useMemo } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlags } from "@/features/browser/desktop-v48";
import type { Prefs } from "@/features/browser/store/state";

import { setThemesEnabled, useActiveTheme } from "./store";
import { themeCssVars, type Theme } from "./theme";

export type ThemeShell = {
  theme: Theme | null;
  /** Variáveis do tema (null sem tema). */
  vars: Record<string, string> | null;
};

export function useThemeShell({
  desktop,
  flags,
  prefs,
  hydrated,
  setPrefs,
}: {
  desktop: DesktopBridge | null;
  flags: FeatureFlags | null;
  prefs: Prefs;
  hydrated: boolean;
  setPrefs: (patch: Partial<Prefs>) => void;
}): ThemeShell {
  const enabled = !desktop || (flags?.theme_share ?? true);
  useEffect(() => setThemesEnabled(enabled), [enabled]);
  const theme = useActiveTheme();
  const vars = useMemo(() => (theme ? themeCssVars(theme) : null), [theme]);
  const varsJson = JSON.stringify(vars);

  useEffect(() => {
    const root = document.documentElement;
    const current = JSON.parse(varsJson) as Record<string, string> | null;
    if (!current) return;
    root.classList.add("agz-themed");
    for (const [name, value] of Object.entries(current)) root.style.setProperty(name, value);
    return () => {
      root.classList.remove("agz-themed");
      for (const name of Object.keys(current)) root.style.removeProperty(name);
      // O acento das preferências volta (o efeito da casca só roda quando ele muda).
      const accent = document
        .querySelector<HTMLElement>(".browser-stage")
        ?.style.getPropertyValue("--primary");
      if (accent) root.style.setProperty("--primary", accent);
    };
  }, [varsJson]);

  // Modo do tema → prefs.dark, só quando o tema (ou o horário) troca: escolher Claro/Escuro
  // à mão continua valendo até a próxima troca.
  const mode = theme?.mode ?? null;
  const themeId = theme?.id ?? null;
  useEffect(() => {
    if (!hydrated || mode === null) return;
    const dark = mode === "dark";
    if (prefs.dark !== dark) setPrefs({ dark });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, themeId, mode]);

  return { theme, vars };
}
