import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { commandById, labelOf, runCommand, type CommandContext } from "./commands";
import { defaultFeaturePrefs, featureOfCombo, parseFeaturePrefs } from "./feature-prefs";
import { TAB_MENU, buildMenu } from "./menus";
import { parseGroups, parseTabs, snapshotOf } from "./persistence/snapshot";
import { browserReducer, type BrowserAction } from "./store/reducer";
import { entryOf, tabTitle, workspaceTabs } from "./store/selectors";
import { initialState, type BrowserState } from "./store/state";
import {
  SAVED_GROUPS_LIMIT,
  groupMenuEntries,
  parseSavedGroups,
  savedGroupOf,
  stacksToGroups,
  tabSelection,
  withSavedGroup,
  withoutSavedGroup,
  type SavedTabGroup,
} from "./tab-groups";
import { cleanTabTitle, type Entry, type TabGroup } from "./types";

// 5.5: grupos de abas 2.0 (tab_groups_v2) e renomear guia (tab_rename).

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const menuGroups = require(path.join(root, "electron/tab-menu-groups.cjs")) as {
  groupMenuItems(context: Record<string, unknown>, flags: Record<string, boolean>): MenuItem[];
  pinLabel(context: Record<string, unknown>, flags: Record<string, boolean>): string;
  acceleratorOf(combo: unknown): string | undefined;
};
const windows = require(path.join(root, "electron/windows.cjs")) as {
  validSession(session: unknown): { tabs: Record<string, unknown>[] } | null;
};
type MenuItem = {
  id?: string;
  label?: string;
  type?: string;
  accelerator?: string;
  enabled?: boolean;
  submenu?: MenuItem[];
};

const page = (url: string): Entry => ({ title: url, url: `https://${url}.test/`, kind: "page" });

function apply(state: BrowserState, ...actions: BrowserAction[]): BrowserState {
  return actions.reduce(browserReducer, state);
}

function withPages(...names: string[]): BrowserState {
  let state: BrowserState = { ...initialState, hydrated: true };
  names.forEach((name, index) => {
    if (index > 0) state = browserReducer(state, { type: "tab/new" });
    state = browserReducer(state, { type: "nav/push", entry: page(name) });
  });
  return state;
}

const titles = (state: BrowserState) => workspaceTabs(state).map((tab) => entryOf(tab).title);
const idOf = (state: BrowserState, title: string) =>
  state.tabs.find((tab) => entryOf(tab).title === title)!.id;

function context(state: BrowserState, extra: Partial<CommandContext["ui"]> = {}) {
  const actions: BrowserAction[] = [];
  const base: Partial<CommandContext["ui"]> = {
    groupsV2: () => true,
    tabRenameEnabled: () => true,
    renameTab: vi.fn(),
    closeGroup: vi.fn(),
    editGroup: vi.fn(),
    notice: vi.fn(),
    focusOmnibox: vi.fn(),
    stacksEnabled: () => false,
    tilingEnabled: () => true,
    ...extra,
  };
  // O resto da interface não importa aqui: qualquer função vira um vi.fn().
  const ui = new Proxy(base, {
    get: (target, key: string) => (key in target ? target[key as keyof typeof target] : vi.fn()),
  }) as CommandContext["ui"];
  const ctx: CommandContext = {
    state,
    dispatch: (action) => actions.push(action),
    desktop: null,
    ui,
  };
  return { ctx, actions, ui: base };
}

describe("grupos salvos (Fechar grupo e menu › Grupos de abas)", () => {
  const group: TabGroup = { id: 3, title: "  Leitura ", color: "green", pinned: true };

  it("guarda só as páginas de site do grupo, na ordem da barra", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "group/create", ids: [idOf(state, "a"), idOf(state, "c")] });
    const created = state.groups[0]!;
    const saved = savedGroupOf({ ...created, ...group, id: created.id }, state.tabs, 10, "abcd-1");
    expect(saved).toEqual({
      id: "abcd-1",
      title: "Leitura",
      color: "green",
      pages: [
        { title: "a", url: "https://a.test/" },
        { title: "c", url: "https://c.test/" },
      ],
      savedAt: 10,
      pinned: true,
    });
    // Grupo só com a página inicial: nada a guardar.
    const home = apply({ ...initialState, hydrated: true }, { type: "group/create", ids: [1] });
    expect(savedGroupOf(home.groups[0]!, home.tabs, 1, "abcd-2")).toBeNull();
  });

  it("lê a seção gravada descartando o inválido e respeita o limite", () => {
    const list = parseSavedGroups({
      saved: [
        { id: "ok-1", title: "Um", color: "blue", pages: [{ title: "x", url: "https://x/" }] },
        { id: "ok-1", title: "repetido", color: "blue", pages: [{ url: "https://y/" }] },
        { id: "X!", title: "id ruim", color: "blue", pages: [{ url: "https://y/" }] },
        { id: "sem-pag", title: "vazio", color: "blue", pages: [{ url: "javascript:alert(1)" }] },
        { id: "cor-ruim", title: 5, color: "roxo", pages: [{ url: "https://z/", favicon: "x" }] },
      ],
    });
    expect(list.map((item) => item.id)).toEqual(["ok-1", "cor-ruim"]);
    expect(list[1]).toMatchObject({ title: "", color: "grey", pages: [{ url: "https://z/" }] });
    expect(list[1]!.pages[0]!.favicon).toBeUndefined();
    expect(parseSavedGroups(null)).toEqual([]);

    const many = Array.from({ length: SAVED_GROUPS_LIMIT + 5 }, (_v, index): SavedTabGroup => ({
      id: `g-${index}0`,
      title: String(index),
      color: "red",
      pages: [{ title: "p", url: "https://p/" }],
      savedAt: index,
    }));
    let stored: SavedTabGroup[] = [];
    for (const item of many) stored = withSavedGroup(stored, item);
    expect(stored).toHaveLength(SAVED_GROUPS_LIMIT);
    expect(stored[0]!.id).toBe(`g-${SAVED_GROUPS_LIMIT + 4}0`);
    expect(withoutSavedGroup(stored, stored[0]!.id)).toHaveLength(SAVED_GROUPS_LIMIT - 1);
    expect(withoutSavedGroup(stored, "nao-existe")).toBe(stored);
  });

  it("lista do menu: fixados primeiro, abertos na ordem da barra, salvos do mais novo", () => {
    let state = withPages("a", "b", "c");
    state = apply(
      state,
      { type: "group/create", ids: [idOf(state, "c")], title: "Depois" },
      { type: "group/create", ids: [idOf(state, "a")], title: "" },
    );
    const saved: SavedTabGroup[] = [
      { id: "s-old", title: "Velho", color: "red", pages: [page("x")], savedAt: 1 },
      { id: "s-new", title: "Novo", color: "blue", pages: [page("y")], savedAt: 5 },
      { id: "s-pin", title: "Fixo", color: "cyan", pages: [page("z")], savedAt: 0, pinned: true },
    ];
    expect(groupMenuEntries(state.groups, state.tabs, saved).map((item) => item.title)).toEqual([
      "Fixo",
      "Grupo sem nome",
      "Depois",
      "Novo",
      "Velho",
    ]);
    const entry = groupMenuEntries(state.groups, state.tabs, saved)[1]!;
    expect(entry).toMatchObject({ key: `open:${state.groups[1]!.id}`, open: true, count: 1 });
  });
});

describe("reducer dos grupos 2.0", () => {
  it("pilhas viram grupos sem perder nome, cor e guias", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "stack/create", ids: [idOf(state, "a"), idOf(state, "b")] });
    expect(state.groups[0]!.kind).toBe("stack");
    const next = apply(state, { type: "groups/from-stacks" });
    expect(next.groups).toEqual([{ id: 1, title: "Pilha", color: "grey" }]);
    expect(next.tabs.every((tab) => tab.groupId === 1)).toBe(true);
    expect(apply(next, { type: "groups/from-stacks" })).toBe(next);
    expect(stacksToGroups(next.groups)).toBe(next.groups);
  });

  it("várias guias entram no grupo e a seleção é limpa", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(state, { type: "group/create", ids: [idOf(state, "a")], title: "G" });
    state = apply(
      state,
      { type: "tab/select", id: idOf(state, "c"), mode: "toggle" },
      { type: "tab/select", id: idOf(state, "b"), mode: "toggle" },
    );
    expect(tabSelection(state, idOf(state, "c"))).toEqual([
      idOf(state, "b"),
      idOf(state, "c"),
      idOf(state, "d"),
    ]);
    // Guia fora da seleção: age sozinha.
    expect(tabSelection(state, idOf(state, "a"))).toEqual([idOf(state, "a")]);
    state = apply(state, {
      type: "group/add-tabs",
      ids: tabSelection(state, idOf(state, "c")),
      groupId: 1,
    });
    expect(titles(state)).toEqual(["a", "b", "c", "d"]);
    expect(state.tabs.every((tab) => tab.groupId === 1)).toBe(true);
    expect(state.selected).toEqual([]);
  });

  it("criar grupo com a seleção limpa a seleção", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "tab/select", id: idOf(state, "a"), mode: "toggle" });
    state = apply(state, { type: "group/create", ids: tabSelection(state, idOf(state, "a")) });
    expect(state.selected).toEqual([]);
    expect(state.groups).toHaveLength(1);
  });

  it("reabre um grupo salvo: guias novas no grupo, só a primeira carrega", () => {
    let state = withPages("a");
    state = apply(state, {
      type: "group/restore",
      title: "Leitura",
      color: "purple",
      pages: [
        { title: "x", url: "https://x.test/" },
        { title: "y", url: "https://y.test/" },
      ],
    });
    const group = state.groups[0]!;
    expect(group).toEqual({ id: 1, title: "Leitura", color: "purple" });
    const members = state.tabs.filter((tab) => tab.groupId === group.id);
    expect(members.map((tab) => entryOf(tab).url)).toEqual(["https://x.test/", "https://y.test/"]);
    expect(state.activeId).toBe(members[0]!.id);
    expect(state.hibernated).toEqual([members[1]!.id]);
    expect(apply(state, { type: "group/restore", title: "", color: "red", pages: [] })).toBe(state);
  });

  it("fixar o grupo leva o bloco para o começo (depois das fixadas)", () => {
    let state = withPages("a", "b", "c", "d");
    state = apply(
      state,
      { type: "tab/toggle-pin", id: idOf(state, "a") },
      { type: "group/create", ids: [idOf(state, "c"), idOf(state, "d")] },
      { type: "group/update", groupId: 1, pinned: true },
    );
    expect(titles(state)).toEqual(["a", "c", "d", "b"]);
    expect(state.groups[0]!.pinned).toBe(true);
    state = apply(
      state,
      { type: "group/update", groupId: 1, pinned: false, hideName: true },
      { type: "group/update", groupId: 1, hideName: false },
    );
    expect(state.groups[0]).toEqual({ id: 1, title: "", color: "grey" });
  });

  it("dois grupos lado a lado: recolher um não expande o outro; dá para recolher e expandir os dois", () => {
    let state = withPages("a", "b", "c", "d", "e");
    state = apply(
      state,
      { type: "group/create", ids: [idOf(state, "b"), idOf(state, "c")] },
      { type: "group/create", ids: [idOf(state, "d"), idOf(state, "e")] },
    );
    const [jogos, email] = state.groups;
    // Recolhe "email" com a guia ativa fora dele, depois "jogos" com a ativa dentro.
    state = apply(state, { type: "tab/activate", id: idOf(state, "a") });
    state = apply(state, { type: "group/update", groupId: email!.id, collapsed: true });
    state = apply(state, { type: "tab/activate", id: idOf(state, "b") });
    state = apply(state, { type: "group/update", groupId: jogos!.id, collapsed: true });
    expect(state.groups.map((group) => Boolean(group.collapsed))).toEqual([true, true]);
    // A ativa foi para a guia solta "a", nunca para dentro do grupo recolhido.
    expect(state.activeId).toBe(idOf(state, "a"));

    // Só grupos (nenhuma guia solta): recolher o último mantém a ativa e não abre o outro.
    let only = withPages("b", "c", "d", "e");
    only = apply(
      only,
      { type: "group/create", ids: [idOf(only, "b"), idOf(only, "c")] },
      { type: "group/create", ids: [idOf(only, "d"), idOf(only, "e")] },
      { type: "tab/activate", id: idOf(only, "b") },
    );
    only = apply(only, { type: "group/update", groupId: only.groups[1]!.id, collapsed: true });
    only = apply(only, { type: "group/update", groupId: only.groups[0]!.id, collapsed: true });
    expect(only.groups.map((group) => Boolean(group.collapsed))).toEqual([true, true]);
    expect(only.activeId).toBe(idOf(only, "b"));

    // Expandir os dois.
    state = apply(
      state,
      { type: "group/update", groupId: jogos!.id, collapsed: false },
      { type: "group/update", groupId: email!.id, collapsed: false },
    );
    expect(state.groups.map((group) => Boolean(group.collapsed))).toEqual([false, false]);
  });

  it("fixar várias guias de uma vez (e desfixar)", () => {
    let state = withPages("a", "b", "c");
    state = apply(state, { type: "group/create", ids: [idOf(state, "b")] });
    state = apply(state, {
      type: "tabs/pin",
      ids: [idOf(state, "b"), idOf(state, "c")],
      pinned: true,
    });
    expect(titles(state)).toEqual(["b", "c", "a"]);
    expect(state.groups).toEqual([]);
    state = apply(state, { type: "tabs/pin", ids: [idOf(state, "b")], pinned: false });
    expect(state.tabs.find((tab) => entryOf(tab).title === "b")!.pinned).toBe(false);
  });
});

describe("renomear guia", () => {
  it("nome próprio limpo; vazio volta ao nome do site", () => {
    expect(cleanTabTitle("  Meu\n  e-mail \t")).toBe("Meu e-mail");
    expect(cleanTabTitle("   ")).toBeNull();
    expect(cleanTabTitle(5)).toBeNull();
    expect(cleanTabTitle("x".repeat(300))).toHaveLength(100);
    let state = withPages("a");
    const id = idOf(state, "a");
    state = apply(state, { type: "tab/rename", id, title: " Trabalho " });
    expect(tabTitle(state.tabs[0]!)).toBe("Trabalho");
    expect(apply(state, { type: "tab/rename", id, title: "Trabalho" })).toBe(state);
    state = apply(state, { type: "tab/rename", id, title: null });
    expect(state.tabs[0]!.customTitle).toBeUndefined();
    expect(tabTitle(state.tabs[0]!)).toBe("a");
  });

  it("o nome passa pela sessão (casca e main) e o inválido some", () => {
    let state = withPages("a", "b");
    state = apply(state, { type: "tab/rename", id: idOf(state, "a"), title: "Caixa" });
    const snapshot = snapshotOf(state);
    const tabs = parseTabs(JSON.parse(JSON.stringify(snapshot.session.tabs)));
    expect(tabs.map((tab) => tab.customTitle)).toEqual(["Caixa", undefined]);
    expect(
      parseTabs([{ id: 1, history: [page("a")], customTitle: { x: 1 } }])[0],
    ).not.toHaveProperty("customTitle");
    const session = windows.validSession({
      tabs: [
        { id: 1, history: [page("a")], customTitle: "  Nome\ncom quebra " },
        { id: 2, history: [page("b")], customTitle: 42 },
        { id: 3, history: [page("c")] },
      ],
    })!;
    expect(session.tabs.map((tab) => tab["customTitle"])).toEqual([
      "Nome com quebra",
      undefined,
      undefined,
    ]);
    expect(session.tabs[1]).not.toHaveProperty("customTitle");
  });

  it("grupos guardam fixado e nome oculto", () => {
    expect(
      parseGroups([
        { id: 1, title: "a", color: "red", pinned: true, hideName: true },
        { id: 2, title: "b", color: "red", pinned: "sim" },
      ]),
    ).toEqual([
      { id: 1, title: "a", color: "red", pinned: true, hideName: true },
      { id: 2, title: "b", color: "red" },
    ]);
  });
});

describe("comandos e menus", () => {
  it("menu da guia com três marcadas: Fixar 3 guias e Adicionar 3 guias a novo grupo", () => {
    let state = withPages("a", "b", "c");
    state = apply(
      state,
      { type: "tab/select", id: idOf(state, "a"), mode: "toggle" },
      { type: "tab/select", id: idOf(state, "b"), mode: "toggle" },
    );
    const { ctx, actions } = context(state);
    const target = idOf(state, "a");
    expect(labelOf(commandById("tab.toggle-pin")!, ctx, target)).toBe("Fixar 3 guias");
    expect(labelOf(commandById("group.new")!, ctx, target)).toBe("Adicionar 3 guias a novo grupo");
    const labels = buildMenu(TAB_MENU, ctx, target, false)
      .flatMap((group) => (group === "separator" ? [] : group))
      .map((item) => item.label);
    expect(labels).toContain("Abrir em tela dividida");
    expect(labels).toContain("Renomear guia");
    expect(labels).not.toContain("Restaurar nome do site");
    runCommand(ctx, "group.new", target);
    expect(actions[0]).toEqual({
      type: "group/create",
      ids: [idOf(state, "a"), idOf(state, "b"), idOf(state, "c")],
    });
    // Sem a flag: só a guia do menu.
    const off = context(state, { groupsV2: () => false });
    expect(labelOf(commandById("tab.toggle-pin")!, off.ctx, target)).toBe("Fixar");
    runCommand(off.ctx, "group.new", target);
    expect(off.actions[0]).toEqual({ type: "group/create", ids: [target] });
  });

  it("Criar grupo, Nova guia no grupo e Fechar grupo", () => {
    let state = withPages("a", "b");
    const create = context(state);
    runCommand(create.ctx, "group.create", null);
    expect(create.actions).toEqual([
      { type: "tab/new" },
      { type: "group/create", ids: [state.nextId] },
    ]);
    expect(create.ui.editGroup).toHaveBeenCalledWith(1);

    state = apply(state, { type: "group/create", ids: [idOf(state, "a")], title: "G" });
    const inGroup = context(state);
    const a = idOf(state, "a");
    runCommand(inGroup.ctx, "group.new-tab", a);
    expect(inGroup.actions).toEqual([{ type: "tab/new", rightOf: a }]);
    runCommand(inGroup.ctx, "group.close", a);
    expect(inGroup.ui.closeGroup).toHaveBeenCalledWith(1);
    // Fora de grupo, o comando nem aparece.
    expect(commandById("group.close")!.visible!(inGroup.ctx, idOf(state, "b"))).toBe(false);
  });

  it("Renomear guia e Restaurar nome do site seguem a flag", () => {
    let state = withPages("a");
    const id = idOf(state, "a");
    const on = context(state);
    runCommand(on.ctx, "tab.rename", id);
    expect(on.ui.renameTab).toHaveBeenCalledWith(id);
    expect(commandById("tab.restore-title")!.visible!(on.ctx, id)).toBe(false);
    state = apply(state, { type: "tab/rename", id, title: "X" });
    const named = context(state);
    expect(commandById("tab.restore-title")!.visible!(named.ctx, id)).toBe(true);
    runCommand(named.ctx, "tab.restore-title", id);
    expect(named.actions).toEqual([{ type: "tab/rename", id, title: null }]);
    const off = context(state, { tabRenameEnabled: () => false });
    expect(commandById("tab.rename")!.visible!(off.ctx, id)).toBe(false);
  });

  it("atalhos do Comet: Alt+Shift+P/C/W; o conta-gotas antigo migra para Alt+Shift+E", () => {
    expect(defaultFeaturePrefs.shortcuts["group.create"]).toBe("alt+shift+p");
    expect(defaultFeaturePrefs.shortcuts["group.new-tab"]).toBe("alt+shift+c");
    expect(defaultFeaturePrefs.shortcuts["group.close"]).toBe("alt+shift+w");
    const legacy = parseFeaturePrefs({ shortcuts: { "colors.eyedropper": "alt+shift+c" } });
    expect(legacy.shortcuts["colors.eyedropper"]).toBe("alt+shift+e");
    expect(featureOfCombo(legacy.shortcuts, "alt+shift+c")).toBe("group.new-tab");
    // Escolha feita depois da 5.5 vale (o grupo fica sem atalho).
    const chosen = parseFeaturePrefs({
      shortcuts: { "colors.eyedropper": "alt+shift+c", "group.new-tab": "alt+shift+c" },
    });
    expect(chosen.shortcuts["colors.eyedropper"]).toBe("alt+shift+c");
    expect(chosen.shortcuts["group.new-tab"]).toBe("");
  });
});

describe("menu nativo da guia (electron/tab-menu-groups.cjs)", () => {
  const flags = { tab_groups_v2: true, tab_rename: true, tab_tiling: true };

  it("Adicionar N guias ao grupo › Novo grupo + grupos; ações do grupo e renomear", () => {
    const items = menuGroups.groupMenuItems(
      {
        selection: 3,
        groupId: 2,
        groups: [
          { id: 1, title: "Leitura" },
          { id: 2, title: "Atual" },
          { id: 3, title: "" },
        ],
        groupShortcuts: { "group.new-tab": "alt+shift+c", "group.close": "bad combo" },
        customTitle: true,
      },
      flags,
    );
    expect(items[0]).toEqual({
      label: "Adicionar 3 guias ao grupo",
      submenu: [
        { id: "group.new", label: "Novo grupo", accelerator: "CmdOrCtrl+Shift+G" },
        { type: "separator" },
        { id: "group.add:1", label: "Leitura" },
        { id: "group.add:3", label: "Grupo sem nome" },
      ],
    });
    expect(items.map((item) => item.id ?? item.type)).toEqual([
      undefined,
      "group.leave",
      "group.new-tab",
      "group.close",
      "tabs.split-selection",
      "separator",
      "tab.rename",
      "tab.restore-title",
    ]);
    expect(items[2]!.accelerator).toBe("Alt+Shift+C");
    expect(items[3]).not.toHaveProperty("accelerator");
    expect(menuGroups.pinLabel({ selection: 3 }, flags)).toBe("Fixar 3 guias");
    expect(menuGroups.pinLabel({ selection: 3, pinned: true }, { tab_groups_v2: false })).toBe(
      "Desfixar",
    );
    expect(menuGroups.acceleratorOf("mod+alt+p")).toBe("CmdOrCtrl+Alt+P");
  });

  it("uma guia, sem grupo; flags desligadas não acrescentam nada", () => {
    const one = menuGroups.groupMenuItems({ selection: 1, groupId: null, groups: [] }, flags);
    expect(one).toEqual([
      {
        label: "Adicionar guia ao grupo",
        submenu: [{ id: "group.new", label: "Novo grupo", accelerator: "CmdOrCtrl+Shift+G" }],
      },
      { type: "separator" },
      { id: "tab.rename", label: "Renomear guia" },
    ]);
    expect(menuGroups.groupMenuItems({ selection: 4 }, {})).toEqual([]);
    // Sem tiling, a tela dividida só junta duas guias.
    const split = menuGroups.groupMenuItems(
      { selection: 3 },
      { tab_groups_v2: true, tab_tiling: false },
    );
    expect(split.find((item) => item.id === "tabs.split-selection")?.enabled).toBe(false);
  });

  it("o main monta o menu da guia com essas regras e lista o arquivo no build", () => {
    const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
    expect(main).toContain('require("./tab-menu-groups.cjs")');
    expect(main).toMatch(/tabMenuGroups\s*\.groupMenuItems\(/);
    const build = fs.readFileSync(path.join(root, "scripts/build-all.sh"), "utf8");
    expect(build).toMatch(/ELECTRON_FILES=\([^)]*\btab-menu-groups\.cjs\b/);
  });
});
