import { X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlags } from "@/features/browser/desktop-v48";
import { Toggle } from "@/features/ui/toggle";

/**
 * 5.4.0: Configurações › Privacidade › "Ocultar avisos de cookies" (flag `cookie_notices`).
 * A opção nasce desligada: a lista anti-aviso esconde banners e, em alguns sites, clica em
 * "rejeitar" por você (scriptlets do uBO); isso pode travar a rolagem ou o conteúdo de um
 * site, então quem liga é o usuário, como no Vivaldi.
 */
export function CookieNoticesSettings({
  desktop,
  enabled,
  hosts,
  onEnabled,
  onShowAgain,
}: {
  desktop: DesktopBridge | null;
  enabled: boolean;
  hosts: readonly string[];
  onEnabled: (value: boolean) => void;
  /** Tira o site das exceções (volta a ocultar lá). */
  onShowAgain: (host: string) => void;
}) {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then(setFlags);
    return desktop.onFeatureFlags(setFlags);
  }, [desktop]);
  if (!desktop) {
    return (
      <div className="settings-block">
        <strong>Ocultar avisos de cookies</strong>
        <small>Disponível no app para computador.</small>
      </div>
    );
  }
  const flagOn = flags?.cookie_notices ?? true;
  return (
    <div className="settings-block" data-testid="cookie-notices-settings">
      <Toggle
        label="Ocultar avisos de cookies"
        hint={
          flagOn
            ? "Esconde os banners de consentimento de cookies, mesmo com o bloqueador desligado. Desligue por site no cadeado da barra de endereço."
            : "Recurso desligado em Recursos (flag cookie_notices)."
        }
        checked={flagOn && enabled}
        disabled={!flagOn}
        onChange={onEnabled}
      />
      {flagOn && enabled && hosts.length > 0 && (
        <>
          <small>Sites onde os avisos aparecem:</small>
          <ul className="settings-list">
            {hosts.map((host) => (
              <li key={host}>
                <span>{host}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Voltar a ocultar avisos de cookies em ${host}`}
                  onClick={() => onShowAgain(host)}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
