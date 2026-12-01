import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import type { DefaultBrowserState } from "@/features/browser/desktop-v48";

const ERRORS: Record<string, string> = {
  unsupported: "Não dá para mudar o navegador padrão nesta cópia do Agzos.",
  register_failed: "O Windows não aceitou o registro do Agzos. Tente de novo.",
  settings_failed: "Não foi possível abrir as Configurações do Windows.",
  refused: "O sistema não trocou o navegador padrão.",
  desktop_entry: "Não foi possível criar o atalho do Agzos (.desktop).",
  xdg_failed: "O xdg-settings não trocou o navegador padrão.",
};

/** Texto de como cada sistema troca o navegador padrão. */
function hintOf(platform: string): string {
  if (platform === "win32") {
    return "O Windows não deixa nenhum app se tornar padrão sozinho. O Agzos se registra e abre Configurações → Apps padrão: lá, escolha o Agzos Browser em HTTP e HTTPS (ou clique em Definir padrão).";
  }
  if (platform === "darwin") {
    return "O macOS pergunta numa janela do sistema se pode usar o Agzos Browser para abrir links.";
  }
  return "Links abertos por outros apps passam a abrir no Agzos (xdg-settings).";
}

/** 5.3: Configurações → Geral → Navegador padrão (estado e "Tornar padrão"). */
export function DefaultBrowserSetting({ desktop }: { desktop: DesktopBridge | null }) {
  const [info, setInfo] = useState<DefaultBrowserState | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void desktop?.defaultBrowserState().then(setInfo);
  }, [desktop]);

  useEffect(() => {
    refresh();
    // Volta das Configurações do sistema: o estado pode ter mudado.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  if (!desktop || !info?.enabled) return null;

  const make = () => {
    setBusy(true);
    setMessage(null);
    void desktop.makeDefaultBrowser().then((res) => {
      setBusy(false);
      if (!res.ok) setMessage(ERRORS[res.error] ?? "Não foi possível tornar o Agzos padrão.");
      else if (res.action === "settings") {
        setMessage("Abrimos Apps padrão do Windows: escolha o Agzos Browser para HTTP e HTTPS.");
      }
      refresh();
    });
  };

  const status =
    info.isDefault === true
      ? "O Agzos Browser é o seu navegador padrão."
      : info.isDefault === false
        ? "O Agzos Browser não é o navegador padrão."
        : "Não foi possível saber qual é o navegador padrão.";

  return (
    <div className="sf-body" data-testid="default-browser">
      <div className="settings-block row">
        <span>
          <strong>Navegador padrão</strong>
          <small data-state={info.isDefault ? "default" : "not-default"}>{status}</small>
        </span>
        {info.isDefault !== true && info.supported && (
          <Button variant="outline" size="sm" disabled={busy} onClick={make}>
            {busy ? "Aguarde…" : "Tornar padrão"}
          </Button>
        )}
      </div>
      {info.isDefault !== true && (
        <p className="sf-note">
          {info.supported
            ? hintOf(info.platform)
            : "Disponível no app instalado (no Linux, com o xdg-settings)."}
        </p>
      )}
      {message && (
        <p className="sf-note" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
