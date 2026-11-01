import { PlugZap, Save, Unplug } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { desktopBridge } from "@/features/browser/desktop";
import type { FlixStatus } from "@/features/flix/bridge";

/**
 * Enviar ao Flix: endereço do servidor e token de integração. O token vai uma vez para o
 * main (cifrado pelo cofre do sistema) e nunca volta para a tela.
 */
export function FlixSettings() {
  const desktop = desktopBridge();
  const [status, setStatus] = useState<FlixStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void desktop.flixStatus().then((value) => {
      if (!alive || !value) return;
      setStatus(value);
      setBaseUrl(value.baseUrl ?? "");
    });
    const off = desktop.onFlixState((value) => setStatus(value));
    return () => {
      alive = false;
      off();
    };
  }, [desktop]);

  if (!desktop) {
    return (
      <p className="settings-note">
        Enviar ao Flix funciona no app desktop: o token fica no cofre do sistema.
      </p>
    );
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!desktop) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await desktop.flixConfigure({ baseUrl, token });
      if (result.ok) {
        setToken("");
        setStatus(result);
        setBaseUrl(result.baseUrl ?? baseUrl);
        setMessage({ ok: true, text: "Flix salvo. Use Testar conexão para conferir." });
      } else {
        setMessage({ ok: false, text: result.message });
      }
    } catch {
      setMessage({ ok: false, text: "Não foi possível salvar. Tente de novo." });
    }
    setBusy(false);
  }

  async function test() {
    if (!desktop) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await desktop.flixTest();
      setMessage(
        result.ok
          ? { ok: true, text: "Conexão com o Flix funcionando." }
          : { ok: false, text: result.message ?? "Não consegui falar com o Flix." },
      );
    } catch {
      setMessage({ ok: false, text: "Não consegui falar com o Flix." });
    }
    setBusy(false);
  }

  async function disconnect() {
    if (!desktop) return;
    setBusy(true);
    setMessage(null);
    try {
      await desktop.flixClear();
      setToken("");
      setBaseUrl("");
      setMessage({ ok: true, text: "Flix desconectado. O token foi apagado deste computador." });
    } catch {
      setMessage({ ok: false, text: "Não foi possível desconectar." });
    }
    setBusy(false);
  }

  return (
    <form className="settings-block ai-key-form" onSubmit={save}>
      <label htmlFor="flix-base-url">Endereço do Flix</label>
      <input
        id="flix-base-url"
        type="url"
        autoComplete="off"
        spellCheck={false}
        value={baseUrl}
        onChange={(event) => setBaseUrl(event.target.value)}
        placeholder="https://flix.exemplo.com"
        disabled={busy}
      />
      <label htmlFor="flix-token">Token</label>
      <input
        id="flix-token"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        onChange={(event) => setToken(event.target.value)}
        placeholder={status?.hasToken ? "Token guardado (digite para trocar)" : "flx_…"}
        aria-describedby="flix-token-help"
        disabled={busy}
      />
      <p id="flix-token-help">
        Pegue o token no bot do Flix com /token. Ele fica cifrado pelo cofre do sistema e nunca
        volta para a tela. Ao enviar, o Agzos manda também os cookies do site (só dele) para o Flix
        entrar com o seu login.
      </p>
      {status && !status.encryption && (
        <p className="ai-error" role="alert">
          O sistema não tem cofre de senhas disponível; o token não pode ser guardado.
        </p>
      )}
      {message && (
        <p
          className={message.ok ? "settings-note" : "ai-error"}
          role={message.ok ? "status" : "alert"}
        >
          {message.text}
        </p>
      )}
      <div className="ai-key-actions">
        <Button type="submit" size="sm" disabled={busy || !baseUrl.trim() || !token.trim()}>
          <Save /> Salvar
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void test()}
          disabled={busy || !status?.configured}
        >
          <PlugZap /> Testar conexão
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void disconnect()}
          disabled={busy || !status?.hasToken}
        >
          <Unplug /> Desconectar
        </Button>
      </div>
    </form>
  );
}
