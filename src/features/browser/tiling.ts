/**
 * Tiling de guias (5.3, flag `tab_tiling`): a tela dividida do 2.0 (duas guias) virou uma
 * árvore de divisões. Cada divisão tem uma orientação e a proporção de cada filho; as
 * folhas são guias. Regras puras: o reducer, a casca (posição dos panes e das divisórias)
 * e a leitura de sessões salvas usam este módulo, sem DOM nem estado.
 */

/** Limite prático de panes numa janela (3×3). */
export const TILE_LIMIT = 9;
/** Menor fatia que um filho pode ter dentro da divisão dele (fração de 0 a 1). */
export const MIN_TILE_SIZE = 0.1;
/** Profundidade máxima aceita ao ler uma sessão salva (evita árvore patológica). */
const MAX_DEPTH = 6;

/** `row`: filhos lado a lado (divisórias verticais); `column`: um embaixo do outro. */
export type TileDir = "row" | "column";
export type TileLeaf = { tab: number };
export type TileSplit = { dir: TileDir; sizes: number[]; children: TileNode[] };
export type TileNode = TileLeaf | TileSplit;
/** Layout salvo na sessão da janela (`split`). */
export type TileLayout = { root: TileNode };
/** Onde a guia arrastada cai em relação ao pane: numa borda (divide) ou no centro (troca). */
export type TileEdge = "left" | "right" | "top" | "bottom" | "center";
/** Layouts prontos: vertical (lado a lado), horizontal (empilhados) e grade. */
export type TilePreset = "vertical" | "horizontal" | "grid";
export type TileDirection = "left" | "right" | "up" | "down";
/** Caminho até um nó: índices dos filhos a partir da raiz. */
export type TilePath = number[];
export type TileRect = { x: number; y: number; width: number; height: number };
export type TileDivider = {
  path: TilePath;
  /** A divisória fica entre os filhos `index` e `index + 1`. */
  index: number;
  dir: TileDir;
  rect: TileRect;
  /** Área da divisão inteira (para converter a posição do ponteiro em proporção). */
  box: TileRect;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isLeaf(node: TileNode): node is TileLeaf {
  return "tab" in node;
}

/** Guias do layout na ordem de leitura (esquerda→direita, cima→baixo). */
export function tileIds(node: TileNode | null | undefined): number[] {
  if (!node) return [];
  if (isLeaf(node)) return [node.tab];
  return node.children.flatMap(tileIds);
}

export function tileCount(node: TileNode | null | undefined): number {
  return tileIds(node).length;
}

function leaf(tab: number): TileLeaf {
  return { tab };
}

function evenSizes(count: number): number[] {
  return Array.from({ length: count }, () => 1 / count);
}

function scaled(sizes: number[]): number[] {
  const valid = sizes.map((size) => (Number.isFinite(size) && size > 0 ? size : 0));
  const total = valid.reduce((sum, size) => sum + size, 0);
  if (total <= 0) return evenSizes(sizes.length);
  return valid.map((size) => size / total);
}

function normalizeNode(node: TileNode, seen: Set<number>): TileNode | null {
  if (isLeaf(node)) {
    if (!Number.isSafeInteger(node.tab) || seen.has(node.tab)) return null;
    seen.add(node.tab);
    return leaf(node.tab);
  }
  const children: TileNode[] = [];
  const sizes: number[] = [];
  const raw = scaled(node.children.map((_, index) => node.sizes[index] ?? 0));
  node.children.forEach((child, index) => {
    const clean = normalizeNode(child, seen);
    if (!clean) return;
    const size = raw[index] ?? 0;
    // Filho com a mesma orientação: os netos sobem (a proporção deles vira a do pai).
    if (!isLeaf(clean) && clean.dir === node.dir) {
      clean.children.forEach((grand, grandIndex) => {
        children.push(grand);
        sizes.push(size * (clean.sizes[grandIndex] ?? 0));
      });
      return;
    }
    children.push(clean);
    sizes.push(size);
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0]!;
  return { dir: node.dir, sizes: scaled(sizes), children };
}

/**
 * Forma canônica: sem divisão vazia ou de um filho só, sem divisão dentro de outra com a
 * mesma orientação, guias repetidas só na primeira posição e proporções somando 1.
 */
export function normalizeTile(node: TileNode | null | undefined): TileNode | null {
  return node ? normalizeNode(node, new Set()) : null;
}

/** Duas guias lado a lado (a tela dividida do 2.0). */
export function pairTile(a: number, b: number, ratio = 0.5): TileNode {
  const first = Math.min(1 - MIN_TILE_SIZE, Math.max(MIN_TILE_SIZE, ratio));
  return { dir: "row", sizes: [first, 1 - first], children: [leaf(a), leaf(b)] };
}

/** Layout pronto com as guias na ordem dada (até TILE_LIMIT). */
export function presetTile(ids: readonly number[], preset: TilePreset): TileNode | null {
  const unique = [...new Set(ids.filter(Number.isSafeInteger))].slice(0, TILE_LIMIT);
  if (unique.length < 2) return null;
  if (preset !== "grid") {
    return normalizeTile({
      dir: preset === "vertical" ? "row" : "column",
      sizes: evenSizes(unique.length),
      children: unique.map(leaf),
    });
  }
  // Grade: colunas = ⌈√n⌉; a última linha pode ter menos panes (eles ocupam a largura).
  const columns = Math.ceil(Math.sqrt(unique.length));
  const rows: TileNode[] = [];
  for (let start = 0; start < unique.length; start += columns) {
    const line = unique.slice(start, start + columns);
    rows.push({ dir: "row", sizes: evenSizes(line.length), children: line.map(leaf) });
  }
  return normalizeTile({ dir: "column", sizes: evenSizes(rows.length), children: rows });
}

/** Caminho até a folha da guia, ou null. */
export function pathOf(node: TileNode, tab: number, path: TilePath = []): TilePath | null {
  if (isLeaf(node)) return node.tab === tab ? path : null;
  for (let index = 0; index < node.children.length; index += 1) {
    const found = pathOf(node.children[index]!, tab, [...path, index]);
    if (found) return found;
  }
  return null;
}

export function nodeAt(node: TileNode, path: TilePath): TileNode | null {
  let current: TileNode = node;
  for (const index of path) {
    if (isLeaf(current)) return null;
    const next = current.children[index];
    if (!next) return null;
    current = next;
  }
  return current;
}

/** Copia a árvore trocando o nó em `path` pelo resultado de `change`. */
function updateAt(
  node: TileNode,
  path: TilePath,
  change: (target: TileNode) => TileNode,
): TileNode {
  if (path.length === 0) return change(node);
  if (isLeaf(node)) return node;
  const [head, ...rest] = path;
  return {
    ...node,
    sizes: [...node.sizes],
    children: node.children.map((child, index) =>
      index === head ? updateAt(child, rest, change) : child,
    ),
  };
}

/** Troca a guia de uma folha (a outra guia, se já estiver no layout, fica no lugar desta). */
export function replaceTile(node: TileNode, from: number, to: number): TileNode {
  const swap = (current: TileNode): TileNode => {
    if (isLeaf(current)) {
      if (current.tab === from) return leaf(to);
      if (current.tab === to) return leaf(from);
      return current;
    }
    return { ...current, sizes: [...current.sizes], children: current.children.map(swap) };
  };
  return swap(node);
}

/** Tira a guia do layout; sobra null quando não fica nenhuma guia. */
export function removeTile(node: TileNode, tab: number): TileNode | null {
  const drop = (current: TileNode): TileNode | null => {
    if (isLeaf(current)) return current.tab === tab ? null : current;
    const children: TileNode[] = [];
    const sizes: number[] = [];
    current.children.forEach((child, index) => {
      const next = drop(child);
      if (!next) return;
      children.push(next);
      sizes.push(current.sizes[index] ?? 0);
    });
    if (children.length === 0) return null;
    return { dir: current.dir, sizes, children };
  };
  return normalizeTile(drop(node));
}

/**
 * Põe `tab` junto do pane de `target`. Numa borda, o pane divide ao meio (ou ganha um
 * vizinho na divisão de mesma orientação); no centro, as duas guias trocam de lugar (ou a
 * nova ocupa o pane, se não estava no layout). Acima do limite nada muda.
 */
export function insertTile(node: TileNode, target: number, tab: number, edge: TileEdge): TileNode {
  if (target === tab || !pathOf(node, target)) return node;
  const present = pathOf(node, tab) !== null;
  if (edge === "center") return normalizeTile(replaceTile(node, target, tab)) ?? node;
  let base: TileNode = node;
  if (present) {
    const without = removeTile(node, tab);
    if (!without) return node;
    base = without;
  } else if (tileCount(node) >= TILE_LIMIT) {
    return node;
  }
  const path = pathOf(base, target);
  if (!path) return node;
  const dir: TileDir = edge === "left" || edge === "right" ? "row" : "column";
  const before = edge === "left" || edge === "top";
  const parentPath = path.slice(0, -1);
  const parent = path.length > 0 ? nodeAt(base, parentPath) : null;
  if (parent && !isLeaf(parent) && parent.dir === dir) {
    const index = path[path.length - 1]!;
    return (
      normalizeTile(
        updateAt(base, parentPath, (current) => {
          if (isLeaf(current)) return current;
          const half = (current.sizes[index] ?? 0) / 2;
          const sizes = [...current.sizes];
          const children = [...current.children];
          sizes.splice(index, 1, half, half);
          children.splice(before ? index : index + 1, 0, leaf(tab));
          return { dir: current.dir, sizes, children };
        }),
      ) ?? node
    );
  }
  return (
    normalizeTile(
      updateAt(base, path, (current) => ({
        dir,
        sizes: [0.5, 0.5],
        children: before ? [leaf(tab), current] : [current, leaf(tab)],
      })),
    ) ?? node
  );
}

/**
 * Arrasta a divisória entre os filhos `index` e `index + 1` da divisão em `path` para
 * `position` (fração da divisão, 0–1). Os dois vizinhos dividem o espaço deles; ninguém
 * fica menor que MIN_TILE_SIZE.
 */
export function resizeTile(
  node: TileNode,
  path: TilePath,
  index: number,
  position: number,
): TileNode {
  const target = nodeAt(node, path);
  if (!target || isLeaf(target) || !Number.isFinite(position)) return node;
  const a = target.sizes[index];
  const b = target.sizes[index + 1];
  if (a === undefined || b === undefined) return node;
  const pair = a + b;
  if (pair < MIN_TILE_SIZE * 2) return node;
  const start = target.sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
  const first = Math.min(pair - MIN_TILE_SIZE, Math.max(MIN_TILE_SIZE, position - start));
  if (Math.abs(first - a) < 1e-6) return node;
  return updateAt(node, path, (current) => {
    if (isLeaf(current)) return current;
    const sizes = [...current.sizes];
    sizes[index] = first;
    sizes[index + 1] = pair - first;
    return { ...current, sizes };
  });
}

/** Inverte a ordem dos filhos da raiz ("Trocar os lados"). */
export function mirrorTile(node: TileNode): TileNode {
  if (isLeaf(node)) return node;
  return { ...node, sizes: [...node.sizes].reverse(), children: [...node.children].reverse() };
}

/**
 * Retângulos de cada pane e de cada divisória dentro de `box`, com `gap` pixels entre os
 * panes (a divisória ocupa o vão). Posições inteiras, sem sobra nem sobreposição.
 */
export function tileRects(
  node: TileNode,
  box: TileRect,
  gap = 0,
): { panes: Map<number, TileRect>; dividers: TileDivider[] } {
  const panes = new Map<number, TileRect>();
  const dividers: TileDivider[] = [];
  const walk = (current: TileNode, rect: TileRect, path: TilePath) => {
    if (isLeaf(current)) {
      panes.set(current.tab, rect);
      return;
    }
    const horizontal = current.dir === "row";
    const length = horizontal ? rect.width : rect.height;
    const origin = horizontal ? rect.x : rect.y;
    const count = current.children.length;
    const free = Math.max(0, length - gap * (count - 1));
    const sizes = scaled(current.sizes);
    let used = 0;
    let cursor = origin;
    current.children.forEach((child, index) => {
      used += sizes[index] ?? 0;
      const end =
        index === count - 1 ? origin + length : Math.round(origin + free * used + gap * index);
      const span = Math.max(0, end - cursor);
      const childRect = horizontal
        ? { x: cursor, y: rect.y, width: span, height: rect.height }
        : { x: rect.x, y: cursor, width: rect.width, height: span };
      walk(child, childRect, [...path, index]);
      if (index < count - 1) {
        dividers.push({
          path,
          index,
          dir: current.dir,
          rect: horizontal
            ? { x: end, y: rect.y, width: gap, height: rect.height }
            : { x: rect.x, y: end, width: rect.width, height: gap },
          box: rect,
        });
      }
      cursor = end + gap;
    });
  };
  walk(node, box, []);
  return { panes, dividers };
}

/** Zona do pane sob o ponteiro: perto de uma borda (um quarto do lado) ou no centro. */
export function dropEdge(rect: TileRect, point: { x: number; y: number }): TileEdge {
  if (rect.width <= 0 || rect.height <= 0) return "center";
  const dx = (point.x - rect.x) / rect.width;
  const dy = (point.y - rect.y) / rect.height;
  const distances: [TileEdge, number][] = [
    ["left", dx],
    ["right", 1 - dx],
    ["top", dy],
    ["bottom", 1 - dy],
  ];
  const [edge, distance] = distances.reduce((best, item) => (item[1] < best[1] ? item : best));
  return distance < 0.25 ? edge : "center";
}

/** Prévia de onde a guia vai cair: a metade do pane na borda, ou o pane todo no centro. */
export function dropPreview(rect: TileRect, edge: TileEdge): TileRect {
  const halfW = Math.round(rect.width / 2);
  const halfH = Math.round(rect.height / 2);
  switch (edge) {
    case "left":
      return { ...rect, width: halfW };
    case "right":
      return { ...rect, x: rect.x + rect.width - halfW, width: halfW };
    case "top":
      return { ...rect, height: halfH };
    case "bottom":
      return { ...rect, y: rect.y + rect.height - halfH, height: halfH };
    default:
      return rect;
  }
}

/** Pane vizinho na direção dada (para mover o foco pelo teclado), ou null. */
export function neighborTile(node: TileNode, tab: number, direction: TileDirection): number | null {
  const { panes } = tileRects(node, { x: 0, y: 0, width: 10_000, height: 10_000 });
  const from = panes.get(tab);
  if (!from) return null;
  const overlap = (a0: number, a1: number, b0: number, b1: number) =>
    Math.min(a1, b1) - Math.max(a0, b0);
  let best: { id: number; distance: number; shared: number } | null = null;
  for (const [id, rect] of panes) {
    if (id === tab) continue;
    let distance: number;
    let shared: number;
    if (direction === "left" || direction === "right") {
      distance =
        direction === "left" ? from.x - (rect.x + rect.width) : rect.x - (from.x + from.width);
      shared = overlap(from.y, from.y + from.height, rect.y, rect.y + rect.height);
    } else {
      distance =
        direction === "up" ? from.y - (rect.y + rect.height) : rect.y - (from.y + from.height);
      shared = overlap(from.x, from.x + from.width, rect.x, rect.x + rect.width);
    }
    if (distance < 0 || shared <= 0) continue;
    if (!best || distance < best.distance || (distance === best.distance && shared > best.shared)) {
      best = { id, distance, shared };
    }
  }
  return best?.id ?? null;
}

function parseNode(value: unknown, depth: number): TileNode | null {
  if (!isObject(value) || depth > MAX_DEPTH) return null;
  if ("tab" in value) {
    return Number.isSafeInteger(value["tab"]) ? leaf(value["tab"] as number) : null;
  }
  const dir = value["dir"];
  const children = value["children"];
  if ((dir !== "row" && dir !== "column") || !Array.isArray(children)) return null;
  if (children.length === 0 || children.length > TILE_LIMIT) return null;
  const parsed = children.map((child) => parseNode(child, depth + 1));
  const rawSizes = Array.isArray(value["sizes"]) ? value["sizes"] : [];
  const sizes = parsed.map((_, index) => {
    const size = rawSizes[index];
    return typeof size === "number" && Number.isFinite(size) && size > 0 ? size : 0;
  });
  const kept: TileNode[] = [];
  const keptSizes: number[] = [];
  parsed.forEach((child, index) => {
    if (!child) return;
    kept.push(child);
    keptSizes.push(sizes[index] ?? 0);
  });
  if (kept.length === 0) return null;
  // Proporção faltando ou inválida: todos iguais.
  const finalSizes = keptSizes.every((size) => size > 0) ? keptSizes : evenSizes(kept.length);
  return { dir, sizes: finalSizes, children: kept };
}

/**
 * Lê o layout de uma sessão salva. Aceita a árvore (5.3) e a tela dividida do 2.0
 * (`{ ids: [a, b], ratio }`), que vira uma divisão lado a lado. Precisa sobrar de 2 a
 * TILE_LIMIT guias distintas.
 */
export function parseTileLayout(value: unknown): TileLayout | null {
  if (!isObject(value)) return null;
  let root: TileNode | null = null;
  if (Array.isArray(value["ids"])) {
    const ids = value["ids"];
    if (ids.length !== 2) return null;
    const [a, b] = ids;
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a === b) return null;
    const ratio =
      typeof value["ratio"] === "number" && Number.isFinite(value["ratio"]) ? value["ratio"] : 0.5;
    root = pairTile(a as number, b as number, ratio);
  } else {
    root = normalizeTile(parseNode(value["root"], 0));
  }
  if (!root || isLeaf(root)) return null;
  const count = tileCount(root);
  if (count < 2 || count > TILE_LIMIT) return null;
  return { root };
}

/** Cópia JSON do layout para gravar na sessão (já na forma canônica). */
export function serializeTileLayout(layout: TileLayout): TileLayout | null {
  const root = normalizeTile(layout.root);
  if (!root || isLeaf(root)) return null;
  return JSON.parse(JSON.stringify({ root })) as TileLayout;
}
