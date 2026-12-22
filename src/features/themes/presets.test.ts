import { describe, expect, it } from "vitest";

import { contrast, contrastText, mix } from "./color";
import { THEME_PRESETS, presetInMode } from "./presets";
import {
  emptyThemeLibrary,
  parseThemeFile,
  parseThemeLibrary,
  resolveTheme,
  serializeThemeFile,
  setActiveTheme,
  setSchedule,
  themeContentOf,
} from "./theme";

describe("temas prontos", () => {
  it("cada família tem escuro e claro, com ids e nomes únicos", () => {
    expect(new Set(THEME_PRESETS.map((theme) => theme.id)).size).toBe(THEME_PRESETS.length);
    expect(new Set(THEME_PRESETS.map((theme) => theme.name)).size).toBe(THEME_PRESETS.length);
    for (const theme of THEME_PRESETS) {
      expect(presetInMode(theme.id, theme.mode)).toBe(theme.id);
      const other = presetInMode(theme.id, theme.mode === "dark" ? "light" : "dark");
      expect(THEME_PRESETS.some((item) => item.id === other)).toBe(true);
    }
    expect(presetInMode("t-meu", "dark")).toBeNull();
  });

  it.each(THEME_PRESETS.map((theme) => [theme.name, theme] as const))(
    "%s é legível",
    (_, theme) => {
      const { background, foreground, accent, bar } = theme.colors;
      expect(contrast(foreground, background)).toBeGreaterThanOrEqual(7);
      expect(contrast(foreground, bar)).toBeGreaterThanOrEqual(7);
      // Texto secundário: a mesma mistura de --muted-foreground (sRGB aqui, oklab no CSS).
      expect(contrast(mix(background, foreground, 0.62), background)).toBeGreaterThanOrEqual(3);
      expect(contrast(accent, background)).toBeGreaterThanOrEqual(3);
      expect(contrast(contrastText(accent), accent)).toBeGreaterThanOrEqual(4.5);
      // Passa na mesma validação de um arquivo importado.
      expect(parseThemeFile(serializeThemeFile(theme))).toEqual({
        ok: true,
        value: themeContentOf(theme),
      });
    },
  );

  it("ativo e no horário, sem ocupar a biblioteca; id desconhecido volta ao padrão", () => {
    const active = setActiveTheme(emptyThemeLibrary(), "preset-claude-code-dark");
    expect(active.themes).toEqual([]);
    const stored = parseThemeLibrary(JSON.parse(JSON.stringify(active)));
    expect(resolveTheme(stored, new Date())?.name).toBe("Claude Code Escuro");
    expect(parseThemeLibrary({ ...active, activeId: "preset-nada-dark" }).activeId).toBeNull();
    const scheduled = setSchedule(stored, { enabled: true, dayThemeId: "preset-nord-light" });
    expect(resolveTheme(scheduled, new Date(2026, 0, 1, 12))?.name).toBe("Nord Claro");
    expect(resolveTheme(scheduled, new Date(2026, 0, 1, 23))?.name).toBe("Claude Code Escuro");
  });
});
