// Capa desenhada para faixas sem arte embutida: cor e iniciais saem do próprio nome, então a
// mesma música (ou o mesmo álbum) tem sempre a mesma capa. Puro.

export type Sleeve = { ground: string; ink: string; initials: string };

/** Fundo e tinta de cada capa; o contraste entre os dois passa de 3:1. */
export const SLEEVE_COLORS: readonly (readonly [ground: string, ink: string])[] = [
  ["#7a1418", "#f3c9a5"],
  ["#1f3a4d", "#e8b04a"],
  ["#9c3f1c", "#f7e3c0"],
  ["#2f4a3a", "#d9d2a6"],
  ["#4a2338", "#f0a58f"],
  ["#6d5216", "#fff0c9"],
  ["#4b2a22", "#e9a37a"],
  ["#1d4744", "#f0d6c2"],
];

function hash(text: string): number {
  let value = 0;
  for (const char of text) value = (value * 31 + char.codePointAt(0)!) >>> 0;
  return value;
}

/** Até duas iniciais; números de faixa no começo ("03 - Título") não contam. */
export function initialsOf(name: string): string {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const named = words.filter((word) => /^\p{L}/u.test(word));
  const letters = (named.length ? named : words).slice(0, 2).map((word) => [...word][0]!);
  return letters.join("").toLocaleUpperCase("pt-BR") || "♪";
}

/** `seed` decide a cor (álbum ou pasta); `name` decide as iniciais. */
export function sleeveOf(name: string, seed = name): Sleeve {
  const [ground, ink] = SLEEVE_COLORS[hash(seed) % SLEEVE_COLORS.length]!;
  return { ground, ink, initials: initialsOf(name) };
}
