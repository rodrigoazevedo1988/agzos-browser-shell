import {
  ArrowDown,
  ArrowUp,
  Download,
  GripVertical,
  Pencil,
  Play,
  Plus,
  Square,
  Timer,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { commands, shortcutCombo } from "@/features/browser/commands";
import { comboLabel, comboOfEvent } from "@/features/browser/feature-prefs";
import { cn } from "@/lib/utils";
import {
  CHAIN_ICONS,
  CHAIN_LIMITS,
  DEFAULT_CHAIN_ICON,
  clampWait,
  exportChains,
  importChains,
  moveStep,
  newChainId,
  type ChainStep,
  type CommandChain,
} from "./model";
import { chainCommandOptions, isChainCommand } from "./step";

/** Combos fixos do registro (Ctrl+T…): uma cadeia não pode tomar um deles. */
const BUILTIN_COMBOS = new Set(
  commands.flatMap((command) => (command.shortcuts ?? []).map(shortcutCombo)),
);

export type ChainRuntime = {
  running: string | null;
  onTest: (chain: CommandChain) => void;
  onCancel: () => void;
};

type Props = {
  chains: CommandChain[];
  onChange: (chains: CommandChain[]) => void;
  /** Atalhos das ferramentas (Configurações > Recursos), que também não podem repetir. */
  featureCombos: string[];
  /** null: flag `command_chains` desligada. */
  runtime: ChainRuntime | null;
  isMac: boolean;
  onNotice?: ((text: string) => void) | undefined;
};

/** Configurações → Atalhos e gestos → Cadeias de comandos. */
export function ChainsSettings({
  chains,
  onChange,
  featureCombos,
  runtime,
  isMac,
  onNotice,
}: Props) {
  const [editing, setEditing] = useState<CommandChain | null>(null);
  const [transfer, setTransfer] = useState<"import" | "export" | null>(null);
  if (!runtime) {
    return (
      <p className="sf-note">
        As cadeias de comandos estão desligadas neste app (recurso <code>command_chains</code>).
      </p>
    );
  }
  const comboOwner = (combo: string, self: string | null): string | null => {
    if (!combo) return null;
    if (BUILTIN_COMBOS.has(combo)) return "um atalho do navegador";
    if (featureCombos.includes(combo)) return "um atalho das ferramentas";
    const other = chains.find((chain) => chain.id !== self && chain.shortcut === combo);
    return other ? `a cadeia "${other.name}"` : null;
  };
  const save = (chain: CommandChain) => {
    const exists = chains.some((item) => item.id === chain.id);
    onChange(
      exists ? chains.map((item) => (item.id === chain.id ? chain : item)) : [...chains, chain],
    );
    setEditing(null);
  };
  return (
    <div className="settings-block chains-settings">
      <span className="settings-block row">
        <span>
          <strong>Cadeias de comandos</strong>
          <small>
            Sequências de comandos do navegador com pausas, por atalho, gesto, botão na barra ou
            pela busca de comandos ({isMac ? "⌘K" : "Ctrl+K"}). Disparar a mesma cadeia de novo
            cancela.
          </small>
        </span>
        <span className="settings-buttons">
          <Button
            size="sm"
            disabled={chains.length >= CHAIN_LIMITS.chains || editing !== null}
            onClick={() =>
              setEditing({
                id: newChainId(),
                name: "",
                icon: DEFAULT_CHAIN_ICON,
                steps: [],
                shortcut: "",
                toolbar: false,
              })
            }
          >
            <Plus /> Nova cadeia
          </Button>
          <Button
            variant="outline"
            size="sm"
            aria-pressed={transfer === "import"}
            onClick={() => setTransfer(transfer === "import" ? null : "import")}
          >
            <Upload /> Importar
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!chains.length}
            aria-pressed={transfer === "export"}
            onClick={() => setTransfer(transfer === "export" ? null : "export")}
          >
            <Download /> Exportar
          </Button>
        </span>
      </span>
      {transfer === "export" && <ExportBox chains={chains} />}
      {transfer === "import" && (
        <ImportBox
          onImport={(text) => {
            const result = importChains(text, chains, isChainCommand, (combo) =>
              Boolean(comboOwner(combo, null)),
            );
            if (result.error) return result.error;
            onChange(result.chains);
            setTransfer(null);
            const issues = result.problems
              .slice(0, 4)
              .map(
                (item) => `${item.chain}${item.step ? ` (passo ${item.step})` : ""}: ${item.text}`,
              );
            onNotice?.(
              `${result.added === 1 ? "1 cadeia importada" : `${result.added} cadeias importadas`}.${issues.length ? ` Ajustes: ${issues.join("; ")}.` : ""}`,
            );
            return null;
          }}
        />
      )}
      {editing && !chains.some((chain) => chain.id === editing.id) && (
        <ChainForm
          initial={editing}
          isMac={isMac}
          comboOwner={(combo) => comboOwner(combo, editing.id)}
          onSave={save}
          onCancel={() => setEditing(null)}
          onTest={runtime.onTest}
        />
      )}
      {chains.length === 0 && !editing && (
        <p className="sf-note">
          Nenhuma cadeia ainda. Exemplo: Duplicar → Dividir a tela → Traduzir página.
        </p>
      )}
      <ul className="chains-list" aria-label="Cadeias de comandos">
        {chains.map((chain) =>
          editing?.id === chain.id ? (
            <li key={chain.id}>
              <ChainForm
                initial={editing}
                isMac={isMac}
                comboOwner={(combo) => comboOwner(combo, chain.id)}
                onSave={save}
                onCancel={() => setEditing(null)}
                onTest={runtime.onTest}
              />
            </li>
          ) : (
            <li key={chain.id} className="chain-card">
              <span className="chain-card-icon" aria-hidden="true">
                {chain.icon}
              </span>
              <span className="chain-card-text">
                <strong>{chain.name}</strong>
                <small>
                  {chain.steps.length} {chain.steps.length === 1 ? "passo" : "passos"}
                  {chain.shortcut ? ` · ${comboLabel(chain.shortcut, isMac)}` : ""}
                  {chain.toolbar ? " · na barra" : ""}
                </small>
              </span>
              <span className="settings-buttons">
                {runtime.running === chain.id ? (
                  <Button variant="outline" size="sm" onClick={runtime.onCancel}>
                    <Square /> Cancelar
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Testar ${chain.name}`}
                    onClick={() => runtime.onTest(chain)}
                  >
                    <Play /> Testar
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Editar ${chain.name}`}
                  disabled={editing !== null}
                  onClick={() => setEditing(chain)}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={`Excluir ${chain.name}`}
                  onClick={() => onChange(chains.filter((item) => item.id !== chain.id))}
                >
                  <Trash2 />
                </Button>
              </span>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function ExportBox({ chains }: { chains: CommandChain[] }) {
  const text = useMemo(() => exportChains(chains), [chains]);
  const [copied, setCopied] = useState(false);
  const href = useMemo(
    () => `data:application/json;charset=utf-8,${encodeURIComponent(text)}`,
    [text],
  );
  return (
    <div className="chains-transfer">
      <textarea readOnly aria-label="JSON das cadeias" value={text} rows={6} />
      <span className="settings-buttons">
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            void navigator.clipboard?.writeText(text).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copiado" : "Copiar JSON"}
        </Button>
        <a className="chains-download" href={href} download="agzos-cadeias.json">
          Salvar arquivo
        </a>
      </span>
    </div>
  );
}

function ImportBox({ onImport }: { onImport: (text: string) => string | null }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="chains-transfer">
      <textarea
        aria-label="Colar JSON das cadeias"
        placeholder="Cole aqui o JSON exportado"
        value={text}
        rows={6}
        onChange={(event) => setText(event.target.value)}
      />
      {error && (
        <p className="update-error" role="alert">
          {error}
        </p>
      )}
      <span className="settings-buttons">
        <Button size="sm" disabled={!text.trim()} onClick={() => setError(onImport(text))}>
          Importar
        </Button>
        <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
          Escolher arquivo…
        </Button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = "";
            if (!picked) return;
            if (picked.size > 512 * 1024) {
              setError("Arquivo grande demais.");
              return;
            }
            void picked.text().then((content) => {
              setText(content);
              setError(onImport(content));
            });
          }}
        />
      </span>
    </div>
  );
}

function ChainForm({
  initial,
  isMac,
  comboOwner,
  onSave,
  onCancel,
  onTest,
}: {
  initial: CommandChain;
  isMac: boolean;
  comboOwner: (combo: string) => string | null;
  onSave: (chain: CommandChain) => void;
  onCancel: () => void;
  onTest: (chain: CommandChain) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [adding, setAdding] = useState("");
  const options = useMemo(() => chainCommandOptions(), []);
  const labelOf = (id: string) => options.find((item) => item.id === id)?.label ?? id;
  const setSteps = (steps: ChainStep[]) => setDraft((current) => ({ ...current, steps }));
  const full = draft.steps.length >= CHAIN_LIMITS.steps;
  const check = (): string | null => {
    if (!draft.name.trim()) return "Dê um nome à cadeia.";
    if (!draft.steps.some((step) => step.kind === "command"))
      return "Adicione ao menos um comando.";
    return null;
  };
  const ready = (): CommandChain => ({
    ...draft,
    name: draft.name.trim().slice(0, CHAIN_LIMITS.nameLength),
    icon: draft.icon.trim() || DEFAULT_CHAIN_ICON,
  });
  return (
    <form
      className="chain-form"
      // A espera aceita qualquer ms de 0 a 10000 (o passo 100 é só das setinhas).
      noValidate
      aria-label={initial.name ? `Editar ${initial.name}` : "Nova cadeia"}
      onSubmit={(event) => {
        event.preventDefault();
        const text = check();
        setProblem(text);
        if (!text) onSave(ready());
      }}
    >
      <div className="chain-form-head">
        <label className="chain-field chain-icon-field">
          <span>Ícone</span>
          <input
            value={draft.icon}
            maxLength={CHAIN_LIMITS.iconLength}
            aria-label="Ícone da cadeia"
            onChange={(event) => setDraft({ ...draft, icon: event.target.value })}
          />
        </label>
        <label className="chain-field chain-name-field">
          <span>Nome</span>
          <input
            value={draft.name}
            maxLength={CHAIN_LIMITS.nameLength}
            aria-label="Nome da cadeia"
            placeholder="Ex.: Ler em tela cheia"
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </label>
      </div>
      <div className="chain-icons" role="group" aria-label="Ícones sugeridos">
        {CHAIN_ICONS.map((icon) => (
          <button
            key={icon}
            type="button"
            className={cn(draft.icon === icon && "on")}
            onClick={() => setDraft({ ...draft, icon })}
          >
            {icon}
          </button>
        ))}
      </div>

      <ol className="chain-steps" aria-label="Passos">
        {draft.steps.map((step, index) => (
          <li
            key={`${index}-${step.kind === "command" ? step.id : `w${step.ms}`}`}
            className={cn("chain-step", dragging === index && "dragging")}
            draggable
            onDragStart={(event) => {
              setDragging(index);
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", String(index));
            }}
            onDragOver={(event) => {
              if (dragging === null) return;
              event.preventDefault();
              if (dragging !== index) {
                setSteps(moveStep(draft.steps, dragging, index));
                setDragging(index);
              }
            }}
            onDragEnd={() => setDragging(null)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(null);
            }}
          >
            <GripVertical className="chain-grip" aria-hidden="true" />
            <span className="chain-step-n">{index + 1}</span>
            {step.kind === "command" ? (
              <select
                aria-label={`Comando do passo ${index + 1}`}
                value={step.id}
                onChange={(event) =>
                  setSteps(
                    draft.steps.map((item, at) =>
                      at === index ? { kind: "command", id: event.target.value } : item,
                    ),
                  )
                }
              >
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            ) : (
              <label className="chain-wait">
                <Timer aria-hidden="true" />
                <span>Esperar</span>
                <input
                  type="number"
                  min={0}
                  max={CHAIN_LIMITS.waitMax}
                  step={100}
                  aria-label={`Espera do passo ${index + 1} (ms)`}
                  value={step.ms}
                  onChange={(event) =>
                    setSteps(
                      draft.steps.map((item, at) =>
                        at === index
                          ? { kind: "wait", ms: clampWait(Number(event.target.value)) }
                          : item,
                      ),
                    )
                  }
                />
                <span>ms</span>
              </label>
            )}
            <span className="chain-step-actions">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Subir o passo ${index + 1}`}
                disabled={index === 0}
                onClick={() => setSteps(moveStep(draft.steps, index, index - 1))}
              >
                <ArrowUp />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Descer o passo ${index + 1}`}
                disabled={index === draft.steps.length - 1}
                onClick={() => setSteps(moveStep(draft.steps, index, index + 1))}
              >
                <ArrowDown />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remover o passo ${index + 1}`}
                onClick={() => setSteps(draft.steps.filter((_, at) => at !== index))}
              >
                <Trash2 />
              </Button>
            </span>
          </li>
        ))}
      </ol>
      {draft.steps.length > 0 && (
        <small className="sf-note">
          Arraste pela alça para reordenar. Comandos que não valem na guia do momento são pulados
          com aviso; um comando que falha para a cadeia.
        </small>
      )}
      <div className="chain-add">
        <select
          aria-label="Comando para adicionar"
          value={adding}
          disabled={full}
          onChange={(event) => {
            const id = event.target.value;
            setAdding("");
            if (id) setSteps([...draft.steps, { kind: "command", id }]);
          }}
        >
          <option value="">Adicionar comando…</option>
          {options.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={full}
          onClick={() => setSteps([...draft.steps, { kind: "wait", ms: 500 }])}
        >
          <Timer /> Adicionar espera
        </Button>
      </div>

      <div className="chain-form-options">
        <span className="chain-field">
          <span>Atalho</span>
          <button
            type="button"
            className={cn("shortcut-recorder", recording && "on")}
            aria-label="Atalho da cadeia"
            onClick={() => setRecording(true)}
            onBlur={() => setRecording(false)}
            onKeyDown={(event) => {
              if (!recording) return;
              event.preventDefault();
              event.stopPropagation();
              if (event.key === "Escape") return setRecording(false);
              if (event.key === "Backspace" || event.key === "Delete") {
                setDraft({ ...draft, shortcut: "" });
                return setRecording(false);
              }
              const combo = comboOfEvent(event);
              if (!combo) return;
              const owner = comboOwner(combo);
              if (owner) {
                setProblem(`${comboLabel(combo, isMac)} já é ${owner}.`);
                return setRecording(false);
              }
              setProblem(null);
              setDraft({ ...draft, shortcut: combo });
              setRecording(false);
            }}
          >
            <kbd>
              {recording ? "…" : draft.shortcut ? comboLabel(draft.shortcut, isMac) : "Sem atalho"}
            </kbd>
          </button>
        </span>
        <label className="chain-check">
          <input
            type="checkbox"
            checked={draft.toolbar}
            onChange={(event) => setDraft({ ...draft, toolbar: event.target.checked })}
          />
          <span>Botão na barra de ferramentas</span>
        </label>
      </div>
      <small className="sf-note">
        Para disparar por gesto, escolha a cadeia na ação de um gesto logo abaixo, em Gestos.
      </small>
      {problem && (
        <p className="update-error" role="alert">
          {problem}
        </p>
      )}
      <span className="settings-buttons">
        <Button type="submit" size="sm">
          Salvar
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            const text = check();
            setProblem(text);
            if (!text) onTest(ready());
          }}
        >
          <Play /> Testar
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancelar
        </Button>
      </span>
      {draft.steps.some((step) => step.kind === "command" && !isChainCommand(step.id)) && (
        <p className="update-error" role="alert">
          Há comandos que não existem mais:{" "}
          {draft.steps
            .filter((step) => step.kind === "command" && !isChainCommand(step.id))
            .map((step) => (step.kind === "command" ? labelOf(step.id) : ""))
            .join(", ")}
        </p>
      )}
    </form>
  );
}
