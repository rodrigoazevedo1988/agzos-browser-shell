// 5.5.5: opacidade dos menus translúcidos (pref `glassOpacity`). No app os menus de pasta
// dos favoritos e os painéis abrem na camada transparente acima da página, onde o
// backdrop-filter não alcança a página (outra view): o que segura a leitura é o fundo.

export const GLASS_OPACITY_MIN = 40;
export const GLASS_OPACITY_MAX = 100;
export const GLASS_OPACITY_DEFAULT = 70;

/** Inteiro entre 40 e 100; qualquer outra coisa volta ao padrão. */
export function clampGlassOpacity(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return GLASS_OPACITY_DEFAULT;
  return Math.min(GLASS_OPACITY_MAX, Math.max(GLASS_OPACITY_MIN, Math.round(value)));
}

/** Classe que leva o valor à camada dos painéis (ela só recebe nomes de classe). */
export function glassOpacityClass(value: number): string {
  return `glass-op-${clampGlassOpacity(value)}`;
}

/** Valor da classe `glass-op-NN` vinda da casca, ou null. */
export function glassOpacityOfClasses(classes: readonly string[]): number | null {
  for (const name of classes) {
    const match = /^glass-op-(\d{2,3})$/.exec(name);
    if (match) return clampGlassOpacity(Number(match[1]));
  }
  return null;
}
