import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { stackSelection } from "./commands";
import { hibernateReasonText, hibernateSummary } from "./hibernate-reasons";
import { buildMenu, TAB_MENU } from "./menus";
import { browserReducer } from "./store/reducer";
import { initialState, type BrowserState } from "./store/state";

// 5.3 (bloco C1): destacar guias, pilhas e hibernação manual.

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");

type Request = {
  ids: number[];
  tabs: Record<string, unknown>[];
  activeId: number;
  stack: { title: string; color: string } | null;
  point: { x: number; y: number } | null;
  all: boolean;
};
const moves = require(path.join(root, "electron/tab-moves.cjs")) as {
  validMoveRequest: (payload: unknown, maxBytes: number) => Request | null;
  movedSession: (request: Request) => {
    tabs: Record<string, unknown>[];
    activeId: number;
    groups?: unknown[];
  };
  boundsAtPoint: (
    size: { width: number; height: number },
    point: { x: number; y: number },
  ) => { x: number; y: number; width: number; height: number };
  pointInBounds: (
    point: { x: number; y: number },
    bounds: { x: number; y: number; width: number; height: number },
  ) => boolean;
};
const hibernate = require(path.join(root, "electron/hibernate.cjs")) as {
  manualHibernateBlock: (tab: Record<string, unknown> | null) => string | null;
};
const windows = require(path.join(root, "electron/windows.cjs")) as {
  parseRecords: (records: unknown) => { session: { groups?: unknown[] } | null }[];
};

const page = (url: string) => ({ title: url, url, kind: "page" as const });
const tab = (id: number, url: string, extra: Record<string, unknown> = {}) => ({
  id,
  history: [page(url)],
  index: 0,
  ...extra,
});

describe("guias entre janelas (tab-moves.cjs)", () => {
  it("valida o pedido: ids únicos, uma guia por id, cor e ponto conhecidos", () => {
    const request = moves.validMoveRequest(
      {
        ids: [4, 9],
        tabs: [tab(4, "https://a.com"), tab(9, "https://b.com")],
        activeId: 9,
        stack: { title: "Viagem", color: "roxo" },
        point: { x: 10.4, y: 20.6 },
        all: true,
      },
      10_000,
    );
    expect(request).toMatchObject({
      ids: [4, 9],
      activeId: 9,
      stack: { title: "Viagem", color: "grey" },
      point: { x: 10, y: 21 },
      all: true,
    });
    expect(moves.validMoveRequest({ ids: [1, 1], tabs: [tab(1, "a"), tab(1, "a")] }, 1e4)).toBe(
      null,
    );
    expect(moves.validMoveRequest({ ids: [1], tabs: [] }, 1e4)).toBe(null);
    expect(moves.validMoveRequest({ ids: [1], tabs: [{ id: 1, history: [] }] }, 1e4)).toBe(null);
    expect(moves.validMoveRequest({ ids: [1], tabs: [tab(1, "x".repeat(500))] }, 100)).toBe(null);
    // Guia ativa fora da lista: a primeira.
    expect(
      moves.validMoveRequest({ ids: [3], tabs: [tab(3, "a")], activeId: 8 }, 1e4),
    ).toMatchObject({ activeId: 3, stack: null, point: null, all: false });
  });

  it("a janela nova recebe as guias com ids 1…n e, se eram pilha, uma pilha", () => {
    const request = moves.validMoveRequest(
      {
        ids: [4, 9],
        tabs: [
          tab(4, "https://a.com", { groupId: 7, workspaceId: 3 }),
          tab(9, "https://b.com", { session: { id: "abcd", color: "#2563EB" } }),
        ],
        activeId: 9,
        stack: { title: "Viagem", color: "blue" },
      },
      10_000,
    )!;
    const session = moves.movedSession(request);
    expect(session.activeId).toBe(2);
    expect(session.tabs.map((item) => [item["id"], item["groupId"], item["workspaceId"]])).toEqual([
      [1, 1, undefined],
      [2, 1, undefined],
    ]);
    // Session Tab continua na mesma partição.
    expect(session.tabs[1]!["session"]).toEqual({ id: "abcd", color: "#2563EB" });
    expect(session.groups).toEqual([{ id: 1, title: "Viagem", color: "blue", kind: "stack" }]);
    // O registro de janelas guarda a pilha como veio (a casca valida o conteúdo).
    expect(windows.parseRecords([{ key: "w", session }])[0]!.session?.groups).toEqual(
      session.groups,
    );
    const single = moves.movedSession(
      moves.validMoveRequest({ ids: [5], tabs: [tab(5, "https://c.com", { groupId: 2 })] }, 1e4)!,
    );
    expect(single).toEqual({
      tabs: [{ id: 1, history: [page("https://c.com")], index: 0 }],
      activeId: 1,
    });
  });

  it("janela nova sob o ponteiro e ponto dentro de outra janela", () => {
    expect(moves.boundsAtPoint({ width: 900, height: 700 }, { x: 500, y: 300 })).toEqual({
      x: 380,
      y: 280,
      width: 900,
      height: 700,
    });
    const bounds = { x: 100, y: 100, width: 800, height: 600 };
    expect(moves.pointInBounds({ x: 100, y: 100 }, bounds)).toBe(true);
    expect(moves.pointInBounds({ x: 900, y: 300 }, bounds)).toBe(false);
  });

  it("o main move as páginas, adota com os ids da casca e o arquivo vai no build", () => {
    const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
    expect(main).toContain('ipcMain.handle("tabs:move-to-window"');
    expect(main).toContain('ipcMain.handle("tabs:claim-adopted"');
    // Só a janela que recebeu as guias pode reclamá-las.
    expect(main).toMatch(/pending\.target !== ctx/);
    // Guia não muda de perfil Google (a partição é a do perfil).
    expect(main).toMatch(/\(ctx\.profile \?\? null\) === \(source\.profile \?\? null\)/);
    const build = fs.readFileSync(path.join(root, "scripts/build-all.sh"), "utf8");
    expect(build).toMatch(/ELECTRON_FILES=\([^)]*\btab-moves\.cjs\b/);
  });
});

describe("hibernação manual", () => {
  it("as mesmas regras da automática, sem esperar o tempo sem uso", () => {
    expect(hibernate.manualHibernateBlock({ hiddenSince: null })).toBeNull();
    expect(hibernate.manualHibernateBlock({ visible: true })).toBe("visible");
    expect(hibernate.manualHibernateBlock({ audible: true, loading: true })).toBe("audible");
    expect(hibernate.manualHibernateBlock({ capturing: true })).toBe("capturing");
    expect(hibernate.manualHibernateBlock({ pendingPermission: true })).toBe("pendingPermission");
    expect(hibernate.manualHibernateBlock({ devtools: true })).toBe("devtools");
    expect(hibernate.manualHibernateBlock({ edited: true })).toBe("edited");
    expect(hibernate.manualHibernateBlock(null)).toBe("unloaded");
  });

  it("o aviso diz qual guia não hibernou e por quê", () => {
    expect(hibernateReasonText("audible")).toBe("está tocando som");
    expect(hibernateSummary([{ title: "A", result: { ok: true } }])).toBeNull();
    expect(
      hibernateSummary([
        { title: "A", result: { ok: true } },
        { title: "Meet", result: { ok: false, reason: "capturing" } },
      ]),
    ).toBe('1 guia hibernada. "Meet" não hibernou: usa câmera, microfone ou picture-in-picture.');
    expect(
      hibernateSummary([
        { title: "A", result: { ok: false, reason: "audible" } },
        { title: "B", result: { ok: false, reason: "edited" } },
        { title: "C", result: { ok: false, reason: "unloaded" } },
      ]),
    ).toContain("2 guias não hibernaram");
  });

  it("o main usa as regras no pedido do usuário e conta a janela de vídeo como PiP", () => {
    const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
    expect(main).toMatch(/manualHibernateBlock\(hibernationCandidate\(ctx, id, entry\)\)/);
    expect(main).toMatch(/videoWindow\.view === entry\.view/);
    expect(main).toContain('action("tabs.hibernate-others", "Hibernar outras guias"');
  });
});

describe("Ctrl+N", () => {
  it("vindo da página abre janela nova mesmo com o Agzos AI aberto", () => {
    const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
    expect(main).toContain("fromPage: Boolean(page)");
    const shell = fs.readFileSync(path.join(root, "src/features/browser/chrome.tsx"), "utf8");
    expect(shell).toContain('command.id === "window.new" && !input.fromPage && aiNewChat()');
  });
});

describe("menu da guia", () => {
  function withPages(...urls: string[]): BrowserState {
    let state: BrowserState = { ...initialState, hydrated: true };
    urls.forEach((url, index) => {
      if (index > 0) state = browserReducer(state, { type: "tab/new" });
      state = browserReducer(state, { type: "nav/push", entry: page(url) });
    });
    return state;
  }

  it("empilhar junta a guia do menu com as selecionadas, na ordem da barra", () => {
    let state = withPages("a", "b", "c");
    state = browserReducer(state, { type: "tab/activate", id: 1 });
    state = browserReducer(state, { type: "tab/select", id: 3, mode: "toggle" });
    expect(stackSelection({ state }, 2)).toEqual([1, 2, 3]);
    expect(stackSelection({ state: { ...state, selected: [] } }, 2)).toEqual([2]);
  });

  it("a versão web lista as ações da pilha da guia", () => {
    let state = withPages("a", "b");
    state = browserReducer(state, { type: "stack/create", ids: [1, 2] });
    const ctx = {
      state,
      dispatch: () => {},
      desktop: null,
      ui: { stacksEnabled: () => true, flixConfigured: () => false },
    } as unknown as Parameters<typeof buildMenu>[1];
    const labels = buildMenu(TAB_MENU, ctx, 1, false)
      .flatMap((group) => (group === "separator" ? [] : group))
      .map((item) => item.label);
    expect(labels).toEqual(
      expect.arrayContaining([
        "Empilhar guias selecionadas",
        "Renomear pilha…",
        "Desfazer pilha",
        "Fechar pilha",
        "Tirar da pilha",
      ]),
    );
    // Hibernar e mover para outra janela só existem no app.
    expect(labels).not.toContain("Hibernar pilha");
  });
});
