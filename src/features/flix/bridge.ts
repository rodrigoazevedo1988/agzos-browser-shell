/**
 * Ponte do "Enviar ao Flix" (electron/flix.cjs via preload). O token e os cookies ficam no
 * main; a casca só manda o pedido e mostra o estado e os avisos.
 */
export type FlixStatus = {
  configured: boolean;
  baseUrl: string | null;
  hasToken: boolean;
  encryption: boolean;
};

export type FlixMode = "page" | "link" | "media";

export type FlixResult = { ok: true } | { ok: false; error?: string; message?: string };

export type FlixNotice = { text: string; kind: "info" | "ok" | "warn" };

export type DesktopFlix = {
  flixStatus(): Promise<FlixStatus | null>;
  flixConfigure(payload: {
    baseUrl: string;
    token: string;
  }): Promise<({ ok: true } & FlixStatus) | { ok: false; error: string; message: string }>;
  flixClear(): Promise<{ ok: boolean }>;
  flixTest(): Promise<FlixResult>;
  flixSend(payload: { mode: FlixMode; tabId: number; url?: string }): Promise<FlixResult>;
  flixJob(id: string): Promise<{ ok: boolean; job?: unknown; message?: string }>;
  onFlixNotice(callback: (notice: FlixNotice) => void): () => void;
  onFlixState(callback: (status: FlixStatus) => void): () => void;
};
