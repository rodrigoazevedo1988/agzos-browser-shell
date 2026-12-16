import type { FeedItem } from "./bridge";

// 5.5.7: regras de texto do item de página monitorada. O main só guarda texto e URLs (sem HTML); aqui o item
// aparece com imagem, título, linha de data e trecho, nunca em branco.

const isUrl = (text: string) => /^https?:\/\//i.test(text.trim());

/** Domínio de uma URL, sem `www.`; vazio se não for URL. */
export function hostOfUrl(url: string | undefined): string {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
}

/** Título do item; texto que é só uma URL não conta (itens antigos guardavam a URL crua). */
export function realTitle(item: Pick<FeedItem, "title">): string {
  const title = (item.title ?? "").trim();
  return title && !isUrl(title) ? title : "";
}

/** Título na lista de uma página monitorada. */
export function watchListTitle(item: FeedItem, siteUrl?: string | undefined): string {
  const host = hostOfUrl(item.url) || hostOfUrl(siteUrl) || hostOfUrl(item.feedUrl);
  return realTitle(item) || (host ? `Item novo em ${host}` : "Item novo");
}

/** Título no painel: o do item, senão o domínio. */
export function watchPanelTitle(item: FeedItem, siteUrl?: string | undefined): string {
  return realTitle(item) || hostOfUrl(item.url) || hostOfUrl(siteUrl) || hostOfUrl(item.feedUrl);
}

const clock = (time: number) =>
  new Date(time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** "16/12/2026 às 14:05" (data e hora locais). */
export function dateAndTime(time: number): string {
  const date = new Date(time).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${date} às ${clock(time)}`;
}

/** Linha de data do painel. */
export function watchDateLine(item: FeedItem): string {
  if (item.published) return `Publicado em ${dateAndTime(item.published)}`;
  if (item.baseline) return "Já estava na página quando você assinou";
  if (item.seenAt) return `Detectado em ${dateAndTime(item.seenAt)}`;
  return "";
}

/** Data curta da lista: "há 5 min", "hoje 14:05", "ontem 14:05" ou a data. */
export function shortWhen(time: number, now = Date.now()): string {
  const diff = now - time;
  if (diff >= 0 && diff < 60_000) return "agora";
  if (diff >= 0 && diff < 3_600_000) return `há ${Math.floor(diff / 60_000)} min`;
  const startOfDay = (value: number) => {
    const date = new Date(value);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000);
  if (days === 0) return `hoje ${clock(time)}`;
  if (days === 1) return `ontem ${clock(time)}`;
  return new Date(time).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Linha de data da lista de uma página monitorada. */
export function watchListWhen(item: FeedItem, now = Date.now()): string {
  if (item.published) return shortWhen(item.published, now);
  if (item.baseline) return "Já estava na página";
  return item.seenAt ? shortWhen(item.seenAt, now) : "";
}

export const isHttpUrl = (url: string | undefined): url is string => !!url && isUrl(url);
