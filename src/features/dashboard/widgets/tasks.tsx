import { Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { focusActions, initFocus, useFocus } from "@/features/focus/store";

import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

/** Tarefas do Foco: as pendentes primeiro; marcar como feita e adicionar uma nova. */
export default function TasksWidget({ size }: WidgetProps) {
  const { focusEnabled } = useDashboard();
  const focus = useFocus();
  const [text, setText] = useState("");
  useEffect(() => {
    if (focusEnabled) initFocus();
  }, [focusEnabled]);

  if (!focusEnabled) return <p className="dash-empty">O Foco está desligado em Recursos.</p>;

  const pending = focus.tasks.filter((task) => !task.done);
  const done = focus.tasks.filter((task) => task.done);
  const list = [...pending, ...done].slice(0, size === 2 ? 10 : 6);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    focusActions.addTask(text, null);
    setText("");
  };

  return (
    <div className="dash-tasks">
      {list.length === 0 ? (
        <p className="dash-empty">Nenhuma tarefa. Escreva uma abaixo.</p>
      ) : (
        <ul className="dash-list">
          {list.map((task) => (
            <li key={task.id} className={task.done ? "done" : undefined}>
              <label className="dash-task">
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => focusActions.toggleTask(task.id)}
                />
                <span>{task.text}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <form className="dash-task-add" onSubmit={add}>
        <input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Nova tarefa"
          aria-label="Nova tarefa do Foco"
          maxLength={200}
        />
        <button type="submit" aria-label="Adicionar tarefa" title="Adicionar">
          <Plus aria-hidden="true" />
        </button>
      </form>
      <small className="dash-foot">
        {pending.length} {pending.length === 1 ? "pendente" : "pendentes"} · {done.length}{" "}
        {done.length === 1 ? "feita" : "feitas"}
      </small>
    </div>
  );
}
