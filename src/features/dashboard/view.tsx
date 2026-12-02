import { Columns2, GripVertical, Plus, Square, X } from "lucide-react";
import {
  Suspense,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type KeyboardEvent,
} from "react";

import { cn } from "@/lib/utils";

import { registerBuiltinWidgets } from "./builtin";
import {
  addWidget,
  fitSize,
  missingWidgets,
  moveWidget,
  nextSize,
  removeWidget,
  resizeWidget,
  stepWidget,
  visibleItems,
  type DashboardLayout,
} from "./layout";
import {
  defaultSizeOf,
  registeredWidgets,
  subscribeWidgets,
  widgetOf,
  widgetsVersion,
} from "./widgets";

registerBuiltinWidgets();

const DRAG_TYPE = "application/x-agzos-widget";

/**
 * 5.4 Painel: grade de widgets da página inicial (como o Dashboard do Vivaldi). Arrastar o
 * card (ou Ctrl+Shift+← / → na alça) reordena; o botão de largura alterna 1 ↔ 2 colunas.
 */
export function DashboardView({
  layout,
  onChange,
}: {
  layout: DashboardLayout;
  onChange: (layout: DashboardLayout) => void;
}) {
  useSyncExternalStore(subscribeWidgets, widgetsVersion, widgetsVersion);
  const [adding, setAdding] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  const items = visibleItems(layout, (id) => widgetOf(id) !== undefined);
  const missing = missingWidgets(
    layout,
    registeredWidgets().map((widget) => widget.id),
  );

  // Índices do layout salvo (os reservados sem registro ficam no lugar deles).
  const indexOf = (id: string) => layout.findIndex((item) => item.id === id);

  const dragOver = (event: DragEvent, index: number) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropAt(index);
  };
  const drop = (event: DragEvent, index: number) => {
    const id = event.dataTransfer.getData(DRAG_TYPE);
    setDropAt(null);
    setDragging(null);
    if (!id) return;
    event.preventDefault();
    onChange(moveWidget(layout, id, index));
  };
  const keyMove = (event: KeyboardEvent, id: string) => {
    if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
    const delta =
      event.key === "ArrowLeft" || event.key === "ArrowUp"
        ? -1
        : event.key === "ArrowRight" || event.key === "ArrowDown"
          ? 1
          : 0;
    if (!delta) return;
    event.preventDefault();
    const next = stepWidget(layout, id, delta, (other) => widgetOf(other) !== undefined);
    if (next === layout) return;
    onChange(next);
    // Mover o card no DOM tira o foco da alça: devolve para continuar com as setas.
    const grip = event.currentTarget as HTMLElement;
    window.requestAnimationFrame(() => grip.focus());
  };

  return (
    <section className="dashboard" aria-label="Painel">
      <ul className="dashboard-grid">
        {items.map((item) => {
          const widget = widgetOf(item.id)!;
          const size = fitSize(item.size, widget.sizes);
          const other = nextSize(size, widget.sizes);
          const index = indexOf(item.id);
          const Icon = widget.icon;
          const Component = widget.component;
          return (
            <li
              key={item.id}
              className={cn(
                "dash-card",
                size === 2 && "wide",
                dragging === item.id && "dragging",
                dropAt === index && "drop-target",
              )}
              data-widget={item.id}
              data-size={size}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(DRAG_TYPE, item.id);
                event.dataTransfer.effectAllowed = "move";
                setDragging(item.id);
              }}
              onDragOver={(event) => dragOver(event, index)}
              onDragLeave={() => setDropAt((at) => (at === index ? null : at))}
              onDrop={(event) => drop(event, index)}
              onDragEnd={() => {
                setDragging(null);
                setDropAt(null);
              }}
            >
              <header className="dash-card-head">
                <button
                  type="button"
                  className="dash-grip"
                  aria-label={`Mover ${widget.title} (Ctrl+Shift+setas)`}
                  title="Arraste para mover"
                  onKeyDown={(event) => keyMove(event, item.id)}
                >
                  <GripVertical aria-hidden="true" />
                </button>
                <Icon className="dash-card-icon" aria-hidden="true" />
                <h2>{widget.title}</h2>
                {other !== null && (
                  <button
                    type="button"
                    className="dash-tool"
                    aria-label={
                      other === 2
                        ? `Usar duas colunas para ${widget.title}`
                        : `Usar uma coluna para ${widget.title}`
                    }
                    title={other === 2 ? "Duas colunas" : "Uma coluna"}
                    onClick={() => onChange(resizeWidget(layout, item.id, other, widget.sizes))}
                  >
                    {other === 2 ? <Columns2 aria-hidden="true" /> : <Square aria-hidden="true" />}
                  </button>
                )}
                <button
                  type="button"
                  className="dash-tool"
                  aria-label={`Remover ${widget.title} do Painel`}
                  title="Remover"
                  onClick={() => onChange(removeWidget(layout, item.id))}
                >
                  <X aria-hidden="true" />
                </button>
              </header>
              <div className="dash-card-body">
                <Suspense fallback={<p className="dash-empty">Carregando…</p>}>
                  <Component size={size} />
                </Suspense>
              </div>
            </li>
          );
        })}
        <li
          className={cn("dash-card add", dropAt === layout.length && "drop-target")}
          onDragOver={(event) => dragOver(event, layout.length)}
          onDragLeave={() => setDropAt((at) => (at === layout.length ? null : at))}
          onDrop={(event) => drop(event, layout.length)}
        >
          {adding && missing.length > 0 ? (
            <div className="dash-add-list" role="group" aria-label="Widgets para adicionar">
              {missing.map((id) => {
                const widget = widgetOf(id)!;
                const Icon = widget.icon;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onChange(addWidget(layout, id, defaultSizeOf(widget)));
                      setAdding(false);
                    }}
                  >
                    <Icon aria-hidden="true" />
                    {widget.title}
                  </button>
                );
              })}
              <button type="button" className="dash-add-cancel" onClick={() => setAdding(false)}>
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="dash-add"
              disabled={missing.length === 0}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              {missing.length === 0 ? "Todos os widgets já estão no Painel" : "Adicionar widget"}
            </button>
          )}
        </li>
      </ul>
    </section>
  );
}
