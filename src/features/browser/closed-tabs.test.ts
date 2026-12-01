import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

import { recentlyClosedItems, parseClosedEntry, tabCountLabel } from "./closed-tabs";
import { parseClosedTabs } from "./persistence/snapshot";
import { browserReducer } from "./store/reducer";
import { initialState, type BrowserState } from "./store/state";
import type { ClosedTab } from "./types";

const require = createRequire(import.meta.url);
const closedWindows = require("../../../electron/closed-windows.cjs") as {
  closedWindowEntry(session: unknown): ClosedTab | null;
  withClosedEntry(list: unknown, entry: ClosedTab | null): ClosedTab[];
};

const ICON = "https://github.com/favicon.ico";

const page = (id: number, url: string, title: string, extra: object = {}) => ({
  id,
  history: [{ title, url, kind: "page" as const }],
  index: 0,
  ...extra,
});

describe("5.3.0: guias fechadas recentemente", () => {
  it("guia única mostra título e ícone; janela mostra 'N guias'", () => {
    const closed: ClosedTab[] = [
      { title: "Antiga", url: "https://a.com/" },
      { title: "", url: "https://www.sem-titulo.com/x" },
      {
        title: "GitHub",
        url: "https://github.com/",
        tabs: [
          { title: "GitHub", url: "https://github.com/", favicon: ICON },
          { title: "Figma", url: "https://figma.com/" },
          { title: "Docs", url: "https://github.com/docs" },
        ],
      },
      { title: "Linear", url: "https://linear.app/", favicon: "https://linear.app/i.png" },
    ];
    const items = recentlyClosedItems(closed);
    expect(items.map((item) => [item.index, item.kind, item.title, item.count])).toEqual([
      [3, "tab", "Linear", 1],
      [2, "window", "Janela · 3 guias", 3],
      [1, "tab", "sem-titulo.com", 1],
      [0, "tab", "Antiga", 1],
    ]);
    expect(items[0]!.favicon).toBe("https://linear.app/i.png");
    expect(items[1]!.favicon).toBe(ICON);
    expect(items[1]!.detail).toBe("github.com, figma.com");
    // Nada de "1 guia" repetido: cada guia aparece com o próprio título.
    expect(items.filter((item) => item.title === "1 guia")).toHaveLength(0);
    expect(recentlyClosedItems(closed, 2)).toHaveLength(2);
    expect(tabCountLabel(1)).toBe("1 guia");
    expect(tabCountLabel(2)).toBe("2 guias");
  });

  it("valida o que vem do disco (ícone perigoso some, janela vazia some)", () => {
    expect(parseClosedEntry({ title: "x", url: "https://x.com", favicon: "javascript:1" })).toEqual(
      { title: "x", url: "https://x.com" },
    );
    expect(parseClosedEntry({ title: "x", url: "https://x.com", favicon: ICON })).toEqual({
      title: "x",
      url: "https://x.com",
      favicon: ICON,
    });
    expect(parseClosedEntry({ title: "x", url: "https://x.com", tabs: [{ url: 1 }] })).toBe(null);
    expect(parseClosedTabs([{ title: "a", url: "https://a.com" }, "lixo", null])).toEqual([
      { title: "a", url: "https://a.com" },
    ]);
  });

  it("fechar guia guarda o ícone; reabrir por índice tira só aquela entrada", () => {
    let state: BrowserState = {
      ...initialState,
      hydrated: true,
      tabs: [page(1, "https://a.com/", "A", { favicon: ICON }), page(2, "https://b.com/", "B")],
      activeId: 1,
      nextId: 3,
    };
    state = browserReducer(state, { type: "tab/close", id: 1 });
    state = browserReducer(state, { type: "tab/close", id: 2 });
    expect(state.closedTabs).toEqual([
      { title: "A", url: "https://a.com/", favicon: ICON },
      { title: "B", url: "https://b.com/" },
    ]);
    state = browserReducer(state, { type: "tab/reopen-closed", index: 0 });
    expect(state.closedTabs).toEqual([{ title: "B", url: "https://b.com/" }]);
    const reopened = state.tabs.find((tab) => tab.history[0]?.url === "https://a.com/");
    expect(reopened?.favicon).toBe(ICON);
    expect(state.activeId).toBe(reopened?.id);
  });

  it("reabrir uma janela (na web) traz todas as guias dela, com a ativa à vista", () => {
    let state: BrowserState = {
      ...initialState,
      hydrated: true,
      closedTabs: [
        {
          title: "Figma",
          url: "https://figma.com/",
          tabs: [
            { title: "GitHub", url: "https://github.com/" },
            { title: "Figma", url: "https://figma.com/" },
          ],
        },
      ],
    };
    const before = state.tabs.length;
    state = browserReducer(state, { type: "tab/reopen-closed" });
    expect(state.tabs).toHaveLength(before + 2);
    expect(state.closedTabs).toEqual([]);
    const active = state.tabs.find((tab) => tab.id === state.activeId);
    expect(active?.history[0]?.url).toBe("https://figma.com/");
    expect(browserReducer(state, { type: "closed/forget", index: 5 })).toBe(state);
  });

  it("main: janela fechada vira entrada (sem anônimas nem páginas internas)", () => {
    const session = {
      activeId: 3,
      tabs: [
        page(1, "https://github.com/", "GitHub", { favicon: ICON }),
        page(2, "https://secret.com/", "Anônima", { private: true }),
        { id: 4, history: [{ title: "Início", url: "agzos://inicio", kind: "home" }], index: 0 },
        page(3, "https://figma.com/", "Figma", { favicon: "javascript:alert(1)" }),
      ],
    };
    expect(closedWindows.closedWindowEntry(session)).toEqual({
      title: "Figma",
      url: "https://figma.com/",
      tabs: [
        { title: "GitHub", url: "https://github.com/", favicon: ICON },
        { title: "Figma", url: "https://figma.com/" },
      ],
    });
    // Uma guia só: entra como guia (título e ícone).
    expect(closedWindows.closedWindowEntry({ activeId: 1, tabs: [session.tabs[0]] })).toEqual({
      title: "GitHub",
      url: "https://github.com/",
      favicon: ICON,
    });
    expect(closedWindows.closedWindowEntry({ tabs: [session.tabs[2]] })).toBe(null);
    expect(closedWindows.closedWindowEntry(null)).toBe(null);
    const full = Array.from({ length: 20 }, (_, i) => ({ title: `${i}`, url: `https://${i}.com` }));
    const next = closedWindows.withClosedEntry(full, { title: "n", url: "https://n.com" });
    expect(next).toHaveLength(20);
    expect(next.at(-1)).toEqual({ title: "n", url: "https://n.com" });
    // O que o main grava a casca lê igual.
    expect(parseClosedTabs(next)).toEqual(next);
  });
});
