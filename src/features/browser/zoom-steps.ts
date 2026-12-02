/**
 * Degraus de zoom do Chrome, os mesmos de electron/zoom.cjs (um teste confere). 5.4: o
 * slider da barra de status anda por eles e o main só aceita estes valores.
 */
export const ZOOM_STEPS: readonly number[] = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5,
];

/** Índice do degrau mais perto do fator (o zoom guardado pode vir de outra versão). */
export function zoomStepIndex(factor: number): number {
  const value = Number.isFinite(factor) && factor > 0 ? factor : 1;
  let best = 0;
  for (let index = 1; index < ZOOM_STEPS.length; index += 1) {
    if (Math.abs(ZOOM_STEPS[index]! - value) < Math.abs(ZOOM_STEPS[best]! - value)) best = index;
  }
  return best;
}
