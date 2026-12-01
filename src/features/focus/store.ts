// 5.3 Foco: o timer e as tarefas vivem aqui, fora do React (trocar de página ou de guia
// não para o relógio). O estado vai para a seção "focus" do BrowserStore com horários
// absolutos; as outras janelas recebem a mudança e mostram o mesmo tempo.

import { useSyncExternalStore } from "react";

import { desktopBridge } from "@/features/browser/desktop";
import {
  loadSection,
  onSectionSync,
  saveSection,
} from "@/features/browser/persistence/section-store";
import { playSound } from "@/features/sounds/player";

import {
  addTask,
  clearDone,
  moveTask,
  parseTasks,
  removeTask,
  toggleTask,
  type FocusTask,
} from "./tasks";
import {
  DEFAULT_FOCUS_SETTINGS,
  durationOf,
  endMessage,
  idleTimer,
  parseFocusSettings,
  parseFocusTimer,
  pause as pauseTimer,
  reset as resetTimer,
  resetAll as resetAllTimer,
  skip as skipTimer,
  start as startTimer,
  tick,
  type FocusSettings,
  type FocusTimer,
} from "./timer";

export type FocusData = { settings: FocusSettings; timer: FocusTimer; tasks: FocusTask[] };
export type FocusSnapshot = FocusData & { now: number; loaded: boolean };

const TICK_MS = 250;

export function parseFocusData(value: unknown): FocusData {
  const source = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const settings = parseFocusSettings(source["settings"]);
  return {
    settings,
    timer: parseFocusTimer(source["timer"], settings),
    tasks: parseTasks(source["tasks"]),
  };
}

let snapshot: FocusSnapshot = {
  settings: DEFAULT_FOCUS_SETTINGS,
  timer: idleTimer(DEFAULT_FOCUS_SETTINGS),
  tasks: [],
  now: Date.now(),
  loaded: false,
};
const listeners = new Set<() => void>();
let started = false;
let interval: ReturnType<typeof setInterval> | null = null;

function emit() {
  for (const listener of listeners) listener();
}

function set(data: FocusData, now = Date.now()) {
  snapshot = { ...data, now, loaded: true };
  schedule();
  emit();
}

function persist() {
  const { settings, timer, tasks } = snapshot;
  void saveSection("focus", { settings, timer, tasks });
}

/** Muda o estado e grava (as outras janelas recebem pela sincronização do BrowserStore). */
function update(change: (data: FocusData, now: number) => FocusData) {
  const now = Date.now();
  set(change(snapshot, now), now);
  persist();
}

function schedule() {
  const running = snapshot.timer.status === "running";
  if (running && interval === null) interval = setInterval(onTick, TICK_MS);
  if (!running && interval !== null) {
    clearInterval(interval);
    interval = null;
  }
}

function onTick() {
  const now = Date.now();
  const result = tick(snapshot.timer, snapshot.settings, now);
  if (!result.ended.length) {
    snapshot = { ...snapshot, now };
    emit();
    return;
  }
  set({ ...snapshot, timer: result.timer }, now);
  persist();
  const last = result.ended[result.ended.length - 1]!;
  void announce(last.phase, last.at, result.timer);
}

function chime(volume: number) {
  playSound("nav", volume, 0.75);
  setTimeout(() => playSound("nav", volume, 1.1), 180);
}

/** Som discreto e aviso do sistema ao fim de uma fase (uma vez, mesmo com várias janelas). */
async function announce(phase: FocusTimer["phase"], at: number, timer: FocusTimer) {
  const { settings } = snapshot;
  const message = endMessage(phase, timer.phase);
  const bridge = desktopBridge();
  let first = true;
  if (bridge) {
    try {
      ({ first } = await bridge.focusNotify({
        key: `${phase}:${at}`,
        ...message,
        show: settings.notify,
      }));
    } catch {
      first = true;
    }
  } else if (settings.notify && typeof Notification !== "undefined") {
    try {
      if (Notification.permission === "granted")
        new Notification(message.title, { body: message.body });
    } catch {
      // Navegador sem notificações: fica só o som.
    }
  }
  if (first && settings.sound) chime(0.35);
}

/** Carrega o que está gravado e passa a ouvir as outras janelas (uma vez por casca). */
export function initFocus() {
  if (started || typeof window === "undefined") return;
  started = true;
  void loadSection("focus").then((value) => {
    const data = parseFocusData(value);
    // Fase que acabou com a casca fechada: avança sem avisar (o aviso já passou).
    const caught = tick(data.timer, data.settings, Date.now());
    set({ ...data, timer: caught.timer });
    if (caught.ended.length) persist();
  });
  onSectionSync("focus", (value) => set(parseFocusData(value)));
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFocus(): FocusSnapshot {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
}

const requestNotifyPermission = () => {
  if (desktopBridge() || typeof Notification === "undefined") return;
  if (snapshot.settings.notify && Notification.permission === "default") {
    void Notification.requestPermission().catch(() => {});
  }
};

export const focusActions = {
  start() {
    requestNotifyPermission();
    update((data, now) => ({ ...data, timer: startTimer(data.timer, now) }));
  },
  pause() {
    update((data, now) => ({ ...data, timer: pauseTimer(data.timer, now) }));
  },
  /** Inicia, pausa ou retoma (o botão principal e o comando da busca). */
  toggle() {
    if (snapshot.timer.status === "running") focusActions.pause();
    else focusActions.start();
  },
  skip() {
    update((data, now) => ({ ...data, timer: skipTimer(data.timer, data.settings, now) }));
  },
  reset() {
    update((data) => ({ ...data, timer: resetTimer(data.timer, data.settings) }));
  },
  resetAll() {
    update((data) => ({ ...data, timer: resetAllTimer(data.settings) }));
  },
  setSettings(patch: Partial<FocusSettings>) {
    update((data) => {
      const settings = parseFocusSettings({ ...data.settings, ...patch });
      // Parado, a fase atual passa a ter a duração nova.
      const timer =
        data.timer.status === "idle"
          ? { ...data.timer, remainingMs: durationOf(data.timer.phase, settings) }
          : data.timer;
      return { ...data, settings, timer };
    });
  },
  addTask(text: string, link: { url: string; title: string } | null) {
    update((data, now) => ({
      ...data,
      tasks: addTask(data.tasks, { id: newTaskId(), text, now, link }),
    }));
  },
  toggleTask(id: string) {
    update((data) => ({ ...data, tasks: toggleTask(data.tasks, id) }));
  },
  moveTask(id: string, delta: -1 | 1) {
    update((data) => ({ ...data, tasks: moveTask(data.tasks, id, delta) }));
  },
  removeTask(id: string) {
    update((data) => ({ ...data, tasks: removeTask(data.tasks, id) }));
  },
  clearDone() {
    update((data) => ({ ...data, tasks: clearDone(data.tasks) }));
  },
};

function newTaskId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
