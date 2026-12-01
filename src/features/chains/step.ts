import { commandById, commands, labelOf, type CommandContext } from "@/features/browser/commands";
import { activeTabOf } from "@/features/browser/store/selectors";
import {
  ACTION_LABELS,
  type BuiltinGestureAction,
  type GestureAction,
} from "@/features/gestures/gestures";
import type { StepOutcome } from "./runner";

/** Rótulo de uma ação de gesto (pronta, comando ou cadeia), para a tela de Gestos e a busca. */
export function gestureActionLabel(
  action: GestureAction,
  chains: { id: string; name: string }[],
): string {
  if (action.startsWith("cmd:")) {
    const id = action.slice(4);
    return chainCommandOptions().find((item) => item.id === id)?.label ?? id;
  }
  if (action.startsWith("chain:")) {
    const id = action.slice(6);
    return `Cadeia: ${chains.find((item) => item.id === id)?.name ?? "removida"}`;
  }
  return ACTION_LABELS[action as BuiltinGestureAction] ?? action;
}

/** Comandos que não entram numa cadeia (abrem a própria busca ou dependem de tecla segurada). */
const NOT_IN_CHAINS = new Set<string>([
  "palette.open",
  "tab.switch-recent",
  "tab.switch-recent-back",
]);

/** Id do registro que pode virar passo de cadeia (ou ação de gesto). */
export function isChainCommand(id: string): boolean {
  return commandById(id) !== undefined && !NOT_IN_CHAINS.has(id);
}

/** Comandos oferecidos no editor, com o rótulo fixo (sem depender da guia). */
export function chainCommandOptions(): { id: string; label: string }[] {
  return commands
    .filter((command) => !NOT_IN_CHAINS.has(command.id))
    .map((command) => ({
      id: command.id,
      label: typeof command.label === "string" ? command.label : command.id,
    }));
}

/** Rótulo do comando para avisos (o rótulo dinâmico usa a guia ativa do momento). */
export function chainCommandLabel(ctx: CommandContext | null, id: string): string {
  const command = commandById(id);
  if (!command) return id;
  if (typeof command.label === "string") return command.label;
  if (!ctx) return id;
  try {
    return labelOf(command, ctx, activeTabOf(ctx.state).id);
  } catch {
    return id;
  }
}

/**
 * Um passo de comando na guia ativa do momento. Comando escondido ou desabilitado ali
 * (ex.: Traduzir numa página interna, Nova janela na web) é pulado, não roda à força.
 */
export function runChainStep(ctx: CommandContext, id: string): StepOutcome {
  const command = commandById(id);
  if (!command || NOT_IN_CHAINS.has(id)) return "unknown";
  const target = activeTabOf(ctx.state).id;
  if (command.visible && !command.visible(ctx, target)) return "skipped";
  if (command.enabled && !command.enabled(ctx, target)) return "skipped";
  command.run(ctx, target, "menu");
  return "ran";
}
