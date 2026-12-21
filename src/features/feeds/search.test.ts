import { describe, expect, it } from "vitest";

import { itemSearchText, matchesSearch, searchWords } from "./search";

const item = {
  id: "1",
  feedUrl: "https://site.test/Joana_Araújo",
  feedTitle: "site.test",
  title: "Eleição na cidade",
  snippet: "Resultado sai hoje",
};
const found = (query: string) =>
  matchesSearch(itemSearchText(item, "Meu jornal"), searchWords(query));

describe("pesquisa no Feeds", () => {
  it("ignora acento, caixa e ordem, e exige todas as palavras", () => {
    expect(found("CIDADE eleicao")).toBe(true);
    expect(found("eleição ontem")).toBe(false);
    expect(found("  ")).toBe(true);
  });

  it("acha pelo trecho, pelo nome do feed e pelo caminho da URL, não pelo protocolo", () => {
    expect(found("resultado")).toBe(true);
    expect(found("meu jornal")).toBe(true);
    expect(found("joana araujo")).toBe(true);
    expect(found("https")).toBe(false);
  });
});
