import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { CommandContext } from "@/features/browser/commands";
import type { DesktopBridge } from "@/features/browser/desktop";
import { chainCombos, chainOfCombo, type CommandChain } from "./model";
import { abortableDelay, createChainController, outcomeNotice } from "./runner";
import { chainCommandLabel, runChainStep } from "./step";

/** Respiro entre dois comandos: a casca aplica o estado do anterior (React) antes do próximo. */
export const STEP_SETTLE_MS = 80;

/**
 * 5.3.0: cadeias de comandos na casca da janela. Um run por vez (o controlador é desta
 * janela); disparar a mesma cadeia de novo cancela. Sem a flag `command_chains`, nada
 * aparece nem dispara (na web vale sempre: não há flags).
 */
export function useCommandChains({
  desktop,
  chains,
  ctxRef,
  setNotice,
}: {
  desktop: DesktopBridge | null;
  chains: CommandChain[];
  /** Contexto de comandos do momento (preenchido depois do render). */
  ctxRef: RefObject<CommandContext | null>;
  setNotice: (text: string) => void;
}) {
  const [flag, setFlag] = useState<boolean | null>(desktop ? null : true);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then((flags) => setFlag(flags.command_chains !== false));
    return desktop.onFeatureFlags((flags) => setFlag(flags.command_chains !== false));
  }, [desktop]);
  // Até as flags chegarem vale ligada (o padrão); só some quando o main diz que está desligada.
  const enabled = flag !== false;

  const controller = useMemo(() => createChainController(), []);
  const [running, setRunning] = useState<string | null>(null);
  useEffect(() => controller.subscribe(setRunning), [controller]);
  // Janela fechando / casca desmontando: nada continua rodando.
  useEffect(() => () => controller.cancel(), [controller]);

  const chainsRef = useRef(chains);
  chainsRef.current = chains;
  const noticeRef = useRef(setNotice);
  noticeRef.current = setNotice;

  /** Roda uma cadeia (objeto do editor, para "Testar", ou id salvo). */
  const run = useCallback(
    async (target: CommandChain | string) => {
      if (!enabled) return;
      const chain =
        typeof target === "string" ? chainsRef.current.find((item) => item.id === target) : target;
      if (!chain) {
        noticeRef.current("Essa cadeia de comandos não existe mais.");
        return;
      }
      const busy = controller.running();
      const result = await controller.start(chain, {
        run: (id) => {
          const ctx = ctxRef.current;
          if (!ctx) throw new Error("janela ainda carregando");
          return runChainStep(ctx, id);
        },
        wait: abortableDelay,
        settle: (signal) => abortableDelay(STEP_SETTLE_MS, signal),
        label: (id) => chainCommandLabel(ctxRef.current, id),
      });
      if (result === "busy") {
        const other = chainsRef.current.find((item) => item.id === busy);
        noticeRef.current(
          `Outra cadeia está rodando${other ? ` ("${other.name}")` : ""}. Dispare-a de novo para cancelar.`,
        );
        return;
      }
      if (result === "cancelled") return;
      const text = outcomeNotice(chain.name, result);
      if (text) noticeRef.current(text);
    },
    [controller, ctxRef, enabled],
  );

  const combos = useMemo(() => (enabled ? chainCombos(chains) : []), [chains, enabled]);
  const chainForCombo = useCallback(
    (combo: string) => (enabled ? chainOfCombo(chainsRef.current, combo) : null),
    [enabled],
  );

  return {
    enabled,
    running,
    run,
    cancel: () => controller.cancel(),
    combos,
    chainForCombo,
    toolbar: enabled ? chains.filter((chain) => chain.toolbar) : [],
  };
}
