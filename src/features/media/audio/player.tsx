import {
  ChevronDown,
  ListMusic,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
  GripVertical,
  Heart,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from "react";

import { Cover } from "./cover";
import type { EngineState, MusicEngine, Track } from "./engine";
import { currentTrack, upcoming } from "./queue";
import { formatDuration, formatDurationOrDash } from "./format";
import { usePosition } from "./hooks";
import { Visualizer } from "./visualizer";

function trackLine(track: Track | null): { title: string; sub: string } {
  if (!track) return { title: "Nada tocando", sub: "Escolha uma música para começar" };
  return {
    title: track.title,
    sub: [track.artist, track.album].filter(Boolean).join(" · ") || track.name,
  };
}

/** Barra de progresso: a posição vem do canal de tempo, sem redesenhar a página. */
export function SeekBar({ engine, duration }: { engine: MusicEngine | null; duration: number }) {
  const position = usePosition(engine);
  const total = duration > 0 ? duration : 0;
  const shown = total > 0 ? Math.min(position, total) : 0;
  return (
    <div className="mx-seek">
      <span className="mx-time">{formatDuration(shown)}</span>
      <input
        type="range"
        className="mx-range"
        aria-label="Posição da música"
        aria-valuetext={`${formatDuration(shown)} de ${formatDuration(total)}`}
        min={0}
        max={total || 1}
        step={0.1}
        value={shown}
        disabled={!total || !engine}
        style={{ "--mx-fill": `${total ? (shown / total) * 100 : 0}%` } as CSSProperties}
        onChange={(event) => engine?.seek(Number(event.currentTarget.value))}
      />
      <span className="mx-time">{formatDuration(total)}</span>
    </div>
  );
}

const REPEAT_LABEL = { off: "Repetir desligado", all: "Repetir tudo", one: "Repetir uma" } as const;

/** Embaralhar, anterior, tocar, próxima e repetir: os mesmos na barra e na tela cheia. */
function Transport({ engine, state }: { engine: MusicEngine | null; state: EngineState }) {
  const { queue, track, playing } = state;
  const RepeatIcon = queue.repeat === "one" ? Repeat1 : Repeat;
  return (
    <div className="mx-controls">
      <button
        type="button"
        className={`mx-icon-btn mx-mode mx-hide-compact ${queue.shuffle ? "is-on" : ""}`}
        aria-label="Embaralhar"
        title="Embaralhar"
        aria-pressed={queue.shuffle}
        onClick={() => engine?.setShuffle(!queue.shuffle)}
      >
        <Shuffle aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mx-icon-btn mx-step"
        aria-label="Anterior"
        title="Anterior (Ctrl + ←)"
        disabled={!track}
        onClick={() => engine?.prev()}
      >
        <SkipBack aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mx-play"
        aria-label={playing ? "Pausar" : "Tocar"}
        title={playing ? "Pausar (Espaço)" : "Tocar (Espaço)"}
        disabled={!engine || (!track && !queue.order.length)}
        onClick={() => engine?.toggle()}
      >
        {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
      </button>
      <button
        type="button"
        className="mx-icon-btn mx-step"
        aria-label="Próxima"
        title="Próxima (Ctrl + →)"
        disabled={!track}
        onClick={() => engine?.next()}
      >
        <SkipForward aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`mx-icon-btn mx-mode mx-hide-compact ${queue.repeat !== "off" ? "is-on" : ""}`}
        aria-label={REPEAT_LABEL[queue.repeat]}
        title={REPEAT_LABEL[queue.repeat]}
        aria-pressed={queue.repeat !== "off"}
        onClick={() => engine?.cycleRepeat()}
      >
        <RepeatIcon aria-hidden="true" />
      </button>
    </div>
  );
}

function LikeButton({
  liked,
  disabled,
  onLike,
}: {
  liked: boolean;
  disabled: boolean;
  onLike: () => void;
}) {
  const label = liked ? "Tirar das favoritas" : "Favoritar";
  return (
    <button
      type="button"
      className={`mx-icon-btn mx-like ${liked ? "is-on" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={liked}
      disabled={disabled}
      onClick={onLike}
    >
      <Heart aria-hidden="true" />
    </button>
  );
}

function VolumeIcon({ volume, muted }: { volume: number; muted: boolean }) {
  if (muted || volume === 0) return <VolumeX aria-hidden="true" />;
  return volume < 0.5 ? <Volume1 aria-hidden="true" /> : <Volume2 aria-hidden="true" />;
}

export function NowPlaying({
  engine,
  state,
  liked,
  onLike,
  queueOpen,
  onQueue,
  onExpand,
  expanded,
}: {
  engine: MusicEngine | null;
  state: EngineState;
  liked: boolean;
  onLike: () => void;
  queueOpen: boolean;
  onQueue: () => void;
  onExpand: () => void;
  expanded: boolean;
}) {
  const track = state.track;
  const line = trackLine(track);
  return (
    <footer className="mx-bar" aria-label="Tocando agora">
      <div className="mx-bar-track">
        <button
          type="button"
          className="mx-bar-cover"
          onClick={onExpand}
          aria-label="Abrir Tocando agora"
          title="Abrir Tocando agora"
        >
          <Cover track={track} />
        </button>
        <div className="mx-bar-text">
          <strong>{line.title}</strong>
          <span>{line.sub}</span>
        </div>
        <LikeButton liked={liked} disabled={!track} onLike={onLike} />
      </div>

      <div className="mx-bar-center">
        <Transport engine={engine} state={state} />
        <SeekBar engine={engine} duration={state.duration} />
        {state.error ? (
          <p className="mx-bar-error" role="status">
            {state.error}
          </p>
        ) : null}
      </div>

      <div className="mx-bar-end">
        <div className="mx-volume mx-hide-compact">
          <button
            type="button"
            className="mx-icon-btn"
            aria-label={state.muted ? "Ativar som" : "Silenciar"}
            aria-pressed={state.muted}
            onClick={() => engine?.toggleMute()}
          >
            <VolumeIcon volume={state.volume} muted={state.muted} />
          </button>
          <input
            type="range"
            className="mx-range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.01}
            value={state.muted ? 0 : state.volume}
            style={{ "--mx-fill": `${(state.muted ? 0 : state.volume) * 100}%` } as CSSProperties}
            onChange={(event) => engine?.setVolume(Number(event.currentTarget.value))}
          />
        </div>
        <button
          type="button"
          className={`mx-icon-btn ${queueOpen ? "is-on" : ""}`}
          aria-label="Fila de reprodução"
          title="Fila de reprodução"
          aria-pressed={queueOpen}
          onClick={onQueue}
        >
          <ListMusic aria-hidden="true" />
        </button>
        <button
          type="button"
          className={`mx-icon-btn mx-hide-compact ${expanded ? "is-on" : ""}`}
          aria-label="Tocando agora"
          title="Tocando agora"
          aria-pressed={expanded}
          onClick={onExpand}
        >
          <Maximize2 aria-hidden="true" />
        </button>
      </div>
    </footer>
  );
}

/** Tocando agora: capa grande sobre a própria luz, controles completos e a próxima faixa. */
export function ExpandedView({
  engine,
  state,
  liked,
  trackOf,
  onLike,
  onClose,
}: {
  engine: MusicEngine | null;
  state: EngineState;
  liked: boolean;
  trackOf: (path: string) => Track;
  onLike: () => void;
  onClose: () => void;
}) {
  const track = state.track;
  const line = trackLine(track);
  const following = upcoming(state.queue)[0];
  const ref = useRef<HTMLElement>(null);
  // O foco entra na tela (e não num botão): Espaço continua tocando e pausando, Esc fecha.
  useEffect(() => ref.current?.focus(), []);
  return (
    <section className="mx-expanded" aria-label="Tocando agora" ref={ref} tabIndex={-1}>
      <Ambient track={track} />
      <button
        type="button"
        className="mx-icon-btn mx-expanded-close"
        aria-label="Fechar Tocando agora"
        title="Fechar (Esc)"
        onClick={onClose}
      >
        <ChevronDown aria-hidden="true" />
      </button>
      <div className="mx-expanded-body">
        <Cover track={track} className="mx-expanded-cover" />
        <div className="mx-expanded-info">
          <div className="mx-expanded-title">
            <div>
              <h2>{line.title}</h2>
              <p>{line.sub}</p>
            </div>
            <LikeButton liked={liked} disabled={!track} onLike={onLike} />
          </div>
          <Visualizer engine={engine} playing={state.playing} />
          <SeekBar engine={engine} duration={state.duration} />
          <Transport engine={engine} state={state} />
          {state.error ? (
            <p className="mx-bar-error" role="status">
              {state.error}
            </p>
          ) : null}
          {following ? (
            <button
              type="button"
              className="mx-following"
              onClick={() => engine?.jumpTo(state.queue.index + 1)}
            >
              <Cover track={trackOf(following)} className="mx-thumb" />
              <span>
                <small>A seguir</small>
                <strong>{trackOf(following).title}</strong>
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** A luz da página: a capa que está tocando, muito desfocada (ou a cor da capa desenhada). */
export function Ambient({ track }: { track: Track | null }) {
  return (
    <div className="mx-ambient" aria-hidden="true">
      {track ? <Cover key={track.path} track={track} className="mx-ambient-art" /> : null}
    </div>
  );
}

/** Fila: o que toca agora, o que vem depois (arrastar para reordenar) e limpar. */
export function QueuePanel({
  engine,
  state,
  trackOf,
  onClose,
}: {
  engine: MusicEngine | null;
  state: EngineState;
  trackOf: (path: string) => Track;
  onClose: () => void;
}) {
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const { queue } = state;
  const now = currentTrack(queue);
  const after = upcoming(queue);
  const first = queue.index + 1;

  const onDrop = (to: number) => (event: DragEvent) => {
    event.preventDefault();
    if (dragFrom === null || !engine) return;
    engine.moveInQueue(queue.index + 1 + dragFrom, queue.index + 1 + to);
    setDragFrom(null);
  };

  return (
    <aside className="mx-queue" aria-label="Fila de reprodução">
      <header className="mx-queue-head">
        <h2>Fila</h2>
        <button
          type="button"
          className="mx-link-btn"
          disabled={!after.length || !engine}
          onClick={() => engine?.clearQueueAfterCurrent()}
        >
          Limpar
        </button>
        <button
          type="button"
          className="mx-icon-btn mx-queue-close"
          aria-label="Fechar fila"
          onClick={onClose}
        >
          <ChevronDown aria-hidden="true" />
        </button>
      </header>
      {now ? (
        <div className="mx-queue-now">
          <h3>Tocando</h3>
          <QueueRow track={trackOf(now)} active />
        </div>
      ) : null}
      <h3>A seguir{after.length ? <small>{after.length}</small> : null}</h3>
      {after.length ? (
        <ol className="mx-queue-list">
          {after.map((path, offset) => (
            <li
              key={`${path}-${first + offset}`}
              draggable
              onDragStart={() => setDragFrom(offset)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={onDrop(offset)}
              className="mx-queue-item"
            >
              <GripVertical className="mx-grip" aria-hidden="true" />
              <button
                type="button"
                className="mx-queue-play"
                aria-label={`Tocar ${trackOf(path).title}`}
                onClick={() => engine?.jumpTo(first + offset)}
              >
                <QueueRow track={trackOf(path)} />
              </button>
              <button
                type="button"
                className="mx-icon-btn"
                aria-label={`Remover ${trackOf(path).title} da fila`}
                onClick={() => engine?.removeFromQueue(first + offset)}
              >
                <Trash2 aria-hidden="true" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mx-empty-line">
          Nada na fila. Toque uma pasta ou playlist para montar a fila.
        </p>
      )}
    </aside>
  );
}

function QueueRow({ track, active = false }: { track: Track; active?: boolean }) {
  return (
    <span className={`mx-queue-row ${active ? "is-active" : ""}`}>
      <Cover track={track} className="mx-thumb" />
      <span className="mx-queue-text">
        <strong>{track.title}</strong>
        <small>{track.artist ?? track.name}</small>
      </span>
      <small className="mx-dur">{formatDurationOrDash(track.duration)}</small>
    </span>
  );
}
