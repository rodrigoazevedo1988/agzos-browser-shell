import {
  Check,
  Clipboard,
  Cloud,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  Unplug,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import type { AccountBridge, AccountDevice, AccountState, AccountSyncState } from "./bridge";

const failureText = (error?: string) => error || "Não foi possível concluir. Tente de novo.";

export function AccountSync({
  bridge,
  state,
  onNotice,
}: {
  bridge: AccountBridge;
  state: AccountState;
  onNotice: (text: string) => void;
}) {
  const [sync, setSync] = useState<AccountSyncState | null>(state.sync ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newCode, setNewCode] = useState("");
  const [codeMode, setCodeMode] = useState<"activate" | "shown" | "rotated">("shown");
  const [joining, setJoining] = useState(false);
  const [enteredCode, setEnteredCode] = useState("");
  const [revealPassword, setRevealPassword] = useState("");
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [lostPassword, setLostPassword] = useState("");
  const [showLost, setShowLost] = useState(false);
  const [devices, setDevices] = useState<AccountDevice[]>([]);

  const refresh = useCallback(async () => {
    const next = await bridge.syncState();
    if (next) setSync(next);
    if (next?.active) {
      const result = await bridge.syncDevices();
      if (result.ok) setDevices(result.devices);
    } else setDevices([]);
  }, [bridge]);

  useEffect(() => {
    void refresh();
    return () => {
      // Se a tela fechar, o texto sai do estado React e o main limpa a área de
      // transferência somente se ela ainda contiver o código que o app copiou.
      void bridge.syncClearCodeClipboard();
    };
  }, [bridge, refresh]);

  function closeCode() {
    setNewCode("");
    setRevealPassword("");
    void bridge.syncClearCodeClipboard();
  }

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch {
      setError("Não foi possível concluir. Confira a conexão e tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function beginActivation() {
    await run(async () => {
      const result = await bridge.syncGenerate();
      if (!result.ok) {
        setError(failureText(result.error));
        return;
      }
      setCodeMode("activate");
      setNewCode(result.code);
    });
  }

  async function activate(code: string, join: boolean) {
    await run(async () => {
      const result = await bridge.syncActivate(code, join);
      if (!result.ok) {
        setError(failureText(result.error));
        return;
      }
      setNewCode("");
      setEnteredCode("");
      setJoining(false);
      await refresh();
      onNotice(join ? "Código conectado e cofre sincronizado." : "Sincronização ativada.");
    });
  }

  async function showCode(password?: string) {
    await run(async () => {
      const result = await bridge.syncDisplayCode(password);
      if (!result.ok) {
        if (result.code === "password-required") setPasswordRequired(true);
        else setError(failureText(result.error));
        return;
      }
      setPasswordRequired(false);
      setRevealPassword("");
      setCodeMode("shown");
      setNewCode(result.code);
    });
  }

  async function rotateCode() {
    await run(async () => {
      const result = await bridge.syncRegenerate();
      if (!result.ok || !result.code) {
        setError(failureText(result.error));
        await refresh();
        return;
      }
      setCodeMode("rotated");
      setNewCode(result.code);
      await refresh();
    });
  }

  async function syncNow() {
    await run(async () => {
      const result = await bridge.syncNow();
      if (!result.ok) {
        setError(failureText(result.error));
        await refresh();
        return;
      }
      await refresh();
      onNotice("Sincronização concluída.");
    });
  }

  const date = sync?.lastSyncAt
    ? new Date(sync.lastSyncAt).toLocaleString()
    : "Ainda não sincronizado";

  return (
    <>
      <h2 className="acct-title">Sincronização de IA</h2>
      <section className="acct-card acct-sync-card">
        <div className="acct-brand-mark" aria-hidden="true">
          <Cloud />
        </div>
        <h3>Chaves de IA protegidas por criptografia ponta a ponta</h3>
        <p className="acct-muted">
          O código de sincronização é a chave do cofre. Guarde-o em um lugar seguro: a Conta Agzos
          não consegue recuperá-lo.
        </p>
        {sync?.accountChangePending && (
          <div className="acct-sync-warning" role="alert">
            <strong>Esta conta é diferente da última usada neste computador.</strong>
            <p>
              As chaves locais não serão enviadas até você decidir se quer mantê-las nesta conta.
            </p>
            <div className="acct-row">
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await bridge.syncAccountChange(true);
                    await refresh();
                  })
                }
              >
                Manter chaves neste aparelho
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await bridge.syncAccountChange(false);
                    await refresh();
                  })
                }
              >
                <Trash2 /> Apagar chaves locais
              </Button>
            </div>
          </div>
        )}
        {!sync?.hasCode ? (
          <>
            <div className="acct-row">
              <Button
                type="button"
                disabled={busy || sync?.accountChangePending}
                onClick={() => void beginActivation()}
              >
                <KeyRound /> Ativar sincronização
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || sync?.accountChangePending}
                onClick={() => setJoining(true)}
              >
                <Plus /> Já tenho um código
              </Button>
            </div>
            {joining && (
              <form
                className="acct-sync-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void activate(enteredCode, true);
                }}
              >
                <label className="acct-field">
                  <span>Código de sincronização</span>
                  <Input
                    autoComplete="off"
                    spellCheck={false}
                    value={enteredCode}
                    onChange={(event) => setEnteredCode(event.target.value)}
                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
                    disabled={busy}
                  />
                </label>
                <div className="acct-row">
                  <Button type="submit" disabled={busy || !enteredCode.trim()}>
                    {busy ? <Loader2 className="spin" /> : <Check />} Conectar código
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      setJoining(false);
                      setEnteredCode("");
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
          </>
        ) : (
          <>
            <div className="acct-sync-status">
              <Shield aria-hidden="true" />
              <div>
                <strong>{sync.active ? "Sincronização ativa" : "Sincronização pausada"}</strong>
                <span>Última sincronização: {date}</span>
              </div>
            </div>
            <div className="acct-row">
              <Button type="button" disabled={busy || !sync.active} onClick={() => void syncNow()}>
                <RefreshCw /> Sincronizar agora
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !sync.active}
                onClick={() => void showCode()}
              >
                <KeyRound /> Ver código
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !sync.active}
                onClick={() => void rotateCode()}
              >
                <RefreshCw /> Gerar novo código
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setShowLost((value) => !value)}
              >
                <Trash2 /> Perdi o código
              </Button>
            </div>
            {showLost && (
              <form
                className="acct-sync-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const result = await bridge.syncLostCode(lostPassword);
                    if (!result.ok) {
                      setError(failureText(result.error));
                      return;
                    }
                    setLostPassword("");
                    setShowLost(false);
                    await refresh();
                    onNotice("Cofre removido. Suas chaves locais foram mantidas.");
                  });
                }}
              >
                <p className="acct-warn">
                  Isso apaga o cofre da conta. Depois você poderá ativar um código novo; as chaves
                  deste computador ficam aqui.
                </p>
                <label className="acct-field">
                  <span>Senha da Conta Agzos</span>
                  <Input
                    type="password"
                    autoComplete="current-password"
                    value={lostPassword}
                    onChange={(event) => setLostPassword(event.target.value)}
                    disabled={busy}
                  />
                </label>
                <Button type="submit" variant="destructive" disabled={busy || !lostPassword}>
                  Apagar cofre e perder o código
                </Button>
              </form>
            )}
          </>
        )}
        {error && (
          <p className="acct-error" role="alert">
            {error}
          </p>
        )}
      </section>

      {newCode && (
        <section
          className="acct-card acct-sync-code"
          role="dialog"
          aria-label="Código de sincronização"
        >
          <div className="acct-row acct-sync-code-head">
            <h3>
              {codeMode === "activate"
                ? "Guarde este código"
                : codeMode === "rotated"
                  ? "Novo código de sincronização"
                  : "Código de sincronização"}
            </h3>
            <Button type="button" variant="ghost" aria-label="Fechar código" onClick={closeCode}>
              Fechar
            </Button>
          </div>
          <code>{newCode}</code>
          <p className="acct-warn">
            Quem tiver este código poderá abrir uma cópia das suas chaves de IA. Não compartilhe com
            ninguém.
          </p>
          <div className="acct-row">
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void bridge
                  .syncCopyCode()
                  .then((result) => !result.ok && setError(failureText(result.error)))
              }
            >
              <Clipboard /> Copiar código
            </Button>
            {codeMode === "activate" && (
              <Button type="button" disabled={busy} onClick={() => void activate(newCode, false)}>
                <Check /> Já guardei, ativar
              </Button>
            )}
          </div>
        </section>
      )}

      {passwordRequired && (
        <section
          className="acct-card acct-sync-form"
          role="dialog"
          aria-label="Confirmar senha da conta"
        >
          <h3>Confirme sua senha da Conta Agzos</h3>
          <p className="acct-muted">
            Este computador não tem Touch ID ou Windows Hello configurado.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void showCode(revealPassword);
            }}
          >
            <label className="acct-field">
              <span>Senha</span>
              <Input
                type="password"
                autoComplete="current-password"
                value={revealPassword}
                onChange={(event) => setRevealPassword(event.target.value)}
                disabled={busy}
              />
            </label>
            <div className="acct-row">
              <Button type="submit" disabled={busy || !revealPassword}>
                {busy ? <Loader2 className="spin" /> : <KeyRound />} Confirmar
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setPasswordRequired(false);
                  setRevealPassword("");
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </section>
      )}

      {sync?.active && devices.length > 0 && (
        <section className="acct-card acct-sync-devices">
          <h3>Aparelhos conectados</h3>
          {devices.map((device) => (
            <div className="acct-sync-device" key={device.id}>
              <div>
                <strong>
                  {device.label || "Agzos Browser"}
                  {device.current ? " · Este aparelho" : ""}
                </strong>
                <span>
                  {device.createdAt
                    ? `Conectado em ${new Date(device.createdAt).toLocaleDateString()}`
                    : ""}
                </span>
              </div>
              {!device.current && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const result = await bridge.syncRevokeDevice(device.id);
                      if (!result.ok) setError(failureText(result.error));
                      else await refresh();
                    })
                  }
                >
                  <Unplug /> Desconectar
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
