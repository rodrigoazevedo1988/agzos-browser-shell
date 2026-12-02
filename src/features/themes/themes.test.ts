import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import {
  MAX_THEMES,
  MAX_WALLPAPER_BYTES,
  addTheme,
  contrastText,
  decodeBase64,
  detectImageMime,
  emptyThemeLibrary,
  encodeBase64,
  isDaytime,
  parseThemeFile,
  parseThemeLibrary,
  removeTheme,
  resolveTheme,
  serializeThemeFile,
  setActiveTheme,
  setSchedule,
  themeCssVars,
  themeFileName,
  themeFromLook,
  updateTheme,
  validWallpaperUrl,
  validateThemeContent,
  wallpaperFromBytes,
  type ThemeContent,
} from "./theme";

const require = createRequire(import.meta.url);
const share = require("../../../electron/theme-share.cjs") as {
  checkThemeText(text: unknown): { ok: boolean; error?: string };
  safeThemeFileName(name: unknown): string;
  withThemeExtension(file: string): string;
  MAX_THEME_FILE_BYTES: number;
};
const overlay = require("../../../electron/chrome-overlay.cjs") as {
  sanitizeOverlay(payload: unknown): { vars?: Record<string, string> } | null;
};

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 4, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]);
const GIF = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0]);

const base = (): ThemeContent => ({
  ...themeFromLook({ dark: true, accentColor: "#D10A11" }, "Noite"),
});

const file = (theme: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: "agzos-theme", version: 1, theme, ...extra });

describe("5.4 temas: validação estrita", () => {
  it("aceita o tema de exemplo e normaliza cores para minúsculas", () => {
    const result = validateThemeContent({
      ...base(),
      colors: { ...base().colors, bar: "#ABCDEF" },
    });
    expect(result.ok && result.value.colors.bar).toBe("#abcdef");
    expect(base().colors.accent).toBe("#d10a11");
  });

  it("recusa campos estranhos, faltando, cores e números fora da faixa", () => {
    expect(validateThemeContent({ ...base(), extra: 1 }).ok).toBe(false);
    const { mode: _mode, ...noMode } = base();
    expect(validateThemeContent(noMode).ok).toBe(false);
    expect(
      validateThemeContent({ ...base(), colors: { ...base().colors, font: "#000000" } }).ok,
    ).toBe(false);
    for (const color of ["red", "#fff", "#12345g", "rgb(0,0,0)", 0]) {
      expect(
        validateThemeContent({ ...base(), colors: { ...base().colors, accent: color } }).ok,
      ).toBe(false);
    }
    expect(validateThemeContent({ ...base(), radius: { tabs: 17, panels: 4 } }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), radius: { tabs: 2.5, panels: 4 } }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), radius: { tabs: 2, panels: -1 } }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), wallpaperBlur: 21 }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), wallpaperOpacity: 5 }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), mode: "auto" }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), name: "  " }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), name: "a\u0007b" }).ok).toBe(false);
    expect(validateThemeContent({ ...base(), name: "x".repeat(61) }).ok).toBe(false);
  });

  it("imagem só PNG/JPEG/WebP conferida pela assinatura, base64 canônico e até 1 MB", () => {
    expect(detectImageMime(PNG)).toBe("image/png");
    expect(detectImageMime(JPEG)).toBe("image/jpeg");
    expect(detectImageMime(WEBP)).toBe("image/webp");
    expect(detectImageMime(GIF)).toBeNull();
    const image = (mime: string, bytes: Uint8Array) => ({
      ...base(),
      wallpaper: { kind: "image", mime, data: encodeBase64(bytes) },
    });
    expect(validateThemeContent(image("image/png", PNG)).ok).toBe(true);
    expect(validateThemeContent(image("image/webp", WEBP)).ok).toBe(true);
    // Tipo declarado diferente do conteúdo, GIF e SVG.
    expect(validateThemeContent(image("image/jpeg", PNG)).ok).toBe(false);
    expect(validateThemeContent(image("image/gif", GIF)).ok).toBe(false);
    expect(validateThemeContent(image("image/png", GIF)).ok).toBe(false);
    expect(
      validateThemeContent(image("image/svg+xml", new TextEncoder().encode("<svg/>"))).ok,
    ).toBe(false);
    // base64 com espaço, quebra ou caractere fora do alfabeto.
    for (const data of ["iVBO RW0=", "iVBO\nRw==", "iVB*Rw==", "abc"]) {
      expect(
        validateThemeContent({ ...base(), wallpaper: { kind: "image", mime: "image/png", data } })
          .ok,
      ).toBe(false);
    }
    // Campo a mais dentro do papel de parede.
    expect(
      validateThemeContent({
        ...base(),
        wallpaper: { kind: "image", mime: "image/png", data: encodeBase64(PNG), src: "x" },
      }).ok,
    ).toBe(false);
    const big = new Uint8Array(MAX_WALLPAPER_BYTES + 1);
    big.set(PNG);
    expect(validateThemeContent(image("image/png", big)).ok).toBe(false);
    expect(wallpaperFromBytes(big).ok).toBe(false);
    expect(wallpaperFromBytes(GIF).ok).toBe(false);
    const fromPng = wallpaperFromBytes(PNG);
    expect(fromPng.ok && fromPng.value).toEqual({
      kind: "image",
      mime: "image/png",
      data: encodeBase64(PNG),
    });
    expect(decodeBase64(encodeBase64(JPEG))).toEqual(JPEG);
  });

  it("papel de parede por endereço só http(s) e sem caracteres que escapem do url()", () => {
    expect(validWallpaperUrl("https://exemplo.com/a.jpg")).toBe("https://exemplo.com/a.jpg");
    expect(validWallpaperUrl("javascript:alert(1)")).toBeNull();
    expect(validWallpaperUrl("file:///etc/passwd")).toBeNull();
    expect(validWallpaperUrl('https://a.com/x") ; background:red')).toBeNull();
    expect(validWallpaperUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(
      validateThemeContent({ ...base(), wallpaper: { kind: "url", url: "ftp://a.com/x.png" } }).ok,
    ).toBe(false);
  });
});

describe("5.4 temas: arquivo .agzostheme", () => {
  it("exporta e importa de volta o mesmo tema, sem id nem datas", () => {
    const theme = {
      ...base(),
      wallpaper: { kind: "image" as const, mime: "image/png" as const, data: encodeBase64(PNG) },
    };
    const text = serializeThemeFile({ ...theme, id: "t-1", updatedAt: 5 } as ThemeContent);
    expect(text).not.toContain("t-1");
    const parsed = parseThemeFile(text);
    expect(parsed.ok && parsed.value).toEqual(theme);
  });

  it("recusa formato, versão, campos a mais no topo, JSON inválido e arquivo grande", () => {
    expect(parseThemeFile(file(base())).ok).toBe(true);
    expect(parseThemeFile(JSON.stringify({ format: "outro", version: 1, theme: base() })).ok).toBe(
      false,
    );
    expect(parseThemeFile(file(base(), { version: 2 })).ok).toBe(false);
    expect(parseThemeFile(file(base(), { script: "x" })).ok).toBe(false);
    expect(parseThemeFile("{").ok).toBe(false);
    expect(parseThemeFile(null).ok).toBe(false);
    expect(parseThemeFile(" ".repeat(2_000_001)).ok).toBe(false);
  });

  it("nome do arquivo seguro, igual no main e na casca", () => {
    expect(themeFileName("Noite ação/../x")).toBe("Noite-acaox.agzostheme");
    expect(themeFileName("***")).toBe("tema.agzostheme");
    for (const name of ["Noite ação/../x", "***", "Meu tema"]) {
      expect(share.safeThemeFileName(name)).toBe(themeFileName(name));
    }
    expect(share.withThemeExtension("/tmp/a")).toBe("/tmp/a.agzostheme");
    expect(share.withThemeExtension("/tmp/a.AGZOSTHEME")).toBe("/tmp/a.AGZOSTHEME");
  });

  it("main: confere tamanho e marcador de formato antes de entregar o texto", () => {
    expect(share.checkThemeText(file(base())).ok).toBe(true);
    expect(share.checkThemeText("{}").error).toBe("format");
    expect(share.checkThemeText("não é json").error).toBe("format");
    expect(share.checkThemeText(42).error).toBe("format");
    expect(share.checkThemeText("x".repeat(share.MAX_THEME_FILE_BYTES + 1)).error).toBe("size");
  });
});

describe("5.4 temas: biblioteca, ativo e agendamento", () => {
  it("adiciona, ativa, edita e remove (o agendamento solta o tema removido)", () => {
    let library = emptyThemeLibrary();
    const added = addTheme(library, base(), { id: "t-a", now: 1, activate: true });
    expect(added.ok).toBe(true);
    library = added.ok ? added.value : library;
    expect(library.activeId).toBe("t-a");
    const light = themeFromLook({ dark: false, accentColor: "#00ff00" }, "Dia");
    const second = addTheme(library, light, { id: "t-b", now: 2 });
    library = second.ok ? second.value : library;
    expect(library.activeId).toBe("t-a");
    expect(updateTheme(library, "t-b", { ...light, wallpaperBlur: 99 }, 3).ok).toBe(false);
    const edited = updateTheme(library, "t-b", { ...light, name: "Manhã" }, 3);
    expect(edited.ok && edited.value.themes[1]?.name).toBe("Manhã");
    library = setSchedule(library, { enabled: true, dayThemeId: "t-b", nightThemeId: "t-a" });
    library = removeTheme(library, "t-a");
    expect(library.activeId).toBeNull();
    expect(library.schedule.nightThemeId).toBeNull();
    expect(setActiveTheme(library, "nao-existe")).toBe(library);
  });

  it("respeita o limite de temas e o tamanho da seção", () => {
    let library = emptyThemeLibrary();
    for (let index = 0; index < MAX_THEMES; index += 1) {
      const next = addTheme(library, base(), { id: `t-${index}`, now: index });
      if (next.ok) library = next.value;
    }
    expect(library.themes).toHaveLength(MAX_THEMES);
    expect(addTheme(library, base(), { id: "t-x", now: 0 }).ok).toBe(false);

    const big = new Uint8Array(900_000);
    big.set(PNG);
    const withImage = {
      ...base(),
      wallpaper: { kind: "image" as const, mime: "image/png" as const, data: encodeBase64(big) },
    };
    const one = addTheme(emptyThemeLibrary(), withImage, { id: "t-1", now: 0 });
    expect(one.ok).toBe(true);
    expect(one.ok && addTheme(one.value, withImage, { id: "t-2", now: 0 }).ok).toBe(false);
  });

  it("lê a seção salva descartando temas inválidos, ids repetidos e ativos órfãos", () => {
    const library = parseThemeLibrary({
      activeId: "t-ruim",
      themes: [
        { ...base(), id: "t-a", updatedAt: 1 },
        { ...base(), id: "t-a", updatedAt: 2 },
        { ...base(), id: "t-ruim", colors: { ...base().colors, accent: "vermelho" } },
        { ...base(), id: "ID INVÁLIDO" },
      ],
      schedule: { enabled: true, dayThemeId: "t-a", nightThemeId: "t-x", dayStart: 9999 },
    });
    expect(library.themes.map((theme) => theme.id)).toEqual(["t-a"]);
    expect(library.activeId).toBeNull();
    expect(library.schedule).toMatchObject({
      enabled: true,
      dayThemeId: "t-a",
      nightThemeId: null,
      dayStart: 7 * 60,
    });
    expect(parseThemeLibrary("lixo")).toEqual(emptyThemeLibrary());
  });

  it("dia/noite, inclusive quando a noite vira a meia-noite", () => {
    expect(isDaytime(8 * 60, 7 * 60, 19 * 60)).toBe(true);
    expect(isDaytime(20 * 60, 7 * 60, 19 * 60)).toBe(false);
    expect(isDaytime(6 * 60, 7 * 60, 19 * 60)).toBe(false);
    // "Dia" das 22h às 6h (turno da noite invertido).
    expect(isDaytime(23 * 60, 22 * 60, 6 * 60)).toBe(true);
    expect(isDaytime(12 * 60, 22 * 60, 6 * 60)).toBe(false);

    let library = emptyThemeLibrary();
    for (const [id, dark] of [
      ["t-day", false],
      ["t-night", true],
    ] as const) {
      const next = addTheme(library, themeFromLook({ dark, accentColor: "#d10a11" }, id), {
        id,
        now: 0,
        activate: id === "t-night",
      });
      if (next.ok) library = next.value;
    }
    const at = (hours: number) => new Date(2026, 0, 1, hours, 0);
    expect(resolveTheme(library, at(12))?.id).toBe("t-night");
    library = setSchedule(library, { enabled: true, dayThemeId: "t-day", nightThemeId: "t-night" });
    expect(resolveTheme(library, at(12))?.id).toBe("t-day");
    expect(resolveTheme(library, at(23))?.id).toBe("t-night");
    // Sem tema para o horário: vale o ativo.
    library = setSchedule(library, { dayThemeId: null });
    expect(resolveTheme(library, at(12))?.id).toBe("t-night");
  });
});

describe("5.4 temas: variáveis CSS e a camada", () => {
  it("gera só cores #rrggbb e px, com texto legível sobre o destaque", () => {
    const vars = themeCssVars({ ...base(), radius: { tabs: 0, panels: 20 } });
    expect(vars["--primary"]).toBe("#d10a11");
    expect(vars["--agz-tab-radius"]).toBe("0px");
    expect(vars["--agz-panel-radius"]).toBe("20px");
    for (const value of Object.values(vars)) expect(value).toMatch(/^(#[0-9a-f]{6}|\d+px)$/);
    expect(contrastText("#ffff00")).toBe("#111111");
    expect(contrastText("#1a1a80")).toBe("#ffffff");
  });

  it("o main passa à camada só variáveis conhecidas com valores seguros", () => {
    const model = overlay.sanitizeOverlay({
      kind: "menu",
      data: {},
      vars: {
        ...themeCssVars(base()),
        "--x": "url(javascript:1)",
        color: "#000000",
        "--y": "red; background: url(x)",
      },
    });
    expect(model?.vars).toEqual(themeCssVars(base()));
    expect(overlay.sanitizeOverlay({ kind: "menu", data: {} })?.vars).toBeUndefined();
  });
});
