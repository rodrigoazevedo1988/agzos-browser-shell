import { describe, expect, it } from "vitest";

import type { VaultEntry } from "@/features/browser/types";

import {
  buildAddressEntry,
  buildCardEntry,
  buildDocumentEntry,
  cardBrand,
  cardExpired,
  luhnValid,
  maskCardNumber,
  normalizeExpiry,
  walletCandidates,
  walletKindOf,
  walletKindsFor,
  walletSummary,
  walletValues,
  withoutCvv,
} from "./wallet";

const NOW = new Date(2026, 11, 1, 12).getTime();
const VISA = "4111 1111 1111 1111";

describe("5.3.0: carteira do Agzos Key (cartões, endereços, documentos)", () => {
  it("cartão: Luhn, bandeira, máscara e validade", () => {
    expect(luhnValid(VISA)).toBe(true);
    expect(luhnValid("4111 1111 1111 1112")).toBe(false);
    expect(luhnValid("1234")).toBe(false);
    expect(cardBrand(VISA)).toBe("Visa");
    expect(cardBrand("5555 5555 5555 4444")).toBe("Mastercard");
    expect(cardBrand("3782 822463 10005")).toBe("American Express");
    expect(cardBrand("6362 9700 0045 7013")).toBe("Elo");
    expect(maskCardNumber(VISA)).toBe("•••• 1111");
    expect(maskCardNumber("")).toBe("");
    expect(normalizeExpiry("1/27")).toBe("01/27");
    expect(normalizeExpiry("01/2027")).toBe("01/27");
    expect(normalizeExpiry("0127")).toBe("01/27");
    expect(normalizeExpiry("12-30")).toBe("12/30");
    expect(normalizeExpiry("13/27")).toBe("");
    expect(normalizeExpiry("abc")).toBe("");
    expect(cardExpired("11/26", NOW)).toBe(true);
    expect(cardExpired("12/26", NOW)).toBe(false);
  });

  it("entrada de cartão vai como `card` do Agzos Key, sem CVV, e o resumo é mascarado", () => {
    const entry = buildCardEntry(
      { id: "c1", holder: " Maria Silva ", number: VISA, expiry: "1/29" },
      NOW,
    );
    expect(entry).toMatchObject({
      type: "card",
      title: "Visa •••• 1111",
      cardholderName: "Maria Silva",
      cardNumber: "4111111111111111",
      cardExpiry: "01/29",
      category: "Finanças",
    });
    expect("cardCvv" in entry).toBe(false);
    expect(walletKindOf(entry)).toBe("card");
    expect(walletSummary(entry)).toBe("•••• 1111 · 01/29 · Maria Silva");
    expect(walletSummary(entry)).not.toContain("4111111111111111");
    // Nunca preenche CVV.
    expect(walletValues(entry)).toEqual({
      "cc-number": "4111111111111111",
      "cc-name": "Maria Silva",
      "cc-exp": "01/29",
    });
    const fromKey = { ...entry, cardCvv: "123" } as VaultEntry & { cardCvv: string };
    expect(withoutCvv(fromKey)).not.toHaveProperty("cardCvv");
    expect(walletValues(fromKey)).not.toHaveProperty("cc-csc");
  });

  it("endereço e documento: nota segura legível com os campos de preenchimento", () => {
    const address = buildAddressEntry(
      {
        id: "a1",
        fields: {
          name: "Maria Silva",
          email: "maria@exemplo.com",
          street: "Av. Paulista",
          "address-number": "1000",
          city: "São Paulo",
          state: "SP",
          hack: "x",
          tel: "  ",
        },
      },
      NOW,
    );
    expect(address.type).toBe("secure_note");
    expect(address.title).toBe("Maria Silva · São Paulo");
    expect(address.autofill).toEqual({
      kind: "address",
      fields: {
        name: "Maria Silva",
        email: "maria@exemplo.com",
        street: "Av. Paulista",
        "address-number": "1000",
        city: "São Paulo",
        state: "SP",
      },
    });
    expect(address.secureNote).toContain("Rua / logradouro: Av. Paulista");
    expect(walletSummary(address)).toBe("Av. Paulista, 1000 · São Paulo/SP · maria@exemplo.com");
    expect(walletValues(address)["email"]).toBe("maria@exemplo.com");

    const cpf = buildDocumentEntry(
      { id: "d1", docType: "cpf", fields: { number: "123.456.789-09", name: "Maria Silva" } },
      NOW,
    );
    expect(cpf.title).toBe("CPF · Maria Silva");
    expect(cpf.secureNote).toContain("Tipo: CPF");
    expect(walletValues(cpf)).toEqual({ name: "Maria Silva", cpf: "123.456.789-09" });
    expect(walletSummary(cpf)).toBe("CPF · •••-09 · Maria Silva");
    const cnh = buildDocumentEntry({ id: "d2", docType: "cnh", fields: { number: "999" } }, NOW);
    // CNH não tem campo próprio nos formulários: não vira CPF/RG.
    expect(walletValues(cnh)).toEqual({});
    expect(buildDocumentEntry({ id: "d3", docType: "xx", fields: {} }, NOW).autofill).toMatchObject(
      { docType: "outro" },
    );
  });

  it("logins, notas comuns e apagadas não são da carteira", () => {
    const base = { id: "x", title: "x", category: "Pessoal", updatedAt: 1 };
    expect(walletKindOf({ ...base, type: "login" })).toBe(null);
    expect(walletKindOf({ ...base, type: "secure_note" })).toBe(null);
    expect(walletKindOf({ ...base, type: "card", deletedAt: 5 })).toBe(null);
  });

  it("sugestões respeitam o endereço da entrada (matchLevel exato) e só http(s)", () => {
    const anywhere = buildCardEntry({ id: "c1", holder: "A", number: VISA, expiry: "01/29" }, NOW);
    const shop = buildCardEntry(
      { id: "c2", holder: "B", number: VISA, expiry: "01/29", url: "https://loja.exemplo.com" },
      NOW,
    );
    const home = buildAddressEntry({ id: "a1", fields: { city: "Rio" } }, NOW);
    const entries = [anywhere, shop, home];
    const ids = (url: string, kinds: Parameters<typeof walletCandidates>[2]) =>
      walletCandidates(entries, url, kinds).map((entry) => entry.id);
    expect(ids("https://loja.exemplo.com/checkout", ["card"])).toEqual(["c1", "c2"]);
    // Subdomínio filho do endereço salvo: exato.
    expect(ids("https://pay.loja.exemplo.com/", ["card"])).toEqual(["c1", "c2"]);
    // Irmão (outro subdomínio do mesmo site) e outro site: o cartão daquele endereço não vem.
    expect(ids("https://blog.exemplo.com/", ["card"])).toEqual(["c1"]);
    expect(ids("https://outro.com/", ["card"])).toEqual(["c1"]);
    expect(ids("https://outro.com/", ["address", "document"])).toEqual(["a1"]);
    expect(ids("agzos://configuracoes", ["card"])).toEqual([]);
    expect(ids("file:///tmp/a.html", ["address"])).toEqual([]);
  });

  it("o campo clicado decide o que oferecer", () => {
    expect(walletKindsFor("payment", "cc-number")).toEqual(["card"]);
    expect(walletKindsFor("generic", "cc-exp")).toEqual(["card"]);
    expect(walletKindsFor("signup", "cpf")).toEqual(["document", "address"]);
    expect(walletKindsFor("address", "postal-code")).toEqual(["address", "document"]);
  });
});
