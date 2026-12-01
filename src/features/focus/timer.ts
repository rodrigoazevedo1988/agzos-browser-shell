// 5.3 Foco: regras puras do Pomodoro. O estado guarda horários absolutos (`endsAt`), então
// qualquer janela (ou a casca recarregada) calcula o mesmo tempo restante.

export type FocusPhase = "focus" | "short" | "long";
export type FocusStatus = "idle" | "running" | "paused";

export type FocusSettings = {
  /** Durações em segundos (a tela edita em minutos). */
  focusSec: number;
  shortSec: number;
  longSec: number;
  /** Pausa longa a cada N focos concluídos. */
  longEvery: number;
  /** A próxima fase começa sozinha ao fim da atual. */
  autoStart: boolean;
  /** Som discreto e aviso do sistema ao fim de cada fase. */
  sound: boolean;
  notify: boolean;
};

export type FocusTimer = {
  phase: FocusPhase;
  status: FocusStatus;
  /** Rodando: quando a fase acaba (ms desde 1970). */
  endsAt: number | null;
  /** Pausado ou parado: quanto falta (ms). */
  remainingMs: number;
  /** Focos concluídos (conta os ciclos e decide a pausa longa). */
  completed: number;
};

export const FOCUS_LIMITS = {
  minSec: 1,
  maxSec: 180 * 60,
  minEvery: 2,
  maxEvery: 12,
} as const;

export const DEFAULT_FOCUS_SETTINGS: FocusSettings = {
  focusSec: 25 * 60,
  shortSec: 5 * 60,
  longSec: 15 * 60,
  longEvery: 4,
  autoStart: false,
  sound: true,
  notify: true,
};

export const PHASE_LABEL: Record<FocusPhase, string> = {
  focus: "Foco",
  short: "Pausa curta",
  long: "Pausa longa",
};

export function durationOf(phase: FocusPhase, settings: FocusSettings): number {
  const seconds =
    phase === "focus"
      ? settings.focusSec
      : phase === "short"
        ? settings.shortSec
        : settings.longSec;
  return seconds * 1000;
}

export function idleTimer(settings: FocusSettings, completed = 0): FocusTimer {
  return {
    phase: "focus",
    status: "idle",
    endsAt: null,
    remainingMs: durationOf("focus", settings),
    completed,
  };
}

const clampInt = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;

export function parseFocusSettings(value: unknown): FocusSettings {
  const source = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  const { minSec, maxSec, minEvery, maxEvery } = FOCUS_LIMITS;
  const d = DEFAULT_FOCUS_SETTINGS;
  return {
    focusSec: clampInt(source["focusSec"], minSec, maxSec, d.focusSec),
    shortSec: clampInt(source["shortSec"], minSec, maxSec, d.shortSec),
    longSec: clampInt(source["longSec"], minSec, maxSec, d.longSec),
    longEvery: clampInt(source["longEvery"], minEvery, maxEvery, d.longEvery),
    autoStart: typeof source["autoStart"] === "boolean" ? source["autoStart"] : d.autoStart,
    sound: typeof source["sound"] === "boolean" ? source["sound"] : d.sound,
    notify: typeof source["notify"] === "boolean" ? source["notify"] : d.notify,
  };
}

const PHASES: FocusPhase[] = ["focus", "short", "long"];
const STATUSES: FocusStatus[] = ["idle", "running", "paused"];

export function parseFocusTimer(value: unknown, settings: FocusSettings): FocusTimer {
  if (typeof value !== "object" || value === null) return idleTimer(settings);
  const source = value as Record<string, unknown>;
  const phase = PHASES.includes(source["phase"] as FocusPhase)
    ? (source["phase"] as FocusPhase)
    : "focus";
  const status = STATUSES.includes(source["status"] as FocusStatus)
    ? (source["status"] as FocusStatus)
    : "idle";
  const full = durationOf(phase, settings);
  const completed = clampInt(source["completed"], 0, 100_000, 0);
  const endsAt =
    typeof source["endsAt"] === "number" && Number.isFinite(source["endsAt"])
      ? source["endsAt"]
      : null;
  if (status === "running" && endsAt !== null) {
    return { phase, status, endsAt, remainingMs: 0, completed };
  }
  const remainingMs = clampInt(source["remainingMs"], 0, full, full);
  return {
    phase,
    status: status === "running" ? "paused" : status,
    endsAt: null,
    remainingMs: status === "idle" ? full : remainingMs,
    completed,
  };
}

/** Quanto falta da fase atual (ms, nunca negativo). */
export function remainingOf(timer: FocusTimer, now: number): number {
  if (timer.status === "running" && timer.endsAt !== null) return Math.max(0, timer.endsAt - now);
  return timer.remainingMs;
}

/** Fase que vem depois de `phase`, com `completed` já contando o foco que acabou. */
export function nextPhase(phase: FocusPhase, completed: number, settings: FocusSettings) {
  if (phase !== "focus") return "focus" as const;
  return completed > 0 && completed % settings.longEvery === 0
    ? ("long" as const)
    : ("short" as const);
}

export function start(timer: FocusTimer, now: number): FocusTimer {
  if (timer.status === "running") return timer;
  return { ...timer, status: "running", endsAt: now + timer.remainingMs, remainingMs: 0 };
}

export function pause(timer: FocusTimer, now: number): FocusTimer {
  if (timer.status !== "running") return timer;
  return { ...timer, status: "paused", endsAt: null, remainingMs: remainingOf(timer, now) };
}

/** Retomar é começar de onde parou. */
export const resume = start;

/** Volta a fase atual ao início, parada (os ciclos concluídos ficam). */
export function reset(timer: FocusTimer, settings: FocusSettings): FocusTimer {
  return {
    ...timer,
    status: "idle",
    endsAt: null,
    remainingMs: durationOf(timer.phase, settings),
  };
}

/** Zera tudo: volta ao primeiro foco, sem ciclos. */
export function resetAll(settings: FocusSettings): FocusTimer {
  return idleTimer(settings);
}

/** Fase concluída no tempo: o foco conta um ciclo; a próxima já roda com `autoStart`. */
function finish(timer: FocusTimer, settings: FocusSettings, at: number): FocusTimer {
  const completed = timer.phase === "focus" ? timer.completed + 1 : timer.completed;
  const phase = nextPhase(timer.phase, completed, settings);
  const full = durationOf(phase, settings);
  return settings.autoStart
    ? { phase, status: "running", endsAt: at + full, remainingMs: 0, completed }
    : { phase, status: "idle", endsAt: null, remainingMs: full, completed };
}

/**
 * Pula para a próxima fase. Um foco pulado não conta como concluído (vai para a pausa
 * curta); uma pausa pulada volta ao foco. Rodando, a próxima já roda; parado, fica parada.
 */
export function skip(timer: FocusTimer, settings: FocusSettings, now: number): FocusTimer {
  const phase: FocusPhase = timer.phase === "focus" ? "short" : "focus";
  const full = durationOf(phase, settings);
  return timer.status === "running"
    ? { phase, status: "running", endsAt: now + full, remainingMs: 0, completed: timer.completed }
    : { phase, status: "idle", endsAt: null, remainingMs: full, completed: timer.completed };
}

export type TickResult = {
  timer: FocusTimer;
  /** Fases que terminaram desde o último tick, na ordem (para avisar o usuário). */
  ended: { phase: FocusPhase; at: number }[];
};

/**
 * Avança o relógio até `now`: cada fase que acabou vira a próxima (virada de ciclo). Com
 * `autoStart`, várias fases podem ter passado (computador dormindo); sem ele, para na
 * primeira, parada.
 */
export function tick(timer: FocusTimer, settings: FocusSettings, now: number): TickResult {
  const ended: TickResult["ended"] = [];
  let current = timer;
  // Teto de voltas: um computador dormindo dias não trava a casca.
  for (let guard = 0; guard < 64; guard += 1) {
    if (current.status !== "running" || current.endsAt === null || current.endsAt > now) break;
    const at = current.endsAt;
    ended.push({ phase: current.phase, at });
    current = finish(current, settings, at);
  }
  return { timer: current, ended };
}

/** "24:59", ou "1:02:03" acima de uma hora. */
export function formatClock(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const two = (value: number) => String(value).padStart(2, "0");
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds)}` : `${two(minutes)}:${two(seconds)}`;
}

/** Ciclo atual (1 a longEvery) para "Ciclo 2 de 4"; nas pausas, o do foco que acabou. */
export function cycleOf(timer: FocusTimer, settings: FocusSettings): number {
  if (timer.phase === "focus") return (timer.completed % settings.longEvery) + 1;
  return timer.completed > 0 ? ((timer.completed - 1) % settings.longEvery) + 1 : 1;
}

/** Texto do aviso ao fim de uma fase. */
export function endMessage(phase: FocusPhase, next: FocusPhase): { title: string; body: string } {
  if (phase === "focus") {
    return {
      title: "Foco concluído",
      body: next === "long" ? "Hora da pausa longa." : "Hora de uma pausa curta.",
    };
  }
  return { title: "Pausa encerrada", body: "Hora de voltar ao foco." };
}
