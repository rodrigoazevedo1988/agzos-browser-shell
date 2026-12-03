// 5.5 (bloco R, flag reader_clean): ponte da casca com electron/reader-clean.cjs.

/** Escolha do site da guia (domínio registrável) e quantos blocos a página limpa escondeu. */
export type ReaderCleanInfo = {
  enabled: boolean;
  domain: string | null;
  /** "Sempre abrir em leitura neste site". */
  reader: boolean;
  /** Página limpa ligada neste site. */
  page: boolean;
  hidden: number;
};

export type ReaderCleanTabEvent = {
  type: "reader-clean";
  id: number;
  url: string;
  info: ReaderCleanInfo;
};

export type DesktopReaderClean = {
  readerCleanGet(tabId: number): Promise<ReaderCleanInfo>;
  readerCleanSet(
    tabId: number,
    patch: { reader?: boolean; page?: boolean },
  ): Promise<ReaderCleanInfo>;
};

export const NO_READER_CLEAN: ReaderCleanInfo = {
  enabled: false,
  domain: null,
  reader: false,
  page: false,
  hidden: 0,
};

/**
 * A casca abre a leitura sozinha? Só com o site marcado ("auto"), a página legível, a guia
 * fora da leitura e se ainda não abriu (ou o usuário não saiu) nesta URL.
 */
export function shouldAutoOpen(
  event: { readable: boolean; auto?: boolean; url: string },
  state: { reading: boolean; handledUrl: string | undefined },
): boolean {
  return event.readable && event.auto === true && !state.reading && state.handledUrl !== event.url;
}
