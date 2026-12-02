import { describe, expect, it } from "vitest";

import { parsePrefs } from "@/features/browser/persistence/snapshot";
import { defaultPrefs } from "@/features/browser/store/state";

import {
  DASHBOARD_LIMIT,
  DEFAULT_DASHBOARD,
  addWidget,
  fitSize,
  missingWidgets,
  moveWidget,
  nextSize,
  parseDashboard,
  parseHomeMode,
  removeWidget,
  resizeWidget,
  stepWidget,
  visibleItems,
  type DashboardLayout,
} from "./layout";

const ids = (layout: DashboardLayout) => layout.map((item) => item.id);
const sample: DashboardLayout = [
  { id: "clock", size: 1 },
  { id: "tasks", size: 1 },
  { id: "notes", size: 2 },
  { id: "sites", size: 1 },
];

describe("5.4 Painel: leitura do layout", () => {
  it("sem valor vale o padrão; lista vazia continua vazia", () => {
    expect(parseDashboard(undefined)).toEqual(DEFAULT_DASHBOARD);
    expect(parseDashboard("x")).toEqual(DEFAULT_DASHBOARD);
    expect(parseDashboard([])).toEqual([]);
  });

  it("descarta ids desconhecidos e repetidos, mas guarda os reservados", () => {
    const layout = parseDashboard([
      { id: "clock", size: 2 },
      { id: "nao-existe", size: 1 },
      { id: "feeds", size: 2 },
      { id: "clock", size: 1 },
      { id: "calendar" },
      null,
      { id: 3 },
      { id: "notes", size: 7 },
    ]);
    expect(layout).toEqual([
      { id: "clock", size: 2 },
      { id: "feeds", size: 2 },
      { id: "calendar", size: 1 },
      { id: "notes", size: 1 },
    ]);
  });

  it("aceita a lista de ids conhecidos e corta no limite", () => {
    expect(parseDashboard([{ id: "a" }, { id: "clock" }], ["a"])).toEqual([{ id: "a", size: 1 }]);
    const many = Array.from({ length: DASHBOARD_LIMIT + 5 }, (_, i) => ({ id: `w${i}` }));
    const known = many.map((item) => item.id);
    expect(parseDashboard(many, known)).toHaveLength(DASHBOARD_LIMIT);
  });

  it("modo da página inicial: só 'dashboard' vale Painel", () => {
    expect(parseHomeMode("dashboard")).toBe("dashboard");
    expect(parseHomeMode("dial")).toBe("dial");
    expect(parseHomeMode("outro")).toBe("dial");
  });

  it("parsePrefs valida homeMode e dashboard", () => {
    expect(parsePrefs({}).homeMode).toBe("dial");
    expect(parsePrefs({}).dashboard).toEqual(defaultPrefs.dashboard);
    const prefs = parsePrefs({
      homeMode: "dashboard",
      dashboard: [{ id: "x" }, { id: "calendar", size: 2 }, { id: "focus" }],
    });
    expect(prefs.homeMode).toBe("dashboard");
    expect(prefs.dashboard).toEqual([
      { id: "calendar", size: 2 },
      { id: "focus", size: 1 },
    ]);
  });
});

describe("5.4 Painel: regras do layout", () => {
  it("adiciona no fim ou na posição, sem repetir", () => {
    expect(ids(addWidget(sample, "focus"))).toEqual(["clock", "tasks", "notes", "sites", "focus"]);
    expect(ids(addWidget(sample, "focus", 2, 1))).toEqual([
      "clock",
      "focus",
      "tasks",
      "notes",
      "sites",
    ]);
    expect(addWidget(sample, "focus", 2, 1)[1]).toEqual({ id: "focus", size: 2 });
    expect(addWidget(sample, "clock")).toBe(sample);
    expect(addWidget(sample, "")).toBe(sample);
  });

  it("remove (id ausente não muda)", () => {
    expect(ids(removeWidget(sample, "tasks"))).toEqual(["clock", "notes", "sites"]);
    expect(removeWidget(sample, "focus")).toBe(sample);
  });

  it("move como o arrastar: soltar sobre o card N ocupa o lugar dele", () => {
    expect(ids(moveWidget(sample, "clock", 2))).toEqual(["tasks", "clock", "notes", "sites"]);
    expect(ids(moveWidget(sample, "sites", 0))).toEqual(["sites", "clock", "tasks", "notes"]);
    expect(ids(moveWidget(sample, "clock", 99))).toEqual(["tasks", "notes", "sites", "clock"]);
    expect(moveWidget(sample, "clock", 0)).toBe(sample);
    expect(moveWidget(sample, "clock", 1)).toBe(sample);
    expect(moveWidget(sample, "nada", 1)).toBe(sample);
    expect(moveWidget(sample, "clock", Number.NaN)).toBe(sample);
  });

  it("teclado troca com o vizinho visível e para nas pontas", () => {
    expect(ids(stepWidget(sample, "tasks", 1))).toEqual(["clock", "notes", "tasks", "sites"]);
    expect(ids(stepWidget(sample, "tasks", -1))).toEqual(["tasks", "clock", "notes", "sites"]);
    expect(stepWidget(sample, "clock", -1)).toBe(sample);
    expect(stepWidget(sample, "sites", 1)).toBe(sample);
    const withHidden: DashboardLayout = [
      { id: "clock", size: 1 },
      { id: "feeds", size: 2 },
      { id: "tasks", size: 1 },
    ];
    const visible = (id: string) => id !== "feeds";
    expect(ids(stepWidget(withHidden, "clock", 1, visible))).toEqual(["feeds", "tasks", "clock"]);
    expect(ids(stepWidget(withHidden, "tasks", -1, visible))).toEqual(["tasks", "clock", "feeds"]);
  });

  it("redimensiona só para tamanhos aceitos", () => {
    expect(resizeWidget(sample, "clock", 2)[0]).toEqual({ id: "clock", size: 2 });
    expect(resizeWidget(sample, "clock", 2, [1])).toBe(sample);
    expect(resizeWidget(sample, "clock", 1)).toBe(sample);
    expect(resizeWidget(sample, "nada", 2)).toBe(sample);
    expect(resizeWidget(sample, "clock", 3 as never)).toBe(sample);
  });

  it("largura: ajusta ao aceito e alterna 1 ↔ 2", () => {
    expect(fitSize(2, [1])).toBe(1);
    expect(fitSize(2, [1, 2])).toBe(2);
    expect(nextSize(1, [1, 2])).toBe(2);
    expect(nextSize(2, [1, 2])).toBe(1);
    expect(nextSize(1, [1])).toBeNull();
  });

  it("mostra só os registrados e lista os que faltam", () => {
    const layout: DashboardLayout = [...sample, { id: "feeds", size: 2 }];
    expect(ids(visibleItems(layout, (id) => id !== "feeds"))).toEqual(ids(sample));
    expect(missingWidgets(layout, ["clock", "focus", "calendar"])).toEqual(["focus", "calendar"]);
  });
});
