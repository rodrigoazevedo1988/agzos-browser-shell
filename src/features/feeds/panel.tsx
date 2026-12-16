import { ExternalLink, RefreshCw, Rss, X } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import { cn } from "@/lib/utils";

import { isUnreadItem, setRead } from "./model";
import { watchListTitle, watchListWhen } from "./watch-item";
import { useFeedItems, useFeedsLibrary } from "./store";

const PANEL_ITEMS = 40;

const timeOf = (time: number | undefined) =>
  time ? new Date(time).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";

/** Painel lateral dos feeds (5.4): os itens mais novos; clicar abre numa guia e marca lido. */
export function FeedsPanel({
  desktop,
  onOpenUrl,
  onOpenPage,
  onClose,
}: {
  desktop: DesktopBridge | null;
  onOpenUrl: (url: string) => void;
  onOpenPage: () => void;
  onClose: () => void;
}) {
  const { library, update } = useFeedsLibrary();
  const signature = library.subscriptions.map((sub) => sub.url).join(" ");
  const { snapshot, reload } = useFeedItems(signature);
  const [onlyUnread, setOnlyUnread] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const titles = useMemo(
    () => new Map(library.subscriptions.map((sub) => [sub.url, sub.title])),
    [library.subscriptions],
  );
  const read = useMemo(() => new Set(library.read), [library.read]);
  const items = snapshot.items
    .filter((item) => titles.has(item.feedUrl) && (!onlyUnread || isUnreadItem(read, item)))
    .slice(0, PANEL_ITEMS);

  return (
    <aside className="focus-panel feeds-panel" aria-label="Feeds" data-feeds-panel>
      <header className="notes-head">
        <Rss aria-hidden="true" />
        <strong>Feeds</strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Atualizar os feeds"
          title="Atualizar os feeds"
          disabled={!desktop || refreshing}
          onClick={() => {
            if (!desktop) return;
            setRefreshing(true);
            void desktop
              .feedsRefresh({ force: true })
              .catch(() => null)
              .finally(() => {
                setRefreshing(false);
                reload();
              });
          }}
        >
          <RefreshCw className={cn(refreshing && "spin")} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Abrir a página de feeds"
          title="Abrir a página de feeds"
          onClick={onOpenPage}
        >
          <ExternalLink />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Fechar Feeds" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="notes-body">
        <label className="focus-check">
          <input
            type="checkbox"
            checked={onlyUnread}
            onChange={(event) => setOnlyUnread(event.target.checked)}
          />
          Só não lidos
        </label>
        {!library.subscriptions.length ? (
          <p className="library-empty">
            Nenhum feed assinado.{" "}
            <button type="button" className="focus-link" onClick={onOpenPage}>
              Assinar um feed
            </button>
          </p>
        ) : !items.length ? (
          <p className="library-empty">Nada novo por aqui.</p>
        ) : (
          <ul className="feeds-panel-list">
            {items.map((item) => (
              <li key={`${item.feedUrl}#${item.id}`}>
                <button
                  type="button"
                  className={cn("feeds-item", isUnreadItem(read, item) && "unread")}
                  onClick={() => {
                    if (item.url) onOpenUrl(item.url);
                    void update((current) => setRead(current, [item.id], true));
                  }}
                >
                  <strong>
                    {snapshot.feeds[item.feedUrl]?.watch
                      ? watchListTitle(item, snapshot.feeds[item.feedUrl]?.siteUrl)
                      : item.title}
                  </strong>
                  <span>
                    {titles.get(item.feedUrl) ?? item.feedTitle}
                    {snapshot.feeds[item.feedUrl]?.watch
                      ? watchListWhen(item)
                        ? ` · ${watchListWhen(item)}`
                        : ""
                      : item.published
                        ? ` · ${timeOf(item.published)}`
                        : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
