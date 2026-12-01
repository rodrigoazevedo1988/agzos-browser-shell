import { createRequire } from "node:module";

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

describe("5.3.0: cartão no motor de formulários (electron/form-intel.cjs)", () => {
  type Signals = Record<string, unknown>;
  const intel = createRequire(import.meta.url)("../../../electron/form-intel.cjs") as {
    CARD_FILLABLE: Set<string>;
    classifyField: (signals: Signals) => { type: string | null };
    cardFieldValue: (type: string, value: string, signals: Signals) => string;
    matchCardOption: (value: string, options: { value: string; text: string }[]) => number;
  };
  const sig = (extra: Signals): Signals => ({
    tag: "input",
    type: "text",
    autocomplete: "",
    name: "",
    id: "",
    label: "",
    placeholder: "",
    maxLength: 0,
    ...extra,
  });

  it("reconhece os campos cc-* pelo autocomplete; o CVV nunca é preenchível", () => {
    expect(intel.classifyField(sig({ autocomplete: "cc-number" })).type).toBe("cc-number");
    expect(intel.classifyField(sig({ autocomplete: "cc-name" })).type).toBe("cc-name");
    expect(intel.classifyField(sig({ autocomplete: "cc-exp-month" })).type).toBe("cc-exp");
    expect(intel.classifyField(sig({ autocomplete: "cc-csc" })).type).toBe("cc-csc");
    expect([...intel.CARD_FILLABLE].sort()).toEqual(["cc-exp", "cc-name", "cc-number"]);
  });

  it("formata número e validade como o campo pede", () => {
    const n = "4111111111111111";
    expect(intel.cardFieldValue("cc-number", n, sig({}))).toBe(n);
    expect(intel.cardFieldValue("cc-number", n, sig({ maxLength: 19 }))).toBe(
      "4111 1111 1111 1111",
    );
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ autocomplete: "cc-exp" }))).toBe("01/29");
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ placeholder: "MM/AAAA" }))).toBe(
      "01/2029",
    );
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ autocomplete: "cc-exp-month" }))).toBe(
      "01",
    );
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ autocomplete: "cc-exp-year" }))).toBe(
      "2029",
    );
    expect(
      intel.cardFieldValue("cc-exp", "01/29", sig({ autocomplete: "cc-exp-year", maxLength: 2 })),
    ).toBe("29");
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ name: "exp_month" }))).toBe("01");
    expect(intel.cardFieldValue("cc-exp", "01/29", sig({ label: "Ano" }))).toBe("2029");
    expect(intel.cardFieldValue("cc-exp", "lixo", sig({}))).toBe("");
    const months = [
      { value: "", text: "Mês" },
      { value: "1", text: "Janeiro" },
      { value: "2", text: "Fevereiro" },
    ];
    expect(intel.matchCardOption("01", months)).toBe(1);
    const years = [
      { value: "", text: "Ano" },
      { value: "2028", text: "2028" },
      { value: "2029", text: "2029" },
    ];
    expect(intel.matchCardOption("2029", years)).toBe(2);
    expect(intel.matchCardOption("29", [{ value: "29", text: "29" }])).toBe(0);
  });
});

describe("5.3.0: CVV no main (electron/agzos-key.cjs)", () => {
  type Cvv = Map<string, string>;
  const { _internals } = createRequire(import.meta.url)("../../../electron/agzos-key.cjs") as {
    _internals: {
      withoutCvv(entry: object, cvvs: Cvv): object;
      withStoredCvv(entry: object, cvvs: Cvv): object;
    };
  };

  it("a casca nunca recebe o CVV e o navegador nunca grava um novo", () => {
    const cvvs: Cvv = new Map();
    const card = { id: "c1", type: "card", title: "Visa", cardNumber: "4111", cardCvv: "123" };
    expect(_internals.withoutCvv(card, cvvs)).not.toHaveProperty("cardCvv");
    // Editado no navegador: o CVV do Agzos Key volta; o que a casca mandar é ignorado.
    expect(_internals.withStoredCvv({ ...card, cardCvv: "999" }, cvvs)).toMatchObject({
      cardCvv: "123",
    });
    expect(
      _internals.withStoredCvv({ id: "c2", type: "card", cardCvv: "555" }, cvvs),
    ).not.toHaveProperty("cardCvv");
  });
});
