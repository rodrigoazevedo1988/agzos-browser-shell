// Temas prontos do navegador, nos moldes dos do Agzos Code: cada família tem uma versão
// escura e uma clara, descritas por fundo, texto e destaque (a barra sai da mistura dos
// dois primeiros, quando a família não define a sua). Não ocupam a biblioteca do usuário:
// `activeId` e o agendamento apontam para o id do preset.

import { mix } from "./color";
import type { Theme, ThemeMode } from "./theme";

type Seed = readonly [background: string, foreground: string, accent: string, bar?: string];
type Family = readonly [id: string, label: string, dark: Seed, light: Seed, keywords?: string];

const FAMILIES: readonly Family[] = [
  [
    "claude-code",
    "Claude Code",
    ["#262624", "#faf9f5", "#d97757", "#1f1e1d"],
    ["#faf9f5", "#141413", "#b9532f", "#f0eee6"],
    "terracota argila laranja creme",
  ],
  // Paletas conhecidas de editores e terminais.
  [
    "github",
    "GitHub",
    ["#0d1117", "#e6edf3", "#2f81f7", "#161b22"],
    ["#ffffff", "#1f2328", "#0969da", "#f6f8fa"],
    "azul",
  ],
  [
    "dracula",
    "Dracula",
    ["#282a36", "#f8f8f2", "#bd93f9", "#21222c"],
    ["#fffbeb", "#1f1f1f", "#644ac9", "#efeddc"],
    "roxo",
  ],
  [
    "nord",
    "Nord",
    ["#2e3440", "#eceff4", "#88c0d0", "#272c36"],
    ["#eceff4", "#2e3440", "#4c6a92", "#e5e9f0"],
    "azul gelo",
  ],
  [
    "catppuccin",
    "Catppuccin",
    ["#1e1e2e", "#cdd6f4", "#cba6f7", "#181825"],
    ["#eff1f5", "#3c3f58", "#8839ef", "#e6e9ef"],
    "pastel lilás",
  ],
  [
    "tokyo-night",
    "Tokyo Night",
    ["#1a1b26", "#c0caf5", "#7aa2f7", "#16161e"],
    ["#e6e7ed", "#343b58", "#2959aa", "#d6d8df"],
    "azul noite",
  ],
  [
    "gruvbox",
    "Gruvbox",
    ["#282828", "#ebdbb2", "#fe8019", "#1d2021"],
    ["#fbf1c7", "#3c3836", "#af3a03", "#f2e5bc"],
    "laranja retrô",
  ],
  [
    "solarized",
    "Solarized",
    ["#002b36", "#dbe3e0", "#2aa198", "#073642"],
    ["#fdf6e3", "#3b4f56", "#1f6fa8", "#eee8d5"],
    "creme azul",
  ],
  [
    "one",
    "One",
    ["#282c34", "#dcdfe4", "#61afef", "#21252b"],
    ["#fafafa", "#383a42", "#4078f2", "#eaeaeb"],
    "atom azul",
  ],
  // Famílias do Agzos Code.
  ["monokai", "Monokai", ["#272822", "#f8f8f2", "#f92672"], ["#faf8f0", "#2a2a22", "#c7114f"]],
  ["neon", "Neon", ["#0b0b14", "#f0f0ff", "#ff2bd6"], ["#fafaff", "#14142b", "#c2009e"]],
  ["roxadao", "Roxadão", ["#1a1029", "#eee6ff", "#a855f7"], ["#f7f2ff", "#2a1745", "#7c2bd9"]],
  ["rosinha", "Rosinha", ["#241a20", "#f8e9f0", "#f4a3c4"], ["#fff5f9", "#3a2530", "#bd487d"]],
  ["rosao", "Rosão", ["#1f0f18", "#ffe8f3", "#ff3e9a"], ["#fff0f6", "#3b0d24", "#d3156e"]],
  ["espacial", "Espacial", ["#0a0e1f", "#e2e8ff", "#6c8cff"], ["#f2f5ff", "#121a3a", "#3d5bd9"]],
  [
    "verde-alien",
    "Verde Alien",
    ["#0c140e", "#dfffe4", "#7cff4f"],
    ["#f3fff2", "#14301a", "#2b8011"],
  ],
  ["oceano", "Oceano", ["#0b1c26", "#dceff7", "#2bb3d9"], ["#f0f8fb", "#0f2e3d", "#0a7aa0"]],
  ["floresta", "Floresta", ["#121a14", "#e1eadb", "#5fae5b"], ["#f4f7ef", "#1f2b1c", "#3c7a35"]],
  ["cafe", "Café", ["#1e1714", "#eadfd5", "#c98b5e"], ["#f8f1ea", "#2e2219", "#8a5530"]],
  ["grafite", "Grafite", ["#1c1d1f", "#e3e4e6", "#8fa3bf"], ["#f4f5f6", "#222326", "#4f6684"]],
  ["artico", "Ártico", ["#0f1a22", "#e6f2f7", "#7fd3f0"], ["#f5fafc", "#16303d", "#1d7ea6"]],
  [
    "por-do-sol",
    "Pôr do Sol",
    ["#1f1420", "#fbe6d9", "#ff8a4c"],
    ["#fff4ec", "#3a1f1a", "#c94f1a"],
  ],
  ["aurora", "Aurora", ["#0d1420", "#e3f1ec", "#4ade9b"], ["#f2f8f6", "#13261f", "#148055"]],
  ["cereja", "Cereja", ["#1e0f12", "#f7e3e6", "#e8364f"], ["#fff4f5", "#3a1219", "#c21f38"]],
  ["lavanda", "Lavanda", ["#1d1a26", "#ece8f5", "#b9a3f0"], ["#f8f6fc", "#2b2640", "#6b4fc0"]],
  ["menta", "Menta", ["#10201c", "#def5ee", "#4fe3b5"], ["#f1fbf7", "#123229", "#0c7f5e"]],
  ["areia", "Areia", ["#23201a", "#ede6d6", "#d9b77e"], ["#faf6ec", "#34301f", "#8c6a26"]],
  ["vinho", "Vinho", ["#1c0e14", "#f2e1e7", "#c24468"], ["#fbf3f5", "#3a1522", "#962649"]],
  ["cobalto", "Cobalto", ["#0c1530", "#e1e9ff", "#4d8ef7"], ["#f3f6ff", "#0f1e47", "#1d4ed8"]],
  ["ouro", "Ouro", ["#1a160c", "#f3ebd3", "#e5b93a"], ["#fcf8ec", "#33280c", "#8c6a00"]],
  ["carvao", "Carvão", ["#121212", "#dadada", "#ff7849"], ["#f2f2f2", "#1e1e1e", "#b8431a"]],
  ["pessego", "Pêssego", ["#241b18", "#fce9de", "#ffaa80"], ["#fff6f0", "#3d2a20", "#b9592b"]],
  ["sakura", "Sakura", ["#201a1f", "#f8eef2", "#f29cb8"], ["#fff7fa", "#3a2a31", "#b8497a"]],
  ["cyberpunk", "Cyberpunk", ["#0e0a1a", "#f2f2ff", "#f7e600"], ["#fffde8", "#1a1430", "#b3007a"]],
  ["matrix", "Matrix", ["#050a05", "#c8f7c5", "#00e05a"], ["#f2fbf2", "#0b2a0e", "#0a7a2a"]],
  ["nordico", "Nórdico", ["#202631", "#dde3ea", "#a3c9b8"], ["#f4f6f8", "#262d38", "#3e7a63"]],
  ["deserto", "Deserto", ["#241c14", "#f0e2cf", "#e07a3f"], ["#fbf3e6", "#3b2a18", "#a8501b"]],
  ["tropical", "Tropical", ["#0e1f1c", "#e6faf3", "#ffb13b"], ["#f4fffb", "#10332b", "#0d7f6f"]],
  ["coral", "Coral", ["#1f1615", "#fce8e4", "#ff7f6b"], ["#fff5f3", "#3b1f1a", "#c4432e"]],
  ["ameixa", "Ameixa", ["#1e1220", "#f0e3f2", "#c266c9"], ["#fbf4fb", "#36193a", "#8e3394"]],
  ["jade", "Jade", ["#0f1e19", "#e0f2ea", "#3fbf8f"], ["#f2f9f6", "#133026", "#0e7a55"]],
  ["ambar", "Âmbar", ["#1e1508", "#f7e7cb", "#ffa726"], ["#fff8eb", "#3a2708", "#a35a00"]],
  ["gelo", "Gelo", ["#121a20", "#eef6fa", "#b5e3f5"], ["#f8fcfe", "#1b2c36", "#2f7da3"]],
  ["vulcao", "Vulcão", ["#1a0c08", "#fbe3d6", "#ff4a1c"], ["#fff4ef", "#3a130a", "#c2300b"]],
  [
    "noite-estrelada",
    "Noite Estrelada",
    ["#0b1026", "#e8ecff", "#ffd166"],
    ["#f5f6ff", "#1a1f45", "#3842b0"],
  ],
  ["pastel", "Pastel", ["#22222c", "#ededf7", "#a8c8ff"], ["#fbfaff", "#33334a", "#5b6fc7"]],
  ["oliva", "Oliva", ["#1a1c12", "#ecebd9", "#b5b84a"], ["#f8f8ee", "#2c2d1a", "#6b6e12"]],
];

const PREFIX = "preset-";
const MODE_LABEL: Record<ThemeMode, string> = { dark: "Escuro", light: "Claro" };

export type ThemePreset = Theme & { family: string; keywords: string };

function build([family, label, dark, light, keywords = ""]: Family): ThemePreset[] {
  return (["dark", "light"] as const).map((mode) => {
    const [background, foreground, accent, bar] = mode === "dark" ? dark : light;
    return {
      id: `${PREFIX}${family}-${mode}`,
      family,
      keywords,
      name: `${label} ${MODE_LABEL[mode]}`,
      mode,
      colors: { background, foreground, accent, bar: bar ?? mix(background, foreground, 0.05) },
      radius: { tabs: 7, panels: 14 },
      wallpaper: null,
      wallpaperBlur: 0,
      wallpaperOpacity: 100,
      updatedAt: 0,
    };
  });
}

export const THEME_PRESETS: readonly ThemePreset[] = FAMILIES.flatMap(build);

const BY_ID = new Map(THEME_PRESETS.map((preset) => [preset.id, preset]));

export function themePreset(id: string | null): ThemePreset | null {
  return id === null ? null : (BY_ID.get(id) ?? null);
}

/** Id da mesma família no modo pedido (null quando `id` não é um tema pronto). */
export function presetInMode(id: string | null, mode: ThemeMode): string | null {
  const preset = themePreset(id);
  return preset ? `${PREFIX}${preset.family}-${mode}` : null;
}
