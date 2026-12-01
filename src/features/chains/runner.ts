/**
 * 5.3.0: executor das cadeias de comandos. Puro (sem React nem DOM): a casca injeta como
 * rodar um comando, esperar e avisar. Um run por vez por janela (`createChainController`),
 * cancelável a qualquer momento entre os passos.
 */
import type { CommandChain } from "./model";

/** Resultado de um comando: rodou, pulou (sem contexto: guia errada, recurso ausente) ou não existe. */
export type StepOutcome = "ran" | "skipped" | "unknown";

export type ChainDeps = {
  /** Roda o comando na guia ativa do momento. Lança quando o comando falha. */
  run: (id: string) => StepOutcome;
  /** Espera `ms` (rejeita ou resolve cedo quando `signal` aborta). */
  wait: (ms: number, signal: AbortSignal) => Promise<void>;
  /** Respiro entre passos para a casca aplicar o estado do passo anterior. */
  settle: (signal: AbortSignal) => Promise<void>;
  /** Nome legível do comando (avisos). */
  label: (id: string) => string;
};

export type ChainOutcome = {
  status: "done" | "cancelled" | "failed";
  /** Comandos que rodaram. */
  ran: number;
  /** Avisos de passos pulados ("Traduzir página: não vale aqui"). */
  skipped: string[];
  /** Passo (1…) que parou a cadeia. */
  failedAt: number | null;
  error: string | null;
};

const message = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === "string" ? error : "erro desconhecido";

export async function runChain(
  chain: Pick<CommandChain, "steps">,
  deps: ChainDeps,
  signal: AbortSignal,
): Promise<ChainOutcome> {
  const outcome: ChainOutcome = {
    status: "done",
    ran: 0,
    skipped: [],
    failedAt: null,
    error: null,
  };
  for (const [index, step] of chain.steps.entries()) {
    if (signal.aborted) return { ...outcome, status: "cancelled" };
    try {
      if (step.kind === "wait") {
        if (step.ms > 0) await deps.wait(step.ms, signal);
        continue;
      }
      if (index > 0) await deps.settle(signal);
      if (signal.aborted) return { ...outcome, status: "cancelled" };
      const result = deps.run(step.id);
      if (result === "ran") outcome.ran += 1;
      else if (result === "skipped") outcome.skipped.push(deps.label(step.id));
      else {
        return {
          ...outcome,
          status: "failed",
          failedAt: index + 1,
          error: `comando desconhecido "${step.id}"`,
        };
      }
    } catch (error) {
      if (signal.aborted) return { ...outcome, status: "cancelled" };
      return {
        ...outcome,
        status: "failed",
        failedAt: index + 1,
        error:
          step.kind === "command" ? `${deps.label(step.id)}: ${message(error)}` : message(error),
      };
    }
  }
  return signal.aborted ? { ...outcome, status: "cancelled" } : outcome;
}

/** Espera que termina cedo quando o sinal aborta. */
export function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Texto do aviso no fim do run (null: terminou sem nada a dizer). */
export function outcomeNotice(name: string, outcome: ChainOutcome): string | null {
  if (outcome.status === "cancelled") return `Cadeia "${name}" cancelada.`;
  if (outcome.status === "failed") {
    return `Cadeia "${name}" parou no passo ${outcome.failedAt}: ${outcome.error}.`;
  }
  if (outcome.skipped.length) {
    const list = [...new Set(outcome.skipped)].join(", ");
    return `Cadeia "${name}": ${outcome.skipped.length === 1 ? "passo pulado" : "passos pulados"} (não valem aqui): ${list}.`;
  }
  return null;
}

/**
 * Um run por vez (por janela: cada casca tem o seu). Disparar a mesma cadeia de novo
 * enquanto ela roda cancela; outra cadeia é recusada até a atual terminar.
 */
export function createChainController() {
  let current: { id: string; controller: AbortController } | null = null;
  const listeners = new Set<(running: string | null) => void>();
  const emit = () => {
    for (const listener of listeners) listener(current?.id ?? null);
  };
  return {
    running: () => current?.id ?? null,
    subscribe(listener: (running: string | null) => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    cancel() {
      current?.controller.abort();
    },
    /**
     * "busy": outra cadeia está rodando; "cancelled": era a mesma e foi cancelada.
     * Senão roda e devolve o resultado.
     */
    async start(
      chain: CommandChain,
      deps: ChainDeps,
    ): Promise<ChainOutcome | "busy" | "cancelled"> {
      if (current) {
        if (current.id !== chain.id) return "busy";
        current.controller.abort();
        return "cancelled";
      }
      const controller = new AbortController();
      const run = { id: chain.id, controller };
      current = run;
      emit();
      try {
        return await runChain(chain, deps, controller.signal);
      } finally {
        if (current === run) current = null;
        emit();
      }
    },
  };
}

export type ChainController = ReturnType<typeof createChainController>;
