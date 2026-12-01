import { describe, expect, it } from "vitest";

import type { Entry } from "../types";
import { browserReducer, recentOrder, type BrowserAction } from "./reducer";
import { entryOf, splitShown, workspaceTabs } from "./selectors";
import { DEFAULT_WORKSPACE_ID, initialState, type BrowserState } from "./state";
import { pairTile, tileIds } from "../tiling";

// 2.0: grupos de guias, workspaces e tela dividida.

const page = (url: string): Entry => ({ title: url, url, kind: "page" });

function apply(state: BrowserState, ...actions: BrowserAction[]): BrowserState {
  return actions.reduce(browserReducer, state);
}

/** Uma guia por página, no workspace ativo. */
function withPages(...urls: string[]): BrowserState {
  let state: BrowserState = { ...initialState, hydrated: true };
  urls.forEach((url, index) => {
    if (index > 0) state = browserReducer(state, { type: "tab/new" });
    state = browserReducer(state, { type: "nav/push", entry: page(url) });
  });
  return state;
}

const titles = (state: BrowserState) => workspaceTabs(state).map((tab) => entryOf(tab).title);
const groupOf = (state: BrowserState, title: string) =>
  state.tabs.find((tab) => entryOf(tab).title === title)?.groupId;
const idOf = (state: BrowserState, title: string) =>
  state.tabs.find((tab) => entryOf(tab).title === title)!.id;

describe("grupos de guias", () => {
  it("cria o grupo com as guias juntas, na posição da primeira, com uma cor livre", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "group/create", ids: [idOf(state, "b"), idOf(state, "d")] });
    expect(titles(state)).toEqual(["a", "b", "d", "c"]);
    expect(state.groups).toEqual([{ id: 1, title: "", color: "grey" }]);
    expect(groupOf(state, "b")).toBe(1);
    expect(groupOf(state, "d")).toBe(1);
    state = apply(state, { type: "group/create", ids: [idOf(state, "a")], title: "  Trabalho " });
    expect(state.groups[1]).toEqual({ id: 2, title: "Trabalho", color: "blue" });
  });

  it("nova guia à direita de uma agrupada entra no grupo; guia fixada sai dele", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "group/create", ids: [idOf(state, "a")] });
    state = apply(state, { type: "tab/new", rightOf: idOf(state, "a") });
    expect(state.tabs.find((tab) => tab.id === state.activeId)!.groupId).toBe(1);
    state = apply(state, { type: "tab/toggle-pin", id: idOf(state, "a") });
    expect(groupOf(state, "a")).toBeUndefined();
  });

  it("arrastar para entre duas guias do grupo entra nele; para fora, sai", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "group/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    // "d" para a posição 2 (entre b e c).
    state = apply(state, { type: "tab/move", id: idOf(state, "d"), index: 2 });
    expect(titles(state)).toEqual(["a", "b", "d", "c"]);
    expect(groupOf(state, "d")).toBe(1);
    // "b" para o começo: sai do grupo.
    state = apply(state, { type: "tab/move", id: idOf(state, "b"), index: 0 });
    expect(groupOf(state, "b")).toBeUndefined();
  });

  it("recolher o grupo da guia ativa passa a ativa para fora dele; ativar reabre", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "group/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    expect(entryOf(state.tabs.find((tab) => tab.id === state.activeId)!).title).toBe("c");
    state = apply(state, { type: "group/update", groupId: 1, collapsed: true });
    expect(state.activeId).toBe(idOf(state, "a"));
    expect(state.groups[0]!.collapsed).toBe(true);
    state = apply(state, { type: "tab/activate", id: idOf(state, "b") });
    expect(state.groups[0]!.collapsed).toBe(false);
  });

  it("desagrupar mantém as guias; fechar o grupo fecha as guias; grupo vazio some", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "group/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    const ungrouped = apply(state, { type: "group/ungroup", groupId: 1 });
    expect(ungrouped.groups).toEqual([]);
    expect(titles(ungrouped)).toEqual(["a", "b", "c"]);
    const closed = apply(state, { type: "group/close", groupId: 1 });
    expect(titles(closed)).toEqual(["a"]);
    expect(closed.groups).toEqual([]);
    const left = apply(state, { type: "group/leave", id: idOf(state, "b") });
    expect(titles(left)).toEqual(["a", "c", "b"]);
    expect(groupOf(left, "b")).toBeUndefined();
  });
});

describe("workspaces", () => {
  it("criar abre o workspace novo com uma guia; a barra só mostra as dele", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "workspace/create", name: "Estudos", icon: "📚" });
    expect(state.workspaces.map((item) => item.name)).toEqual(["Pessoal", "Estudos"]);
    expect(state.activeWorkspaceId).toBe(2);
    expect(workspaceTabs(state)).toHaveLength(1);
    expect(entryOf(workspaceTabs(state)[0]!).kind).toBe("home");
    // Guia nova nasce no workspace ativo.
    state = apply(state, { type: "tab/new" }, { type: "nav/push", entry: page("e") });
    expect(titles(state)).toEqual(["Nova aba", "e"]);
  });

  it("trocar volta para a última guia usada no workspace", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "workspace/create", name: "W", icon: "🗂️" });
    state = apply(state, { type: "workspace/switch", id: DEFAULT_WORKSPACE_ID });
    expect(state.activeId).toBe(idOf(state, "a"));
    state = apply(state, { type: "workspace/switch", id: 2 });
    expect(state.activeWorkspaceId).toBe(2);
  });

  it("Ctrl+Tab, Ctrl+1…9, fechar outras e fechar a última ficam no workspace", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "workspace/create", name: "W", icon: "🗂️" });
    state = apply(state, { type: "nav/push", entry: page("w1") });
    state = apply(state, { type: "tab/new" }, { type: "nav/push", entry: page("w2") });
    expect(
      recentOrder(state).map((id) => entryOf(state.tabs.find((t) => t.id === id)!).title),
    ).toEqual(["w2", "w1"]);
    expect(
      entryOf(
        apply(state, { type: "tab/activate-index", index: 0 }).tabs.find(
          (tab) => tab.id === apply(state, { type: "tab/activate-index", index: 0 }).activeId,
        )!,
      ).title,
    ).toBe("w1");
    const others = apply(state, { type: "tab/close-others", id: state.activeId });
    expect(titles(others)).toEqual(["w2"]);
    expect(others.tabs).toHaveLength(3);
    // Fechar a última guia do workspace cria uma guia nova nele (não pula para outro).
    let last = apply(others, { type: "tab/close", id: others.activeId });
    expect(last.activeWorkspaceId).toBe(2);
    expect(titles(last)).toEqual(["Nova aba"]);
    last = apply(last, { type: "workspace/switch", id: DEFAULT_WORKSPACE_ID });
    expect(titles(last)).toEqual(["a", "b"]);
  });

  it("mover a guia para outro workspace; apagar o workspace fecha as guias dele", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "workspace/create", name: "W", icon: "🗂️" });
    state = apply(state, { type: "workspace/switch", id: DEFAULT_WORKSPACE_ID });
    state = apply(state, { type: "tab/move-to-workspace", id: idOf(state, "b"), workspaceId: 2 });
    expect(titles(state)).toEqual(["a"]);
    expect(state.activeId).toBe(idOf(state, "a"));
    expect(workspaceTabs(state, 2).map((tab) => entryOf(tab).title)).toEqual(["Nova aba", "b"]);
    state = apply(state, { type: "workspace/remove", id: 2 });
    expect(state.workspaces).toHaveLength(1);
    expect(state.tabs.map((tab) => entryOf(tab).title)).toEqual(["a"]);
    // O padrão não pode ser apagado.
    expect(apply(state, { type: "workspace/remove", id: DEFAULT_WORKSPACE_ID })).toBe(state);
  });

  it("hydrate: workspace ou grupo inexistente cai no padrão; o ativo segue a guia ativa", () => {
    const state = apply(
      { ...initialState },
      {
        type: "hydrate",
        payload: {
          prefs: initialState.prefs,
          tabs: [
            { id: 1, history: [page("a")], index: 0, workspaceId: 9, groupId: 4 },
            { id: 2, history: [page("b")], index: 0, workspaceId: 3 },
          ],
          activeId: 2,
          links: null,
          closedTabs: [],
          bookmarks: null,
          groups: [],
          workspaces: [{ id: 3, name: "X", icon: "🗂️" }],
          split: null,
        },
      },
    );
    expect(state.workspaces.map((item) => item.id)).toEqual([1, 3]);
    expect(state.tabs[0]).toEqual({ id: 1, history: [page("a")], index: 0 });
    expect(state.activeWorkspaceId).toBe(3);
  });
});

const ids = (state: BrowserState) => (state.split ? tileIds(state.split.root) : []);

describe("tela dividida", () => {
  it("abre com uma guia nova ao lado; aparece só com uma das duas ativa", () => {
    let state = withPages("a", "b");
    const b = state.activeId;
    state = apply(state, { type: "split/open" });
    expect(state.split).toEqual({ root: pairTile(b, state.activeId) });
    expect(splitShown(state)).not.toBeNull();
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    expect(splitShown(state)).toBeNull();
    state = apply(state, { type: "tab/activate", id: b });
    expect(splitShown(state)).not.toBeNull();
  });

  it("com uma guia escolhida, ela fica ao lado; fechar uma das duas desfaz", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "split/open", id: idOf(state, "a") });
    expect(titles(state)).toEqual(["b", "c", "a"]);
    expect(ids(state)).toEqual([idOf(state, "c"), idOf(state, "a")]);
    state = apply(state, { type: "tile/resize", path: [], index: 0, position: 0.95 });
    expect((state.split!.root as { sizes: number[] }).sizes[0]).toBeCloseTo(0.9);
    state = apply(state, { type: "split/swap" });
    expect(ids(state)).toEqual([idOf(state, "a"), idOf(state, "c")]);
    state = apply(state, { type: "tab/close", id: idOf(state, "a") });
    expect(state.split).toBeNull();
  });
});

describe("tiling (5.3)", () => {
  it("split.open com add vira mais um pane; sem add, um par novo (2.0)", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "split/open" }, { type: "split/open", add: true });
    expect(ids(state)).toHaveLength(3);
    state = apply(state, { type: "split/open" });
    expect(ids(state)).toHaveLength(2);
  });

  it("presets: grade com 4 a partir da ativa; vertical/horizontal mantêm os panes", () => {
    let state = withPages("a", "b", "c", "d", "e");
    state = apply(state, { type: "tab/activate", id: idOf(state, "b") });
    state = apply(state, { type: "tile/preset", preset: "grid" });
    expect(ids(state)).toEqual(["b", "c", "d", "e"].map((title) => idOf(state, title)));
    expect(state.split!.root).toMatchObject({ dir: "column" });
    state = apply(state, { type: "tile/preset", preset: "horizontal" });
    expect(state.split!.root).toMatchObject({ dir: "column", sizes: [0.25, 0.25, 0.25, 0.25] });
    state = apply(state, { type: "tile/preset", preset: "vertical" });
    expect(state.split!.root).toMatchObject({ dir: "row" });
    // Uma guia só: abre uma nova para o par.
    let single = withPages("a");
    single = apply(single, { type: "tile/preset", preset: "vertical" });
    expect(single.tabs).toHaveLength(2);
    expect(ids(single)).toHaveLength(2);
  });

  it("arrastar para a borda ou o centro de um pane; a guia vem para o workspace do pane", () => {
    let state = withPages("a", "b", "c", "d");
    const [a, b, c, d] = ["a", "b", "c", "d"].map((title) => idOf(state, title)) as [
      number,
      number,
      number,
      number,
    ];
    // Sem tiling: só a guia ativa é alvo, e o centro não faz nada.
    expect(apply(state, { type: "tile/insert", id: a, target: d, edge: "center" })).toBe(state);
    state = apply(state, { type: "tile/insert", id: a, target: d, edge: "left" });
    expect(ids(state)).toEqual([a, d]);
    expect(state.activeId).toBe(a);
    state = apply(state, { type: "tile/insert", id: b, target: d, edge: "bottom" });
    expect(ids(state)).toEqual([a, d, b]);
    // Centro: troca de lugar.
    state = apply(state, { type: "tile/insert", id: a, target: b, edge: "center" });
    expect(ids(state)).toEqual([b, d, a]);
    // Outro workspace: a guia vem para o do tiling.
    state = apply(state, { type: "workspace/create", name: "W", icon: "🗂️" });
    const other = state.tabs.find((tab) => tab.workspaceId === state.activeWorkspaceId)!.id;
    state = apply(state, { type: "tab/activate", id: a });
    state = apply(state, { type: "tile/insert", id: other, target: a, edge: "right" });
    expect(ids(state)).toContain(other);
    expect(state.tabs.find((tab) => tab.id === other)!.workspaceId).toBeUndefined();
    expect(ids(state)).not.toContain(c);
  });

  it("fechar pane mantém a guia; o foco vai para o vizinho; com uma sobra desfaz", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "tile/preset", preset: "vertical" });
    expect(ids(state)).toEqual([idOf(state, "a"), idOf(state, "b")]);
    state = apply(state, { type: "tab/activate", id: idOf(state, "b") });
    state = apply(state, { type: "split/open", add: true, id: idOf(state, "c") });
    expect(ids(state)).toEqual(["a", "b", "c"].map((title) => idOf(state, title)));
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "tile/remove" });
    expect(state.tabs).toHaveLength(3);
    expect(state.activeId).toBe(idOf(state, "b"));
    expect(ids(state)).toEqual([idOf(state, "b"), idOf(state, "c")]);
    state = apply(state, { type: "tile/remove", id: idOf(state, "c") });
    expect(state.split).toBeNull();
  });

  it("foco por direção na grade e limite de 9 panes", () => {
    let state = withPages(..."abcdefghij".split(""));
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "tile/preset", preset: "grid" });
    state = apply(state, { type: "tile/focus", direction: "right" });
    expect(state.activeId).toBe(idOf(state, "b"));
    state = apply(state, { type: "tile/focus", direction: "down" });
    expect(state.activeId).toBe(idOf(state, "d"));
    expect(apply(state, { type: "tile/focus", direction: "down" })).toBe(state);
    for (const title of "efghi") {
      state = apply(state, { type: "split/open", add: true, id: idOf(state, title) });
    }
    expect(ids(state)).toHaveLength(9);
    const full = state;
    state = apply(state, { type: "split/open", add: true, id: idOf(state, "j") });
    expect(state).toBe(full);
  });

  it("abrir link em tile: ao lado do pane de origem", () => {
    let state = withPages("a", "b");
    const a = idOf(state, "a");
    state = apply(state, { type: "tab/activate", id: a });
    state = apply(state, { type: "tab/open-page", entry: page("x"), from: a, tile: true });
    expect(ids(state)).toEqual([a, idOf(state, "x")]);
    state = apply(state, { type: "tab/open-page", entry: page("y"), from: a, tile: true });
    expect(ids(state)).toEqual([a, idOf(state, "y"), idOf(state, "x")]);
    expect(state.activeId).toBe(idOf(state, "y"));
  });

  it("guia hibernada volta ao entrar no tiling à vista", () => {
    let state = withPages("a", "b");
    state = { ...state, hibernated: [idOf(state, "a")] };
    state = apply(state, {
      type: "tile/insert",
      id: idOf(state, "a"),
      target: state.activeId,
      edge: "left",
    });
    expect(state.hibernated).toEqual([]);
  });
});
