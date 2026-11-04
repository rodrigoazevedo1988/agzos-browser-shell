import {
  ArrowDown,
  ArrowUp,
  ChevronsUp,
  ClipboardCopy,
  FolderOpen,
  ListVideo,
  Pause,
  Play,
  RotateCcw,
  Star,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import { cn } from "@/lib/utils";

import type { YtdlpQuality } from "./bridge";
import { LabPanel } from "./lab-panel";
import {
  QUALITIES,
  QUALITY_LABELS,
  STATE_LABELS,
  durationText,
  groupSummaryText,
  isFinished,
  isWaiting,
  onPendingPlaylist,
  parseLinks,
  progressOfItem,
  queueAddErrorText,
  rowsOf,
  speedText,
  takePendingPlaylist,
} from "./logic";
import { PlaylistPanel } from "./playlist-panel";
import type { QueueItem } from "./queue-bridge";
import { useYtdlpQueue } from "./use-queue";
import "./ytdlp.css";

type Tab = "queue" | "playlist" | "test" | "limits";

const TABS: { id: Tab; label: string }[] = [
  { id: "queue", label: "Fila" },
  { id: "playlist", label: "Playlist" },
  { id: "test", label: "Testar link" },
  { id: "limits", label: "Limites e pasta" },
];

/**
 * Seção de vídeos (yt-dlp) do gerenciador agzos://downloads (5.1): fila com pausa e ordem,
 * playlists, testador de link e limites. Só aparece no app, com o recurso ligado.
 */
export function YtdlpSection({
  desktop,
  onNotice,
}: {
  desktop: DesktopBridge | null;
  onNotice: (text: string) => void;
}) {
  const queue = useYtdlpQueue(desktop);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("queue");
  const [playlistUrl, setPlaylistUrl] = useState("");

  // Menu do vídeo / clique direito em link de playlist: abre direto na aba Playlist.
  useEffect(() => {
    const take = () => {
      const url = takePendingPlaylist();
      if (!url) return;
      setPlaylistUrl(url);
      setTab("playlist");
      setOpen(true);
    };
    take();
    return onPendingPlaylist(take);
  }, []);

  const active = queue.items.filter((item) => !isFinished(item)).length;
  // A fila aparece sozinha quando há algo nela.
  useEffect(() => {
    if (active > 0) setOpen(true);
  }, [active > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!desktop || (queue.status && !queue.status.enabled)) return null;

  return (
    <section className="yq" aria-label="Vídeos com yt-dlp">
      <button
        type="button"
        className="yq-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ListVideo aria-hidden="true" />
        <strong>Vídeos (yt-dlp)</strong>
        <small>
          {active ? `${active} na fila ou baixando` : "fila, playlists e testador de link"}
        </small>
      </button>
      {open && (
        <div className="yq-body">
          <div className="dm-chips" role="tablist" aria-label="Vídeos com yt-dlp">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={cn("dm-chip", tab === item.id && "on")}
                onClick={() => setTab(item.id)}
              >
                {item.label}
                {item.id === "queue" && <small>{queue.items.length}</small>}
              </button>
            ))}
          </div>
          {!queue.status?.binary && queue.status && (
            <p className="yq-note" role="status">
              O yt-dlp não está instalado. Use o botão de vídeo da barra de endereço para instalar a
              versão oficial.
            </p>
          )}
          {tab === "queue" && (
            <QueueTab
              desktop={desktop}
              queue={queue}
              onNotice={onNotice}
              onPlaylist={(url) => {
                setPlaylistUrl(url);
                setTab("playlist");
              }}
            />
          )}
          {tab === "playlist" && (
            <PlaylistPanel
              desktop={desktop}
              config={queue.config}
              initialUrl={playlistUrl}
              onNotice={onNotice}
              onQueued={() => setTab("queue")}
            />
          )}
          {tab === "test" && <LabPanel desktop={desktop} onNotice={onNotice} />}
          {tab === "limits" && <LimitsTab desktop={desktop} queue={queue} />}
        </div>
      )}
    </section>
  );
}

type Queue = ReturnType<typeof useYtdlpQueue>;

function QueueTab({
  desktop,
  queue,
  onNotice,
  onPlaylist,
}: {
  desktop: DesktopBridge;
  queue: Queue;
  onNotice: (text: string) => void;
  onPlaylist: (url: string) => void;
}) {
  const [text, setText] = useState("");
  const [quality, setQuality] = useState<YtdlpQuality | null>(null);
  const rows = useMemo(() => rowsOf(queue.items), [queue.items]);
  const chosen = quality ?? queue.config?.quality ?? "best";

  const add = async () => {
    const links = parseLinks(text);
    if (!links.length) {
      onNotice("Cole links http ou https, um por linha.");
      return;
    }
    const result = await desktop.ytdlpQueueAdd({
      entries: links.map((url) => ({ url })),
      quality: chosen,
    });
    if (!result.ok) {
      onNotice(queueAddErrorText(result.error));
      return;
    }
    setText("");
    onNotice(
      result.rejected
        ? `${result.ids?.length ?? 0} adicionados; ${result.rejected} repetidos ou inválidos ficaram de fora.`
        : "Adicionado à fila.",
    );
  };

  return (
    <div className="yq-pane">
      <div className="yq-add">
        <textarea
          value={text}
          rows={2}
          placeholder="Cole links de vídeo (um por linha)"
          aria-label="Links para a fila"
          onChange={(event) => setText(event.target.value)}
        />
        <div className="yq-row">
          <select
            value={chosen}
            aria-label="Qualidade"
            onChange={(event) => setQuality(event.target.value as YtdlpQuality)}
          >
            {QUALITIES.map((key) => (
              <option key={key} value={key}>
                {QUALITY_LABELS[key]}
              </option>
            ))}
          </select>
          <Button size="sm" disabled={!text.trim()} onClick={() => void add()}>
            Adicionar à fila
          </Button>
          {parseLinks(text).length === 1 && /list=|\/playlist|\/@/.test(text) && (
            <Button variant="outline" size="sm" onClick={() => onPlaylist(parseLinks(text)[0]!)}>
              Abrir como playlist
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!queue.items.some(isFinished)}
            onClick={() => void desktop.ytdlpQueueClear()}
          >
            <Trash2 /> Limpar concluídos
          </Button>
        </div>
      </div>
      {rows.length === 0 && <p className="yq-note">A fila está vazia.</p>}
      <ul className="yq-list" aria-label="Fila de downloads de vídeo">
        {rows.map((row) =>
          row.kind === "item" ? (
            <ItemRow
              key={row.item.id}
              item={row.item}
              queue={queue}
              desktop={desktop}
              onNotice={onNotice}
            />
          ) : (
            <li key={row.groupId} className="yq-group">
              <div className="yq-group-head">
                <ListVideo aria-hidden="true" />
                <strong>{row.label}</strong>
                <small>{groupSummaryText(row.items)}</small>
              </div>
              <ul>
                {row.items.map((item) => (
                  <ItemRow
                    key={item.id}
                    item={item}
                    queue={queue}
                    desktop={desktop}
                    onNotice={onNotice}
                  />
                ))}
              </ul>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

function ItemRow({
  item,
  queue,
  desktop,
  onNotice,
}: {
  item: QueueItem;
  queue: Queue;
  desktop: DesktopBridge;
  onNotice: (text: string) => void;
}) {
  const [retrying, setRetrying] = useState(false);
  const progress = progressOfItem(item);
  const waiting = isWaiting(item);
  const running = item.state === "downloading";
  return (
    <li className={cn("yq-item", `is-${item.state}`)} data-state={item.state} data-id={item.id}>
      <div className="yq-title">
        <strong title={item.title}>{item.title}</strong>
        <small title={item.url}>
          {STATE_LABELS[item.state]}
          {item.priority === 1 ? " · prioridade" : ""}
          {" · "}
          {QUALITY_LABELS[item.quality]}
          {item.private ? " · anônimo" : ""}
          {running && item.speed ? ` · ${speedText(item.speed)}` : ""}
          {running && item.eta ? ` · falta ${durationText(item.eta)}` : ""}
          {item.state === "error" && item.error ? ` · ${item.error}` : ""}
        </small>
        {(running || item.state === "paused") && (
          <span
            className={cn("download-progress", progress === null && "indeterminate")}
            role="progressbar"
            aria-label={`Progresso de ${item.title}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
          >
            <i style={{ width: `${Math.round((progress ?? 0.3) * 100)}%` }} />
          </span>
        )}
        {retrying && (
          <span className="yq-retry">
            <select
              aria-label="Qualidade da nova tentativa"
              defaultValue={item.quality}
              onChange={(event) => {
                queue.act(item.id, "retry", { quality: event.target.value as YtdlpQuality });
                setRetrying(false);
              }}
            >
              {QUALITIES.map((key) => (
                <option key={key} value={key}>
                  {QUALITY_LABELS[key]}
                </option>
              ))}
            </select>
            <Button variant="ghost" size="sm" onClick={() => setRetrying(false)}>
              Cancelar
            </Button>
          </span>
        )}
      </div>
      <div className="yq-actions">
        {running && (
          <Icon icon={Pause} label="Pausar" onClick={() => queue.act(item.id, "pause")} />
        )}
        {item.state === "queued" && (
          <Icon icon={Pause} label="Pausar" onClick={() => queue.act(item.id, "pause")} />
        )}
        {item.state === "paused" && (
          <Icon icon={Play} label="Retomar" onClick={() => queue.act(item.id, "resume")} />
        )}
        {waiting && (
          <>
            <Icon icon={ChevronsUp} label="Para o topo" onClick={() => queue.act(item.id, "top")} />
            <Icon icon={ArrowUp} label="Subir" onClick={() => queue.act(item.id, "up")} />
            <Icon icon={ArrowDown} label="Descer" onClick={() => queue.act(item.id, "down")} />
            <Icon
              icon={Star}
              label={item.priority === 1 ? "Tirar a prioridade" : "Dar prioridade"}
              pressed={item.priority === 1}
              onClick={() =>
                queue.act(item.id, "priority", { priority: item.priority === 1 ? 0 : 1 })
              }
            />
          </>
        )}
        {isFinished(item) && (
          <Icon
            icon={RotateCcw}
            label="Tentar de novo (outra qualidade…)"
            onClick={() => setRetrying(!retrying)}
          />
        )}
        {item.state === "error" && (
          <Icon
            icon={RotateCcw}
            label="Tentar de novo igual"
            onClick={() => queue.act(item.id, "retry")}
          />
        )}
        {running && <Icon icon={X} label="Cancelar" onClick={() => queue.act(item.id, "cancel")} />}
        {waiting && <Icon icon={X} label="Cancelar" onClick={() => queue.act(item.id, "cancel")} />}
        <Icon icon={FolderOpen} label="Abrir a pasta" onClick={() => queue.act(item.id, "show")} />
        <Icon
          icon={ClipboardCopy}
          label="Copiar o link"
          onClick={() =>
            void desktop.clipboardWrite(item.url).then(() => onNotice("Link copiado."))
          }
        />
        {item.downloadId !== null && (
          <Icon
            icon={ClipboardCopy}
            label="Copiar detalhes"
            onClick={() =>
              void desktop.ytdlpDetails(item.downloadId!).then((text) => {
                if (!text)
                  return onNotice("Os detalhes deste download não estão mais disponíveis.");
                void desktop.clipboardWrite(text).then(() => onNotice("Detalhes copiados."));
              })
            }
          />
        )}
        <Icon icon={Trash2} label="Tirar da fila" onClick={() => queue.act(item.id, "remove")} />
      </div>
    </li>
  );
}

function Icon({
  icon: Glyph,
  label,
  onClick,
  pressed,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <Button
      variant={pressed ? "default" : "ghost"}
      size="icon"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <Glyph />
    </Button>
  );
}

function LimitsTab({ desktop, queue }: { desktop: DesktopBridge; queue: Queue }) {
  const { config } = queue;
  if (!config) return <p className="yq-note">Carregando…</p>;
  return (
    <div className="yq-pane yq-limits">
      <label>
        Downloads ao mesmo tempo
        <select
          value={config.maxConcurrent}
          onChange={(event) =>
            void queue.updateConfig({ maxConcurrent: Number(event.target.value) })
          }
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        Qualidade padrão (menu e clique direito)
        <select
          value={config.quality}
          onChange={(event) =>
            void queue.updateConfig({ quality: event.target.value as YtdlpQuality })
          }
        >
          {QUALITIES.map((key) => (
            <option key={key} value={key}>
              {QUALITY_LABELS[key]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Playlist: itens por página
        <input
          type="number"
          min={10}
          max={200}
          value={config.playlistPage}
          onChange={(event) =>
            void queue.updateConfig({ playlistPage: Number(event.target.value) })
          }
        />
      </label>
      <label>
        Playlist: máximo de itens carregados
        <input
          type="number"
          min={10}
          max={2000}
          value={config.playlistCap}
          onChange={(event) => void queue.updateConfig({ playlistCap: Number(event.target.value) })}
        />
      </label>
      <label className="yq-check">
        <input
          type="checkbox"
          checked={config.notify}
          onChange={(event) => void queue.updateConfig({ notify: event.target.checked })}
        />
        Avisar quando um download terminar ou falhar
      </label>
      <div className="yq-row">
        <span className="yq-dir" title={config.dir}>
          Pasta: {config.dir || "regras de Downloads (por tipo)"}
        </span>
        <Button variant="outline" size="sm" onClick={() => void desktop.ytdlpPickDir()}>
          <FolderOpen /> Escolher pasta…
        </Button>
        {config.dir && (
          <Button variant="ghost" size="sm" onClick={() => void queue.updateConfig({ dir: "" })}>
            Usar as regras
          </Button>
        )}
      </div>
    </div>
  );
}
