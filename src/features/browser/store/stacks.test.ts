import { describe, expect, it } from "vitest";

import { parseGroups, parseMovedTab, parsePrefs } from "../persistence/snapshot";
import type { Entry, Tab } from "../types";
import { browserReducer, type BrowserAction } from "./reducer";
import { activeStackOf, entryOf, stackLead, stackMembers, workspaceTabs } from "./selectors";
import { initialState, type BrowserState } from "./state";

// 5.3: pilhas de guias, seleção múltipla e guias que mudam de janela.

const page = (url: string): Entry => ({ title: url, url, kind: "page" });

function apply(state: BrowserState, ...actions: BrowserAction[]): BrowserState {
  return actions.reduce(browserReducer, state);
}

function withPages(...urls: string[]): BrowserState {
  let state: BrowserState = { ...initialState, hydrated: true };
  urls.forEach((url, index) => {
    if (index > 0) state = browserReducer(state, { type: "tab/new" });
    state = browserReducer(state, { type: "nav/push", entry: page(url) });
  });
  return state;
}

const titles = (state: BrowserState) => workspaceTabs(state).map((tab) => entryOf(tab).title);
const idOf = (state: BrowserState, title: string) =>
  state.tabs.find((tab) => entryOf(tab).title === title)!.id;
const tabOf = (state: BrowserState, title: string) =>
  state.tabs.find((tab) => entryOf(tab).title === title)!;

describe("pilhas de guias", () => {
  it("empilha as guias juntas, com nome padrão, e é um grupo do tipo pilha", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "b"), idOf(state, "d")] });
    expect(titles(state)).toEqual(["a", "b", "d", "c"]);
    expect(state.groups).toEqual([{ id: 1, title: "Pilha", color: "grey", kind: "stack" }]);
    expect(tabOf(state, "b").groupId).toBe(1);
    expect(tabOf(state, "d").groupId).toBe(1);
    state = apply(state, { type: "group/update", groupId: 1, title: "  Pesquisa " });
    expect(state.groups[0]!.title).toBe("Pesquisa");
  });

  it("soltar uma guia sobre outra cria a pilha; sobre uma empilhada entra na pilha", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "stack/drop", id: idOf(state, "d"), onto: idOf(state, "a") });
    expect(titles(state)).toEqual(["a", "d", "b", "c"]);
    expect(state.groups[0]?.kind).toBe("stack");
    // A ativa era a solta: continua ativa dentro da pilha.
    expect(state.activeId).toBe(idOf(state, "d"));
    state = apply(state, { type: "stack/drop", id: idOf(state, "c"), onto: idOf(state, "a") });
    expect(state.groups).toHaveLength(1);
    expect(stackMembers(state, 1).map((tab) => entryOf(tab).title)).toEqual(["a", "d", "c"]);
    // Sobre si mesma não faz nada.
    expect(apply(state, { type: "stack/drop", id: idOf(state, "b"), onto: idOf(state, "b") })).toBe(
      state,
    );
  });

  it("guia fixada empilhada perde a fixação", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "tab/toggle-pin", id: idOf(state, "a") });
    state = apply(state, { type: "stack/drop", id: idOf(state, "b"), onto: idOf(state, "a") });
    expect(tabOf(state, "a").pinned).toBe(false);
    expect(tabOf(state, "a").groupId).toBe(1);
  });

  it("a guia que representa a pilha é a ativa, senão a usada por último", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "a"), idOf(state, "b")] });
    state = apply(state, { type: "tab/activate", id: idOf(state, "b") });
    expect(stackLead(state, 1)?.id).toBe(idOf(state, "b"));
    expect(activeStackOf(state)?.id).toBe(1);
    state = apply(state, { type: "tab/activate", id: idOf(state, "c") });
    expect(activeStackOf(state)).toBeNull();
    expect(stackLead(state, 1)?.id).toBe(idOf(state, "b"));
  });

  it("recolher a pilha (acordeão) com a ativa dentro não troca a guia ativa", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    const active = state.activeId;
    state = apply(state, { type: "group/update", groupId: 1, collapsed: true });
    expect(state.activeId).toBe(active);
    expect(state.groups[0]!.collapsed).toBe(true);
  });

  it("desfazer a pilha mantém as guias; fechar fecha todas", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    const undone = apply(state, { type: "group/ungroup", groupId: 1 });
    expect(undone.groups).toEqual([]);
    expect(titles(undone)).toEqual(["a", "b", "c"]);
    const closed = apply(state, { type: "group/close", groupId: 1 });
    expect(titles(closed)).toEqual(["a"]);
  });

  it("move a pilha inteira para outro workspace e a ativa passa para a vizinha", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "b"), idOf(state, "c")] });
    state = apply(state, { type: "workspace/create", name: "Outro", icon: "🗂️" });
    state = apply(state, { type: "workspace/switch", id: 1 });
    state = apply(state, { type: "tab/activate", id: idOf(state, "c") });
    state = apply(state, { type: "stack/move-to-workspace", groupId: 1, workspaceId: 2 });
    expect(titles(state)).toEqual(["a"]);
    expect(state.activeId).toBe(idOf(state, "a"));
    expect(workspaceTabs(state, 2).map((tab) => entryOf(tab).title)).toEqual([
      "Nova aba",
      "b",
      "c",
    ]);
    expect(tabOf(state, "b").groupId).toBe(1);
  });

  it("arrasta a pilha inteira e reordena dentro dela sem sair", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "c"), idOf(state, "d")] });
    state = apply(state, { type: "stack/move-before", groupId: 1, before: idOf(state, "a") });
    expect(titles(state)).toEqual(["c", "d", "a", "b"]);
    state = apply(state, { type: "stack/reorder", id: idOf(state, "c"), before: null });
    expect(titles(state)).toEqual(["d", "c", "a", "b"]);
    state = apply(state, { type: "stack/reorder", id: idOf(state, "c"), before: idOf(state, "d") });
    expect(titles(state)).toEqual(["c", "d", "a", "b"]);
    expect(tabOf(state, "c").groupId).toBe(1);
    // Antes de uma guia de fora não vale dentro da pilha.
    expect(
      apply(state, { type: "stack/reorder", id: idOf(state, "c"), before: idOf(state, "a") }),
    ).toBe(state);
    state = apply(state, { type: "stack/move-before", groupId: 1, before: null });
    expect(titles(state)).toEqual(["a", "b", "c", "d"]);
  });

  it("arrastar pela guia de referência (antes de) usa a ordem completa do workspace", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, {
      type: "tab/move-before",
      id: idOf(state, "c"),
      before: idOf(state, "a"),
    });
    expect(titles(state)).toEqual(["c", "a", "b"]);
    state = apply(state, { type: "tab/move-before", id: idOf(state, "c"), before: null });
    expect(titles(state)).toEqual(["a", "b", "c"]);
  });
});

describe("seleção múltipla", () => {
  it("Ctrl+clique soma à ativa; Shift+clique pega o intervalo; clique normal limpa", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "tab/select", id: idOf(state, "c"), mode: "toggle" });
    expect(state.selected).toEqual([idOf(state, "a"), idOf(state, "c")]);
    state = apply(state, { type: "tab/select", id: idOf(state, "c"), mode: "toggle" });
    expect(state.selected).toEqual([idOf(state, "a")]);
    state = apply(state, { type: "tab/select", id: idOf(state, "c"), mode: "range" });
    expect(state.selected).toEqual(["a", "b", "c"].map((title) => idOf(state, title)));
    state = apply(state, { type: "stack/create", ids: state.selected });
    expect(state.selected).toEqual([]);
    expect(stackMembers(state, 1)).toHaveLength(3);
    state = apply(state, { type: "tab/select", id: idOf(state, "d"), mode: "toggle" });
    state = apply(state, { type: "tab/activate", id: idOf(state, "d") });
    expect(state.selected).toEqual([]);
  });
});

describe("guias entre janelas", () => {
  it("guias movidas saem sem entrar em reabrir fechada", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "tabs/detach", ids: [idOf(state, "b"), idOf(state, "c")] });
    expect(titles(state)).toEqual(["a"]);
    expect(state.closedTabs).toEqual([]);
  });

  it("guias recebidas ganham ids novos, entram na posição e avisam os ids", () => {
    let state = withPages("a", "b");
    const incoming: Tab[] = [
      { id: 7, history: [page("x")], index: 0, groupId: 3, workspaceId: 9, pinned: true },
      { id: 8, history: [page("y")], index: 0 },
    ];
    state = apply(state, {
      type: "tabs/adopt",
      token: "t1",
      tabs: incoming,
      live: [true, false],
      stack: { title: "Viagem", color: "blue" },
      before: idOf(state, "b"),
    });
    expect(titles(state)).toEqual(["a", "x", "y", "b"]);
    const x = tabOf(state, "x");
    const y = tabOf(state, "y");
    expect([x.id, y.id]).toEqual([3, 4]);
    expect(x.pinned).toBeUndefined();
    expect(x.workspaceId).toBeUndefined();
    expect(state.groups).toEqual([{ id: 1, title: "Viagem", color: "blue", kind: "stack" }]);
    expect(x.groupId).toBe(1);
    expect(state.activeId).toBe(x.id);
    // A que veio sem página fica hibernada (volta do histórico ao abrir).
    expect(state.hibernated).toContain(y.id);
    expect(state.adopted).toEqual({ token: "t1", ids: [3, 4] });
    state = apply(state, { type: "tabs/adopted-clear", token: "outro" });
    expect(state.adopted).not.toBeNull();
    state = apply(state, { type: "tabs/adopted-clear", token: "t1" });
    expect(state.adopted).toBeNull();
  });
});

describe("persistência das pilhas", () => {
  it("o tipo pilha e o modo da barra sobrevivem à validação", () => {
    expect(parseGroups([{ id: 2, title: "P", color: "red", kind: "stack" }])).toEqual([
      { id: 2, title: "P", color: "red", kind: "stack" },
    ]);
    expect(parseGroups([{ id: 2, title: "G", color: "red", kind: "outro" }])).toEqual([
      { id: 2, title: "G", color: "red" },
    ]);
    expect(parsePrefs({ stackMode: "accordion" }).stackMode).toBe("accordion");
    expect(parsePrefs({ stackMode: "x" }).stackMode).toBe("two-level");
  });

  it("guia anônima continua anônima ao mudar de janela", () => {
    const tab = parseMovedTab({ id: 1, history: [page("a")], index: 0, private: true });
    expect(tab?.private).toBe(true);
    expect(parseMovedTab({ id: 1, history: [], index: 0 })).toBeNull();
  });
});
