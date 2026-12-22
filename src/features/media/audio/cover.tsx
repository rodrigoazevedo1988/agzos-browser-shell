import type { CSSProperties } from "react";

import type { Track } from "./engine";
import { sleeveOf } from "./sleeve";

/** Capa desenhada: iniciais e sulcos de disco na cor que o nome sorteou. */
export function SleeveArt({
  name,
  seed,
  className = "",
}: {
  name: string;
  seed?: string | undefined;
  className?: string;
}) {
  const { ground, ink, initials } = sleeveOf(name, seed);
  return (
    <span
      className={`${className} mx-sleeve`}
      style={{ "--mx-ground": ground, "--mx-ink": ink } as CSSProperties}
      aria-hidden="true"
    >
      <b>{initials}</b>
    </span>
  );
}

/** Capa embutida no arquivo (blob:) ou a capa desenhada. */
export function Cover({
  track,
  className = "mx-cover",
}: {
  track: Track | null;
  className?: string;
}) {
  if (track?.cover) {
    return <img className={className} src={track.cover} alt="" draggable={false} />;
  }
  if (!track) return <span className={`${className} mx-cover-none`} aria-hidden="true" />;
  return <SleeveArt name={track.title} seed={track.album ?? track.artist} className={className} />;
}

/** Capa de uma lista: mosaico das quatro primeiras capas diferentes, ou a primeira, inteira. */
export function ListArt({ name, tracks }: { name: string; tracks: Track[] }) {
  const covers = [...new Set(tracks.map((track) => track.cover).filter(Boolean))].slice(0, 4);
  if (!covers.length) return <SleeveArt name={name} className="mx-art-fill" />;
  const shown = covers.length === 4 ? covers : covers.slice(0, 1);
  return (
    <span className={shown.length === 4 ? "mx-mosaic" : "mx-art-fill"} aria-hidden="true">
      {shown.map((cover) => (
        <img key={cover} src={cover} alt="" draggable={false} />
      ))}
    </span>
  );
}
