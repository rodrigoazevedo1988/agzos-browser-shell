import { KeyRound, Loader2, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AiProviderId, AiProvidersState, DesktopBridge } from "@/features/browser/desktop";

export function AiProviderSettings({
  desktop,
  onClose,
  onChanged,
  onOpenUrl,
}: {
  desktop: DesktopBridge;
  onClose: () => void;
  onChanged: (state: AiProvidersState) => void;
  onOpenUrl: (url: string) => void;
}) {
  const [state, setState] = useState<AiProvidersState | null>(null);
  const [selected, setSelected] = useState<AiProviderId>("groq");
  const [key, setKey] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const initializedRef = useRef(false);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const refresh = useCallback(async () => {
    const next = await desktop.aiProviders();
    if (next) {
      setState(next);
      if (!initializedRef.current) {
        setSelected(next.activeProvider);
        initializedRef.current = true;
      }
      setCustomUrl(next.providers.find((item) => item.id === "custom")?.baseUrl ?? "");
      onChangedRef.current(next);
    }
  }, [desktop]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  const row = state?.providers.find((item) => item.id === selected);
  async function configure(patch: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const result = await desktop.aiConfigure(patch);
    if (!result.ok)
      setError(
        result.error === "remove-key-first"
          ? "Remova a chave personalizada antes de alterar o endereço."
          : "Não foi possível salvar as configurações.",
      );
    await refresh();
    setBusy(false);
  }
  async function saveKey() {
    if (!key.trim()) return;
    setBusy(true);
    setError("");
    const result = await desktop.aiSetProviderKey(selected, key);
    setKey("");
    if (!result.ok)
      setError(
        result.error === "invalid-key"
          ? "A chave não foi aceita pelo provedor."
          : result.error === "insecure"
            ? "Este sistema não oferece armazenamento protegido para uma nova chave."
            : "Não foi possível validar ou salvar a chave.",
      );
    await refresh();
    setBusy(false);
  }
  async function removeKey() {
    setBusy(true);
    const result = await desktop.aiRemoveProviderKey(selected);
    if (!result.ok) setError("Não foi possível remover a chave.");
    await refresh();
    setBusy(false);
  }
  async function togglePool(id: AiProviderId, checked: boolean) {
    if (!state) return;
    const order = checked
      ? [...state.pool.order.filter((item) => item !== id), id]
      : state.pool.order.filter((item) => item !== id);
    await configure({ pool: { ...state.pool, order } });
  }
  if (!state)
    return (
      <div className="ai-provider-settings">
        <Loader2 className="spin" /> Carregando provedores…
      </div>
    );
  return (
    <section className="ai-provider-settings" aria-label="Provedores de IA">
      <header>
        <strong>Provedores de IA</strong>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
          <X />
        </Button>
      </header>
      <label>
        Provedor ativo
        <select
          value={state.activeProvider}
          onChange={(event) => {
            const id = event.target.value as AiProviderId;
            setSelected(id);
            void configure({ activeProvider: id });
          }}
        >
          {state.providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {item.hasKey ? " · chave salva" : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        Editar chave
        <select
          value={selected}
          onChange={(event) => setSelected(event.target.value as AiProviderId)}
        >
          {state.providers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
              {item.hasKey ? " · chave salva" : ""}
            </option>
          ))}
        </select>
      </label>
      {selected === "custom" && (
        <label>
          URL base HTTPS
          <input
            value={customUrl}
            onChange={(event) => setCustomUrl(event.target.value)}
            placeholder="https://api.example.com/v1"
          />
        </label>
      )}
      {selected === "custom" && (
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !customUrl.trim()}
          onClick={() => void configure({ provider: "custom", baseUrl: customUrl })}
        >
          Salvar URL
        </Button>
      )}
      <label>
        Chave de API
        <input
          type="password"
          value={key}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setKey(event.target.value)}
          placeholder={row?.hasKey ? "Chave salva" : "Cole a chave do provedor"}
        />
      </label>
      <div className="ai-provider-actions">
        <Button size="sm" disabled={busy || !key.trim()} onClick={() => void saveKey()}>
          <KeyRound /> Salvar chave
        </Button>
        {row?.hasKey && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void removeKey()}>
            <Trash2 /> Remover chave
          </Button>
        )}
        {selected === "groq" && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onOpenUrl("https://console.groq.com/keys")}
          >
            Criar chave
          </Button>
        )}
      </div>
      {row?.models.length ? (
        <label>
          Modelo do provedor
          <input
            list="ai-provider-models"
            value={row.model}
            onChange={(event) => {
              const model = event.target.value;
              setState({
                ...state,
                providers: state.providers.map((item) =>
                  item.id === selected ? { ...item, model } : item,
                ),
              });
            }}
            onBlur={(event) =>
              void configure({ provider: selected, model: event.currentTarget.value })
            }
          />
          <datalist id="ai-provider-models">
            {row.models.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
        </label>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          disabled={!row?.hasKey || busy}
          onClick={async () => {
            setBusy(true);
            const result = await desktop.aiProviderModels(selected, true);
            if (!result.ok) setError("Não foi possível carregar os modelos.");
            await refresh();
            setBusy(false);
          }}
        >
          Atualizar modelos
        </Button>
      )}
      <label className="ai-pool-switch">
        <input
          type="checkbox"
          checked={state.pool.enabled}
          onChange={(event) =>
            void configure({ pool: { ...state.pool, enabled: event.target.checked } })
          }
        />{" "}
        Usar pool por cota
      </label>
      <p>
        Quando o pool está ligado, sua pergunta e o conteúdo da aba podem ser enviados a qualquer
        provedor marcado abaixo.
      </p>
      <ol className="ai-pool-list">
        {state.providers.map((item) => {
          const index = state.pool.order.indexOf(item.id);
          return (
            <li key={item.id}>
              <label>
                <input
                  type="checkbox"
                  checked={index >= 0}
                  disabled={!item.hasKey}
                  onChange={(event) => void togglePool(item.id, event.target.checked)}
                />{" "}
                {index >= 0 ? `${index + 1}. ` : ""}
                {item.name}
                {!item.hasKey ? " (sem chave)" : ""}
              </label>
              <span>
                <button
                  type="button"
                  disabled={index <= 0}
                  onClick={() => {
                    const order = [...state.pool.order];
                    [order[index - 1], order[index]] = [order[index]!, order[index - 1]!];
                    void configure({ pool: { ...state.pool, order } });
                  }}
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={index < 0 || index === state.pool.order.length - 1}
                  onClick={() => {
                    const order = [...state.pool.order];
                    [order[index + 1], order[index]] = [order[index]!, order[index + 1]!];
                    void configure({ pool: { ...state.pool, order } });
                  }}
                >
                  ↓
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {error && (
        <p className="ai-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
