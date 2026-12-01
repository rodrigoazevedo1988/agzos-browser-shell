import { describe, expect, it } from "vitest";

import { createLocalStore, STATE_KEY } from "@/features/browser/persistence/store";
import { snapshotOf } from "@/features/browser/persistence/snapshot";
import { browserReducer } from "@/features/browser/store/reducer";
import { initialState, type BrowserState } from "@/features/browser/store/state";
import { pairTile, tileIds } from "@/features/browser/tiling";
import type { Tab } from "@/features/browser/types";

import {
  SAVED_HISTORY_LIMIT,
  addSession,
  defaultSessionName,
  parseSavedSessions,
  removeSession,
  renameSession,
  restoreWindow,
  savedWindowOf,
  tabCountOf,
} from "./model";

const page = (id: number, url: string, extra: Partial<Tab> = {}): Tab => ({
  id,
  history: [{ title: url, url, kind: "page" }],
  index: 0,
  ...extra,
});

const windowState = {
  tabs: [
    page(1, "https://a.com", { groupId: 7 }),
    page(2, "https://b.com", { groupId: 7 }),
    page(3, "https://anonima.com", { private: true }),
    page(4, "https://c.com", { workspaceId: 2 }),
  ],
  activeId: 2,
  groups: [
    { id: 7, title: "Trabalho", color: "blue" as const },
    { id: 8, title: "Vazio", color: "red" as const },
  ],
  workspaces: [
    { id: 1, name: "Pessoal", icon: "🏠" },
    { id: 2, name: "Estudo", icon: "📚" },
    { id: 3, name: "Sem guias", icon: "🗂️" },
  ],
  split: { root: pairTile(1, 2, 0.4) },
};

describe("5.3 Sessões salvas: montar e validar", () => {
  it("guarda a janela sem guias anônimas, com os grupos, workspaces e divisão que usa", () => {
    const saved = savedWindowOf(windowState)!;
    expect(saved.tabs.map((tab) => tab.id)).toEqual([1, 2, 4]);
    expect(saved.tabs.some((tab) => "private" in tab)).toBe(false);
    expect(saved.groups.map((group) => group.id)).toEqual([7]);
    expect(saved.workspaces.map((item) => item.id)).toEqual([1, 2]);
    expect(saved.split).toEqual({ root: pairTile(1, 2, 0.4) });
    expect(saved.activeId).toBe(2);
  });

  it("só as guias escolhidas: a divisão e o grupo que perderam guias saem", () => {
    const saved = savedWindowOf(windowState, new Set([1, 3, 4]))!;
    expect(saved.tabs.map((tab) => tab.id)).toEqual([1, 4]);
    expect(saved.split).toBeNull();
    expect(saved.activeId).toBeNull();
    // Só anônimas escolhidas: nada a salvar.
    expect(savedWindowOf(windowState, new Set([3]))).toBeNull();
  });

  it("corta o histórico longo em volta da entrada atual", () => {
    const history = Array.from({ length: 30 }, (_, i) => ({
      title: `p${i}`,
      url: `https://x.com/${i}`,
      kind: "page" as const,
    }));
    const saved = savedWindowOf({ tabs: [{ id: 1, history, index: 20 }], activeId: 1 })!;
    const tab = saved.tabs[0]!;
    expect(tab.history).toHaveLength(SAVED_HISTORY_LIMIT);
    expect(tab.history[tab.index]!.url).toBe("https://x.com/20");
  });

  it("adiciona no topo, renomeia, apaga e descarta lixo vindo do disco", () => {
    const window = savedWindowOf(windowState)!;
    let library = addSession(
      { items: [] },
      { id: "s-0001", name: "  ", now: 0, windows: [window] },
    );
    library = addSession(library, { id: "s-0002", name: "Pesquisa", now: 5, windows: [window] });
    expect(library.items.map((item) => item.name)).toEqual(["Pesquisa", defaultSessionName(0)]);
    expect(tabCountOf(library.items[0]!)).toBe(3);
    library = renameSession(library, "s-0001", "Manhã", 9);
    expect(library.items[1]).toMatchObject({ name: "Manhã", updatedAt: 9 });
    // Ida e volta pelo disco mantém tudo.
    expect(parseSavedSessions(JSON.parse(JSON.stringify(library)))).toEqual(library);
    expect(removeSession(library, "s-0002").items.map((item) => item.id)).toEqual(["s-0001"]);
    expect(
      parseSavedSessions({
        items: [
          { id: "x", name: "id curto", windows: [window] },
          { id: "s-0003", name: "sem janelas", windows: [] },
          {
            id: "s-0004",
            name: "anônima",
            windows: [{ tabs: [{ ...page(1, "https://a.com"), private: true }] }],
          },
          "lixo",
        ],
      }).items,
    ).toEqual([]);
  });
});

describe("5.3 Sessões salvas: reabrir", () => {
  it("restoreWindow dá ids novos e acompanha a guia ativa e a divisão", () => {
    const restored = restoreWindow(savedWindowOf(windowState)!, 50);
    expect(restored.tabs.map((tab) => tab.id)).toEqual([50, 51, 52]);
    expect(restored.activeId).toBe(51);
    expect(restored.split).toEqual({ root: pairTile(50, 51, 0.4) });
    expect(restored.nextId).toBe(53);
  });

  it("substituir: a janela vira a sessão e só a guia ativa carrega", () => {
    const start: BrowserState = { ...initialState, hydrated: true };
    const window = savedWindowOf(windowState)!;
    const next = browserReducer(start, { type: "session/open", window, mode: "replace" });
    expect(next.tabs.map((tab) => entryUrl(tab))).toEqual([
      "https://a.com",
      "https://b.com",
      "https://c.com",
    ]);
    expect(next.tabs.every((tab) => tab.id >= start.nextId)).toBe(true);
    const active = next.tabs.find((tab) => tab.id === next.activeId)!;
    expect(entryUrl(active)).toBe("https://b.com");
    expect(next.hibernated.sort()).toEqual(
      next.tabs
        .filter((tab) => tab.id !== next.activeId)
        .map((tab) => tab.id)
        .sort(),
    );
    expect(next.groups).toEqual([{ id: 7, title: "Trabalho", color: "blue" }]);
    expect(next.workspaces.map((item) => item.id)).toEqual([1, 2]);
    expect(tileIds(next.split?.root)).toEqual([next.tabs[0]!.id, next.tabs[1]!.id]);
    // A guia antiga saiu sem ir para "reabrir guia fechada".
    expect(next.closedTabs).toEqual(start.closedTabs);
  });

  it("juntar (web): as guias entram no workspace à vista, sem grupos, e a ativa carrega", () => {
    const start: BrowserState = { ...initialState, hydrated: true };
    const window = savedWindowOf(windowState)!;
    const next = browserReducer(start, { type: "session/open", window, mode: "append" });
    expect(next.tabs).toHaveLength(4);
    const added = next.tabs.slice(1);
    expect(added.every((tab) => tab.groupId === undefined && tab.workspaceId === undefined)).toBe(
      true,
    );
    expect(entryUrl(next.tabs.find((tab) => tab.id === next.activeId)!)).toBe("https://b.com");
    expect(next.hibernated).toHaveLength(2);
  });
});

describe("5.3: a gravação da casca (web) não apaga as seções próprias", () => {
  it("savedSessions e focus continuam no localStorage depois de salvar o snapshot", async () => {
    const data = new Map<string, string>();
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
    data.set(STATE_KEY, JSON.stringify({ savedSessions: { items: [] }, focus: { tasks: [] } }));
    await createLocalStore(storage).save(snapshotOf(initialState));
    const stored = JSON.parse(data.get(STATE_KEY)!);
    expect(stored.savedSessions).toEqual({ items: [] });
    expect(stored.focus).toEqual({ tasks: [] });
    expect(stored.session.tabs).toHaveLength(1);
  });
});

function entryUrl(tab: Tab) {
  return tab.history[tab.index]!.url;
}
