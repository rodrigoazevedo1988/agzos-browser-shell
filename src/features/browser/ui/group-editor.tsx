import {
  AppWindow,
  Check,
  LayoutGrid,
  Pin,
  SquarePlus,
  SquareX,
  Trash2,
  Ungroup,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { TAB_GROUP_COLORS, type TabGroup, type TabGroupColor } from "../types";
import { GROUP_COLORS } from "./group-colors";

const COLOR_NAMES: Record<TabGroupColor, string> = {
  grey: "Cinza",
  blue: "Azul",
  red: "Vermelho",
  yellow: "Amarelo",
  green: "Verde",
  pink: "Rosa",
  purple: "Roxo",
  cyan: "Ciano",
  orange: "Laranja",
};

/**
 * Edição do grupo de guias (como o balão do Chrome): nome, cor, nova guia no grupo,
 * desagrupar e fechar o grupo. Abre ao lado do chip do grupo (`anchor`, em px da janela).
 */
export function GroupEditor({
  group,
  anchor,
  onRename,
  onColor,
  onNewTab,
  onUngroup,
  onCloseGroup,
  onClose,
  v2 = false,
  shortcuts = {},
  onMoveToWindow,
  onTogglePin,
  onToggleShowName,
  onDelete,
}: {
  group: TabGroup;
  anchor: { x: number; y: number };
  onRename: (title: string) => void;
  onColor: (color: TabGroupColor) => void;
  onNewTab: () => void;
  onUngroup: () => void;
  onCloseGroup: () => void;
  onClose: () => void;
  /** 5.5 (tab_groups_v2): o menu do chip como no Comet. */
  v2?: boolean;
  /** Rótulos prontos dos atalhos ("Alt+Shift+C"). */
  shortcuts?: { newTab?: string | undefined; close?: string | undefined };
  /** Só no app (janela nova com as páginas vivas). */
  onMoveToWindow?: (() => void) | undefined;
  onTogglePin?: () => void;
  onToggleShowName?: () => void;
  /** Fecha as guias e esquece o grupo (não vai para Grupos de abas). */
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(group.title);
  const inputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  // 5.3: a pilha usa o mesmo balão (nome, cor, desfazer, fechar).
  const stack = group.kind === "stack";
  const noun = stack ? "pilha" : "grupo";
  const commit = () => {
    if (title.trim() !== group.title) onRename(title);
  };

  if (v2 && !stack) {
    const item = (
      label: string,
      icon: React.ReactNode,
      run: () => void,
      options: { shortcut?: string | undefined; danger?: boolean; checked?: boolean } = {},
    ) => (
      <button
        type="button"
        role={options.checked === undefined ? "menuitem" : "menuitemcheckbox"}
        aria-checked={options.checked}
        className={cn(options.danger && "danger")}
        onClick={() => {
          commit();
          run();
          onClose();
        }}
      >
        {icon}
        <span>{label}</span>
        {options.shortcut && <kbd>{options.shortcut}</kbd>}
      </button>
    );
    return (
      <aside
        className="key-panel group-editor group-menu"
        aria-label="Menu do grupo"
        style={
          {
            left: Math.max(8, anchor.x),
            top: Math.max(8, anchor.y),
            "--group-color": GROUP_COLORS[group.color],
          } as React.CSSProperties
        }
      >
        <form
          className="group-menu-head"
          onSubmit={(event) => {
            event.preventDefault();
            commit();
            onClose();
          }}
        >
          <span className="group-avatar" aria-hidden="true">
            <LayoutGrid />
          </span>
          <input
            ref={inputRef}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            onBlur={commit}
            placeholder="Dê um nome para este grupo"
            aria-label="Nome do grupo"
            maxLength={60}
          />
        </form>
        <div className="group-colors" role="radiogroup" aria-label="Cor do grupo">
          {TAB_GROUP_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={group.color === color}
              aria-label={COLOR_NAMES[color]}
              title={COLOR_NAMES[color]}
              className={cn(group.color === color && "on")}
              style={{ background: GROUP_COLORS[color] }}
              onClick={() => onColor(color)}
            />
          ))}
        </div>
        <div className="group-actions" role="menu" aria-label="Ações do grupo">
          {item("Nova guia no grupo", <SquarePlus aria-hidden="true" />, onNewTab, {
            shortcut: shortcuts.newTab,
          })}
          {onMoveToWindow &&
            item("Mover grupo para nova janela", <AppWindow aria-hidden="true" />, onMoveToWindow)}
          {onTogglePin &&
            item(
              group.pinned ? "Desafixar grupo" : "Fixar grupo",
              <Pin aria-hidden="true" />,
              onTogglePin,
            )}
          {onToggleShowName &&
            item(
              "Sempre mostrar nome do grupo",
              <Check aria-hidden="true" className="group-check" />,
              onToggleShowName,
              { checked: !group.hideName },
            )}
          {item("Fechar grupo", <SquareX aria-hidden="true" />, onCloseGroup, {
            shortcut: shortcuts.close,
          })}
          <div className="group-sep" role="separator" />
          {item("Desagrupar", <Ungroup aria-hidden="true" />, onUngroup)}
          {onDelete &&
            item("Excluir grupo", <Trash2 aria-hidden="true" />, onDelete, { danger: true })}
        </div>
      </aside>
    );
  }

  return (
    <aside
      className="key-panel group-editor"
      aria-label={`Editar ${noun}`}
      style={{ left: Math.max(8, anchor.x), top: Math.max(8, anchor.y) }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          commit();
          onClose();
        }}
      >
        <input
          ref={inputRef}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          onBlur={commit}
          placeholder={stack ? "Nome da pilha" : "Nome do grupo"}
          aria-label={stack ? "Nome da pilha" : "Nome do grupo"}
          maxLength={60}
        />
      </form>
      <div
        className="group-colors"
        role="radiogroup"
        aria-label={stack ? "Cor da pilha" : "Cor do grupo"}
      >
        {TAB_GROUP_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            role="radio"
            aria-checked={group.color === color}
            aria-label={COLOR_NAMES[color]}
            title={COLOR_NAMES[color]}
            className={cn(group.color === color && "on")}
            style={{ background: GROUP_COLORS[color] }}
            onClick={() => onColor(color)}
          />
        ))}
      </div>
      <div
        className="group-actions"
        role="menu"
        aria-label={stack ? "Ações da pilha" : "Ações do grupo"}
      >
        <button type="button" role="menuitem" onClick={() => (onNewTab(), onClose())}>
          {stack ? "Nova guia na pilha" : "Nova guia no grupo"}
        </button>
        <button type="button" role="menuitem" onClick={() => (onUngroup(), onClose())}>
          {stack ? "Desfazer pilha" : "Desagrupar"}
        </button>
        <button
          type="button"
          role="menuitem"
          className="danger"
          onClick={() => (onCloseGroup(), onClose())}
        >
          {stack ? "Fechar pilha" : "Fechar grupo"}
        </button>
      </div>
    </aside>
  );
}
