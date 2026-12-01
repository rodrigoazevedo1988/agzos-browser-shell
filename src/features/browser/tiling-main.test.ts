import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { parseSnapshot, parseSplit, snapshotOf } from "./persistence/snapshot";
import { initialState } from "./store/state";
import { TILE_LIMIT, pairTile, parseTileLayout, presetTile } from "./tiling";

// 5.3 (C2): tiling de guias no main (electron/main.cjs, electron/windows.cjs) e na sessão.
const require = createRequire(import.meta.url);
const electronDir = path.join(import.meta.dirname, "../../../electron");
const main = fs.readFileSync(path.join(electronDir, "main.cjs"), "utf8");
const windows = require(path.join(electronDir, "windows.cjs")) as {
  migrateSplit: (split: Record<string, unknown>) => unknown;
  parseRecords: (value: unknown) => { session: { split?: unknown } | null }[];
};

describe("tiling (5.3): sessões salvas", () => {
  it("windows.cjs migra o split do 2.0 para a árvore que a casca lê", () => {
    const migrated = windows.migrateSplit({ ids: [4, 9], ratio: 0.3 });
    expect(migrated).toEqual({ root: pairTile(4, 9, 0.3) });
    expect(parseTileLayout(migrated)).toEqual({ root: pairTile(4, 9, 0.3) });
    // Árvore nova passa como veio; lixo também (a casca recusa).
    const tree = { root: presetTile([1, 2, 3], "grid") };
    expect(windows.migrateSplit(tree)).toBe(tree);
    const [record] = windows.parseRecords([
      { key: "a", session: { tabs: [], activeId: 1, split: { ids: [1, 2], ratio: 0.5 } } },
    ]);
    expect(record!.session!.split).toEqual({ root: pairTile(1, 2) });
  });

  it("snapshot lê o split antigo e grava a árvore sem guias anônimas", () => {
    expect(parseSplit({ ids: [1, 2], ratio: 0.5 })).toEqual({ root: pairTile(1, 2) });
    const tabs = [1, 2, 3].map((id) => ({
      id,
      history: [{ title: `t${id}`, url: `https://t${id}.example/`, kind: "page" as const }],
      index: 0,
      ...(id === 3 ? { private: true } : {}),
    }));
    const snapshot = snapshotOf({
      ...initialState,
      tabs,
      activeId: 1,
      split: { root: presetTile([1, 2, 3], "vertical")! },
    });
    expect(snapshot.session.split).toEqual({ root: pairTile(1, 2) });
    const restored = parseSnapshot(JSON.parse(JSON.stringify(snapshot)))?.session;
    expect(restored?.split).toEqual({ root: pairTile(1, 2) });
  });
});

describe("tiling (5.3): main", () => {
  it("tab:split aceita de 2 a TILE_LIMIT guias (2 com a flag desligada)", () => {
    expect(main).toContain(`const TILE_LIMIT = ${TILE_LIMIT};`);
    expect(main).toMatch(/featureFlags\(\)\.tab_tiling \? TILE_LIMIT : 2/);
  });

  it("guias em pane contam como visíveis para a hibernação e o GX Control", () => {
    expect(main).toMatch(/visible: paneIds\(ctx\)\.includes\(id\)/);
    expect(main).toMatch(/if \(!entry \|\| paneIds\(ctx\)\.includes\(id\)\) return false;/);
  });

  it("arraste para o tiling esconde as páginas e tem saída automática", () => {
    expect(main).toContain('ipcMain.handle("tab:tile-drag"');
    expect(main).toMatch(/!ctx\.tileDragging &&/);
  });

  it("'Abrir link em tile' e atalhos de foco entre panes", () => {
    expect(main).toContain('label: "Abrir link em tile"');
    expect(main).toContain("tile: true");
    for (const key of ["arrowleft", "arrowright", "arrowup", "arrowdown"]) {
      expect(main).toContain(`"mod+alt+shift+${key}"`);
    }
  });
});
