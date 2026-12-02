// 5.4 (flag theme_share): temas compartilháveis, como no Vivaldi. Regras puras: o tema
// (cores, cantos, papel de parede, claro/escuro), a biblioteca (vários temas, um ativo,
// agendamento por horário), as variáveis CSS que a casca e a camada aplicam e o arquivo
// `.agzostheme` (JSON com a imagem em base64), validado de forma estrita na importação.

export const THEME_FORMAT = "agzos-theme";
export const THEME_FILE_VERSION = 1;
export const THEME_FILE_EXTENSION = "agzostheme";
/** Texto do arquivo `.agzostheme` (o main confere o mesmo teto antes de ler). */
export const MAX_THEME_FILE_BYTES = 2_000_000;
/** Imagem do papel de parede já decodificada. */
export const MAX_WALLPAPER_BYTES = 1_048_576;
export const MAX_THEMES = 20;
/** A seção inteira cabe numa gravação do BrowserStore (o main recusa acima de 2 MB). */
export const MAX_LIBRARY_BYTES = 1_800_000;
export const MAX_THEME_NAME = 60;
export const MAX_WALLPAPER_URL = 2048;

export const TAB_RADIUS = { min: 0, max: 16 } as const;
export const PANEL_RADIUS = { min: 0, max: 24 } as const;
export const WALLPAPER_BLUR = { min: 0, max: 20 } as const;
export const WALLPAPER_OPACITY = { min: 10, max: 100 } as const;
const MINUTES_PER_DAY = 24 * 60;

export type ThemeMode = "dark" | "light";
export type ImageMime = "image/png" | "image/jpeg" | "image/webp";
export type ThemeColors = { background: string; foreground: string; accent: string; bar: string };
export type ThemeWallpaper =
  { kind: "image"; mime: ImageMime; data: string } | { kind: "url"; url: string };
export type ThemeContent = {
  name: string;
  mode: ThemeMode;
  colors: ThemeColors;
  radius: { tabs: number; panels: number };
  wallpaper: ThemeWallpaper | null;
  wallpaperBlur: number;
  wallpaperOpacity: number;
};
export type Theme = ThemeContent & { id: string; updatedAt: number };
/** Horários em minutos desde a meia-noite (hora local). */
export type ThemeSchedule = {
  enabled: boolean;
  dayThemeId: string | null;
  nightThemeId: string | null;
  dayStart: number;
  nightStart: number;
};
export type ThemeLibrary = { activeId: string | null; themes: Theme[]; schedule: ThemeSchedule };

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = <T>(error: string): Result<T> => ({ ok: false, error });

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const COLOR_KEYS = ["background", "foreground", "accent", "bar"] as const;
const THEME_KEYS = [
  "name",
  "mode",
  "colors",
  "radius",
  "wallpaper",
  "wallpaperBlur",
  "wallpaperOpacity",
] as const;
const IMAGE_MIMES: readonly ImageMime[] = ["image/png", "image/jpeg", "image/webp"];
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export const DEFAULT_SCHEDULE: ThemeSchedule = {
  enabled: false,
  dayThemeId: null,
  nightThemeId: null,
  dayStart: 7 * 60,
  nightStart: 19 * 60,
};

export const emptyThemeLibrary = (): ThemeLibrary => ({
  activeId: null,
  themes: [],
  schedule: { ...DEFAULT_SCHEDULE },
});

const PRESET_COLORS: Record<ThemeMode, Omit<ThemeColors, "accent">> = {
  dark: { background: "#141414", foreground: "#f7f4f3", bar: "#1f1d1d" },
  light: { background: "#fbf9f9", foreground: "#211f1f", bar: "#eeeaea" },
};

/** Tema novo a partir do visual de agora (claro/escuro e cor de acento). */
export function themeFromLook(look: { dark: boolean; accentColor: string }, name = "Meu tema") {
  const mode: ThemeMode = look.dark ? "dark" : "light";
  const accent = HEX_COLOR.test(look.accentColor) ? look.accentColor.toLowerCase() : "#d10a11";
  return {
    name,
    mode,
    colors: { ...PRESET_COLORS[mode], accent },
    radius: { tabs: 7, panels: 14 },
    wallpaper: null,
    wallpaperBlur: 0,
    wallpaperOpacity: 100,
  } satisfies ThemeContent;
}

// --- validação estrita ---

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function exactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
): string | null {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) return `Campo desconhecido em ${where}: "${key.slice(0, 40)}"`;
  }
  for (const key of keys) {
    if (!(key in value)) return `Falta o campo "${key}" em ${where}`;
  }
  return null;
}

function intInRange(value: unknown, range: { min: number; max: number }): value is number {
  return (
    typeof value === "number" && Number.isInteger(value) && value >= range.min && value <= range.max
  );
}

export function isHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR.test(value);
}

/** Assinatura do arquivo: PNG, JPEG ou WebP (o resto é recusado). */
export function detectImageMime(bytes: Uint8Array): ImageMime | null {
  const at = (index: number) => bytes[index] ?? -1;
  if (
    bytes.length >= 8 &&
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => at(index) === byte)
  ) {
    return "image/png";
  }
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg";
  if (
    bytes.length >= 12 &&
    String.fromCharCode(at(0), at(1), at(2), at(3)) === "RIFF" &&
    String.fromCharCode(at(8), at(9), at(10), at(11)) === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

/** Base64 canônico (sem espaços nem quebras) → bytes; null se malformado ou grande demais. */
export function decodeBase64(data: string, maxBytes = MAX_WALLPAPER_BYTES): Uint8Array | null {
  if (data.length === 0 || data.length % 4 !== 0 || !BASE64.test(data)) return null;
  if ((data.length / 4) * 3 > maxBytes + 2) return null;
  try {
    const binary = atob(data);
    if (binary.length > maxBytes) return null;
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** Imagem escolhida pelo usuário (editor) → papel de parede, conferindo tamanho e assinatura. */
export function wallpaperFromBytes(bytes: Uint8Array): Result<ThemeWallpaper> {
  if (bytes.length === 0) return fail("A imagem está vazia");
  if (bytes.length > MAX_WALLPAPER_BYTES) return fail("A imagem passa de 1 MB");
  const mime = detectImageMime(bytes);
  if (!mime) return fail("Use uma imagem PNG, JPEG ou WebP");
  return ok({ kind: "image", mime, data: encodeBase64(bytes) });
}

/** Endereço de papel de parede: só http(s), sem caracteres que escapem do `url("…")`. */
export function validWallpaperUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value || value.length > MAX_WALLPAPER_URL) return null;
  if (/["'()\\\s<>]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch {
    return null;
  }
}

function validateWallpaper(value: unknown): Result<ThemeWallpaper | null> {
  if (value === null) return ok(null);
  if (!isRecord(value)) return fail("Papel de parede inválido");
  if (value["kind"] === "url") {
    const problem = exactKeys(value, ["kind", "url"], "wallpaper");
    if (problem) return fail(problem);
    const url = validWallpaperUrl(value["url"]);
    return url
      ? ok({ kind: "url", url })
      : fail("Endereço do papel de parede inválido (só http/https)");
  }
  if (value["kind"] === "image") {
    const problem = exactKeys(value, ["kind", "mime", "data"], "wallpaper");
    if (problem) return fail(problem);
    const mime = value["mime"];
    if (typeof mime !== "string" || !IMAGE_MIMES.includes(mime as ImageMime)) {
      return fail("Imagem do papel de parede: só PNG, JPEG ou WebP");
    }
    const data = value["data"];
    if (typeof data !== "string") return fail("Imagem do papel de parede inválida");
    if (data.length > Math.ceil(MAX_WALLPAPER_BYTES / 3) * 4) {
      return fail("A imagem do papel de parede passa de 1 MB");
    }
    const bytes = decodeBase64(data);
    if (!bytes) return fail("Imagem do papel de parede com base64 inválido");
    const detected = detectImageMime(bytes);
    if (!detected) return fail("O conteúdo da imagem não é PNG, JPEG nem WebP");
    if (detected !== mime) return fail("O tipo da imagem não confere com o conteúdo");
    return ok({ kind: "image", mime: detected, data });
  }
  return fail("Papel de parede inválido");
}

/** Tema (sem id) validado: campos exatos, cores #rrggbb, números inteiros na faixa. */
export function validateThemeContent(value: unknown): Result<ThemeContent> {
  if (!isRecord(value)) return fail("O tema não é um objeto");
  const problem = exactKeys(value, THEME_KEYS, "theme");
  if (problem) return fail(problem);

  const name = value["name"];
  if (typeof name !== "string") return fail("Nome do tema inválido");
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_THEME_NAME || CONTROL_CHARS.test(trimmed)) {
    return fail(`O nome do tema precisa ter de 1 a ${MAX_THEME_NAME} caracteres`);
  }

  const mode = value["mode"];
  if (mode !== "dark" && mode !== "light") return fail('O modo precisa ser "dark" ou "light"');

  const colors = value["colors"];
  if (!isRecord(colors)) return fail("Cores inválidas");
  const colorProblem = exactKeys(colors, COLOR_KEYS, "colors");
  if (colorProblem) return fail(colorProblem);
  for (const key of COLOR_KEYS) {
    if (!isHexColor(colors[key])) return fail(`Cor "${key}" inválida (use #rrggbb)`);
  }

  const radius = value["radius"];
  if (!isRecord(radius)) return fail("Cantos inválidos");
  const radiusProblem = exactKeys(radius, ["tabs", "panels"], "radius");
  if (radiusProblem) return fail(radiusProblem);
  if (!intInRange(radius["tabs"], TAB_RADIUS)) {
    return fail(`Canto das guias fora da faixa (${TAB_RADIUS.min}–${TAB_RADIUS.max})`);
  }
  if (!intInRange(radius["panels"], PANEL_RADIUS)) {
    return fail(`Canto dos painéis fora da faixa (${PANEL_RADIUS.min}–${PANEL_RADIUS.max})`);
  }

  if (!intInRange(value["wallpaperBlur"], WALLPAPER_BLUR)) {
    return fail(`Desfoque fora da faixa (${WALLPAPER_BLUR.min}–${WALLPAPER_BLUR.max})`);
  }
  if (!intInRange(value["wallpaperOpacity"], WALLPAPER_OPACITY)) {
    return fail(`Opacidade fora da faixa (${WALLPAPER_OPACITY.min}–${WALLPAPER_OPACITY.max})`);
  }

  const wallpaper = validateWallpaper(value["wallpaper"]);
  if (!wallpaper.ok) return wallpaper;

  return ok({
    name: trimmed,
    mode,
    colors: {
      background: (colors["background"] as string).toLowerCase(),
      foreground: (colors["foreground"] as string).toLowerCase(),
      accent: (colors["accent"] as string).toLowerCase(),
      bar: (colors["bar"] as string).toLowerCase(),
    },
    radius: { tabs: radius["tabs"] as number, panels: radius["panels"] as number },
    wallpaper: wallpaper.value,
    wallpaperBlur: value["wallpaperBlur"] as number,
    wallpaperOpacity: value["wallpaperOpacity"] as number,
  });
}

const utf8Length = (text: string) => new TextEncoder().encode(text).length;

/** Arquivo `.agzostheme` → tema validado (nunca confia no arquivo). */
export function parseThemeFile(text: unknown): Result<ThemeContent> {
  if (typeof text !== "string") return fail("Arquivo inválido");
  if (text.length > MAX_THEME_FILE_BYTES || utf8Length(text) > MAX_THEME_FILE_BYTES) {
    return fail("O arquivo passa de 2 MB");
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("O arquivo não é um tema do Agzos (JSON inválido)");
  }
  if (!isRecord(data) || data["format"] !== THEME_FORMAT) {
    return fail("O arquivo não é um tema do Agzos");
  }
  const problem = exactKeys(data, ["format", "version", "theme"], "arquivo");
  if (problem) return fail(problem);
  if (data["version"] !== THEME_FILE_VERSION) return fail("Versão de tema não suportada");
  return validateThemeContent(data["theme"]);
}

export function themeContentOf(theme: ThemeContent): ThemeContent {
  return {
    name: theme.name,
    mode: theme.mode,
    colors: { ...theme.colors },
    radius: { ...theme.radius },
    wallpaper: theme.wallpaper ? { ...theme.wallpaper } : null,
    wallpaperBlur: theme.wallpaperBlur,
    wallpaperOpacity: theme.wallpaperOpacity,
  };
}

/** Tema → texto do `.agzostheme` (só os campos do tema: sem id nem datas). */
export function serializeThemeFile(theme: ThemeContent): string {
  return JSON.stringify(
    { format: THEME_FORMAT, version: THEME_FILE_VERSION, theme: themeContentOf(theme) },
    null,
    2,
  );
}

/** Nome do arquivo sugerido no diálogo de exportar. */
export function themeFileName(name: string): string {
  const base =
    name
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9 _-]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "tema";
  return `${base}.${THEME_FILE_EXTENSION}`;
}

// --- biblioteca ---

const VALID_ID = /^[a-z0-9-]{1,40}$/;

function parseSchedule(value: unknown, ids: Set<string>): ThemeSchedule {
  if (!isRecord(value)) return { ...DEFAULT_SCHEDULE };
  const id = (raw: unknown) => (typeof raw === "string" && ids.has(raw) ? raw : null);
  const minutes = (raw: unknown, fallback: number) =>
    intInRange(raw, { min: 0, max: MINUTES_PER_DAY - 1 }) ? raw : fallback;
  return {
    enabled: value["enabled"] === true,
    dayThemeId: id(value["dayThemeId"]),
    nightThemeId: id(value["nightThemeId"]),
    dayStart: minutes(value["dayStart"], DEFAULT_SCHEDULE.dayStart),
    nightStart: minutes(value["nightStart"], DEFAULT_SCHEDULE.nightStart),
  };
}

/** Seção `themes` do BrowserStore → biblioteca (temas inválidos somem). */
export function parseThemeLibrary(value: unknown): ThemeLibrary {
  if (!isRecord(value)) return emptyThemeLibrary();
  const themes: Theme[] = [];
  const ids = new Set<string>();
  const list = Array.isArray(value["themes"]) ? value["themes"] : [];
  for (const raw of list.slice(0, MAX_THEMES)) {
    if (!isRecord(raw)) continue;
    const { id, updatedAt, ...content } = raw;
    if (typeof id !== "string" || !VALID_ID.test(id) || ids.has(id)) continue;
    const checked = validateThemeContent(content);
    if (!checked.ok) continue;
    ids.add(id);
    themes.push({
      ...checked.value,
      id,
      updatedAt: typeof updatedAt === "number" && Number.isFinite(updatedAt) ? updatedAt : 0,
    });
  }
  const activeId =
    typeof value["activeId"] === "string" && ids.has(value["activeId"]) ? value["activeId"] : null;
  return { activeId, themes, schedule: parseSchedule(value["schedule"], ids) };
}

export function libraryBytes(library: ThemeLibrary): number {
  return utf8Length(JSON.stringify(library));
}

export function newThemeId(random: () => number = Math.random): string {
  const part = () =>
    Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0");
  return `t-${part()}${part()}`;
}

function fits(library: ThemeLibrary): Result<ThemeLibrary> {
  if (library.themes.length > MAX_THEMES) return fail(`Limite de ${MAX_THEMES} temas`);
  if (libraryBytes(library) > MAX_LIBRARY_BYTES) {
    return fail("Sem espaço para mais papéis de parede: remova um tema ou use imagens menores");
  }
  return ok(library);
}

/** Adiciona (e, com `activate`, já ativa) um tema validado. */
export function addTheme(
  library: ThemeLibrary,
  content: ThemeContent,
  options: { id: string; now: number; activate?: boolean },
): Result<ThemeLibrary> {
  const checked = validateThemeContent(content);
  if (!checked.ok) return checked;
  const theme: Theme = { ...checked.value, id: options.id, updatedAt: options.now };
  return fits({
    ...library,
    themes: [...library.themes, theme],
    activeId: options.activate ? theme.id : library.activeId,
  });
}

export function updateTheme(
  library: ThemeLibrary,
  id: string,
  content: ThemeContent,
  now: number,
): Result<ThemeLibrary> {
  if (!library.themes.some((theme) => theme.id === id)) return fail("Tema não encontrado");
  const checked = validateThemeContent(content);
  if (!checked.ok) return checked;
  return fits({
    ...library,
    themes: library.themes.map((theme) =>
      theme.id === id ? { ...checked.value, id, updatedAt: now } : theme,
    ),
  });
}

export function removeTheme(library: ThemeLibrary, id: string): ThemeLibrary {
  const clear = (value: string | null) => (value === id ? null : value);
  return {
    activeId: clear(library.activeId),
    themes: library.themes.filter((theme) => theme.id !== id),
    schedule: {
      ...library.schedule,
      dayThemeId: clear(library.schedule.dayThemeId),
      nightThemeId: clear(library.schedule.nightThemeId),
    },
  };
}

export function setActiveTheme(library: ThemeLibrary, id: string | null): ThemeLibrary {
  if (id !== null && !library.themes.some((theme) => theme.id === id)) return library;
  return { ...library, activeId: id };
}

export function setSchedule(library: ThemeLibrary, patch: Partial<ThemeSchedule>): ThemeLibrary {
  const ids = new Set(library.themes.map((theme) => theme.id));
  return { ...library, schedule: parseSchedule({ ...library.schedule, ...patch }, ids) };
}

/** Dia entre `dayStart` (incluso) e `nightStart`; funciona também com o dia virando a meia-noite. */
export function isDaytime(minutes: number, dayStart: number, nightStart: number): boolean {
  if (dayStart === nightStart) return true;
  if (dayStart < nightStart) return minutes >= dayStart && minutes < nightStart;
  return minutes >= dayStart || minutes < nightStart;
}

/** Tema que vale agora: o do horário (agendamento ligado) ou o ativo. */
export function resolveTheme(library: ThemeLibrary, date: Date): Theme | null {
  const byId = (id: string | null) =>
    id === null ? null : (library.themes.find((theme) => theme.id === id) ?? null);
  const { schedule } = library;
  if (schedule.enabled) {
    const minutes = date.getHours() * 60 + date.getMinutes();
    const id = isDaytime(minutes, schedule.dayStart, schedule.nightStart)
      ? schedule.dayThemeId
      : schedule.nightThemeId;
    const scheduled = byId(id);
    if (scheduled) return scheduled;
  }
  return byId(library.activeId);
}

/** "07:30" ↔ minutos. */
export function minutesToTime(minutes: number): string {
  const safe = Math.max(0, Math.min(MINUTES_PER_DAY - 1, Math.floor(minutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

export function timeToMinutes(text: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

// --- aplicação ---

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Texto legível sobre a cor (o maior contraste entre branco e quase preto). */
export function contrastText(hex: string): string {
  const light = luminance(hex);
  const onWhite = 1.05 / (light + 0.05);
  const onBlack = (light + 0.05) / (luminance("#111111") + 0.05);
  return onWhite >= onBlack ? "#ffffff" : "#111111";
}

/**
 * Variáveis que o tema define (as derivadas, como --card e --border, saem destas no CSS de
 * `.agz-themed`). Só cores #rrggbb e px: o main aceita só isso para a camada.
 */
export function themeCssVars(theme: ThemeContent): Record<string, string> {
  return {
    "--background": theme.colors.background,
    "--foreground": theme.colors.foreground,
    "--primary": theme.colors.accent,
    "--primary-foreground": contrastText(theme.colors.accent),
    "--secondary": theme.colors.bar,
    "--radius": `${Math.max(3, Math.round(theme.radius.panels / 2))}px`,
    "--agz-tab-radius": `${theme.radius.tabs}px`,
    "--agz-panel-radius": `${theme.radius.panels}px`,
  };
}

/** Papel de parede → valor de `background-image`. */
export function wallpaperCss(wallpaper: ThemeWallpaper): string {
  return wallpaper.kind === "image"
    ? `url("data:${wallpaper.mime};base64,${wallpaper.data}")`
    : `url("${wallpaper.url}")`;
}
