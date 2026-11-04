/**
 * Tipos da fila, das playlists e do testador do yt-dlp (5.1). O main (electron/ytdlp-queue.cjs,
 * ytdlp-tools.cjs) é quem decide; a casca só mostra e comanda.
 */
import type { YtdlpQuality } from "./bridge";

export type QueueState = "queued" | "downloading" | "paused" | "done" | "error" | "canceled";

export type QueueItem = {
  id: string;
  url: string;
  title: string;
  quality: YtdlpQuality;
  state: QueueState;
  /** 1 = prioridade alta (sai na frente dos de prioridade normal). */
  priority: 0 | 1;
  group: string;
  groupId: string;
  order: number;
  received: number;
  total: number;
  speed: number;
  eta: number | null;
  error: string;
  path: string;
  downloadId: number | null;
  private: boolean;
  now: boolean;
};

export type YtdlpConfig = {
  maxConcurrent: number;
  playlistPage: number;
  playlistCap: number;
  /** Pasta escolhida no diálogo; vazio usa as regras de Downloads. */
  dir: string;
  quality: YtdlpQuality;
  notify: boolean;
};

export type QueueAction =
  "pause" | "resume" | "cancel" | "remove" | "retry" | "up" | "down" | "top" | "priority" | "show";

export type PlaylistEntry = {
  index: number;
  url: string;
  title: string;
  duration: number | null;
  uploader: string;
};

export type PlaylistResult = {
  ok: boolean;
  error?: string;
  message?: string;
  kind?: "playlist" | "video";
  title?: string;
  total?: number | null;
  from?: number;
  entries?: PlaylistEntry[];
  hint?: { playlist: boolean; mix: boolean };
  log?: string[];
};

export type FormatRow = {
  id: string;
  ext: string;
  resolution: string;
  height: number | null;
  fps: number | null;
  kind: string;
  vcodec: string;
  acodec: string;
  size: number | null;
  bitrate: number | null;
  protocol: string;
  note: string;
  drm: boolean;
};

export type LabOptions = {
  url: string;
  /** Usa os cookies da guia ativa. */
  cookies: boolean;
  userAgent?: string;
  referer?: string;
  tabId?: number;
};

export type TestResult = {
  ok: boolean;
  error?: string;
  errorKind?: string | null;
  message?: string;
  hint?: string;
  detail?: string;
  ms?: number;
  withCookies?: boolean;
  needsCookies?: boolean;
  drm?: boolean;
  log?: string[];
  info?: {
    extractor: string;
    title: string;
    id: string;
    uploader: string;
    duration: number | null;
    live: boolean;
    ageLimit: number;
    formats: FormatRow[];
    formatCount: number;
    drm: boolean;
  };
};

export type ChunkResult = {
  ok: boolean;
  error?: string;
  errorKind?: string | null;
  message?: string;
  hint?: string;
  mode?: "sections" | "limit";
  ms?: number;
  bytes?: number;
  speed?: number | null;
  withCookies?: boolean;
  log?: string[];
};

export type QueueAddPayload = {
  entries: { url: string; title?: string }[];
  quality?: YtdlpQuality;
  now?: boolean;
  private?: boolean;
  tabId?: number;
  group?: string;
  priority?: 0 | 1;
  noCookies?: boolean;
};

export type QuickPayload = {
  tabId: number;
  url: string;
  private: boolean;
  mode: "now" | "queue";
};

export type DesktopYtdlpQueue = {
  ytdlpConfig(): Promise<YtdlpConfig | null>;
  ytdlpSetConfig(patch: Partial<YtdlpConfig>): Promise<YtdlpConfig | null>;
  ytdlpPickDir(): Promise<{ ok: boolean; canceled?: boolean; config?: YtdlpConfig }>;
  ytdlpQueueList(): Promise<QueueItem[]>;
  ytdlpQueueAdd(
    payload: QueueAddPayload,
  ): Promise<{ ok: boolean; error?: string; ids?: string[]; rejected?: number }>;
  ytdlpQueueAction(payload: {
    id: string;
    action: QueueAction;
    quality?: YtdlpQuality;
    priority?: 0 | 1;
  }): Promise<{ ok: boolean }>;
  ytdlpQueueClear(): Promise<{ ok: boolean; count?: number }>;
  ytdlpPlaylist(payload: {
    url: string;
    from?: number;
    count?: number;
    cookies?: boolean;
    tabId?: number;
  }): Promise<PlaylistResult>;
  ytdlpTest(payload: LabOptions): Promise<TestResult>;
  ytdlpTestChunk(payload: LabOptions): Promise<ChunkResult>;
  onYtdlpQueue(callback: (payload: { items: QueueItem[] }) => void): () => void;
  onYtdlpConfig(callback: (config: YtdlpConfig) => void): () => void;
  onYtdlpNotify(
    callback: (payload: { kind: "done" | "error"; title: string; message: string }) => void,
  ): () => void;
  /** Clique direito: "Baixar agora" ou "Adicionar à fila" (sem perguntar a qualidade). */
  onYtdlpQuick(callback: (payload: QuickPayload) => void): () => void;
};
