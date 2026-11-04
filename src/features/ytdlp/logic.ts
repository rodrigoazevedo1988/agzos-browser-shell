/**
 * Regras puras da fila e do testador na casca (5.1): rótulos, tempos, agrupamento e leitura dos
 * links colados. Nada aqui fala com o main.
 */
import type { YtdlpQuality } from "./bridge";
import type { QueueItem, QueueState } from "./queue-bridge";

export const STATE_LABELS: Record<QueueState, string> = {
  queued: "Na fila",
  downloading: "Baixando",
  paused: "Pausado",
  done: "Concluído",
  error: "Falhou",
  canceled: "Cancelado",
};

export const QUALITY_LABELS: Record<YtdlpQuality, string> = {
  best: "Vídeo (melhor)",
  "1080": "Vídeo 1080p",
  "720": "Vídeo 720p",
  "audio-mp3": "Áudio (mp3)",
  "audio-m4a": "Áudio (m4a)",
};

export const QUALITIES = Object.keys(QUALITY_LABELS) as YtdlpQuality[];

export const isWaiting = (item: Pick<QueueItem, "state">) =>
  item.state === "queued" || item.state === "paused";
export const isFinished = (item: Pick<QueueItem, "state">) =>
  item.state === "done" || item.state === "error" || item.state === "canceled";

/** "1:05", "1:02:03" ou "—" (segundos). */
export function durationText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
    return "—";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function speedText(bytesPerSecond: number | null | undefined): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) return "—";
  const units = ["B/s", "KB/s", "MB/s", "GB/s"];
  let value = bytesPerSecond;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** 0 a 1, ou null quando o tamanho ainda não é conhecido. */
export function progressOfItem(
  item: Pick<QueueItem, "received" | "total" | "state">,
): number | null {
  if (item.state === "done") return 1;
  if (!item.total) return null;
  return Math.min(1, Math.max(0, item.received / item.total));
}

export type QueueRow =
  | { kind: "item"; item: QueueItem }
  | { kind: "group"; groupId: string; label: string; items: QueueItem[] };

/**
 * Lista da fila para exibir: os itens de uma playlist ficam juntos sob o rótulo dela, na
 * posição do primeiro item do grupo.
 */
export function rowsOf(items: QueueItem[]): QueueRow[] {
  const rows: QueueRow[] = [];
  const groups = new Map<string, Extract<QueueRow, { kind: "group" }>>();
  for (const item of [...items].sort((a, b) => a.order - b.order)) {
    if (!item.groupId) {
      rows.push({ kind: "item", item });
      continue;
    }
    let group = groups.get(item.groupId);
    if (!group) {
      group = { kind: "group", groupId: item.groupId, label: item.group || "Playlist", items: [] };
      groups.set(item.groupId, group);
      rows.push(group);
    }
    group.items.push(item);
  }
  return rows;
}

/** Resumo do grupo: "3 de 10 baixados · 1 com erro". */
export function groupSummaryText(items: Pick<QueueItem, "state">[]): string {
  const done = items.filter((item) => item.state === "done").length;
  const failed = items.filter((item) => item.state === "error").length;
  const text = `${done} de ${items.length} baixados`;
  return failed ? `${text} · ${failed} com erro` : text;
}

/** Links colados (um por linha, ou separados por espaço): http(s) únicos, até `max`. */
export function parseLinks(text: string, max = 200): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of text.split(/[\s,]+/)) {
    if (!/^https?:\/\//i.test(part)) continue;
    try {
      const href = new URL(part).href;
      if (seen.has(href)) continue;
      seen.add(href);
      out.push(href);
    } catch {
      // Link quebrado: fica de fora.
    }
    if (out.length >= max) break;
  }
  return out;
}

/** O link parece de playlist do YouTube (list=, /playlist, canal)? Mesma regra do main. */
export function playlistHint(url: string): { playlist: boolean; mix: boolean } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { playlist: false, mix: false };
  }
  const host = parsed.hostname.toLowerCase();
  if (!(/(^|\.)youtube\.com$/.test(host) || host === "youtu.be"))
    return { playlist: false, mix: false };
  const list = parsed.searchParams.get("list") ?? "";
  if (/^[\w-]{10,}$/.test(list)) return { playlist: true, mix: list.startsWith("RD") };
  if (
    /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/(videos|streams|shorts)\/?$/.test(
      parsed.pathname,
    )
  )
    return { playlist: true, mix: false };
  return { playlist: false, mix: false };
}

const ERROR_LABELS: Record<string, string> = {
  drm: "DRM",
  geo: "Bloqueio regional",
  outdated: "yt-dlp desatualizado",
  network: "Rede",
  offline: "Sem conexão",
  login: "Precisa de login",
  bot: "Verificação anti-robô",
  private: "Privado",
  removed: "Removido",
  rate: "Limite de pedidos",
  unsupported: "Link sem vídeo",
  timeout: "Tempo esgotado",
  spawn: "yt-dlp não abriu",
  other: "Erro",
};

export const errorKindLabel = (kind: string | null | undefined) =>
  ERROR_LABELS[kind ?? "other"] ?? "Erro";

/** Erros de IPC (testar e consultas) → texto para o usuário. */
export function labErrorText(error?: string): string {
  switch (error) {
    case "url":
      return "Cole um link http ou https.";
    case "missing":
      return "O yt-dlp não está instalado. Instale pelo menu do vídeo na barra.";
    case "off":
      return "O yt-dlp está desligado em Configurações > Recursos.";
    case "busy":
      return "Há testes demais em andamento. Espere um terminar.";
    case "referer":
      return "O Referer precisa ser um link http ou https.";
    case "user-agent":
      return "O User-Agent é inválido (até 300 caracteres, sem quebras de linha).";
    case "cap":
      return "O teto de itens da playlist foi atingido. Aumente em Limites.";
    case "window":
      return "Janela não reconhecida.";
    default:
      return "";
  }
}

export function queueAddErrorText(error?: string): string {
  switch (error) {
    case "quality":
      return "Essa qualidade não existe.";
    case "url":
      return "Nenhum link válido (só http e https).";
    case "full":
      return "A fila está cheia (500 itens). Limpe os concluídos.";
    case "duplicate":
      return "Esses links já estão na fila.";
    default:
      return "Não foi possível adicionar à fila.";
  }
}

/** Pedido de abrir uma playlist no gerenciador (menu do vídeo, clique direito). */
let pendingPlaylist: string | null = null;
const pendingListeners = new Set<() => void>();
export function requestPlaylist(url: string) {
  pendingPlaylist = url;
  for (const listener of pendingListeners) listener();
}
export function takePendingPlaylist(): string | null {
  const url = pendingPlaylist;
  pendingPlaylist = null;
  return url;
}
export function onPendingPlaylist(listener: () => void): () => void {
  pendingListeners.add(listener);
  return () => pendingListeners.delete(listener);
}
