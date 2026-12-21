import {
  CheckCheck,
  ChevronRight,
  Download,
  ExternalLink,
  FolderPlus,
  Headphones,
  Pencil,
  RefreshCw,
  Rss,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import { cn } from "@/lib/utils";

import { offersWatch, subscribeFeed, startTeach, updateWatch } from "./actions";
import { feedErrorText, type FeedItem, type FeedItemContent } from "./bridge";
import { FeedContent } from "./content";
import {
  addFolder,
  childFolders,
  exportOpml,
  folderOptions,
  folderTreeIds,
  importOpml,
  moveFolder,
  moveSubscription,
  parseOpml,
  removeFolder,
  removeSubscription,
  renameFolder,
  renameSubscription,
  setFolderCollapsed,
  setRead,
  isUnreadItem,
  unreadByFeed,
  type FeedFolder,
  type FeedSubscription,
} from "./model";
import { itemSearchText, matchesSearch, searchWords } from "./search";
import { useFeedItems, useFeedsLibrary } from "./store";
import { setWatchDraft, useWatchDraft } from "./watch-draft";
import { watchListTitle, watchListWhen } from "./watch-item";
import { WatchItemPanel } from "./watch-item-panel";
import { EveryPicker, WatchPanel } from "./watch-panel";

/** O que a lista mostra: tudo, só não lidos, uma pasta ou um feed. */
type Scope =
  | { kind: "all" }
  | { kind: "unread" }
  | { kind: "folder"; id: string }
  | { kind: "feed"; url: string };

const dateOf = (time: number | undefined) =>
  time ? new Date(time).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";

function download(name: string, text: string, type: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/**
 * agzos://feeds (5.4): leitor de RSS, Atom, canais do YouTube e podcasts. Assinaturas em
 * pastas, lidos e não lidos, importar/exportar OPML. A busca e a leitura do XML são do main;
 * o HTML dos itens vira elementos React (content.tsx), nunca innerHTML.
 */
export function FeedsPage({
  desktop,
  onOpenUrl,
  onNotice,
  watchEnabled = false,
  onOpenForTeach,
}: {
  desktop: DesktopBridge | null;
  onOpenUrl: (url: string) => void;
  onNotice: (text: string) => void;
  /** 5.5.6: monitor de páginas sem RSS (só no app, com a flag page_watch). */
  watchEnabled?: boolean;
  /** Abre a URL numa guia e devolve o id dela (para "Escolher itens na página"). */
  onOpenForTeach?: (url: string) => number;
}) {
  const draft = useWatchDraft();
  const { library, loaded, update } = useFeedsLibrary();
  const signature = library.subscriptions.map((sub) => sub.url).join(" ");
  const { snapshot, reload } = useFeedItems(signature);
  const [scope, setScope] = useState<Scope>({ kind: "all" });
  const [address, setAddress] = useState("");
  const [query, setQuery] = useState("");
  const words = useMemo(() => searchWords(query), [query]);
  // A lista pode ter milhares de itens: digitar não espera ela redesenhar.
  const deferredWords = useDeferredValue(words);
  const [folderForNew, setFolderForNew] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Só (feedUrl, id) manda; a cópia do item é reserva para quando ele sai da lista.
  const [picked, setSelected] = useState<FeedItem | null>(null);
  const [content, setContent] = useState<FeedItemContent | null>(null);
  const [renaming, setRenaming] = useState<{
    kind: "feed" | "folder";
    id: string;
    name: string;
  } | null>(null);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  // Pasta onde a nova nasce ("Nova subpasta"); null: nível de cima.
  const [newFolderIn, setNewFolderIn] = useState<string | null>(null);
  const [looseClosed, setLooseClosed] = useState(false);
  const opmlInput = useRef<HTMLInputElement>(null);

  const subscribed = useMemo(
    () => new Map(library.subscriptions.map((sub) => [sub.url, sub])),
    [library.subscriptions],
  );
  const items = useMemo(
    () => snapshot.items.filter((item) => subscribed.has(item.feedUrl)),
    [snapshot.items, subscribed],
  );
  const read = useMemo(() => new Set(library.read), [library.read]);
  const unread = useMemo(() => unreadByFeed(library, items), [library, items]);
  const totalUnread = [...unread.values()].reduce((sum, count) => sum + count, 0);

  const inScope = useMemo(() => {
    if (scope.kind === "unread") return items.filter((item) => isUnreadItem(read, item));
    if (scope.kind === "feed") return items.filter((item) => item.feedUrl === scope.url);
    if (scope.kind === "folder") {
      const inside = folderTreeIds(library.folders, scope.id);
      return items.filter((item) => inside.has(subscribed.get(item.feedUrl)?.folderId ?? ""));
    }
    return items;
  }, [items, library.folders, read, scope, subscribed]);
  const searchTexts = useMemo(
    () =>
      new Map(
        deferredWords.length
          ? inScope.map((item) => [item, itemSearchText(item, subscribed.get(item.feedUrl)?.title)])
          : [],
      ),
    [deferredWords.length, inScope, subscribed],
  );
  const visible = useMemo(
    () =>
      deferredWords.length
        ? inScope.filter((item) => matchesSearch(searchTexts.get(item) ?? "", deferredWords))
        : inScope,
    [deferredWords, inScope, searchTexts],
  );
  const folderChoices = useMemo(() => folderOptions(library.folders), [library.folders]);

  const selected = useMemo(
    () =>
      picked
        ? (snapshot.items.find(
            (item) => item.feedUrl === picked.feedUrl && item.id === picked.id,
          ) ?? picked)
        : null,
    [picked, snapshot.items],
  );
  const selectedWatch = selected ? snapshot.feeds[selected.feedUrl]?.watch === true : false;
  const currentFeed = scope.kind === "feed" ? subscribed.get(scope.url) : undefined;
  const currentFolder =
    scope.kind === "folder" ? library.folders.find((folder) => folder.id === scope.id) : undefined;

  // Conteúdo do item escolhido (o main guarda o HTML; a lista vem sem ele).
  useEffect(() => {
    setContent(null);
    if (!picked || !desktop) return;
    let alive = true;
    void desktop
      .feedsContent(picked.feedUrl, picked.id)
      .then((value) => {
        if (alive) setContent(value);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, picked?.feedUrl, picked?.id]);

  const markRead = (ids: string[], value: boolean) => {
    if (!ids.length) return;
    void update((current) => setRead(current, ids, value));
  };

  const open = (item: FeedItem) => {
    setSelected(item);
    if (!read.has(item.id)) markRead([item.id], true);
  };

  const subscribe = async (event: FormEvent) => {
    event.preventDefault();
    if (!address.trim() || busy) return;
    setBusy(true);
    const result = await subscribeFeed(desktop, address, folderForNew || null);
    setBusy(false);
    if (!result.ok) {
      if (watchEnabled && desktop && offersWatch(result.error)) {
        const url = /^[a-z][a-z0-9+.-]*:/i.test(address.trim())
          ? address.trim()
          : `https://${address.trim()}`;
        setWatchDraft({ url, every: 60 });
        onNotice("Esta página não tem feed. Veja a prévia para monitorá-la.");
        return;
      }
      onNotice(result.message);
      return;
    }
    setAddress("");
    onNotice(result.already ? `Você já assina "${result.title}".` : `Assinado: ${result.title}.`);
    setScope({ kind: "feed", url: result.url });
    reload();
  };

  const refresh = async () => {
    if (!desktop || refreshing) return;
    setRefreshing(true);
    await desktop
      .feedsRefresh(currentFeed ? { urls: [currentFeed.url], force: true } : { force: true })
      .catch(() => null);
    setRefreshing(false);
    reload();
  };

  const importFile = async (file: File) => {
    const text = await file.text().catch(() => "");
    const feeds = parseOpml(text);
    if (!feeds.length) {
      onNotice("Nenhum feed encontrado neste OPML.");
      return;
    }
    let added = 0;
    const saved = await update((current) => {
      const result = importOpml(current, feeds, Date.now());
      added = result.added;
      return result.library;
    });
    if (!saved) {
      onNotice("Não foi possível importar o OPML.");
      return;
    }
    onNotice(
      added
        ? `${added} ${added === 1 ? "feed importado" : "feeds importados"}.`
        : "Todos os feeds do OPML já estavam assinados.",
    );
    if (added && desktop) {
      void desktop
        .feedsRefresh({})
        .then(reload)
        .catch(() => null);
    }
  };

  const remove = (sub: FeedSubscription) => {
    void update((current) => removeSubscription(current, sub.id));
    setScope({ kind: "all" });
    setSelected(null);
  };

  const commitRename = () => {
    if (!renaming) return;
    const { kind, id, name } = renaming;
    setRenaming(null);
    void update((current) =>
      kind === "feed" ? renameSubscription(current, id, name) : renameFolder(current, id, name),
    );
  };

  const feedRow = (sub: FeedSubscription) => {
    const status = snapshot.feeds[sub.url];
    const count = unread.get(sub.url) ?? 0;
    const active = scope.kind === "feed" && scope.url === sub.url;
    return (
      <li key={sub.id}>
        <button
          type="button"
          className={cn("feeds-nav-item", active && "active")}
          aria-current={active ? "true" : undefined}
          onClick={() => {
            setScope({ kind: "feed", url: sub.url });
            setSelected(null);
          }}
          title={status?.error ? feedErrorText(status.error) : sub.url}
        >
          <Rss aria-hidden="true" />
          <span>{sub.title}</span>
          {sub.watch && <em className="feeds-watch-badge">Monitorado</em>}
          {status?.error && <em className="feeds-error-dot" aria-label="Com erro" />}
          {count > 0 && <small>{count}</small>}
        </button>
      </li>
    );
  };

  const toggleFolder = (folder: FeedFolder) =>
    void update((current) => setFolderCollapsed(current, folder.id, !folder.collapsed));

  /** Pasta em sanfona, com as subpastas e os feeds dentro; a contagem soma tudo. */
  const folderSection = (folder: FeedFolder) => {
    const inside = folderTreeIds(library.folders, folder.id);
    const active = scope.kind === "folder" && scope.id === folder.id;
    const count = library.subscriptions.reduce(
      (sum, sub) => sum + (inside.has(sub.folderId ?? "") ? (unread.get(sub.url) ?? 0) : 0),
      0,
    );
    const subs = library.subscriptions.filter((sub) => sub.folderId === folder.id);
    return (
      <section key={folder.id} className="feeds-folder" aria-label={`Pasta ${folder.name}`}>
        <div className={cn("feeds-folder-row", active && "active")}>
          <button
            type="button"
            className="feeds-folder-toggle"
            aria-expanded={!folder.collapsed}
            aria-label={`${folder.collapsed ? "Abrir" : "Recolher"} a pasta ${folder.name}`}
            onClick={() => toggleFolder(folder)}
          >
            <ChevronRight aria-hidden="true" />
          </button>
          <button
            type="button"
            className="feeds-nav-item folder"
            aria-current={active ? "true" : undefined}
            onClick={() => {
              // Primeiro clique mostra a pasta (e abre); na pasta já escolhida, abre e fecha.
              if (active || folder.collapsed) toggleFolder(folder);
              setScope({ kind: "folder", id: folder.id });
              setSelected(null);
            }}
          >
            <span>{folder.name}</span>
            {count > 0 && <small>{count}</small>}
          </button>
        </div>
        {!folder.collapsed && (
          <div className="feeds-folder-content">
            {childFolders(library.folders, folder.id).map(folderSection)}
            {subs.length > 0 && <ul>{subs.map(feedRow)}</ul>}
          </div>
        )}
      </section>
    );
  };

  const looseFeeds = library.subscriptions.filter((sub) => sub.folderId === null);
  const scopeTitle =
    scope.kind === "unread"
      ? "Não lidos"
      : currentFeed
        ? currentFeed.title
        : currentFolder
          ? currentFolder.name
          : "Todos os itens";

  return (
    <div className="feeds-page" aria-label="Feeds">
      <header className="feeds-head">
        <div className="library-title">
          <Rss aria-hidden="true" />
          <div>
            <h1>Feeds</h1>
            <p>
              Sites, blogs, canais do YouTube e podcasts num lugar só. O app confere os feeds a cada
              hora.
            </p>
          </div>
        </div>
        <form className="feeds-add" onSubmit={(event) => void subscribe(event)}>
          <input
            aria-label="Endereço do feed"
            placeholder="Site, feed, canal do YouTube ou podcast"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <select
            aria-label="Pasta do feed novo"
            value={folderForNew}
            onChange={(event) => setFolderForNew(event.target.value)}
          >
            <option value="">Sem pasta</option>
            {folderChoices.map((folder) => (
              <option key={folder.id} value={folder.id}>
                {folder.label}
              </option>
            ))}
          </select>
          <Button type="submit" size="sm" disabled={busy || !address.trim()}>
            {busy ? "Buscando…" : "Assinar"}
          </Button>
        </form>
        <div className="feeds-tools">
          {newFolder === null ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setNewFolderIn(null);
                setNewFolder("");
              }}
            >
              <FolderPlus /> Nova pasta
            </Button>
          ) : (
            <form
              className="feeds-rename"
              onSubmit={(event) => {
                event.preventDefault();
                const name = newFolder.trim();
                setNewFolder(null);
                if (name)
                  void update((current) => addFolder(current, name, undefined, newFolderIn));
              }}
            >
              <input
                aria-label={newFolderIn ? "Nome da subpasta" : "Nome da pasta"}
                placeholder={
                  newFolderIn
                    ? `Subpasta em ${library.folders.find((folder) => folder.id === newFolderIn)?.name ?? ""}`
                    : "Nome da pasta"
                }
                autoFocus
                value={newFolder}
                onChange={(event) => setNewFolder(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setNewFolder(null);
                }}
              />
              <Button type="submit" size="sm">
                Criar
              </Button>
            </form>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={!desktop || refreshing || !library.subscriptions.length}
            onClick={() => void refresh()}
          >
            <RefreshCw className={cn(refreshing && "spin")} /> Atualizar
          </Button>
          <Button size="sm" variant="ghost" onClick={() => opmlInput.current?.click()}>
            <Upload /> Importar OPML
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!library.subscriptions.length}
            onClick={() => download("agzos-feeds.opml", exportOpml(library), "text/x-opml")}
          >
            <Download /> Exportar OPML
          </Button>
          <input
            ref={opmlInput}
            type="file"
            accept=".opml,.xml,text/xml,text/x-opml"
            hidden
            aria-label="Arquivo OPML"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importFile(file);
            }}
          />
        </div>
        {!desktop && (
          <p className="feeds-web-note">
            Na versão web dá para organizar e importar/exportar OPML; buscar os feeds só no app.
          </p>
        )}
      </header>

      {draft && watchEnabled && onOpenForTeach && (
        <WatchPanel
          key={`${draft.url}#${draft.editId ?? ""}`}
          desktop={desktop}
          draft={draft}
          folderId={folderForNew || null}
          onOpenForTeach={onOpenForTeach}
          onNotice={onNotice}
          onSaved={(url) => {
            setAddress("");
            setScope({ kind: "feed", url });
            reload();
          }}
        />
      )}

      <div className="feeds-body">
        <nav className="feeds-nav" aria-label="Feeds assinados">
          <ul>
            <li>
              <button
                type="button"
                className={cn("feeds-nav-item", scope.kind === "all" && "active")}
                onClick={() => {
                  setScope({ kind: "all" });
                  setSelected(null);
                }}
              >
                <span>Todos</span>
                {items.length > 0 && <small>{items.length}</small>}
              </button>
            </li>
            <li>
              <button
                type="button"
                className={cn("feeds-nav-item", scope.kind === "unread" && "active")}
                onClick={() => {
                  setScope({ kind: "unread" });
                  setSelected(null);
                }}
              >
                <span>Não lidos</span>
                {totalUnread > 0 && <small>{totalUnread}</small>}
              </button>
            </li>
          </ul>
          {childFolders(library.folders, null).map(folderSection)}
          {looseFeeds.length > 0 && (
            <section className="feeds-folder" aria-label="Sem pasta">
              {library.folders.length > 0 && (
                <button
                  type="button"
                  className="feeds-nav-item feeds-folder-label"
                  aria-expanded={!looseClosed}
                  onClick={() => setLooseClosed(!looseClosed)}
                >
                  <ChevronRight aria-hidden="true" />
                  <span>Sem pasta</span>
                </button>
              )}
              {!(looseClosed && library.folders.length > 0) && <ul>{looseFeeds.map(feedRow)}</ul>}
            </section>
          )}
          {loaded && !library.subscriptions.length && (
            <p className="library-empty">Nenhum feed ainda. Cole o endereço de um site acima.</p>
          )}
        </nav>

        <section className="feeds-list" aria-label="Itens">
          <header className="feeds-list-head">
            <div className="feeds-search" role="search">
              <Search aria-hidden="true" />
              <input
                type="text"
                aria-label="Pesquisar nos feeds"
                placeholder={
                  scope.kind === "all" ? "Pesquisar nos feeds" : `Pesquisar em ${scopeTitle}`
                }
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setQuery("");
                }}
              />
              {deferredWords.length > 0 && <small role="status">{visible.length}</small>}
              {query && (
                <button type="button" aria-label="Limpar a pesquisa" onClick={() => setQuery("")}>
                  <X aria-hidden="true" />
                </button>
              )}
            </div>
            {renaming ? (
              <form
                className="feeds-rename"
                onSubmit={(event) => {
                  event.preventDefault();
                  commitRename();
                }}
              >
                <input
                  aria-label="Novo nome"
                  autoFocus
                  value={renaming.name}
                  onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
                  onBlur={commitRename}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setRenaming(null);
                  }}
                />
              </form>
            ) : (
              <h2>{scopeTitle}</h2>
            )}
            <div className="feeds-list-actions">
              {currentFeed && (
                <>
                  <select
                    aria-label="Mover para a pasta"
                    value={currentFeed.folderId ?? ""}
                    onChange={(event) => {
                      // Lê agora: a gravação é assíncrona e o select controlado volta ao valor
                      // antigo até a biblioteca nova chegar.
                      const folderId = event.target.value || null;
                      void update((current) => moveSubscription(current, currentFeed.id, folderId));
                    }}
                  >
                    <option value="">Sem pasta</option>
                    {folderChoices.map((folder) => (
                      <option key={folder.id} value={folder.id}>
                        {folder.label}
                      </option>
                    ))}
                  </select>
                  {currentFeed.watch && watchEnabled && (
                    <WatchEdit
                      desktop={desktop}
                      sub={currentFeed}
                      route={snapshot.feeds[currentFeed.url]?.lastRoute}
                      onOpenForTeach={onOpenForTeach}
                      onNotice={onNotice}
                      onChecked={reload}
                    />
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Renomear o feed"
                    title="Renomear o feed"
                    onClick={() =>
                      setRenaming({ kind: "feed", id: currentFeed.id, name: currentFeed.title })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Cancelar a assinatura"
                    title="Cancelar a assinatura"
                    onClick={() => remove(currentFeed)}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
              {currentFolder && (
                <>
                  <select
                    aria-label="Pôr dentro da pasta"
                    value={currentFolder.parentId ?? ""}
                    onChange={(event) => {
                      const parentId = event.target.value || null;
                      void update((current) => moveFolder(current, currentFolder.id, parentId));
                    }}
                  >
                    <option value="">Pasta principal</option>
                    {folderChoices
                      .filter(
                        (folder) =>
                          !folderTreeIds(library.folders, currentFolder.id).has(folder.id),
                      )
                      .map((folder) => (
                        <option key={folder.id} value={folder.id}>
                          Dentro de {folder.label}
                        </option>
                      ))}
                  </select>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      if (currentFolder.collapsed) toggleFolder(currentFolder);
                      setNewFolderIn(currentFolder.id);
                      setNewFolder("");
                    }}
                  >
                    <FolderPlus /> Nova subpasta
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Renomear a pasta"
                    title="Renomear a pasta"
                    onClick={() =>
                      setRenaming({
                        kind: "folder",
                        id: currentFolder.id,
                        name: currentFolder.name,
                      })
                    }
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="Apagar a pasta"
                    title="Apagar a pasta (feeds e subpastas sobem um nível)"
                    onClick={() => {
                      void update((current) => removeFolder(current, currentFolder.id));
                      setScope({ kind: "all" });
                    }}
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={!visible.some((item) => isUnreadItem(read, item))}
                onClick={() =>
                  markRead(
                    visible.map((item) => item.id),
                    true,
                  )
                }
              >
                <CheckCheck /> Marcar como lidos
              </Button>
            </div>
          </header>
          {currentFeed && snapshot.feeds[currentFeed.url]?.error && (
            <p className="library-message">
              {feedErrorText(snapshot.feeds[currentFeed.url]?.error)}
            </p>
          )}
          <ul className="feeds-items">
            {visible.map((item) => {
              const isUnread = isUnreadItem(read, item);
              const watched = snapshot.feeds[item.feedUrl]?.watch === true;
              return (
                <li key={`${item.feedUrl}#${item.id}`}>
                  <button
                    type="button"
                    className={cn(
                      "feeds-item",
                      isUnread && "unread",
                      selected?.id === item.id && "active",
                    )}
                    onClick={() => open(item)}
                  >
                    {watched ? (
                      <>
                        <WatchThumb image={item.image} />
                        <div className="feeds-item-text">
                          <strong>
                            {watchListTitle(item, snapshot.feeds[item.feedUrl]?.siteUrl)}
                          </strong>
                          <span>
                            {subscribed.get(item.feedUrl)?.title ?? item.feedTitle}
                            {watchListWhen(item) ? ` · ${watchListWhen(item)}` : ""}
                          </span>
                        </div>
                      </>
                    ) : (
                      <>
                        <strong>{item.title}</strong>
                        <span>
                          {subscribed.get(item.feedUrl)?.title ?? item.feedTitle}
                          {item.published ? ` · ${dateOf(item.published)}` : ""}
                        </span>
                      </>
                    )}
                    {!watched && item.snippet && <small>{item.snippet}</small>}
                  </button>
                </li>
              );
            })}
          </ul>
          {!visible.length && library.subscriptions.length > 0 && (
            <p className="library-empty">
              {deferredWords.length
                ? `Nada encontrado para "${query.trim()}" em ${scopeTitle}.`
                : scope.kind === "unread"
                  ? "Tudo lido por aqui."
                  : "Nenhum item ainda."}
            </p>
          )}
          {!visible.length && deferredWords.length > 0 && scope.kind !== "all" && (
            <Button size="sm" variant="ghost" onClick={() => setScope({ kind: "all" })}>
              <Search /> Pesquisar em todos os feeds
            </Button>
          )}
        </section>

        <article className="feeds-reader" aria-label="Leitura">
          {selected && selectedWatch && !content?.content ? (
            <>
              <header>
                <p>{subscribed.get(selected.feedUrl)?.title ?? selected.feedTitle}</p>
              </header>
              <WatchItemPanel
                item={selected}
                siteUrl={snapshot.feeds[selected.feedUrl]?.siteUrl}
                onOpenUrl={onOpenUrl}
              />
              <div className="feeds-reader-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => markRead([selected.id], read.has(selected.id) ? false : true)}
                >
                  {read.has(selected.id) ? "Marcar como não lido" : "Marcar como lido"}
                </Button>
              </div>
            </>
          ) : selected ? (
            <>
              <header>
                <p>
                  {subscribed.get(selected.feedUrl)?.title ?? selected.feedTitle}
                  {selected.published ? ` · ${dateOf(selected.published)}` : ""}
                  {selected.author ? ` · ${selected.author}` : ""}
                </p>
                <h2>{selected.title}</h2>
                <div className="feeds-reader-actions">
                  {selected.url && (
                    <Button size="sm" onClick={() => onOpenUrl(selected.url!)}>
                      <ExternalLink /> Abrir no site
                    </Button>
                  )}
                  {selected.enclosure && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onOpenUrl(selected.enclosure!.url)}
                    >
                      <Headphones /> Abrir o episódio
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => markRead([selected.id], read.has(selected.id) ? false : true)}
                  >
                    {read.has(selected.id) ? "Marcar como não lido" : "Marcar como lido"}
                  </Button>
                </div>
              </header>
              {selected.image && !content?.content.includes(selected.image) && (
                <img
                  className="feeds-reader-cover"
                  src={selected.image}
                  alt=""
                  referrerPolicy="no-referrer"
                />
              )}
              {content ? (
                <FeedContent
                  html={content.content}
                  base={selected.url ?? selected.feedUrl}
                  onOpenUrl={onOpenUrl}
                />
              ) : (
                selected.snippet && <p>{selected.snippet}</p>
              )}
            </>
          ) : (
            <p className="library-empty">Escolha um item para ler.</p>
          )}
        </article>
      </div>
    </div>
  );
}

/** Edição de uma página monitorada: intervalo, escolher os itens de novo, checar agora. */
function WatchEdit({
  desktop,
  sub,
  route,
  onOpenForTeach,
  onNotice,
  onChecked,
}: {
  desktop: DesktopBridge | null;
  sub: FeedSubscription;
  route: "light" | "render" | undefined;
  onOpenForTeach: ((url: string) => number) | undefined;
  onNotice: (text: string) => void;
  onChecked: () => void;
}) {
  const watch = sub.watch;
  const [checking, setChecking] = useState(false);
  if (!watch) return null;
  const reteach = () => {
    if (!desktop || !onOpenForTeach) return;
    const tabId = onOpenForTeach(sub.url);
    setWatchDraft({ url: sub.url, every: watch.every, editId: sub.id, teachTab: tabId });
    startTeach(desktop, tabId, () =>
      onNotice("Não foi possível ligar a escolha de itens nessa guia."),
    );
  };
  const checkNow = async () => {
    if (!desktop || checking) return;
    setChecking(true);
    const result = await desktop.pageWatchCheck(sub.url).catch(() => null);
    setChecking(false);
    if (result && !result.ok && result.error) onNotice(feedErrorText(result.error));
    onChecked();
  };
  return (
    <>
      <EveryPicker
        value={watch.every}
        onChange={(every) => void updateWatch(desktop, sub.id, sub.url, { ...watch, every })}
      />
      <Button size="sm" variant="ghost" onClick={reteach} disabled={!onOpenForTeach}>
        Escolher itens de novo
      </Button>
      <Button size="sm" variant="ghost" disabled={checking} onClick={() => void checkNow()}>
        {checking ? "Checando…" : "Checar agora"}
      </Button>
      {route && (
        <small className="feeds-watch-route">
          Última checagem: {route === "render" ? "navegador" : "leve"}
        </small>
      )}
    </>
  );
}

/** Miniatura da lista; se a imagem quebrar, some (estado local). */
function WatchThumb({ image }: { image?: string | undefined }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [image]);
  if (!image || broken || !/^https?:\/\//i.test(image)) return null;
  return (
    <img
      className="feeds-item-thumb"
      src={image}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      draggable={false}
      onError={() => setBroken(true)}
    />
  );
}
