// Contas de cor dos temas (hex #rrggbb), sem dependências.

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

export function luminance(hex: string): number {
  const [red, green, blue] = channels(hex).map((raw) => {
    const value = raw / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** Razão de contraste WCAG entre duas cores. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

/** Mistura `a` com `b` (0 é `a`, 1 é `b`). */
export function mix(a: string, b: string, amount: number): string {
  const other = channels(b);
  return `#${channels(a)
    .map((value, index) => Math.round(value + (other[index]! - value) * amount))
    .map((value) => value.toString(16).padStart(2, "0"))
    .join("")}`;
}

/** Texto legível sobre a cor (o maior contraste entre branco e quase preto). */
export function contrastText(hex: string): string {
  return contrast("#ffffff", hex) >= contrast("#111111", hex) ? "#ffffff" : "#111111";
}
