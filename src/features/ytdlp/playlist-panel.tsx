import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";

import type { YtdlpQuality } from "./bridge";
import {
  QUALITIES,
  QUALITY_LABELS,
  durationText,
  labErrorText,
  playlistHint,
  queueAddErrorText,
} from "./logic";
import type { PlaylistEntry, YtdlpConfig } from "./queue-bridge";

/**
 * Playlists (5.1): carrega a lista aos poucos (--flat-playlist, uma página por vez, até o teto
 * da configuração), deixa escolher os vídeos e põe cada um na fila como item próprio, sob o
 * nome da playlist.
 */
export function PlaylistPanel({
  desktop,
  config,
  initialUrl,
  onNotice,
  onQueued,
}: {
  desktop: DesktopBridge;
  config: YtdlpConfig | null;
  initialUrl: string;
  onNotice: (text: string) => void;
  onQueued: () => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [total, setTotal] = useState<number | null>(null);
  const [entries, setEntries] = useState<PlaylistEntry[]>([]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [quality, setQuality] = useState<YtdlpQuality | null>(null);
  const [exhausted, setExhausted] = useState(false);
  const [mix, setMix] = useState(false);
  const cap = config?.playlistCap ?? 300;
  const page = config?.playlistPage ?? 50;
  const chosen = quality ?? config?.quality ?? "best";

  useEffect(() => {
    if (initialUrl) setUrl(initialUrl);
  }, [initialUrl]);

  const load = async (more: boolean) => {
    if (!url.trim()) return;
    setLoading(true);
    setError("");
    const from = more ? entries.length + 1 : 1;
    try {
      const result = await desktop.ytdlpPlaylist({ url: url.trim(), from, count: page });
      if (!result.ok) {
        setError(result.message || labErrorText(result.error) || "Não foi possível ler a lista.");
        return;
      }
      if (result.kind === "video") {
        setError("Este link é um vídeo só, não uma playlist. Use a fila ou o menu da barra.");
        return;
      }
      const incoming = result.entries ?? [];
      setTitle(result.title ?? "Playlist");
      setTotal(result.total ?? null);
      setMix(Boolean(result.hint?.mix));
      const base = more ? entries : [];
      const known = new Set(base.map((entry) => entry.url));
      const merged = [...base, ...incoming.filter((entry) => !known.has(entry.url))];
      setEntries(merged);
      // Acabou quando a página veio vazia/curta, o total foi alcançado ou bateu no teto.
      const ended =
        incoming.length === 0 ||
        incoming.length < page ||
        (result.total != null && merged.length >= result.total) ||
        merged.length >= cap;
      setExhausted(ended);
      if (!more) setPicked(new Set(merged.map((entry) => entry.url)));
      else setPicked((current) => new Set([...current, ...incoming.map((entry) => entry.url)]));
    } catch {
      setError("Não foi possível ler a lista.");
    } finally {
      setLoading(false);
    }
  };

  const toggle = (entryUrl: string) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(entryUrl)) next.delete(entryUrl);
      else next.add(entryUrl);
      return next;
    });

  const enqueue = async () => {
    const chosenEntries = entries.filter((entry) => picked.has(entry.url));
    if (!chosenEntries.length) return;
    const result = await desktop.ytdlpQueueAdd({
      entries: chosenEntries.map((entry) => ({ url: entry.url, title: entry.title })),
      quality: chosen,
      group: title || "Playlist",
    });
    if (!result.ok) {
      onNotice(queueAddErrorText(result.error));
      return;
    }
    onNotice(`${result.ids?.length ?? 0} vídeos adicionados à fila.`);
    onQueued();
  };

  const hint = playlistHint(url);
  return (
    <div className="yq-pane">
      <div className="yq-row">
        <input
          type="url"
          value={url}
          placeholder="Link da playlist ou do canal"
          aria-label="Link da playlist"
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.stopPropagation();
              void load(false);
            }
          }}
        />
        <Button size="sm" disabled={loading || !url.trim()} onClick={() => void load(false)}>
          {loading && entries.length === 0 ? "Lendo…" : "Carregar lista"}
        </Button>
      </div>
      {hint.playlist && entries.length === 0 && !loading && (
        <p className="yq-note">
          Parece uma playlist{hint.mix ? " automática (mix), que pode não ter fim" : ""}. Carregue a
          lista para escolher os vídeos.
        </p>
      )}
      {error && (
        <p className="yq-error" role="alert">
          {error}
        </p>
      )}
      {entries.length > 0 && (
        <>
          <div className="yq-row">
            <strong>{title}</strong>
            <small>
              {entries.length} carregados{total ? ` de ${total}` : ""} · {picked.size} escolhidos
              {mix ? " · mix: o teto limita a lista" : ""}
            </small>
          </div>
          <div className="yq-row">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPicked(new Set(entries.map((entry) => entry.url)))}
            >
              Todos
            </Button>
            <Button variant="outline" size="sm" onClick={() => setPicked(new Set())}>
              Nenhum
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={loading || exhausted}
              onClick={() => void load(true)}
            >
              {loading ? "Lendo…" : exhausted ? "Fim da lista" : `Carregar mais ${page}`}
            </Button>
            <select
              value={chosen}
              aria-label="Qualidade da playlist"
              onChange={(event) => setQuality(event.target.value as YtdlpQuality)}
            >
              {QUALITIES.map((key) => (
                <option key={key} value={key}>
                  {QUALITY_LABELS[key]}
                </option>
              ))}
            </select>
            <Button size="sm" disabled={!picked.size} onClick={() => void enqueue()}>
              Adicionar {picked.size} à fila
            </Button>
          </div>
          <ul className="yq-entries" aria-label="Vídeos da playlist">
            {entries.map((entry) => (
              <li key={entry.url}>
                <label>
                  <input
                    type="checkbox"
                    checked={picked.has(entry.url)}
                    onChange={() => toggle(entry.url)}
                  />
                  <span className="yq-index">{entry.index}</span>
                  <span className="yq-entry-title" title={entry.url}>
                    {entry.title}
                  </span>
                  <small>{durationText(entry.duration)}</small>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
