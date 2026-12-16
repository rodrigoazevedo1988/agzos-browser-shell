import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { FeedItem } from "./bridge";
import { isHttpUrl, watchDateLine, watchPanelTitle } from "./watch-item";

/** Painel do item monitorado: imagem, título, data, trecho e "Abrir no site". */
export function WatchItemPanel({
  item,
  siteUrl,
  onOpenUrl,
}: {
  item: FeedItem;
  siteUrl?: string | undefined;
  onOpenUrl: (url: string) => void;
}) {
  const line = watchDateLine(item);
  const open = isHttpUrl(item.url) ? item.url : isHttpUrl(siteUrl) ? siteUrl : undefined;
  return (
    <div className="feeds-watch-item" data-watch-item>
      {isHttpUrl(item.image) && (
        <button
          type="button"
          className="feeds-watch-cover"
          aria-label="Abrir no site"
          disabled={!open}
          onClick={() => open && onOpenUrl(open)}
        >
          <img
            src={item.image}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            draggable={false}
          />
        </button>
      )}
      <h2>{watchPanelTitle(item, siteUrl)}</h2>
      {line && <p className="feeds-watch-date">{line}</p>}
      {item.snippet && item.snippet !== item.title && <p>{item.snippet}</p>}
      {open && (
        <Button size="sm" onClick={() => onOpenUrl(open)}>
          <ExternalLink /> Abrir no site
        </Button>
      )}
    </div>
  );
}
