// 5.4 Feeds: assinar (o main acha e lê o feed; a casca grava a assinatura).

import type { DesktopBridge } from "@/features/browser/desktop";

import { feedErrorText, type PageWatchResult } from "./bridge";
import { addSubscription, setRead, setWatch, type FeedWatch } from "./model";
import { updateFeedsLibrary } from "./store";
import { getWatchDraft, patchWatchDraft } from "./watch-draft";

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
  | { ok: true; title: string; url: string; already?: boolean }
  | { ok: false; message: string; error: string };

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
  let already = false;
  let isNew = false;
  const saved = await updateFeedsLibrary((library) => {
    // Já assinada: se for RSS comum não vira monitor (sem conversão); se já é monitor, edita.
    const known = library.subscriptions.find((sub) => sub.url === url);
    if (known && !known.watch) {
      already = true;
      return library;
    }
    isNew = !known;
    const next = known
      ? setWatch(library, known.id, watch)
      : addSubscription(library, { url, title: name, siteUrl: url, folderId, watch }, Date.now());
    limited = next === library;
    return next;
  });
  if (already) return { ok: true, title: name, url, already: true };
  if (limited) return { ok: false, message: feedErrorText("limit"), error: "limit" };
  if (!saved) return { ok: false, message: "Não foi possível gravar a assinatura.", error: "save" };
  const first = await desktop.pageWatchCheck(url).catch(() => null);
  // Só na assinatura nova a primeira checagem é a base (itens já lidos); reassinar um
  // monitor existente não apaga os não lidos.
  if (isNew && first?.ok) {
    const snapshot = await desktop.feedsItems().catch(() => null);
    const ids = snapshot?.items.filter((item) => item.feedUrl === url).map((item) => item.id) ?? [];
    if (ids.length) await updateFeedsLibrary((library) => setRead(library, ids, true));
  }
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
  const current = () => getWatchDraft()?.teachTab === tabId;
  await new Promise((resolve) => setTimeout(resolve, 2500));
  for (let attempt = 0; attempt < 8; attempt += 1) {
    // Cancelou, trocou de rascunho ou a guia já respondeu: não arma mais nada.
    if (!current()) return true;
    const result = await desktop.pageWatchTeach(tabId).catch(() => null);
    if (result?.ok) return true;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return !current();
}

/** Abre o modo ensinar e, se falhar, limpa `teachTab` só se o rascunho ainda for este. */
export function startTeach(desktop: DesktopBridge, tabId: number, onFail: () => void) {
  void teachWhenReady(desktop, tabId).then((ok) => {
    if (ok || getWatchDraft()?.teachTab !== tabId) return;
    patchWatchDraft({ teachTab: undefined });
    onFail();
  });
}
