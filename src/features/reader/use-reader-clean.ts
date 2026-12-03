import { useCallback, useEffect, useRef, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";

import { NO_READER_CLEAN, shouldAutoOpen, type ReaderCleanInfo } from "./bridge";

/**
 * 5.5 (flag reader_clean): estado da leitura limpa na casca. Guarda a escolha do site de
 * cada guia (vinda do main por `reader-clean`), abre a leitura sozinha quando o site está
 * marcado e a página é um artigo, e liga/desliga a página limpa e a leitura automática.
 */
export function useReaderClean({
  desktop,
  enabled,
  activeTabId,
  isReading,
  openReader,
  notice,
}: {
  desktop: DesktopBridge | null;
  enabled: boolean;
  activeTabId: number;
  isReading: (tabId: number) => boolean;
  openReader: (tabId: number) => void;
  notice: (text: string) => void;
}) {
  const [infos, setInfos] = useState<Record<number, ReaderCleanInfo>>({});
  // Última URL em que a leitura automática já agiu por guia (sair não reabre).
  const handled = useRef<Record<number, string>>({});
  const live = useRef({ isReading, openReader, enabled });
  live.current = { isReading, openReader, enabled };

  useEffect(() => {
    if (!desktop) return;
    return desktop.onTabEvent((event) => {
      if (event.type === "reader-clean") {
        setInfos((current) => ({ ...current, [event.id]: event.info }));
      } else if (event.type === "readable") {
        const { isReading: reading, openReader: open, enabled: on } = live.current;
        if (!on) return;
        if (
          shouldAutoOpen(event, {
            reading: reading(event.id),
            handledUrl: handled.current[event.id],
          })
        ) {
          handled.current[event.id] = event.url;
          open(event.id);
        }
      }
    });
  }, [desktop]);

  // Guia ativa nova: pergunta ao main (o evento pode ter vindo antes da casca montar).
  useEffect(() => {
    if (!desktop || !enabled) return;
    let alive = true;
    void desktop
      .readerCleanGet(activeTabId)
      .then((info) => {
        if (alive) setInfos((current) => ({ ...current, [activeTabId]: info }));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [desktop, enabled, activeTabId]);

  const infoOf = useCallback(
    (tabId: number): ReaderCleanInfo =>
      enabled ? (infos[tabId] ?? NO_READER_CLEAN) : NO_READER_CLEAN,
    [enabled, infos],
  );

  const set = useCallback(
    async (tabId: number, patch: { reader?: boolean; page?: boolean }) => {
      if (!desktop || !enabled) return null;
      const info = await desktop.readerCleanSet(tabId, patch).catch(() => null);
      if (info) setInfos((current) => ({ ...current, [tabId]: info }));
      return info;
    },
    [desktop, enabled],
  );

  const togglePage = useCallback(
    async (tabId: number) => {
      if (!desktop || !enabled) return;
      const before = infos[tabId] ?? (await desktop.readerCleanGet(tabId).catch(() => null));
      if (!before?.domain) {
        notice("A página limpa funciona em sites: abra uma notícia e tente de novo.");
        return;
      }
      const info = await set(tabId, { page: !before.page });
      if (!info) return;
      notice(
        info.page
          ? `Página limpa ligada em ${info.domain}: anúncios e distrações ficam escondidos.`
          : `Página limpa desligada em ${info.domain}.`,
      );
    },
    [desktop, enabled, infos, notice, set],
  );

  const toggleAuto = useCallback(
    async (tabId: number) => {
      const before = infos[tabId];
      if (!before?.domain) return;
      handled.current[tabId] = "";
      const info = await set(tabId, { reader: !before.reader });
      if (!info) return;
      notice(
        info.reader
          ? `Artigos de ${info.domain} vão abrir direto no modo leitura.`
          : `Artigos de ${info.domain} voltam a abrir normalmente.`,
      );
    },
    [infos, notice, set],
  );

  return { infoOf, togglePage, toggleAuto };
}
