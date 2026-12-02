import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import {
  cleanCombo,
  comboLabel,
  comboOfEvent,
  defaultFeaturePrefs,
  featureOfCombo,
  spatialCombos,
} from "./feature-prefs";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

type Rect = { left: number; top: number; right: number; bottom: number };
type Dir = "left" | "right" | "up" | "down";

const geometry = require(path.join(root, "electron/spatial-geometry.cjs")) as {
  pickNeighbor: (from: Rect | null, candidates: Rect[], dir: Dir) => number;
  entryIndex: (candidates: Rect[], dir: Dir) => number;
};
const spatial = require(path.join(root, "electron/spatial-nav.cjs")) as {
  SPATIAL_WORLD: number;
  DEFAULT_COMBOS: Record<Dir, string>;
  cleanSpatialCombos: (value: unknown) => Record<Dir, string>;
  cleanRequest: (value: unknown) => { action: string; dir?: Dir } | null;
  pageScript: (request: { action: string; dir?: Dir }) => string;
};

const box = (left: number, top: number, width = 40, height = 20): Rect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe("5.4.0 navegação espacial: escolha do vizinho", () => {
  // Grade 3×3 de links: 40×20, 60 px entre colunas e 50 px entre linhas.
  const grid = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => box(col * 100, row * 70)));
  const center = grid[4]!;

  it("anda para o vizinho direto nas quatro direções", () => {
    expect(geometry.pickNeighbor(center, grid, "right")).toBe(5);
    expect(geometry.pickNeighbor(center, grid, "left")).toBe(3);
    expect(geometry.pickNeighbor(center, grid, "up")).toBe(1);
    expect(geometry.pickNeighbor(center, grid, "down")).toBe(7);
  });

  it("prefere o alinhado ao mais perto na diagonal", () => {
    const from = box(0, 0);
    const aligned = box(0, 200);
    const diagonal = box(200, 40);
    expect(geometry.pickNeighbor(from, [diagonal, aligned], "down")).toBe(1);
  });

  it("na borda, sem ninguém adiante, devolve -1", () => {
    expect(geometry.pickNeighbor(grid[2]!, grid, "right")).toBe(-1);
    expect(geometry.pickNeighbor(grid[0]!, grid, "up")).toBe(-1);
    expect(geometry.pickNeighbor(center, [], "down")).toBe(-1);
    expect(geometry.pickNeighbor(null, grid, "down")).toBe(-1);
  });

  it("ignora retângulos vazios e direção desconhecida", () => {
    expect(geometry.pickNeighbor(center, [box(0, 200, 0, 0)], "down")).toBe(-1);
    expect(geometry.pickNeighbor(center, grid, "diagonal" as Dir)).toBe(-1);
  });

  it("elementos sobrepostos: vale quem tem o centro adiante", () => {
    const from = box(0, 0, 200, 40);
    const overlapping = box(0, 30, 200, 40);
    expect(geometry.pickNeighbor(from, [overlapping], "down")).toBe(0);
    expect(geometry.pickNeighbor(from, [overlapping], "up")).toBe(-1);
  });

  it("sem foco, começa da borda de onde se vem, em ordem de leitura", () => {
    expect(geometry.entryIndex(grid, "down")).toBe(0);
    expect(geometry.entryIndex(grid, "right")).toBe(0);
    expect(geometry.entryIndex(grid, "up")).toBe(6);
    expect(geometry.entryIndex(grid, "left")).toBe(2);
    expect(geometry.entryIndex([], "down")).toBe(-1);
    expect(geometry.entryIndex(grid, "diagonal" as Dir)).toBe(-1);
  });
});

describe("5.4.0 navegação espacial: config, pedidos e script", () => {
  it("combos: padrão Shift+setas, inválido volta ao padrão e vazio desliga", () => {
    expect(spatial.cleanSpatialCombos(undefined)).toEqual(spatial.DEFAULT_COMBOS);
    expect(spatial.DEFAULT_COMBOS.left).toBe("shift+arrowleft");
    expect(
      spatial.cleanSpatialCombos({ left: "alt+arrowleft", right: "rm -rf", up: "", down: 3 }),
    ).toEqual({
      left: "alt+arrowleft",
      right: "shift+arrowright",
      up: "",
      down: "shift+arrowdown",
    });
  });

  it("pedidos: só ações conhecidas, mover exige direção", () => {
    expect(spatial.cleanRequest({ action: "move", dir: "up" })).toEqual({
      action: "move",
      dir: "up",
    });
    expect(spatial.cleanRequest({ action: "move", dir: "x" })).toBeNull();
    expect(spatial.cleanRequest({ action: "eval", code: "1" })).toBeNull();
    expect(spatial.cleanRequest({ action: "open", url: "javascript:1" })).toEqual({
      action: "open",
    });
    expect(spatial.cleanRequest(null)).toBeNull();
  });

  it("o script do mundo isolado compila e não usa innerHTML", () => {
    for (const action of ["move", "activate", "open", "exit"]) {
      const code = spatial.pageScript({ action, dir: "down" });
      expect(() => new Function(code)).not.toThrow();
    }
    const source = read("electron/spatial-nav.cjs") + read("electron/spatial-geometry.cjs");
    expect(source).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    expect(source).not.toMatch(/executeJavaScript\(/);
  });

  it("mundo 4139 só dela; arquivos no ELECTRON_FILES; flag ligada por padrão", () => {
    expect(spatial.SPATIAL_WORLD).toBe(4139);
    const worlds = fs
      .readdirSync(path.join(root, "electron"))
      .filter((file) => file.endsWith(".cjs") && file !== "spatial-nav.cjs")
      .filter((file) => !file.endsWith(".vendor.cjs"))
      .filter((file) => /=\s*4139\b/.test(read(`electron/${file}`)));
    expect(worlds).toEqual([]);
    const build = read("scripts/build-all.sh");
    expect(build).toMatch(/ELECTRON_FILES=\([^)]*\bspatial-nav\.cjs\b/);
    expect(build).toMatch(/ELECTRON_FILES=\([^)]*\bspatial-geometry\.cjs\b/);
    const flags = require(path.join(root, "electron/feature-flags.cjs")) as {
      FLAG_DEFAULTS: Record<string, boolean>;
    };
    expect(flags.FLAG_DEFAULTS["spatial_nav"]).toBe(true);
  });

  it("o page-preload deixa Shift+setas com campos editáveis e só no quadro de cima", () => {
    const preload = read("electron/page-preload.cjs");
    expect(preload).toContain("if (TOP && !PANEL) installSpatialNav();");
    const body = preload.slice(preload.indexOf("function installSpatialNav()"));
    const handler = body.slice(body.indexOf('"keydown"'));
    // O campo editável é conferido antes de qualquer combo de direção.
    expect(handler.indexOf("if (editableNow()) return;")).toBeGreaterThan(-1);
    expect(handler.indexOf("if (editableNow()) return;")).toBeLessThan(
      handler.indexOf('action: "move"'),
    );
  });
});

describe("5.4.0 navegação espacial: atalhos em prefs.features.shortcuts", () => {
  it("Shift+seta é combo válido (não digita nada); Shift+letra continua inválido", () => {
    expect(cleanCombo("shift+arrowleft")).toBe("shift+arrowleft");
    expect(cleanCombo("alt+shift+arrowdown")).toBe("alt+shift+arrowdown");
    expect(cleanCombo("shift+a")).toBeNull();
    expect(cleanCombo("shift+arrowsideways")).toBeNull();
    expect(
      comboOfEvent({
        key: "ArrowUp",
        code: "ArrowUp",
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: true,
      }),
    ).toBe("shift+arrowup");
    expect(comboLabel("shift+arrowright", false)).toBe("Shift+→");
    expect(comboLabel("shift+arrowright", true)).toBe("⇧→");
  });

  it("padrões vão ao main e não viram comando da casca", () => {
    expect(spatialCombos(defaultFeaturePrefs.shortcuts)).toEqual(spatial.DEFAULT_COMBOS);
    expect(featureOfCombo(defaultFeaturePrefs.shortcuts, "shift+arrowleft")).toBeNull();
  });
});
