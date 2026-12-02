/**
 * 5.4 (flag toolbar_editor): modo "Personalizar barra". Os botões da barra de endereço e
 * os fixos da barra lateral viram fichas que se arrastam (ou se movem com as setas), saem
 * com × (ou Delete) e voltam pela faixa do editor, que também tem "Restaurar padrão".
 * As regras ficam em toolbar-layout.ts; aqui só a interação.
 */
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Gauge,
  House,
  KeyRound,
  Link2,
  Moon,
  Network,
  PictureInPicture2,
  Pipette,
  Puzzle,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import type { DragEvent, KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  dropIndex,
  isDefaultToolbarLayout,
  defaultToolbarLayout,
  moveToolbarItem,
  removeToolbarItem,
  removedOf,
  restoreToolbarItem,
  toolbarItem,
  zoneAccepts,
  zoneOf,
  type ToolbarItemId,
  type ToolbarLayout,
  type ToolbarZone,
} from "../toolbar-layout";

/** Layout em edição e onde gravar cada mudança (prefs.toolbarLayout). */
export type ToolbarEditing = { layout: ToolbarLayout; onChange: (layout: ToolbarLayout) => void };

const ICONS: Record<ToolbarItemId, LucideIcon> = {
  back: ArrowLeft,
  forward: ArrowRight,
  reload: RefreshCw,
  home: House,
  privacy: ShieldCheck,
  pip: PictureInPicture2,
  downloads: Download,
  colors: Pipette,
  chains: Link2,
  extensions: Puzzle,
  key: KeyRound,
  theme: Moon,
  ai: Sparkles,
  control: Gauge,
  ports: Network,
  tools: Wrench,
};

const ZONE_LABELS: Record<ToolbarZone, string> = {
  start: "Botões antes do endereço",
  end: "Botões depois do endereço",
  side: "Botões da barra lateral",
};

const DRAG_TYPE = "application/x-agzos-toolbar-item";
// O dragover não deixa ler o dataTransfer: quem está sendo arrastado fica aqui.
let dragging: ToolbarItemId | null = null;

function startDrag(event: DragEvent<HTMLElement>, id: ToolbarItemId) {
  dragging = id;
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData(DRAG_TYPE, id);
  event.dataTransfer.setData("text/plain", toolbarItem(id).label);
}

function draggedOf(event: DragEvent<HTMLElement>): ToolbarItemId | null {
  const id = event.dataTransfer.getData(DRAG_TYPE) || dragging;
  return id ? (id as ToolbarItemId) : null;
}

/** Ficha de um botão no modo de edição. */
function ToolbarChip({
  id,
  zone,
  editing,
}: {
  id: ToolbarItemId;
  zone: ToolbarZone;
  editing: ToolbarEditing;
}) {
  const Icon = ICONS[id];
  const { label } = toolbarItem(id);
  const list = editing.layout[zone];
  const index = list.indexOf(id);
  const vertical = zone === "side";
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const back = vertical ? "ArrowUp" : "ArrowLeft";
    const forward = vertical ? "ArrowDown" : "ArrowRight";
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      editing.onChange(removeToolbarItem(editing.layout, id));
      return;
    }
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    if (event.key === back && index > 0) {
      editing.onChange(moveToolbarItem(editing.layout, id, zone, index - 1));
    } else if (event.key === forward && index < list.length - 1) {
      editing.onChange(moveToolbarItem(editing.layout, id, zone, index + 2));
    } else if (!vertical) {
      // Na ponta da zona, a seta passa o botão para o outro lado do endereço.
      const other = zone === "start" ? "end" : "start";
      const target = editing.layout[other];
      editing.onChange(
        moveToolbarItem(editing.layout, id, other, event.key === forward ? 0 : target.length),
      );
    }
    // A ficha remonta na posição nova: o foco vai junto.
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-tb-item="${id}"] .tb-chip-main`)?.focus(),
    );
  };
  return (
    <span className="tb-chip" data-tb-item={id} role="listitem">
      <button
        type="button"
        className="tb-chip-main"
        draggable
        onDragStart={(event) => startDrag(event, id)}
        onDragEnd={() => (dragging = null)}
        onKeyDown={onKeyDown}
        aria-label={`${label} (arraste ou use as setas; Delete remove)`}
        title={label}
      >
        <Icon aria-hidden="true" />
      </button>
      <button
        type="button"
        className="tb-chip-remove"
        aria-label={`Remover ${label}`}
        title={`Remover ${label}`}
        onClick={() => editing.onChange(removeToolbarItem(editing.layout, id))}
      >
        <X aria-hidden="true" />
      </button>
    </span>
  );
}

/** Zona editável (antes/depois do endereço ou topo da barra lateral). */
export function ToolbarZoneEditor({
  zone,
  editing,
}: {
  zone: ToolbarZone;
  editing: ToolbarEditing;
}) {
  const vertical = zone === "side";
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    const id = draggedOf(event);
    if (!id || !zoneAccepts(zone, id)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const id = draggedOf(event);
    dragging = null;
    if (!id || !zoneAccepts(zone, id)) return;
    event.preventDefault();
    const centers = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(":scope > [data-tb-item]"),
    ].map((element) => {
      const box = element.getBoundingClientRect();
      return vertical ? box.top + box.height / 2 : box.left + box.width / 2;
    });
    const index = dropIndex(centers, vertical ? event.clientY : event.clientX);
    editing.onChange(moveToolbarItem(editing.layout, id, zone, index));
  };
  const items = editing.layout[zone];
  return (
    <div
      className={cn("tb-zone", vertical && "vertical", !items.length && "empty")}
      data-tb-zone={zone}
      role="list"
      aria-label={ZONE_LABELS[zone]}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      {items.map((id) => (
        <ToolbarChip key={id} id={id} zone={zone} editing={editing} />
      ))}
      {!items.length && <span className="tb-zone-hint">Solte aqui</span>}
    </div>
  );
}

/**
 * Faixa do editor (abaixo da barra de endereço): botões fora da barra (arraste para pôr
 * ou clique para voltar ao lugar padrão), "Restaurar padrão" e "Concluir". Soltar uma
 * ficha aqui a remove.
 */
export function ToolbarEditorBar({
  editing,
  sideBar,
  onDone,
}: {
  editing: ToolbarEditing;
  /** A barra lateral está à vista (os botões dela entram na lista). */
  sideBar: boolean;
  onDone: () => void;
}) {
  const removed = [
    ...removedOf(editing.layout, "address"),
    ...(sideBar ? removedOf(editing.layout, "side") : []),
  ];
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    const id = draggedOf(event);
    if (!id || zoneOf(editing.layout, id) === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    const id = draggedOf(event);
    dragging = null;
    if (!id) return;
    event.preventDefault();
    editing.onChange(removeToolbarItem(editing.layout, id));
  };
  return (
    <div className="tb-editor-bar" role="region" aria-label="Personalizar barra de ferramentas">
      <span className="tb-editor-hint">
        Arraste os botões para mudar a ordem ou o lado; solte aqui para remover.
      </span>
      <div
        className={cn("tb-removed", !removed.length && "empty")}
        data-tb-zone="removed"
        role="list"
        aria-label="Botões fora da barra"
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        {removed.length ? (
          removed.map((id) => {
            const Icon = ICONS[id];
            const { label } = toolbarItem(id);
            return (
              <button
                key={id}
                type="button"
                role="listitem"
                className="tb-removed-item"
                draggable
                data-tb-removed={id}
                onDragStart={(event) => startDrag(event, id)}
                onDragEnd={() => (dragging = null)}
                onClick={() => editing.onChange(restoreToolbarItem(editing.layout, id))}
                aria-label={`Adicionar ${label}`}
                title={`Adicionar ${label} (ou arraste para a barra)`}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })
        ) : (
          <span className="tb-zone-hint">Todos os botões estão na barra</span>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={isDefaultToolbarLayout(editing.layout)}
        onClick={() => editing.onChange(defaultToolbarLayout())}
      >
        <RotateCcw aria-hidden="true" />
        Restaurar padrão
      </Button>
      <Button size="sm" onClick={onDone}>
        Concluir
      </Button>
    </div>
  );
}
