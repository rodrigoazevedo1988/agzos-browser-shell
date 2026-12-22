import {
  ChevronRight,
  FolderPlus,
  Heart,
  Maximize2,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
  Search,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import type { MediaBridge, MediaListing, MediaRoot, MediaItem } from "@/features/media/bridge";
import { baseName, formatTotal } from "./format";
import type { Track } from "./engine";
import { Cover, ListArt, SleeveArt } from "./cover";
import { FolderCard, TrackCard, TrackTable } from "./parts";
import { rowActions, type MusicCtx } from "./rows";
import type { Playlist } from "./playlists";

/** Soma das durações, só quando todas as faixas já têm a sua (senão a soma engana). */
function totalOf(tracks: Track[]): number {
  if (!tracks.length || !tracks.every((track) => track.duration)) return 0;
  return tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-section">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** Cabeçalho de pasta, playlist e favoritas: capa, nome, total e botões. */
function ListHead({
  art,
  title,
  meta,
  children,
}: {
  art: ReactNode;
  title: ReactNode;
  meta: string;
  children: ReactNode;
}) {
  return (
    <header className="mx-album-head">
      <div className="mx-album-art" aria-hidden="true">
        {art}
      </div>
      <div className="mx-album-text">
        {title}
        <p className="mx-lead">{meta}</p>
        <div className="mx-actions">{children}</div>
      </div>
    </header>
  );
}

function PlayButtons({ ctx, tracks }: { ctx: MusicCtx; tracks: Track[] }) {
  return (
    <>
      <button
        type="button"
        className="mx-btn"
        disabled={!tracks.length}
        onClick={() => ctx.playTracks(tracks, 0)}
      >
        <Play aria-hidden="true" /> Tocar tudo
      </button>
      <button
        type="button"
        className="mx-btn-ghost"
        disabled={!tracks.length}
        onClick={() => ctx.playTracks(tracks, 0, true)}
      >
        <Shuffle aria-hidden="true" /> Embaralhar
      </button>
    </>
  );
}

function countOf(tracks: Track[]): string {
  const total = totalOf(tracks);
  const count = tracks.length === 1 ? "1 música" : `${tracks.length} músicas`;
  return total ? `${count}, ${formatTotal(total)}` : count;
}

/** Início: a faixa atual em destaque, o que tocou há pouco, as pastas e as playlists. */
export function HomeView({
  ctx,
  roots,
  recent,
  current,
  onExpand,
  onAddFolder,
}: {
  ctx: MusicCtx;
  roots: MediaRoot[] | null;
  recent: Track[];
  current: Track | null;
  onExpand: () => void;
  onAddFolder: () => void;
}) {
  const pinned = ctx.library.folders;
  const folders = [
    ...pinned.map((path) => ({ path, name: baseName(path), subtitle: "Fixada" })),
    ...(roots ?? [])
      .filter((root) => !pinned.includes(root.path))
      .map((root) => ({ path: root.path, name: root.label, subtitle: root.path })),
  ];
  const { playlists } = ctx.library;
  return (
    <div className="mx-view">
      {current ? (
        <header className="mx-now">
          <button
            type="button"
            className="mx-now-cover"
            aria-label="Ver a capa em tela cheia"
            onClick={onExpand}
          >
            <Cover track={current} className="mx-art-fill" />
          </button>
          <div className="mx-now-text">
            <p>{ctx.playing ? "Tocando agora" : "Em pausa"}</p>
            <h1>{current.title}</h1>
            <p>{[current.artist, current.album].filter(Boolean).join(", ") || current.name}</p>
            <div className="mx-actions">
              <button type="button" className="mx-btn" onClick={ctx.toggle}>
                {ctx.playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                {ctx.playing ? "Pausar" : "Continuar"}
              </button>
              <button type="button" className="mx-btn-ghost" onClick={onExpand}>
                <Maximize2 aria-hidden="true" /> Tela cheia
              </button>
            </div>
          </div>
        </header>
      ) : (
        <header className="mx-hero">
          <h1>Músicas</h1>
          <p className="mx-lead">
            {folders.length || recent.length
              ? "As músicas das pastas do seu computador. Escolha uma pasta e aperte tocar."
              : roots === null
                ? "Procurando pastas…"
                : "Nenhuma pasta de música por aqui ainda. Aponte onde ficam as suas."}
          </p>
          {roots !== null && !folders.length ? (
            <div className="mx-actions">
              <button type="button" className="mx-btn" onClick={onAddFolder}>
                <FolderPlus aria-hidden="true" /> Adicionar pasta
              </button>
            </div>
          ) : null}
        </header>
      )}

      {recent.length ? (
        <Section title="Ouvidas há pouco">
          <div className="mx-tiles">
            {recent.slice(0, 8).map((track, index) => (
              <TrackCard
                key={track.path}
                track={track}
                active={track.path === ctx.playingPath}
                playing={ctx.playing}
                onPlay={() =>
                  track.path === ctx.playingPath ? ctx.toggle() : ctx.playTracks(recent, index)
                }
              />
            ))}
          </div>
        </Section>
      ) : null}

      {playlists.length ? (
        <Section title="Playlists">
          <div className="mx-grid">
            {playlists.map((list) => (
              <button
                key={list.id}
                type="button"
                className="mx-card"
                onClick={() => ctx.openPlaylist(list.id)}
              >
                <span className="mx-card-art">
                  <ListArt name={list.name} tracks={list.tracks.map(ctx.pathTrack)} />
                </span>
                <strong>{list.name}</strong>
                <span>
                  {list.tracks.length === 1 ? "1 música" : `${list.tracks.length} músicas`}
                </span>
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      {folders.length ? (
        <Section title="Pastas">
          <div className="mx-grid">
            {folders.map((folder) => (
              <FolderCard
                key={folder.path}
                bridge={ctx.bridge}
                name={folder.name}
                path={folder.path}
                subtitle={folder.subtitle}
                onOpen={() => ctx.openFolder(folder.path, folder.name)}
              />
            ))}
          </div>
        </Section>
      ) : null}
    </div>
  );
}

/** Favoritas: todas as músicas marcadas com o coração, da mais nova para a mais antiga. */
export function LikedView({ ctx, tracks }: { ctx: MusicCtx; tracks: Track[] }) {
  return (
    <div className="mx-view">
      <ListHead
        art={
          <span className="mx-liked-art">
            <Heart />
          </span>
        }
        title={<h1>Favoritas</h1>}
        meta={countOf(tracks)}
      >
        <PlayButtons ctx={ctx} tracks={tracks} />
      </ListHead>
      {tracks.length ? (
        <TrackTable
          label="Músicas favoritas"
          tracks={tracks}
          playingPath={ctx.playingPath}
          actions={rowActions(ctx, {}, tracks)}
        />
      ) : (
        <p className="mx-empty-line">Toque no coração de uma música para guardá-la aqui.</p>
      )}
    </div>
  );
}

/** Sem acento e em minúsculas: "aguas" acha "Águas". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Busca no índice das pastas (nome, título, artista e álbum; todas as palavras batem). */
export function SearchView({
  ctx,
  index,
  indexing,
  query,
  onQuery,
}: {
  ctx: MusicCtx;
  index: MediaItem[] | null;
  indexing: boolean;
  query: string;
  onQuery: (value: string) => void;
}) {
  const terms = plain(query.trim()).split(/\s+/).filter(Boolean);
  const matches: Track[] = [];
  if (index && terms.length) {
    for (const item of index) {
      const track = ctx.trackOf(item);
      const haystack = plain(
        `${track.title} ${track.artist ?? ""} ${track.album ?? ""} ${item.name}`,
      );
      if (terms.every((term) => haystack.includes(term))) matches.push(track);
      if (matches.length >= 300) break;
    }
  }
  return (
    <div className="mx-view">
      <header className="mx-hero">
        <h1>Buscar</h1>
        <label className="mx-search">
          <span className="mx-sr">Buscar músicas</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            autoFocus
            value={query}
            placeholder="Título, artista, álbum ou nome do arquivo"
            onChange={(event) => onQuery(event.currentTarget.value)}
          />
        </label>
        {indexing ? <p className="mx-lead">Lendo as pastas…</p> : null}
      </header>
      {terms.length === 0 ? (
        <p className="mx-empty-line">
          Digite para procurar em todas as pastas fixadas e do computador.
        </p>
      ) : matches.length === 0 && !indexing ? (
        <p className="mx-empty-line">Nada com “{query.trim()}”.</p>
      ) : (
        <TrackTable
          label="Resultados da busca"
          tracks={matches}
          playingPath={ctx.playingPath}
          actions={rowActions(ctx, {}, matches)}
        />
      )}
    </div>
  );
}

export type Trail = { label: string; path: string }[];

/** Navegação por pastas: migalhas, subpastas como álbuns e as faixas da pasta. */
export function FolderView({
  ctx,
  trail,
  roots,
  listing,
  error,
  onTrail,
}: {
  ctx: MusicCtx;
  trail: Trail;
  roots: MediaRoot[] | null;
  listing: MediaListing | null;
  error: string | null;
  onTrail: (trail: Trail) => void;
}) {
  const here = trail[trail.length - 1];
  if (!here) {
    return (
      <div className="mx-view">
        <Crumbs trail={trail} onTrail={onTrail} />
        <h1>Pastas</h1>
        {roots === null ? <p className="mx-empty-line">Procurando pastas…</p> : null}
        {roots && roots.length === 0 ? (
          <p className="mx-empty-line">
            Nenhuma pasta de música. Use “Adicionar pasta” na barra lateral.
          </p>
        ) : null}
        <div className="mx-grid">
          {(roots ?? []).map((root) => (
            <button
              key={root.id}
              type="button"
              className="mx-card"
              onClick={() => ctx.openFolder(root.path, root.label)}
            >
              <span className="mx-card-art">
                <SleeveArt name={root.label} className="mx-art-fill" />
              </span>
              <strong>{root.label}</strong>
              <span className="mx-path">{root.path}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  const tracks = listing ? listing.items.map(ctx.trackOf) : [];
  const pinned = ctx.library.folders.includes(here.path);
  return (
    <div className="mx-view">
      <Crumbs trail={trail} onTrail={onTrail} />
      <ListHead
        art={<ListArt name={here.label} tracks={tracks} />}
        title={<h1>{here.label}</h1>}
        meta={listing ? countOf(tracks) : error ? "" : "Carregando…"}
      >
        <PlayButtons ctx={ctx} tracks={tracks} />
        <button type="button" className="mx-btn-ghost" onClick={() => ctx.pin(here.path, !pinned)}>
          {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
          {pinned ? "Desafixar" : "Fixar na barra"}
        </button>
      </ListHead>
      {error ? (
        <p className="mx-empty-line" role="alert">
          {error}
        </p>
      ) : null}
      {listing?.folders.length ? (
        <section className="mx-section">
          <h2>Pastas</h2>
          <div className="mx-grid">
            {listing.folders.map((folder) => (
              <FolderCard
                key={folder.path}
                bridge={ctx.bridge}
                name={folder.name}
                path={folder.path}
                onOpen={() => onTrail([...trail, { label: folder.name, path: folder.path }])}
              />
            ))}
          </div>
        </section>
      ) : null}
      {listing ? (
        tracks.length ? (
          <TrackTable
            label={`Músicas em ${here.label}`}
            tracks={tracks}
            playingPath={ctx.playingPath}
            actions={rowActions(ctx, {}, tracks)}
          />
        ) : (
          <p className="mx-empty-line">Nenhum áudio nesta pasta.</p>
        )
      ) : null}
      {listing?.truncated ? (
        <p className="mx-lead">Mostrando as primeiras músicas desta pasta.</p>
      ) : null}
    </div>
  );
}

function Crumbs({ trail, onTrail }: { trail: Trail; onTrail: (trail: Trail) => void }) {
  return (
    <nav className="mx-crumbs" aria-label="Caminho da pasta">
      <button
        type="button"
        onClick={() => onTrail([])}
        aria-current={trail.length ? undefined : "page"}
      >
        Pastas
      </button>
      {trail.map((step, index) => (
        <span key={step.path} className="mx-crumb">
          <ChevronRight aria-hidden="true" />
          <button
            type="button"
            onClick={() => onTrail(trail.slice(0, index + 1))}
            aria-current={index === trail.length - 1 ? "page" : undefined}
          >
            {step.label}
          </button>
        </span>
      ))}
    </nav>
  );
}

/** Playlist: tocar, embaralhar, renomear, apagar e reordenar/remover faixas. */
export function PlaylistView({
  ctx,
  list,
  tracks,
  onRename,
  onDelete,
  onRemove,
  onMove,
}: {
  ctx: MusicCtx;
  list: Playlist;
  tracks: Track[];
  onRename: (name: string) => void;
  onDelete: () => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(list.name);
  const [confirming, setConfirming] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onRename(name);
    setRenaming(false);
  };
  return (
    <div className="mx-view">
      <ListHead
        art={<ListArt name={list.name} tracks={tracks} />}
        title={
          renaming ? (
            <form onSubmit={submit} className="mx-inline-form">
              <input
                aria-label="Nome da playlist"
                value={name}
                maxLength={80}
                autoFocus
                onChange={(event) => setName(event.currentTarget.value)}
              />
              <button type="submit" className="mx-btn">
                Salvar
              </button>
              <button type="button" className="mx-btn-ghost" onClick={() => setRenaming(false)}>
                Cancelar
              </button>
            </form>
          ) : (
            <h1>{list.name}</h1>
          )
        }
        meta={countOf(tracks)}
      >
        <PlayButtons ctx={ctx} tracks={tracks} />
        <button
          type="button"
          className="mx-btn-ghost"
          onClick={() => {
            setName(list.name);
            setRenaming(true);
          }}
        >
          <Pencil aria-hidden="true" /> Renomear
        </button>
        {confirming ? (
          <button
            type="button"
            className="mx-btn-danger"
            autoFocus
            onBlur={() => setConfirming(false)}
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" /> Apagar de vez
          </button>
        ) : (
          <button type="button" className="mx-btn-ghost" onClick={() => setConfirming(true)}>
            <Trash2 aria-hidden="true" /> Apagar
          </button>
        )}
      </ListHead>
      {tracks.length ? (
        <TrackTable
          label={`Músicas da playlist ${list.name}`}
          tracks={tracks}
          playingPath={ctx.playingPath}
          actions={rowActions(ctx, { onRemove, onMove }, tracks)}
        />
      ) : (
        <p className="mx-empty-line">
          Playlist vazia. Use o menu ⋯ de qualquer música para adicionar.
        </p>
      )}
    </div>
  );
}
