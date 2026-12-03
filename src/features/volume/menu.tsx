import { ArrowUpRight, Volume1, Volume2, VolumeX } from "lucide-react";
import { useEffect, useState, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  VOLUME_DEFAULT,
  VOLUME_MAX,
  VOLUME_QUICK,
  clampVolume,
  volumeLabel,
  volumeLimitNote,
  type VolumeItem,
} from "./bridge";
import "./volume.css";

export type VolumeMenuProps = {
  right: number;
  top: number;
  /** Guia ativa desta janela (mesmo sem tocar). */
  current: VolumeItem | null;
  /** Outras páginas tocando som (guias de qualquer janela e PWAs). */
  others: VolumeItem[];
  onSet: (target: number, level: number) => void;
  onMute: (target: number, muted: boolean) => void;
  onRemember: (target: number, on: boolean) => void;
  onFocus: (target: number) => void;
  onClose: () => void;
};

function LevelIcon({ item }: { item: Pick<VolumeItem, "level" | "muted"> }) {
  if (item.muted || item.level === 0) return <VolumeX aria-hidden="true" />;
  return item.level < VOLUME_DEFAULT ? (
    <Volume1 aria-hidden="true" />
  ) : (
    <Volume2 aria-hidden="true" />
  );
}

/** Slider de 0 a 600 %: mostra o valor na hora e manda cada mudança (a casca limita o ritmo). */
function LevelSlider({
  item,
  label,
  onSet,
}: {
  item: VolumeItem;
  label: string;
  onSet: VolumeMenuProps["onSet"];
}) {
  const [draft, setDraft] = useState<number | null>(null);
  useEffect(() => setDraft(null), [item.level]);
  const value = draft ?? item.level;
  return (
    <input
      type="range"
      className={cn("volume-range", value > VOLUME_DEFAULT && "boost")}
      aria-label={label}
      aria-valuetext={volumeLabel(value)}
      min={0}
      max={VOLUME_MAX}
      step={5}
      value={value}
      style={{ "--volume-fill": `${(value / VOLUME_MAX) * 100}%` } as CSSProperties}
      onChange={(event) => {
        const next = clampVolume(Number(event.target.value));
        setDraft(next);
        onSet(item.contentsId, next);
      }}
    />
  );
}

function OtherRow({ item, props }: { item: VolumeItem; props: VolumeMenuProps }) {
  return (
    <li className="volume-other" data-contents={item.contentsId}>
      <div className="volume-other-head">
        <button
          type="button"
          className="volume-mute-small"
          aria-label={item.muted ? `Ativar o som de ${item.title}` : `Silenciar ${item.title}`}
          aria-pressed={item.muted}
          onClick={() => props.onMute(item.contentsId, !item.muted)}
        >
          <LevelIcon item={item} />
        </button>
        <div className="volume-other-text">
          <strong title={item.title}>{item.title}</strong>
          <small>
            {item.kind === "pwa" ? "App" : item.tabId === null ? "Outra janela" : "Guia"}
            {item.host ? ` · ${item.host}` : ""}
          </small>
        </div>
        <span className="volume-other-level">{volumeLabel(item.level)}</span>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Ir para ${item.title}`}
          title={item.kind === "pwa" ? "Ir para o app" : "Ir para a guia"}
          onClick={() => props.onFocus(item.contentsId)}
        >
          <ArrowUpRight />
        </Button>
      </div>
      <LevelSlider item={item} label={`Volume de ${item.title}`} onSet={props.onSet} />
    </li>
  );
}

/** Volume da guia (0 % a 600 %), valores rápidos, som e a lista do que está tocando. */
export function VolumeMenu(props: VolumeMenuProps) {
  const { current } = props;
  const note = current ? volumeLimitNote(current) : null;
  return (
    <aside
      className="key-panel volume-panel"
      aria-label="Volume da guia"
      style={{
        right: props.right,
        top: props.top,
        maxHeight: `calc(100vh - ${props.top}px - 12px)`,
      }}
    >
      {current ? (
        <section className="volume-current">
          <div className="volume-head">
            <button
              type="button"
              className={cn("volume-mute", current.muted && "on")}
              aria-label={current.muted ? "Ativar o som da guia" : "Silenciar a guia"}
              aria-pressed={current.muted}
              title={current.muted ? "Ativar o som" : "Silenciar"}
              onClick={() => props.onMute(current.contentsId, !current.muted)}
            >
              <LevelIcon item={current} />
            </button>
            <div className="volume-title">
              <strong title={current.title}>{current.title}</strong>
              {current.host && <small>{current.host}</small>}
            </div>
            <output className="volume-value" aria-label="Volume atual">
              {volumeLabel(current.level)}
            </output>
          </div>
          <LevelSlider item={current} label="Volume da guia" onSet={props.onSet} />
          <div className="volume-quick" role="group" aria-label="Valores rápidos">
            {VOLUME_QUICK.map((level) => (
              <button
                key={level}
                type="button"
                className={cn("volume-chip", current.level === level && "on")}
                aria-pressed={current.level === level}
                onClick={() => props.onSet(current.contentsId, level)}
              >
                {level}%
              </button>
            ))}
          </div>
          {note && (
            <p className="volume-note" role="status">
              {note}
            </p>
          )}
          <label className={cn("volume-remember", !current.canRemember && "disabled")}>
            <input
              type="checkbox"
              checked={current.remembered}
              disabled={!current.canRemember || current.level === VOLUME_DEFAULT}
              onChange={(event) => props.onRemember(current.contentsId, event.target.checked)}
            />
            <span>
              {current.canRemember
                ? `Lembrar em ${current.host}`
                : "Lembrar no site (não vale em guia anônima nem fora da web)"}
            </span>
          </label>
        </section>
      ) : (
        <p className="volume-empty">O volume vale para páginas da web.</p>
      )}
      <section className="volume-others" aria-label="Tocando agora">
        <h3>Tocando agora</h3>
        {props.others.length === 0 ? (
          <p className="volume-empty">Nenhuma outra guia está tocando som.</p>
        ) : (
          <ul>
            {props.others.map((item) => (
              <OtherRow key={item.contentsId} item={item} props={props} />
            ))}
          </ul>
        )}
      </section>
      <div className="settings-actions">
        <Button variant="ghost" size="sm" onClick={props.onClose}>
          Fechar
        </Button>
      </div>
    </aside>
  );
}
