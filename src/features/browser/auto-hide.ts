/**
 * 5.4 (flag auto_hide_ui): "Ocultar a interface". Regras puras de quando cada faixa da
 * casca reaparece: encostar o ponteiro na borda da janela mostra a faixa daquele lado
 * (em cima: guias, endereço e favoritos; à esquerda: barra lateral e guias verticais;
 * embaixo: barra de status) e ela some quando o ponteiro sai da área dela.
 */

export type RevealState = { top: boolean; left: boolean; bottom: boolean };

export const NO_REVEAL: RevealState = Object.freeze({ top: false, left: false, bottom: false });

/** Distância da borda (px) que conta como "encostar". */
export const EDGE_PX = 4;
/** Folga além da faixa antes de esconder (o ponteiro passando rente à borda dela). */
export const LEAVE_SLACK_PX = 12;

export type RevealInput = {
  /** Ponteiro em coordenadas da janela (conteúdo); null: fora da janela. */
  point: { x: number; y: number } | null;
  size: { width: number; height: number };
  /** Até onde vai cada faixa mostrada (px a partir da borda dela); 0 = sem faixa. */
  extent: { top: number; left: number; bottom: number };
  /** Faixas que existem nesta janela (sem barra lateral, a esquerda não abre). */
  available: { top: boolean; left: boolean; bottom: boolean };
  /** Faixas presas abertas (omnibox com foco, painel aberto a partir da barra). */
  pinned: { top: boolean; left: boolean; bottom: boolean };
};

/** Próximo estado das faixas a partir do ponteiro (puro). */
export function nextReveal(current: RevealState, input: RevealInput): RevealState {
  const { point, size, extent, available, pinned } = input;
  const decide = (
    side: keyof RevealState,
    touching: boolean,
    inside: (reach: number) => boolean,
  ): boolean => {
    if (!available[side]) return false;
    if (pinned[side]) return true;
    if (!point) return false;
    if (touching) return true;
    return current[side] && inside(extent[side] + LEAVE_SLACK_PX);
  };
  return {
    top: decide("top", point !== null && point.y <= EDGE_PX, (reach) => point!.y <= reach),
    left: decide("left", point !== null && point.x <= EDGE_PX, (reach) => point!.x <= reach),
    bottom: decide(
      "bottom",
      point !== null && point.y >= size.height - 1 - EDGE_PX,
      (reach) => point!.y >= size.height - reach,
    ),
  };
}

export function sameReveal(a: RevealState, b: RevealState): boolean {
  return a.top === b.top && a.left === b.left && a.bottom === b.bottom;
}
