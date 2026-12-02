// 5.4 Feeds: assinar (o main acha e lê o feed; a casca grava a assinatura).

import type { DesktopBridge } from "@/features/browser/desktop";

import { feedErrorText } from "./bridge";
import { addSubscription } from "./model";
import { updateFeedsLibrary } from "./store";

export type SubscribeResult =
  { ok: true; title: string; url: string; already: boolean } | { ok: false; message: string };

export async function subscribeFeed(
  desktop: DesktopBridge | null,
  input: string,
  folderId: string | null = null,
): Promise<SubscribeResult> {
  if (!desktop) {
    return { ok: false, message: "Assinar feeds só funciona no app Agzos Browser." };
  }
  const resolved = await desktop.feedsResolve(input).catch(() => null);
  if (!resolved) return { ok: false, message: "Falha ao buscar o feed." };
  if (!resolved.ok) return { ok: false, message: feedErrorText(resolved.error) };
  const { feed } = resolved;
  let already = false;
  const saved = await updateFeedsLibrary((library) => {
    already = library.subscriptions.some((sub) => sub.url === feed.url);
    return addSubscription(library, { ...feed, folderId }, Date.now());
  });
  if (!saved) return { ok: false, message: "Não foi possível gravar a assinatura." };
  return { ok: true, title: feed.title, url: feed.url, already };
}
