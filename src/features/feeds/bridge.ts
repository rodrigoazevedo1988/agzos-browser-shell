// 5.4: ponte da casca com o main para feeds (electron/feeds.cjs) e calendário.

/** Item de feed sem o HTML (a lista); o conteúdo vem por `feedsContent`. */
export type FeedItem = {
  id: string;
  feedUrl: string;
  feedTitle: string;
  title: string;
  url?: string;
  published?: number;
  /** Quando o app viu o item pela primeira vez (itens sem data). */
  seenAt?: number;
  author?: string;
  image?: string;
  enclosure?: { url: string; type?: string };
  snippet?: string;
  /** 5.5.7: posição na página monitorada (0 = mais novo). */
  rank?: number;
  /** 5.5.7: já estava na página quando a assinatura foi criada. */
  baseline?: boolean;
};

export type FeedItemContent = FeedItem & { content: string };

/** Estado de cada feed no cache do main. */
export type FeedStatus = {
  title: string;
  siteUrl?: string;
  fetchedAt?: number;
  checkedAt?: number;
  error?: string;
  podcast: boolean;
  /** 5.5.6: página monitorada (sem RSS), vinda de `entry.watch === true` no cache. */
  watch?: boolean;
  /** 5.5.6: rota da última busca de uma página monitorada ("light" = HTML, "render" = navegador). */
  lastRoute?: "light" | "render";
};

export type FeedsSnapshot = { feeds: Record<string, FeedStatus>; items: FeedItem[] };

export type FeedResolveResult =
  | { ok: true; feed: { url: string; title: string; siteUrl?: string } }
  | { ok: false; error: string };

/** Feed anunciado pela página da guia (ícone na barra de endereço). */
export type PageFeed = { url: string; title?: string };

/** Item da prévia de uma página monitorada (até 5). */
export type PageWatchItem = {
  key: string;
  url?: string;
  title?: string;
  image?: string;
  text?: string;
};

export type PageWatchResult = {
  ok: boolean;
  error?: string;
  route?: "light" | "render" | string;
  items?: PageWatchItem[];
  [key: string]: unknown;
};

export type PageWatchTaught =
  | { tabId: number; selector: string; count: number; sample: { title?: string; image?: string } }
  | { tabId: number; cancel: true };

export type DesktopFeeds = {
  feedsResolve(url: string): Promise<FeedResolveResult>;
  /** 5.5.6: pré-visualiza os itens de uma página (sem RSS) com o `watch` informado. */
  pageWatchPreview(url: string, watch?: unknown): Promise<PageWatchResult>;
  pageWatchCheck(url: string): Promise<PageWatchResult>;
  /** Liga o modo "Escolher itens na página" na guia; a resposta vem em `onPageWatchTaught`. */
  pageWatchTeach(tabId: number): Promise<{ ok: boolean; token?: string; error?: string }>;
  /** Desliga o modo ensinar da guia (cancelou ou trocou de rascunho). */
  pageWatchTeachOff(tabId: number): Promise<{ ok: boolean }>;
  onPageWatchTaught(callback: (payload: PageWatchTaught) => void): () => void;
  feedsRefresh(options?: {
    urls?: string[];
    force?: boolean;
  }): Promise<{ ok: boolean; updated: number; checked?: number }>;
  feedsItems(): Promise<FeedsSnapshot>;
  feedsContent(feedUrl: string, id: string): Promise<FeedItemContent | null>;
  feedsPage(tabId: number): Promise<PageFeed[]>;
  onFeedsUpdated(callback: (payload: { at: number }) => void): () => void;
  onFeedState(callback: (payload: { tabId: number; feeds: PageFeed[] }) => void): () => void;
  calendarFetch(
    url: string,
  ): Promise<{ ok: true; url: string; text: string } | { ok: false; error: string }>;
  /** Lembrete: só a primeira janela a pedir recebe `first: true`; o aviso sai uma vez. */
  calendarNotify(payload: { key: string; title: string; body: string }): Promise<{
    first: boolean;
  }>;
};

export const FEED_ERRORS: Record<string, string> = {
  url: "Endereço inválido (só http e https).",
  network: "Sem conexão com o site.",
  timeout: "O site demorou demais para responder.",
  "too-large": "O feed é grande demais.",
  parse: "O endereço não é um feed RSS, Atom nem RDF.",
  html: "A página não é um feed.",
  "no-feed": "Nenhum feed encontrado nesta página.",
  disabled: "O leitor de feeds está desligado.",
  window: "Abra pelo navegador.",
  // 5.5.6: monitor de páginas sem RSS.
  blocked: "Abra o site numa guia uma vez e tente de novo.",
  empty: "A página mudou; escolha os itens de novo.",
  limit: "Limite de 50 páginas monitoradas.",
  rate: "Muitas checagens em pouco tempo. Tente de novo daqui a pouco.",
  render: "Não foi possível abrir a página para ler os itens.",
  http: "O site recusou a leitura da página.",
  size: "A página é grande demais.",
  "not-watched": "Esta página não está monitorada.",
};

export const feedErrorText = (error: string | undefined) =>
  !error
    ? ""
    : (FEED_ERRORS[error] ??
      (error.startsWith("http-") ? `O site respondeu ${error.slice(5)}.` : "Falha ao buscar."));
