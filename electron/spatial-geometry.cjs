// Navegação espacial (5.4.0): regras puras de geometria. Sem DOM e sem dependências: o
// main leva a fonte destas funções ao script do mundo isolado 4139 (spatial-nav.cjs), então
// elas não podem usar nada de fora do próprio corpo.

/**
 * Vizinho na direção: índice em `candidates` (retângulos {left, top, right, bottom} em px da
 * janela) a partir de `from`, ou -1. Só vale quem está adiante na direção; entre eles ganha
 * a menor distância no eixo somada ao desvio lateral com peso (sobreposição lateral conta a
 * favor), como na navegação espacial do Vivaldi/Opera. Sem ninguém inteiramente adiante,
 * aceita quem tem o centro adiante (elementos que se sobrepõem, como linhas de uma tabela).
 */
function pickNeighbor(from, candidates, dir) {
  if (!from || !Array.isArray(candidates)) return -1;
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  const center = (r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });
  const fc = center(from);
  const EDGE = 1;
  let best = -1;
  let bestScore = Infinity;
  let loose = -1;
  let looseScore = Infinity;
  for (let i = 0; i < candidates.length; i += 1) {
    const r = candidates[i];
    if (!r || !(r.right > r.left) || !(r.bottom > r.top)) continue;
    const c = center(r);
    // Distância no eixo da direção (0 se encostado) e se está inteiramente adiante.
    let gap;
    let ahead;
    if (dir === "right") {
      gap = r.left - from.right;
      ahead = r.left >= from.right - EDGE;
    } else if (dir === "left") {
      gap = from.left - r.right;
      ahead = r.right <= from.left + EDGE;
    } else if (dir === "down") {
      gap = r.top - from.bottom;
      ahead = r.top >= from.bottom - EDGE;
    } else if (dir === "up") {
      gap = from.top - r.bottom;
      ahead = r.bottom <= from.top + EDGE;
    } else return -1;
    // Desvio lateral: distância entre as faixas no outro eixo (0 se elas se sobrepõem).
    const lo1 = horizontal ? from.top : from.left;
    const hi1 = horizontal ? from.bottom : from.right;
    const lo2 = horizontal ? r.top : r.left;
    const hi2 = horizontal ? r.bottom : r.right;
    const overlap = Math.min(hi1, hi2) - Math.max(lo1, lo2);
    const lateral = overlap >= 0 ? 0 : -overlap;
    const centerLateral = horizontal ? Math.abs(c.y - fc.y) : Math.abs(c.x - fc.x);
    const score =
      Math.max(0, gap) + lateral * 3 + centerLateral * 0.1 - Math.max(0, overlap) * 0.05;
    if (ahead) {
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
      continue;
    }
    const along = horizontal ? (c.x - fc.x) * sign : (c.y - fc.y) * sign;
    if (along <= EDGE) continue;
    const loosed = along + centerLateral * 3;
    if (loosed < looseScore) {
      looseScore = loosed;
      loose = i;
    }
  }
  return best >= 0 ? best : loose;
}

/**
 * Sem nada em foco: o primeiro visível vindo da borda de onde se entra, em ordem de
 * leitura. Para baixo, o mais alto (empate: o mais à esquerda); para cima, o mais baixo;
 * para a direita, o mais à esquerda (empate: o mais alto); para a esquerda, o mais à
 * direita. -1 sem candidatos.
 */
function entryIndex(candidates, dir) {
  if (!Array.isArray(candidates)) return -1;
  const keyOf = (r) => {
    if (dir === "down") return [r.top, r.left];
    if (dir === "up") return [-r.bottom, r.left];
    if (dir === "right") return [r.left, r.top];
    if (dir === "left") return [-r.right, r.top];
    return null;
  };
  let best = -1;
  let bestKey = null;
  for (let i = 0; i < candidates.length; i += 1) {
    const r = candidates[i];
    if (!r || !(r.right > r.left) || !(r.bottom > r.top)) continue;
    const key = keyOf(r);
    if (!key) return -1;
    if (
      !bestKey ||
      key[0] < bestKey[0] - 1 ||
      (Math.abs(key[0] - bestKey[0]) <= 1 && key[1] < bestKey[1])
    ) {
      best = i;
      bestKey = key;
    }
  }
  return best;
}

module.exports = { pickNeighbor, entryIndex };
