// 5.6.1: pesquisa nos itens do Feeds. Só texto que a lista já tem na casca (o conteúdo inteiro
// fica no cache do main).
import type { FeedItem } from "./bridge";

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Caminho da URL como texto ("/Larissa_Silva" vira "larissa silva"); o domínio não entra. */
function pathWords(url: string | undefined): string {
  if (!url) return "";
  try {
    return decodeURIComponent(new URL(url).pathname).replace(/[/_+.-]+/g, " ");
  } catch {
    return "";
  }
}

/** Palavras da pesquisa, sem acento e sem caixa. */
export const searchWords = (query: string): string[] => fold(query).split(/\s+/).filter(Boolean);

/** Texto pesquisável do item; `feedTitle` é o nome que o usuário deu ao feed. */
export const itemSearchText = (item: FeedItem, feedTitle = ""): string =>
  fold(
    [
      item.title,
      item.snippet,
      item.author,
      item.feedTitle,
      feedTitle,
      pathWords(item.url),
      pathWords(item.feedUrl),
    ].join(" "),
  );

/** Todas as palavras precisam aparecer, em qualquer ordem. */
export const matchesSearch = (text: string, words: string[]): boolean =>
  words.every((word) => text.includes(word));
