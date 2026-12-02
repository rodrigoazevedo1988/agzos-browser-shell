import { Pause, Play } from "lucide-react";
import { useEffect } from "react";

import { focusActions, initFocus, useFocus } from "@/features/focus/store";
import { PHASE_LABEL, formatClock, remainingOf } from "@/features/focus/timer";

import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

/**
 * Foco: fase e tempo restante do Pomodoro e quantos focos já foram concluídos. O Foco guarda
 * só o total de focos concluídos (não o tempo por dia), então o widget mostra esse total.
 */
export default function FocusWidget(_props: WidgetProps) {
  const { focusEnabled } = useDashboard();
  const focus = useFocus();
  useEffect(() => {
    if (focusEnabled) initFocus();
  }, [focusEnabled]);

  if (!focusEnabled) return <p className="dash-empty">O Foco está desligado em Recursos.</p>;

  const { timer } = focus;
  const running = timer.status === "running";
  return (
    <div className="dash-focus">
      <span className="dash-focus-phase">{PHASE_LABEL[timer.phase]}</span>
      <strong className="dash-focus-clock">{formatClock(remainingOf(timer, focus.now))}</strong>
      <button type="button" className="dash-focus-toggle" onClick={() => focusActions.toggle()}>
        {running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        {running ? "Pausar" : timer.status === "paused" ? "Retomar" : "Iniciar"}
      </button>
      <small className="dash-foot">
        {timer.completed} {timer.completed === 1 ? "foco concluído" : "focos concluídos"}
      </small>
    </div>
  );
}
