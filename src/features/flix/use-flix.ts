/**
 * "Enviar ao Flix" na casca: guarda se o Flix está configurado (os comandos flix.* somem ou
 * avisam sem isso) e mostra os avisos do main (envio, resultado da importação).
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";

import type { FlixMode } from "./bridge";

export function useFlixShell({
  desktop,
  setNotice,
}: {
  desktop: DesktopBridge | null;
  setNotice: (text: string) => void;
}) {
  const [configured, setConfigured] = useState(false);
  const configuredRef = useRef(false);
  configuredRef.current = configured;

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void desktop
      .flixStatus()
      .then((status) => alive && setConfigured(Boolean(status?.configured)))
      .catch(() => undefined);
    const offState = desktop.onFlixState((status) => setConfigured(status.configured));
    const offNotice = desktop.onFlixNotice((notice) => setNotice(notice.text));
    return () => {
      alive = false;
      offState();
      offNotice();
    };
  }, [desktop, setNotice]);

  const send = useCallback(
    (tabId: number, mode: FlixMode) => {
      if (!desktop) return;
      if (!configuredRef.current) {
        setNotice("Configure o Flix em Configurações > Ferramentas.");
        return;
      }
      void desktop
        .flixSend({ mode, tabId })
        .then((result) => {
          if (!result.ok && result.message) setNotice(`⚠️ ${result.message}`);
        })
        .catch(() => setNotice("⚠️ Não foi possível enviar ao Flix."));
    },
    [desktop, setNotice],
  );

  return { configured, send };
}
