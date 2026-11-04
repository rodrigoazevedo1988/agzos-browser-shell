import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge, KeyBioState } from "@/features/browser/desktop";
import type { PasskeyMode } from "@/features/browser/store/state";
import { Toggle } from "@/features/ui/toggle";

const PASSKEY_HINTS: Record<PasskeyMode, string> = {
  click:
    "Recomendado: o Windows Hello e a chave de segurança só abrem depois de um clique seu. Nada de janela do sistema ao entrar numa página de login.",
  block:
    "Nenhum site consegue usar passkeys, Windows Hello nem chave de segurança. Entre com a senha (o Agzos Key preenche).",
  allow:
    "Os sites usam passkeys do sistema como no Chrome, inclusive o pedido automático ao abrir o login.",
};

/** 5.1: passkeys (WebAuthn) do sistema: Windows Hello, Touch ID e chaves de segurança. */
export function PasskeysSetting({
  value,
  onChange,
}: {
  value: PasskeyMode;
  onChange: (value: PasskeyMode) => void;
}) {
  return (
    <div className="sf-body">
      <label className="setting-row">
        <span>
          <strong>Passkeys do Windows/sistema</strong>
          <small>{PASSKEY_HINTS[value]}</small>
        </span>
        <select
          className="sf-select"
          aria-label="Passkeys do Windows/sistema"
          value={value}
          onChange={(event) => onChange(event.target.value as PasskeyMode)}
        >
          <option value="click">Só depois de um clique</option>
          <option value="block">Bloquear sempre</option>
          <option value="allow">Permitir (padrão do Chrome)</option>
        </select>
      </label>
      <p className="sf-note">A mudança vale nas próximas páginas que você abrir ou recarregar.</p>
    </div>
  );
}

const BIO_ERRORS: Record<string, string> = {
  invalid_master_password: "Senha mestra incorreta.",
  bio_cancelled: "Verificação cancelada: a biometria continua desligada.",
  bio_failed: "Não foi possível verificar sua biometria.",
  bio_unavailable: "Este computador não oferece biometria (Touch ID ou Windows Hello).",
  no_keyring: "Sem chaveiro do sistema não dá para guardar a senha com segurança.",
  not_paired: "Conecte o Agzos Key antes.",
};

/** 5.1: desbloqueio do Agzos Key por biometria. Desligado por padrão e sempre opcional. */
export function KeyBiometricSetting({ desktop }: { desktop: DesktopBridge | null }) {
  const [info, setInfo] = useState<KeyBioState | null>(null);
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!desktop) return;
    void desktop.agzosKeyBioState().then((res) => setInfo(res.ok ? res.data : null));
  }, [desktop]);

  if (!desktop) {
    return <p className="sf-note">O desbloqueio por biometria funciona no app para computador.</p>;
  }
  if (!info) return null;

  const name = info.kind === "touchid" ? "Touch ID" : "Windows Hello";
  if (!info.available) {
    return (
      <p className="sf-note">
        Desbloquear o Agzos Key com biometria precisa do Touch ID (Mac) ou do Windows Hello
        (Windows). Não há nenhum disponível neste computador.
      </p>
    );
  }

  const turnOff = () => {
    setError(null);
    setAsking(false);
    void desktop.agzosKeyBioDisable().then(() => setInfo({ ...info, enabled: false }));
  };

  const turnOn = (event: FormEvent) => {
    event.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    void desktop.agzosKeyBioEnable(password).then((res) => {
      setBusy(false);
      setPassword("");
      if (res.ok) {
        setAsking(false);
        setInfo({ ...info, enabled: true });
      } else {
        setError(BIO_ERRORS[res.error] ?? "Não foi possível ligar a biometria.");
      }
    });
  };

  return (
    <div className="sf-body">
      <Toggle
        label="Desbloquear o Agzos Key com biometria"
        hint={`Usa ${name} em vez de digitar a senha mestra. A senha continua valendo sempre; ela fica guardada só neste computador, cifrada pelo chaveiro do sistema.`}
        checked={info.enabled || asking}
        disabled={!info.keyring}
        onChange={(on) => (on ? setAsking(true) : turnOff())}
      />
      {!info.keyring && <p className="sf-note">{BIO_ERRORS["no_keyring"]}</p>}
      {asking && !info.enabled && (
        <form className="sf-rule-form" onSubmit={turnOn}>
          <input
            type="password"
            aria-label="Senha mestra do Agzos Key"
            placeholder="Digite a senha mestra para confirmar"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoFocus
          />
          <Button size="sm" type="submit" disabled={busy || !password}>
            {busy ? "Confirmando…" : "Ligar"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            onClick={() => {
              setAsking(false);
              setPassword("");
              setError(null);
            }}
          >
            Cancelar
          </Button>
        </form>
      )}
      {error && (
        <small className="form-error" role="alert">
          {error}
        </small>
      )}
    </div>
  );
}
