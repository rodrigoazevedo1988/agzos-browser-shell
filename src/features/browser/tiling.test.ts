import { describe, expect, it } from "vitest";

import {
  TILE_LIMIT,
  dropEdge,
  dropPreview,
  insertTile,
  mirrorTile,
  neighborTile,
  normalizeTile,
  pairTile,
  parseTileLayout,
  presetTile,
  removeTile,
  resizeTile,
  serializeTileLayout,
  tileIds,
  tileRects,
  type TileNode,
} from "./tiling";

const box = { x: 0, y: 0, width: 1000, height: 600 };

describe("tiling (5.3): árvore de divisões", () => {
  it("par lado a lado e presets vertical, horizontal e grade", () => {
    expect(pairTile(1, 2)).toEqual({
      dir: "row",
      sizes: [0.5, 0.5],
      children: [{ tab: 1 }, { tab: 2 }],
    });
    expect(presetTile([1, 2, 3], "vertical")).toMatchObject({ dir: "row" });
    expect(presetTile([1, 2, 3], "horizontal")).toMatchObject({ dir: "column" });
    const grid = presetTile([1, 2, 3, 4], "grid")!;
    expect(grid).toMatchObject({ dir: "column", sizes: [0.5, 0.5] });
    expect(tileIds(grid)).toEqual([1, 2, 3, 4]);
    // 5 guias: 3 colunas, a segunda linha com 2.
    const five = presetTile([1, 2, 3, 4, 5], "grid")!;
    expect(tileIds(five)).toEqual([1, 2, 3, 4, 5]);
    expect(presetTile([1], "grid")).toBeNull();
    expect(tileIds(presetTile([...Array(12).keys()], "vertical"))).toHaveLength(TILE_LIMIT);
  });

  it("inserir na borda divide o pane; na mesma orientação vira vizinho", () => {
    let tree: TileNode = pairTile(1, 2);
    tree = insertTile(tree, 2, 3, "right");
    expect(tree).toEqual({
      dir: "row",
      sizes: [0.5, 0.25, 0.25],
      children: [{ tab: 1 }, { tab: 2 }, { tab: 3 }],
    });
    tree = insertTile(tree, 1, 4, "bottom");
    expect(tree).toEqual({
      dir: "row",
      sizes: [0.5, 0.25, 0.25],
      children: [
        { dir: "column", sizes: [0.5, 0.5], children: [{ tab: 1 }, { tab: 4 }] },
        { tab: 2 },
        { tab: 3 },
      ],
    });
    tree = insertTile(tree, 4, 5, "top");
    expect(tileIds(tree)).toEqual([1, 5, 4, 2, 3]);
    // Já no layout: muda de lugar; no centro troca com o alvo.
    expect(tileIds(insertTile(tree, 1, 3, "left"))).toEqual([3, 1, 5, 4, 2]);
    expect(tileIds(insertTile(tree, 1, 3, "center"))).toEqual([3, 5, 4, 2, 1]);
    // Fora do layout no centro: a nova guia ocupa o pane.
    expect(tileIds(insertTile(tree, 2, 9, "center"))).toEqual([1, 5, 4, 9, 3]);
    // Alvo inexistente ou a própria guia: nada muda.
    expect(insertTile(tree, 42, 7, "left")).toBe(tree);
    expect(insertTile(tree, 1, 1, "left")).toBe(tree);
  });

  it("respeita o limite de panes", () => {
    let tree: TileNode = presetTile([1, 2, 3, 4, 5, 6, 7, 8, 9], "grid")!;
    const full = tree;
    tree = insertTile(tree, 1, 10, "right");
    expect(tree).toBe(full);
    // Trocar no centro continua valendo.
    expect(tileIds(insertTile(tree, 1, 10, "center"))).toContain(10);
  });

  it("remover reequilibra e desfaz divisões de um filho só", () => {
    const tree = insertTile(insertTile(pairTile(1, 2), 1, 3, "bottom"), 2, 4, "right");
    const without3 = removeTile(tree, 3)!;
    expect(without3).toEqual({
      dir: "row",
      sizes: [0.5, 0.25, 0.25],
      children: [{ tab: 1 }, { tab: 2 }, { tab: 4 }],
    });
    const only = removeTile(removeTile(without3, 2)!, 4);
    expect(only).toEqual({ tab: 1 });
    expect(removeTile({ tab: 1 }, 1)).toBeNull();
  });

  it("redimensionar move só os dois vizinhos e respeita o mínimo", () => {
    const tree = presetTile([1, 2, 3], "vertical")!;
    const resized = resizeTile(tree, [], 0, 0.5) as Extract<TileNode, { sizes: number[] }>;
    expect(resized.sizes[0]).toBeCloseTo(0.5);
    expect(resized.sizes[1]).toBeCloseTo(1 / 6);
    expect(resized.sizes[2]).toBeCloseTo(1 / 3);
    const clamped = resizeTile(tree, [], 0, 0.99) as Extract<TileNode, { sizes: number[] }>;
    expect(clamped.sizes[1]).toBeCloseTo(0.1);
    expect(resizeTile(tree, [5], 0, 0.5)).toBe(tree);
    expect(resizeTile(tree, [], 7, 0.5)).toBe(tree);
  });

  it("normalizar achata, tira repetidas e acerta as proporções", () => {
    const messy = {
      dir: "row",
      sizes: [2, 2],
      children: [
        { dir: "row", sizes: [1, 1], children: [{ tab: 1 }, { tab: 2 }] },
        { dir: "column", sizes: [1], children: [{ tab: 2 }] },
      ],
    } as TileNode;
    expect(normalizeTile(messy)).toEqual({
      dir: "row",
      sizes: [0.5, 0.5],
      children: [{ tab: 1 }, { tab: 2 }],
    });
    const mirrored = mirrorTile(pairTile(1, 2, 0.3)) as Extract<TileNode, { sizes: number[] }>;
    expect(tileIds(mirrored)).toEqual([2, 1]);
    expect(mirrored.sizes[0]).toBeCloseTo(0.7);
  });

  it("retângulos dos panes e das divisórias cobrem a área sem sobra", () => {
    const tree = insertTile(pairTile(1, 2), 2, 3, "bottom");
    const { panes, dividers } = tileRects(tree, box, 8);
    expect(panes.get(1)).toEqual({ x: 0, y: 0, width: 496, height: 600 });
    expect(panes.get(2)).toEqual({ x: 504, y: 0, width: 496, height: 296 });
    expect(panes.get(3)).toEqual({ x: 504, y: 304, width: 496, height: 296 });
    expect(dividers).toHaveLength(2);
    expect(dividers[0]).toMatchObject({ path: [], index: 0, dir: "row" });
    expect(dividers[1]).toMatchObject({ path: [1], index: 0, dir: "column" });
  });

  it("zona de soltar e prévia", () => {
    expect(dropEdge(box, { x: 10, y: 300 })).toBe("left");
    expect(dropEdge(box, { x: 990, y: 300 })).toBe("right");
    expect(dropEdge(box, { x: 500, y: 20 })).toBe("top");
    expect(dropEdge(box, { x: 500, y: 590 })).toBe("bottom");
    expect(dropEdge(box, { x: 500, y: 300 })).toBe("center");
    expect(dropPreview(box, "right")).toEqual({ x: 500, y: 0, width: 500, height: 600 });
    expect(dropPreview(box, "center")).toEqual(box);
  });

  it("vizinho por direção (foco pelo teclado)", () => {
    const grid = presetTile([1, 2, 3, 4], "grid")!;
    expect(neighborTile(grid, 1, "right")).toBe(2);
    expect(neighborTile(grid, 1, "down")).toBe(3);
    expect(neighborTile(grid, 4, "up")).toBe(2);
    expect(neighborTile(grid, 4, "left")).toBe(3);
    expect(neighborTile(grid, 1, "left")).toBeNull();
    expect(neighborTile(grid, 9, "left")).toBeNull();
  });

  it("serializa e lê de volta; migra a tela dividida do 2.0", () => {
    const tree = presetTile([1, 2, 3, 4], "grid")!;
    const saved = JSON.parse(JSON.stringify(serializeTileLayout({ root: tree })));
    expect(parseTileLayout(saved)).toEqual({ root: tree });
    expect(parseTileLayout({ ids: [3, 7], ratio: 0.3 })).toEqual({ root: pairTile(3, 7, 0.3) });
    expect(parseTileLayout({ ids: [3, 3], ratio: 0.3 })).toBeNull();
    expect(parseTileLayout({ ids: [3], ratio: 0.3 })).toBeNull();
    expect(parseTileLayout({ root: { tab: 1 } })).toBeNull();
    expect(parseTileLayout({ root: { dir: "diagonal", children: [] } })).toBeNull();
    expect(parseTileLayout(null)).toBeNull();
    // Proporções inválidas viram iguais; guia repetida some.
    expect(
      parseTileLayout({
        root: { dir: "row", sizes: ["x", -1, 3], children: [{ tab: 1 }, { tab: 2 }, { tab: 1 }] },
      }),
    ).toEqual({ root: pairTile(1, 2) });
  });
});
