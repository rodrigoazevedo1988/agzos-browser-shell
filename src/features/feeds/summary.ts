// 5.4 Contrato F ↔ D (docs/prd/v5.4.0-vivaldi-paridade.md): os itens mais recentes dos
// feeds assinados, para o widget do painel da página inicial.

import { isRead } from "./model";
import { loadFeedItems, loadFeedsLibrary } from "./store";

export type FeedItemSummary = {
  id: string;
  title: string;
  url: string;
  feedTitle: string;
  published?: number;
};

/**
 * Os `limit` itens mais novos de todos os feeds assinados (o main já os entrega do mais novo
 * para o mais antigo). `unreadOnly` deixa só os não lidos.
 */
export async function latestFeedItems(
  limit: number,
  { unreadOnly = false }: { unreadOnly?: boolean } = {},
): Promise<FeedItemSummary[]> {
  const count = Math.max(0, Math.min(100, Math.floor(limit)));
  if (!count) return [];
  const [library, snapshot] = await Promise.all([loadFeedsLibrary(), loadFeedItems()]);
  const subscribed = new Map(library.subscriptions.map((sub) => [sub.url, sub]));
  const ordered = snapshot.items.filter(
    (item) => subscribed.has(item.feedUrl) && (!unreadOnly || !isRead(library, item.id)),
  );
  return ordered.slice(0, count).map((item) => ({
    id: item.id,
    title: item.title,
    url: item.url ?? subscribed.get(item.feedUrl)?.siteUrl ?? item.feedUrl,
    // O nome que o usuário deu ao feed vale mais que o do site.
    feedTitle: subscribed.get(item.feedUrl)?.title ?? item.feedTitle,
    ...(item.published !== undefined ? { published: item.published } : {}),
  }));
}
