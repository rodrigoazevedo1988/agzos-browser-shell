import {
  ArrowDown,
  ArrowUp,
  Coffee,
  Link2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { focusActions, useFocus } from "./store";
import { isLinkableUrl } from "./tasks";
import {
  FOCUS_LIMITS,
  PHASE_LABEL,
  cycleOf,
  durationOf,
  formatClock,
  remainingOf,
  type FocusSettings,
} from "./timer";

const MINUTES_MAX = FOCUS_LIMITS.maxSec / 60;

function MinutesField({
  label,
  seconds,
  onChange,
}: {
  label: string;
  seconds: number;
  onChange: (seconds: number) => void;
}) {
  return (
    <label className="focus-field">
      <span>{label}</span>
      <input
        type="number"
        min={1}
        max={MINUTES_MAX}
        step={1}
        value={Math.max(1, Math.round(seconds / 60))}
        onChange={(event) => {
          const minutes = Number(event.target.value);
          if (Number.isFinite(minutes) && minutes >= 1) onChange(Math.round(minutes) * 60);
        }}
      />
      <small>min</small>
    </label>
  );
}

/**
 * Foco (5.3): Pomodoro, modo pausa e tarefas, no lado direito da janela. O relógio roda
 * fora do React (store.ts): fechar o painel ou trocar de guia não o para.
 */
export function FocusPanel({
  page,
  onPauseMode,
  onOpenUrl,
  onClose,
}: {
  /** Página da guia ativa (só sites; guia anônima não liga tarefa). */
  page: { url: string; title: string } | null;
  onPauseMode: () => void;
  onOpenUrl: (url: string) => void;
  onClose: () => void;
}) {
  const focus = useFocus();
  const { timer, settings, tasks } = focus;
  const remaining = remainingOf(timer, focus.now);
  const total = durationOf(timer.phase, settings);
  const progress = total > 0 ? Math.min(1, Math.max(0, 1 - remaining / total)) : 0;
  const [text, setText] = useState("");
  const [linkPage, setLinkPage] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const linkable = page !== null && isLinkableUrl(page.url);

  const setSettings = (patch: Partial<FocusSettings>) => focusActions.setSettings(patch);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    focusActions.addTask(text, linkPage && linkable && page ? page : null);
    setText("");
  };
  const pending = tasks.filter((task) => !task.done).length;

  return (
    <aside className="focus-panel" aria-label="Foco" data-focus-panel>
      <header className="notes-head">
        <Timer aria-hidden="true" />
        <strong>Foco</strong>
        <Button variant="ghost" size="icon" aria-label="Fechar Foco" onClick={onClose}>
          <X />
        </Button>
      </header>

      <div className="notes-body">
        <section className={cn("focus-timer", `phase-${timer.phase}`)} aria-label="Pomodoro">
          <p className="focus-phase">
            {PHASE_LABEL[timer.phase]}
            <span>
              Ciclo {cycleOf(timer, settings)} de {settings.longEvery} · {timer.completed}{" "}
              {timer.completed === 1 ? "foco concluído" : "focos concluídos"}
            </span>
          </p>
          <output className="focus-clock" aria-label="Tempo restante" data-status={timer.status}>
            {formatClock(remaining)}
          </output>
          <div
            className="focus-progress"
            role="progressbar"
            aria-label="Andamento da fase"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <span style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="focus-controls">
            <Button size="sm" onClick={() => focusActions.toggle()}>
              {timer.status === "running" ? (
                <>
                  <Pause /> Pausar
                </>
              ) : timer.status === "paused" ? (
                <>
                  <Play /> Retomar
                </>
              ) : (
                <>
                  <Play /> Iniciar
                </>
              )}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => focusActions.skip()}>
              <SkipForward /> Pular
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Reiniciar a fase"
              title="Reiniciar a fase"
              onClick={() => focusActions.reset()}
            >
              <RotateCcw />
            </Button>
          </div>
          <button
            type="button"
            className="focus-link"
            aria-expanded={showSettings}
            onClick={() => setShowSettings((value) => !value)}
          >
            {showSettings ? "Ocultar ajustes" : "Ajustar tempos"}
          </button>
          {showSettings && (
            <div className="focus-settings">
              <MinutesField
                label="Foco"
                seconds={settings.focusSec}
                onChange={(focusSec) => setSettings({ focusSec })}
              />
              <MinutesField
                label="Pausa curta"
                seconds={settings.shortSec}
                onChange={(shortSec) => setSettings({ shortSec })}
              />
              <MinutesField
                label="Pausa longa"
                seconds={settings.longSec}
                onChange={(longSec) => setSettings({ longSec })}
              />
              <label className="focus-field">
                <span>Pausa longa a cada</span>
                <input
                  type="number"
                  min={FOCUS_LIMITS.minEvery}
                  max={FOCUS_LIMITS.maxEvery}
                  value={settings.longEvery}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) setSettings({ longEvery: value });
                  }}
                />
                <small>focos</small>
              </label>
              <label className="focus-check">
                <input
                  type="checkbox"
                  checked={settings.autoStart}
                  onChange={(event) => setSettings({ autoStart: event.target.checked })}
                />
                Começar a próxima fase sozinho
              </label>
              <label className="focus-check">
                <input
                  type="checkbox"
                  checked={settings.sound}
                  onChange={(event) => setSettings({ sound: event.target.checked })}
                />
                Som ao fim de cada fase
              </label>
              <label className="focus-check">
                <input
                  type="checkbox"
                  checked={settings.notify}
                  onChange={(event) => setSettings({ notify: event.target.checked })}
                />
                Notificação do sistema
              </label>
              <button type="button" className="focus-link" onClick={() => focusActions.resetAll()}>
                Zerar ciclos
              </button>
            </div>
          )}
        </section>

        <section className="focus-break" aria-label="Modo pausa">
          <Button variant="secondary" size="sm" onClick={onPauseMode}>
            <Coffee /> Modo pausa
          </Button>
          <small>Pausa vídeos e áudios de todas as guias e cobre a tela até você voltar.</small>
        </section>

        <section className="focus-tasks" aria-label="Tarefas">
          <h3>
            Tarefas{" "}
            {tasks.length > 0 && (
              <small>
                {pending} de {tasks.length} pendentes
              </small>
            )}
          </h3>
          <form onSubmit={submit} className="focus-add">
            <input
              aria-label="Nova tarefa"
              placeholder="Nova tarefa"
              value={text}
              maxLength={200}
              onChange={(event) => setText(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={!text.trim()}>
              Adicionar
            </Button>
          </form>
          <label className={cn("focus-check", !linkable && "disabled")}>
            <input
              type="checkbox"
              checked={linkPage && linkable}
              disabled={!linkable}
              onChange={(event) => setLinkPage(event.target.checked)}
            />
            Ligar à página atual
          </label>
          {tasks.length === 0 ? (
            <p className="notes-empty">Nenhuma tarefa ainda.</p>
          ) : (
            <ul className="focus-task-list">
              {tasks.map((task, index) => (
                <li key={task.id} className={cn(task.done && "done")}>
                  <label>
                    <input
                      type="checkbox"
                      checked={task.done}
                      aria-label={`Concluir ${task.text}`}
                      onChange={() => focusActions.toggleTask(task.id)}
                    />
                    <span>{task.text}</span>
                  </label>
                  {task.url && (
                    <button
                      type="button"
                      className="focus-task-url"
                      title={task.url}
                      onClick={() => onOpenUrl(task.url!)}
                    >
                      <Link2 aria-hidden="true" /> {task.urlTitle ?? task.url}
                    </button>
                  )}
                  <div className="focus-task-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Subir ${task.text}`}
                      disabled={index === 0}
                      onClick={() => focusActions.moveTask(task.id, -1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Descer ${task.text}`}
                      disabled={index === tasks.length - 1}
                      onClick={() => focusActions.moveTask(task.id, 1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Apagar ${task.text}`}
                      onClick={() => focusActions.removeTask(task.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {tasks.some((task) => task.done) && (
            <button type="button" className="focus-link" onClick={() => focusActions.clearDone()}>
              Limpar concluídas
            </button>
          )}
        </section>
      </div>
    </aside>
  );
}

/** Indicador discreto na barra (relógio do Pomodoro rodando ou pausado). */
export function FocusIndicator({ onOpen }: { onOpen: () => void }) {
  const focus = useFocus();
  if (!focus.loaded || focus.timer.status === "idle") return null;
  const remaining = formatClock(remainingOf(focus.timer, focus.now));
  const label = `${PHASE_LABEL[focus.timer.phase]}: ${remaining}${
    focus.timer.status === "paused" ? " (pausado)" : ""
  }`;
  return (
    <button
      type="button"
      className={cn("focus-indicator", `phase-${focus.timer.phase}`, focus.timer.status)}
      aria-label={label}
      title={label}
      onClick={onOpen}
    >
      {focus.timer.status === "paused" ? (
        <Pause aria-hidden="true" />
      ) : (
        <Timer aria-hidden="true" />
      )}
      <span>{remaining}</span>
    </button>
  );
}

/**
 * Modo pausa: cobre a janela inteira (as guias saem de cena no main, sem fechar) até o
 * usuário voltar pelo botão, Esc ou o mesmo atalho.
 */
export function PauseScreen({ since, onResume }: { since: number; onResume: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = formatClock(Math.max(0, now - since));
  return (
    <div
      className="pause-screen"
      role="dialog"
      aria-modal="true"
      aria-label="Modo pausa"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onResume();
        }
      }}
    >
      <Coffee aria-hidden="true" />
      <h2>Pausa</h2>
      <p>Vídeos e áudios das guias foram pausados. Respire, alongue-se, tome uma água.</p>
      <p className="pause-elapsed" aria-label="Tempo em pausa">
        {elapsed}
      </p>
      <Button autoFocus onClick={onResume}>
        Voltar ao navegador
      </Button>
      <small>Esc também volta.</small>
    </div>
  );
}
