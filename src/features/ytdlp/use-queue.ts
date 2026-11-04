/**
 * Estado da fila e da configuração do yt-dlp na casca (5.1). O main manda a lista inteira a
 * cada mudança (todas as janelas recebem), então o hook só guarda e comanda.
 */
import { useCallback, useEffect, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";

import type { YtdlpQuality, YtdlpStatus } from "./bridge";
import type { QueueAction, QueueItem, YtdlpConfig } from "./queue-bridge";

export function useYtdlpQueue(desktop: DesktopBridge | null) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [config, setConfig] = useState<YtdlpConfig | null>(null);
  const [status, setStatus] = useState<YtdlpStatus | null>(null);

  useEffect(() => {
    if (!desktop) return;
    let alive = true;
    void desktop.ytdlpQueueList().then((list) => alive && setItems(list ?? []));
    void desktop.ytdlpConfig().then((value) => alive && setConfig(value));
    void desktop.ytdlpStatus().then((value) => alive && setStatus(value));
    const offQueue = desktop.onYtdlpQueue((payload) => setItems(payload.items));
    const offConfig = desktop.onYtdlpConfig((value) => setConfig(value));
    return () => {
      alive = false;
      offQueue();
      offConfig();
    };
  }, [desktop]);

  const act = useCallback(
    (id: string, action: QueueAction, extra: { quality?: YtdlpQuality; priority?: 0 | 1 } = {}) => {
      if (desktop) void desktop.ytdlpQueueAction({ id, action, ...extra });
    },
    [desktop],
  );

  const updateConfig = useCallback(
    async (patch: Partial<YtdlpConfig>) => {
      if (!desktop) return;
      const next = await desktop.ytdlpSetConfig(patch);
      if (next) setConfig(next);
    },
    [desktop],
  );

  return { items, config, status, act, updateConfig };
}
