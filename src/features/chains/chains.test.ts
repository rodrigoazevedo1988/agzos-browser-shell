import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { CommandContext } from "@/features/browser/commands";
import { parsePrefs } from "@/features/browser/persistence/snapshot";
import { browserReducer } from "@/features/browser/store/reducer";
import { initialState, type BrowserState } from "@/features/browser/store/state";
import {
  DEFAULT_GESTURES,
  WHEEL_TAB_GAP_MS,
  WHEEL_TAB_STEP,
  createWheelTabTracker,
  gestureConfigOf,
  parseGestures,
  rockerOf,
} from "@/features/gestures/gestures";
import { runGesture, type GestureDeps } from "@/features/gestures/run";
import { paletteItems } from "@/features/browser/palette-items";
import {
  CHAIN_LIMITS,
  chainCombos,
  chainOfCombo,
  exportChains,
  importChains,
  moveStep,
  parseChain,
  parseChains,
  type CommandChain,
} from "./model";
import {
  abortableDelay,
  createChainController,
  outcomeNotice,
  runChain,
  type ChainDeps,
} from "./runner";
import { chainCommandOptions, isChainCommand, runChainStep } from "./step";

const root = path.resolve(__dirname, "../../..");

const chain = (steps: CommandChain["steps"], extra: Partial<CommandChain> = {}): CommandChain => ({
  id: "c-teste",
  name: "Teste",
  icon: "⚡",
  steps,
  shortcut: "",
  toolbar: false,
  ...extra,
});
const cmd = (id: string) => ({ kind: "command" as const, id });
const wait = (ms: number) => ({ kind: "wait" as const, ms });

function deps(results: Record<string, "ran" | "skipped" | "unknown" | Error>, log: string[]) {
  const value: ChainDeps = {
    run: (id) => {
      log.push(`run ${id}`);
      const result = results[id] ?? "ran";
      if (result instanceof Error) throw result;
      return result;
    },
    wait: async (ms) => void log.push(`wait ${ms}`),
    settle: async () => void log.push("settle"),
    label: (id) => `«${id}»`,
  };
  return value;
}

describe("cadeias: validação", () => {
  it("só comandos do registro entram; texto livre e JS viram problema", () => {
    const { chain: parsed, problems } = parseChain(
      {
        id: "c-abc",
        name: "  Ler   em tela cheia ",
        icon: "📖",
        steps: [
          cmd("page.reader"),
          { kind: "command", id: "javascript:alert(1)" },
          { kind: "script", code: "alert(1)" },
          wait(99_999),
          wait(-5),
          cmd("window.fullscreen"),
        ],
        shortcut: "MOD+ALT+1",
        toolbar: true,
      },
      isChainCommand,
    );
    expect(parsed).toEqual({
      id: "c-abc",
      name: "Ler em tela cheia",
      icon: "📖",
      steps: [cmd("page.reader"), wait(CHAIN_LIMITS.waitMax), wait(0), cmd("window.fullscreen")],
      shortcut: "mod+alt+1",
      toolbar: true,
    });
    expect(problems).toEqual([
      { step: 2, text: 'comando desconhecido "javascript:alert(1)"' },
      { step: 3, text: "passo inválido" },
    ]);
  });

  it("recusa cadeia sem nome ou sem nenhum comando válido", () => {
    expect(parseChain({ name: "", steps: [cmd("tab.new")] }, isChainCommand).chain).toBeNull();
    expect(parseChain({ name: "Só espera", steps: [wait(100)] }, isChainCommand)).toEqual({
      chain: null,
      problems: [{ step: null, text: "nenhum comando válido" }],
    });
    expect(parseChain("tab.new", isChainCommand).chain).toBeNull();
  });

  it("a busca de comandos e o Ctrl+Tab segurado não entram numa cadeia", () => {
    expect(isChainCommand("tab.duplicate")).toBe(true);
    expect(isChainCommand("page.translate")).toBe(true);
    expect(isChainCommand("palette.open")).toBe(false);
    expect(isChainCommand("tab.switch-recent")).toBe(false);
    expect(isChainCommand("nada.disso")).toBe(false);
    expect(chainCommandOptions().some((item) => item.id === "palette.open")).toBe(false);
  });

  it("lista do disco: limita passos, ids e atalhos repetidos, ignora lixo", () => {
    const many = Array.from({ length: 50 }, () => cmd("tab.new"));
    const list = parseChains(
      [
        chain([cmd("tab.duplicate")], { id: "c-a", shortcut: "mod+alt+1" }),
        chain(many, { id: "c-a", name: "Muitos", shortcut: "mod+alt+1" }),
        { nope: true },
        null,
      ],
      isChainCommand,
    );
    expect(list).toHaveLength(2);
    expect(list[1]!.steps).toHaveLength(CHAIN_LIMITS.steps);
    expect(list[1]!.id).not.toBe("c-a");
    expect(list[1]!.shortcut).toBe("");
    expect(parseChains("x", isChainCommand)).toEqual([]);
  });

  it("prefs do disco: cadeias validadas e gesto com cadeia ou comando sumido volta ao padrão", () => {
    const prefs = parsePrefs({
      chains: [chain([cmd("tab.duplicate"), cmd("split.new")], { id: "c-ok" })],
      gestures: {
        "rocker-left": { on: true, action: "chain:c-ok" },
        "rocker-right": { on: true, action: "chain:c-sumiu" },
        "wheel-up": { on: true, action: "cmd:tab.duplicate" },
        "wheel-down": { on: true, action: "cmd:nao.existe" },
        "draw-left": { on: true, action: "cmd:palette.open" },
        "alt-draw": { on: true, action: "back" },
      },
    });
    expect(prefs.chains.map((item) => item.id)).toEqual(["c-ok"]);
    expect(prefs.gestures["rocker-left"]).toEqual({ on: true, action: "chain:c-ok" });
    expect(prefs.gestures["rocker-right"].action).toBe("forward");
    expect(prefs.gestures["wheel-up"].action).toBe("cmd:tab.duplicate");
    expect(prefs.gestures["wheel-down"].action).toBe("tab-next");
    expect(prefs.gestures["draw-left"].action).toBe("back");
    expect(prefs.gestures["alt-draw"]).toEqual({ on: true, action: "none" });
    expect(parsePrefs({}).chains).toEqual([]);
  });

  it("exporta e importa sem sobrescrever; atalho em uso fica vazio", () => {
    const mine = [chain([cmd("page.reader"), cmd("window.fullscreen")], { shortcut: "mod+alt+1" })];
    const text = exportChains(mine);
    expect(JSON.parse(text)).toMatchObject({ format: "agzos-command-chains", version: 1 });
    const result = importChains(text, mine, isChainCommand);
    expect(result.error).toBeNull();
    expect(result.added).toBe(1);
    expect(result.chains).toHaveLength(2);
    expect(result.chains[1]!.id).not.toBe(mine[0]!.id);
    expect(result.chains[1]!.shortcut).toBe("");
    expect(result.problems).toEqual([
      { chain: "Teste", step: null, text: "atalho já em uso (ficou sem atalho)" },
    ]);
    // Lista solta também vale; atalho do navegador recusado.
    const loose = importChains(
      JSON.stringify([chain([cmd("tab.new")], { shortcut: "mod+t" })]),
      [],
      isChainCommand,
      (combo) => combo === "mod+t",
    );
    expect(loose.chains[0]!.shortcut).toBe("");
    expect(importChains("{", [], isChainCommand).error).toBe("Não é um JSON válido.");
    expect(importChains('{"a":1}', [], isChainCommand).error).toMatch(/não tem cadeias/);
  });

  it("combos, reordenar", () => {
    const list = [chain([cmd("tab.new")], { shortcut: "mod+alt+1" }), chain([cmd("tab.new")])];
    expect(chainCombos(list)).toEqual(["mod+alt+1"]);
    expect(chainOfCombo(list, "mod+alt+1")).toBe(list[0]);
    expect(chainOfCombo(list, "")).toBeNull();
    expect(moveStep(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveStep(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveStep(["a"], 0, 5)).toEqual(["a"]);
  });
});

describe("cadeias: executor", () => {
  it("roda na ordem, com respiro entre comandos e as esperas", async () => {
    const log: string[] = [];
    const outcome = await runChain(
      chain([cmd("tab.duplicate"), wait(300), cmd("split.new"), cmd("page.translate")]),
      deps({}, log),
      new AbortController().signal,
    );
    expect(outcome).toEqual({ status: "done", ran: 3, skipped: [], failedAt: null, error: null });
    expect(log).toEqual([
      "run tab.duplicate",
      "wait 300",
      "settle",
      "run split.new",
      "settle",
      "run page.translate",
    ]);
  });

  it("pula com aviso o que não vale ali e para no passo que falha", async () => {
    const log: string[] = [];
    const skipped = await runChain(
      chain([cmd("page.reader"), cmd("window.fullscreen")]),
      deps({ "page.reader": "skipped" }, log),
      new AbortController().signal,
    );
    expect(skipped.status).toBe("done");
    expect(skipped.skipped).toEqual(["«page.reader»"]);
    expect(outcomeNotice("Leitura", skipped)).toBe(
      'Cadeia "Leitura": passo pulado (não valem aqui): «page.reader».',
    );

    const failed = await runChain(
      chain([cmd("tab.new"), cmd("tab.duplicate"), cmd("tab.close")]),
      deps({ "tab.duplicate": new Error("quebrou") }, log),
      new AbortController().signal,
    );
    expect(failed).toMatchObject({ status: "failed", ran: 1, failedAt: 2 });
    expect(outcomeNotice("X", failed)).toBe(
      'Cadeia "X" parou no passo 2: «tab.duplicate»: quebrou.',
    );
    expect(log).not.toContain("run tab.close");

    const unknown = await runChain(
      chain([cmd("sumiu")]),
      deps({ sumiu: "unknown" }, []),
      new AbortController().signal,
    );
    expect(unknown).toMatchObject({ status: "failed", failedAt: 1 });
  });

  it("cancela entre os passos e numa espera longa", async () => {
    const controller = new AbortController();
    const log: string[] = [];
    const base = deps({}, log);
    const pending = runChain(
      chain([cmd("tab.new"), wait(10_000), cmd("tab.close")]),
      { ...base, wait: (ms, signal) => abortableDelay(ms, signal) },
      controller.signal,
    );
    await Promise.resolve();
    controller.abort();
    const outcome = await pending;
    expect(outcome.status).toBe("cancelled");
    expect(log).toEqual(["run tab.new"]);
    expect(outcomeNotice("Y", outcome)).toBe('Cadeia "Y" cancelada.');
  });

  it("um run por vez: outra cadeia espera; a mesma de novo cancela", async () => {
    vi.useFakeTimers();
    try {
      const control = createChainController();
      const seen: (string | null)[] = [];
      control.subscribe((id) => seen.push(id));
      const slow = chain([cmd("tab.new"), wait(5_000), cmd("tab.close")], { id: "c-lenta" });
      const base = deps({}, []);
      const runDeps = { ...base, wait: abortableDelay };
      const first = control.start(slow, runDeps);
      expect(control.running()).toBe("c-lenta");
      expect(await control.start(chain([cmd("tab.new")], { id: "c-outra" }), runDeps)).toBe("busy");
      expect(await control.start(slow, runDeps)).toBe("cancelled");
      await vi.runAllTimersAsync();
      expect(await first).toMatchObject({ status: "cancelled", ran: 1 });
      expect(control.running()).toBeNull();
      expect(seen).toEqual(["c-lenta", null]);
    } finally {
      vi.useRealTimers();
    }
  });
});

function context(state: BrowserState, desktop = false) {
  const ui = new Proxy({} as Record<string, unknown>, {
    get: (target, key: string) => {
      if (key === "flixConfigured" || key === "devtoolsEnabled") return () => true;
      return (target[key] ??= vi.fn());
    },
  }) as unknown as CommandContext["ui"];
  const actions: unknown[] = [];
  const ctx: CommandContext = {
    state,
    dispatch: (action) => actions.push(action),
    desktop: desktop ? ({} as CommandContext["desktop"]) : null,
    ui,
  };
  return { ctx, actions, ui };
}

describe("cadeias: passo na guia ativa", () => {
  const state = browserReducer({ ...initialState, hydrated: true }, { type: "tab/new" });

  it("roda o comando na guia ativa do momento", () => {
    const { ctx, actions } = context(state);
    expect(runChainStep(ctx, "tab.duplicate")).toBe("ran");
    expect(actions).toEqual([{ type: "tab/duplicate", id: state.activeId }]);
  });

  it("comando sem contexto (escondido ou desabilitado) é pulado, não roda", () => {
    const { ctx, actions, ui } = context(state);
    // Traduzir só vale em página da web no app; Nova janela só no app.
    expect(runChainStep(ctx, "page.translate")).toBe("skipped");
    expect(runChainStep(ctx, "window.new")).toBe("skipped");
    expect(runChainStep(ctx, "palette.open")).toBe("unknown");
    expect(runChainStep(ctx, "x.y")).toBe("unknown");
    expect(actions).toEqual([]);
    expect(ui.translatePage).not.toHaveBeenCalled();
  });

  it("a busca de comandos lista as cadeias (a que roda vira Cancelar)", () => {
    const { ctx } = context(state);
    const list = [
      chain([cmd("page.reader"), cmd("window.fullscreen")], {
        id: "c-ler",
        name: "Leitura",
        icon: "📖",
        shortcut: "mod+alt+l",
      }),
    ];
    const items = paletteItems(ctx, { mac: false, chains: list });
    expect(items.find((item) => item.id === "chain:c-ler")).toMatchObject({
      group: "Cadeias",
      label: "📖 Leitura",
      shortcut: "Ctrl+Alt+L",
    });
    const running = paletteItems(ctx, { mac: false, chains: list, runningChain: "c-ler" });
    expect(running.find((item) => item.id === "chain:c-ler")!.label).toBe("📖 Cancelar Leitura");
  });
});

describe("gestos 5.3.0: rocker, roda e Alt", () => {
  it("rocker pelo botão que desceu e o bitmask dos segurados", () => {
    expect(rockerOf(0, 2)).toBe("rocker-left");
    expect(rockerOf(2, 1)).toBe("rocker-right");
    expect(rockerOf(0, 1)).toBeNull();
    expect(rockerOf(2, 2)).toBeNull();
  });

  it("roda com o direito segurado: um disparo por passo, com intervalo mínimo", () => {
    let now = 0;
    const wheel = createWheelTabTracker(() => now);
    expect(wheel.push(-WHEEL_TAB_STEP / 2)).toBeNull();
    expect(wheel.push(-WHEEL_TAB_STEP / 2)).toBe("wheel-up");
    now += 10;
    expect(wheel.push(100)).toBeNull(); // rajada do trackpad
    now += WHEEL_TAB_GAP_MS;
    expect(wheel.push(100)).toBe("wheel-down");
    // Trocar de sentido zera o acumulado.
    now += WHEEL_TAB_GAP_MS;
    expect(wheel.push(40)).toBeNull();
    expect(wheel.push(-40)).toBeNull();
  });

  it("novos gestos nascem desligados e só vão às páginas quando ligados", () => {
    expect(gestureConfigOf(DEFAULT_GESTURES)).toEqual({
      swipe: true,
      pinch: true,
      draw: true,
      mouse: true,
      rockerLeft: false,
      rockerRight: false,
      wheel: false,
      altDraw: false,
      swipeInverted: false,
    });
    const on = parseGestures({
      "rocker-left": { on: true },
      "rocker-right": { on: true, action: "none" },
      "wheel-down": { on: true },
      "alt-draw": { on: true },
    });
    expect(gestureConfigOf(on)).toMatchObject({
      rockerLeft: true,
      rockerRight: false,
      wheel: true,
      altDraw: true,
    });
    // Alt + arrastar sem nenhum traço ligado não faz nada.
    const noDraw = parseGestures({
      "alt-draw": { on: true },
      "draw-left": { on: false },
      "draw-right": { on: false },
      "draw-up-down": { on: false },
      "draw-down": { on: false },
      "draw-down-right": { on: false },
    });
    expect(gestureConfigOf(noDraw).altDraw).toBe(false);
  });

  it("gesto pode disparar qualquer comando ou cadeia, e troca de guia", () => {
    const calls: string[] = [];
    const gestureDeps: GestureDeps = {
      activeId: 1,
      step: (delta) => calls.push(`step ${delta}`),
      navigate: (id, delta) => calls.push(`nav ${id} ${delta}`),
      zoom: () => {},
      panelZoom: () => {},
      panelNav: (app, action) => calls.push(`panel ${app} ${action}`),
      command: (id, tabId) => calls.push(`${id} ${tabId}`),
      chain: (id) => calls.push(`chain ${id}`),
    };
    const prefs = parseGestures({
      "rocker-left": { on: true, action: "back" },
      "rocker-right": { on: true, action: "chain:c-ler" },
      "wheel-up": { on: true },
      "wheel-down": { on: true },
      "draw-down": { on: true, action: "cmd:tab.duplicate" },
    });
    runGesture({ gesture: "rocker-left", surface: { kind: "tab", id: 1 } }, prefs, gestureDeps);
    runGesture({ gesture: "rocker-right", surface: { kind: "tab", id: 2 } }, prefs, gestureDeps);
    runGesture({ gesture: "wheel-up", surface: { kind: "tab", id: 1 } }, prefs, gestureDeps);
    runGesture({ gesture: "wheel-down", surface: { kind: "active" } }, prefs, gestureDeps);
    runGesture({ gesture: "draw-down", surface: { kind: "tab", id: 2 } }, prefs, gestureDeps);
    expect(calls).toEqual([
      "step -1",
      "chain c-ler",
      "tab.previous 1",
      "tab.next 1",
      "tab.duplicate 2",
    ]);
    // Sem cadeias (flag desligada) a ação de cadeia não faz nada.
    const { chain: _drop, ...withoutChains } = gestureDeps;
    expect(
      runGesture({ gesture: "rocker-right", surface: { kind: "active" } }, prefs, withoutChains),
    ).toBe(false);
  });

  it("o page-preload usa os mesmos limites e repassa os gestos novos", () => {
    const preload = fs.readFileSync(path.join(root, "electron/page-preload.cjs"), "utf8");
    expect(preload).toContain(`const WHEEL_TAB_STEP = ${WHEEL_TAB_STEP};`);
    expect(preload).toContain(`const WHEEL_TAB_GAP_MS = ${WHEEL_TAB_GAP_MS};`);
    for (const name of ["rocker-left", "rocker-right", "wheel-up", "wheel-down"]) {
      expect(preload).toContain(`"${name}"`);
    }
    // A roda que cancela a rolagem só existe com o botão direito segurado.
    expect(preload).toMatch(
      /addEventListener\("wheel", onHoldWheel, \{ capture: true, passive: false \}\)/,
    );
    const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
    for (const name of ["rocker-left", "rocker-right", "wheel-up", "wheel-down"]) {
      expect(main).toContain(`  "${name}",`);
    }
    expect(main).toContain("rockerLeft: value.rockerLeft === true");
  });
});
