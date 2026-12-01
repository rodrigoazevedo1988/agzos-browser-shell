import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

import { parseFocusData } from "./store";
import { addTask, clearDone, moveTask, parseTasks, removeTask, toggleTask } from "./tasks";
import {
  DEFAULT_FOCUS_SETTINGS,
  cycleOf,
  formatClock,
  idleTimer,
  parseFocusSettings,
  parseFocusTimer,
  pause,
  remainingOf,
  reset,
  resume,
  skip,
  start,
  tick,
  type FocusSettings,
} from "./timer";

const require = createRequire(import.meta.url);
const focusMain = require("../../../electron/focus.cjs") as {
  PAUSE_WORLD: number;
  PAUSE_MEDIA_SCRIPT: string;
  createFocusNotifier: (deps: {
    show: (n: { title: string; body: string }) => void;
  }) => (payload: unknown) => { first: boolean };
  pauseMediaIn: (list: unknown[]) => Promise<number>;
  savedSessionRecords: (section: unknown) => { session: { tabs: unknown[] } }[];
};

const settings: FocusSettings = {
  ...DEFAULT_FOCUS_SETTINGS,
  focusSec: 25 * 60,
  shortSec: 5 * 60,
  longSec: 15 * 60,
  longEvery: 4,
};
const MIN = 60_000;

describe("5.3 Foco: regras do Pomodoro", () => {
  it("inicia, pausa e retoma guardando o que falta", () => {
    const idle = idleTimer(settings);
    expect(remainingOf(idle, 0)).toBe(25 * MIN);
    const running = start(idle, 1_000);
    expect(running).toMatchObject({ status: "running", endsAt: 1_000 + 25 * MIN });
    expect(remainingOf(running, 1_000 + 10 * MIN)).toBe(15 * MIN);
    const paused = pause(running, 1_000 + 10 * MIN);
    expect(paused).toMatchObject({ status: "paused", endsAt: null, remainingMs: 15 * MIN });
    // Pausado o tempo não anda.
    expect(remainingOf(paused, 1_000 + 60 * MIN)).toBe(15 * MIN);
    const resumed = resume(paused, 2 * 60 * MIN);
    expect(resumed.endsAt).toBe(2 * 60 * MIN + 15 * MIN);
    // Pausar parado ou iniciar rodando não muda nada.
    expect(pause(idle, 5)).toBe(idle);
    expect(start(running, 5)).toBe(running);
  });

  it("vira o ciclo: foco → pausa curta → foco… e a pausa longa a cada 4 focos", () => {
    let timer = start(idleTimer(settings), 0);
    const phases: string[] = [];
    let now = 0;
    for (let i = 0; i < 8; i += 1) {
      now = timer.endsAt!;
      const result = tick(timer, settings, now);
      expect(result.ended).toHaveLength(1);
      timer = start(result.timer, now);
      phases.push(result.timer.phase);
    }
    expect(phases).toEqual(["short", "focus", "short", "focus", "short", "focus", "long", "focus"]);
    expect(timer.completed).toBe(4);
  });

  it("sem início automático, a próxima fase fica parada com a duração cheia", () => {
    const running = start(idleTimer(settings), 0);
    const { timer, ended } = tick(running, settings, 25 * MIN + 500);
    expect(ended).toEqual([{ phase: "focus", at: 25 * MIN }]);
    expect(timer).toMatchObject({
      phase: "short",
      status: "idle",
      remainingMs: 5 * MIN,
      completed: 1,
    });
    // Antes do fim nada acontece.
    expect(tick(running, settings, 10 * MIN).ended).toEqual([]);
  });

  it("com início automático, fases que passaram com o PC dormindo encadeiam pelo horário", () => {
    const auto = { ...settings, autoStart: true };
    const running = start(idleTimer(auto), 0);
    // 25 (foco) + 5 (pausa) + 25 (foco) e mais 1 min dentro da 2ª pausa curta.
    const { timer, ended } = tick(running, auto, 56 * MIN);
    expect(ended.map((item) => item.phase)).toEqual(["focus", "short", "focus"]);
    expect(timer).toMatchObject({ phase: "short", status: "running", completed: 2 });
    expect(remainingOf(timer, 56 * MIN)).toBe(4 * MIN);
  });

  it("pular: foco pulado não conta e vai para a pausa curta; pausa pulada volta ao foco", () => {
    const running = start(idleTimer(settings), 0);
    const skipped = skip(running, settings, 3 * MIN);
    expect(skipped).toMatchObject({ phase: "short", status: "running", completed: 0 });
    expect(skipped.endsAt).toBe(3 * MIN + 5 * MIN);
    const back = skip(skipped, settings, 4 * MIN);
    expect(back).toMatchObject({ phase: "focus", status: "running" });
    // Parado, a próxima fica parada.
    expect(skip(idleTimer(settings), settings, 0)).toMatchObject({
      phase: "short",
      status: "idle",
      remainingMs: 5 * MIN,
    });
  });

  it("reiniciar volta a fase ao começo sem perder os ciclos", () => {
    const timer = { ...start(idleTimer(settings, 3), 0), phase: "short" as const };
    expect(reset(timer, settings)).toMatchObject({
      phase: "short",
      status: "idle",
      remainingMs: 5 * MIN,
      completed: 3,
    });
  });

  it("conta o ciclo atual e formata o relógio", () => {
    expect(cycleOf(idleTimer(settings, 0), settings)).toBe(1);
    expect(cycleOf(idleTimer(settings, 5), settings)).toBe(2);
    expect(cycleOf({ ...idleTimer(settings, 4), phase: "long" }, settings)).toBe(4);
    expect(formatClock(25 * MIN)).toBe("25:00");
    expect(formatClock(1)).toBe("00:01");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(62 * MIN + 3_000)).toBe("1:02:03");
  });

  it("valida o que veio do disco (limites, fase rodando sem horário vira pausada)", () => {
    expect(parseFocusSettings({ focusSec: 0, shortSec: 1e9, longEvery: 1, sound: "x" })).toEqual({
      ...DEFAULT_FOCUS_SETTINGS,
      focusSec: 1,
      shortSec: 180 * 60,
      longEvery: 2,
    });
    expect(
      parseFocusTimer({ phase: "long", status: "running", remainingMs: 1000 }, settings),
    ).toEqual({ phase: "long", status: "paused", endsAt: null, remainingMs: 1000, completed: 0 });
    expect(parseFocusTimer("lixo", settings)).toEqual(idleTimer(settings));
    expect(parseFocusData({ tasks: [{ id: "a", text: "x" }] }).tasks).toHaveLength(1);
  });
});

describe("5.3 Foco: tarefas", () => {
  it("adiciona, marca, reordena, apaga e limpa as concluídas", () => {
    let tasks = addTask([], { id: "a", text: "  Escrever  relatório ", now: 1 });
    tasks = addTask(tasks, {
      id: "b",
      text: "Revisar PR",
      now: 2,
      link: { url: "https://github.com/pr/1", title: "PR 1" },
    });
    tasks = addTask(tasks, { id: "c", text: "   ", now: 3 });
    expect(tasks.map((task) => task.text)).toEqual(["Escrever relatório", "Revisar PR"]);
    expect(tasks[1]).toMatchObject({ url: "https://github.com/pr/1", urlTitle: "PR 1" });
    tasks = moveTask(tasks, "b", -1);
    expect(tasks.map((task) => task.id)).toEqual(["b", "a"]);
    expect(moveTask(tasks, "b", -1)).toBe(tasks);
    tasks = toggleTask(tasks, "a");
    expect(tasks[1]!.done).toBe(true);
    expect(clearDone(tasks).map((task) => task.id)).toEqual(["b"]);
    expect(removeTask(tasks, "b").map((task) => task.id)).toEqual(["a"]);
  });

  it("só liga páginas http(s) e descarta lixo do disco", () => {
    expect(
      addTask([], {
        id: "a",
        text: "x",
        now: 1,
        link: { url: "file:///etc/passwd", title: "" },
      })[0]!.url,
    ).toBeUndefined();
    expect(
      parseTasks([
        { id: "a", text: "ok", done: true, url: "javascript:alert(1)" },
        { id: "a", text: "repetida" },
        { text: "sem id" },
        "lixo",
      ]),
    ).toEqual([{ id: "a", text: "ok", done: true, createdAt: 0 }]);
  });
});

describe("5.3 Foco no main (electron/focus.cjs)", () => {
  it("avisa uma vez por fim de fase, venha de quantas janelas vier", () => {
    const show = vi.fn();
    const notify = focusMain.createFocusNotifier({ show });
    const payload = { key: "focus:123", title: "Foco concluído", body: "Pausa", show: true };
    expect(notify(payload)).toEqual({ first: true });
    expect(notify(payload)).toEqual({ first: false });
    expect(show).toHaveBeenCalledTimes(1);
    // Sem aviso do sistema ligado, ainda decide quem toca o som.
    expect(notify({ ...payload, key: "short:9", show: false })).toEqual({ first: true });
    expect(show).toHaveBeenCalledTimes(1);
    expect(notify({ title: "sem chave" })).toEqual({ first: false });
  });

  it("pausa a mídia no mundo isolado próprio e ignora páginas que falham", async () => {
    expect(focusMain.PAUSE_WORLD).toBe(4138);
    expect(focusMain.PAUSE_MEDIA_SCRIPT).toContain("pause()");
    expect(focusMain.PAUSE_MEDIA_SCRIPT).not.toContain("innerHTML");
    const ok = {
      isDestroyed: () => false,
      executeJavaScriptInIsolatedWorld: vi.fn(async () => 2),
    };
    const broken = {
      isDestroyed: () => false,
      executeJavaScriptInIsolatedWorld: vi.fn(async () => {
        throw new Error("carregando");
      }),
    };
    const gone = { isDestroyed: () => true, executeJavaScriptInIsolatedWorld: vi.fn() };
    expect(await focusMain.pauseMediaIn([ok, broken, gone])).toBe(2);
    expect(ok.executeJavaScriptInIsolatedWorld).toHaveBeenCalledWith(4138, [
      { code: focusMain.PAUSE_MEDIA_SCRIPT },
    ]);
    expect(gone.executeJavaScriptInIsolatedWorld).not.toHaveBeenCalled();
  });

  it("as Session Tabs das sessões salvas entram na lista do que não se apaga", () => {
    const tabs = [{ id: 1, session: { id: "abcd-1", color: "#ff0000" } }];
    expect(
      focusMain.savedSessionRecords({ items: [{ windows: [{ tabs }, { tabs: "x" }] }, null] }),
    ).toEqual([{ session: { tabs } }]);
    expect(focusMain.savedSessionRecords(undefined)).toEqual([]);
  });
});
