import { useEffect, useState } from "react";

import { isLinkableUrl } from "@/features/focus/tasks";
import { FEEDS_URL } from "@/features/feeds/model";
import { latestFeedItems, type FeedItemSummary } from "@/features/feeds/summary";

import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

const dateFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short" });

/** 5.4: itens mais novos dos feeds assinados (contrato F ↔ D); clicar abre o artigo. */
export default function FeedsWidget({ size }: WidgetProps) {
  const { openUrl } = useDashboard();
  const [items, setItems] = useState<FeedItemSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    latestFeedItems(size === 2 ? 8 : 5)
      .then((list) => alive && setItems(list))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [size]);
  if (items === null) return null;
  if (!items.length) {
    return (
      <p className="dash-empty">
        Nenhum feed assinado ainda.{" "}
        <button type="button" className="dash-link" onClick={() => openUrl(FEEDS_URL)}>
          Abrir Feeds
        </button>
      </p>
    );
  }
  return (
    <ul className="dash-list">
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className="dash-row"
            title={item.url}
            disabled={!isLinkableUrl(item.url)}
            onClick={() => isLinkableUrl(item.url) && openUrl(item.url)}
          >
            <strong>{item.title || item.url}</strong>
            <small>
              {item.feedTitle}
              {item.published !== undefined ? ` · ${dateFormat.format(item.published)}` : ""}
            </small>
          </button>
        </li>
      ))}
    </ul>
  );
}
