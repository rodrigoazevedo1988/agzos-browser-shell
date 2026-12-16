// 5.4 Feeds: assinar (o main acha e lê o feed; a casca grava a assinatura).

import type { DesktopBridge } from "@/features/browser/desktop";

import { feedErrorText, type PageWatchResult } from "./bridge";
import { addSubscription, setWatch, type FeedWatch } from "./model";
import { updateFeedsLibrary } from "./store";

export type SubscribeResult =
  | { ok: true; title: string; url: string; already: boolean }
  | { ok: false; message: string; error?: string };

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
  if (!resolved.ok)
    return { ok: false, message: feedErrorText(resolved.error), error: resolved.error };
  const { feed } = resolved;
  let already = false;
  const saved = await updateFeedsLibrary((library) => {
    already = library.subscriptions.some((sub) => sub.url === feed.url);
    return addSubscription(library, { ...feed, folderId }, Date.now());
  });
  if (!saved) return { ok: false, message: "Não foi possível gravar a assinatura." };
  return { ok: true, title: feed.title, url: feed.url, already };
}

/** O erro diz que a página não tem feed: dá para oferecer o monitor. */
export const offersWatch = (error: string | undefined) => error === "no-feed" || error === "html";

export async function previewWatch(
  desktop: DesktopBridge | null,
  url: string,
  watch?: FeedWatch,
): Promise<PageWatchResult> {
  if (!desktop) return { ok: false, error: "window" };
  return desktop.pageWatchPreview(url, watch).catch(() => ({ ok: false, error: "render" }));
}

export type SubscribeWatchResult =
  { ok: true; title: string; url: string } | { ok: false; message: string; error: string };

/** Grava a assinatura com `watch` e pede a primeira leitura (a base: nada vira "novo"). */
export async function subscribeWatch(
  desktop: DesktopBridge | null,
  url: string,
  watch: FeedWatch,
  title?: string,
  folderId: string | null = null,
): Promise<SubscribeWatchResult> {
  if (!desktop) return { ok: false, message: feedErrorText("window"), error: "window" };
  const name = title?.trim() || hostName(url);
  let limited = false;
  const saved = await updateFeedsLibrary((library) => {
    // A página já assinada vira edição do `watch`.
    const known = library.subscriptions.find((sub) => sub.url === url);
    const next = known
      ? setWatch(library, known.id, watch)
      : addSubscription(library, { url, title: name, siteUrl: url, folderId, watch }, Date.now());
    limited = next === library;
    return next;
  });
  if (limited) return { ok: false, message: feedErrorText("limit"), error: "limit" };
  if (!saved) return { ok: false, message: "Não foi possível gravar a assinatura.", error: "save" };
  await desktop.pageWatchCheck(url).catch(() => null);
  return { ok: true, title: name, url };
}

/** Troca o `watch` de uma assinatura existente e refaz a base. */
export async function updateWatch(
  desktop: DesktopBridge | null,
  id: string,
  url: string,
  watch: FeedWatch,
): Promise<boolean> {
  const saved = await updateFeedsLibrary((library) => setWatch(library, id, watch));
  if (saved && desktop) await desktop.pageWatchCheck(url).catch(() => null);
  return saved !== null;
}

function hostName(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/**
 * Liga o modo "Escolher itens na página" na guia recém-aberta. A página ainda está carregando
 * (a injeção se perde se a navegação confirmar depois), então espera um pouco e tenta de novo
 * até a guia aceitar. Roda fora do React: a página de Feeds sai da tela quando a guia abre.
 */
export async function teachWhenReady(desktop: DesktopBridge, tabId: number): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, 2500));
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const result = await desktop.pageWatchTeach(tabId).catch(() => null);
    if (result?.ok) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return false;
}
