import type { VaultEntry, WalletAutofill } from "@/features/browser/types";
import { hostOf, matchLevel } from "@/features/browser/vault";

/**
 * 5.3.0: métodos de pagamento, endereços/contatos e documentos do Agzos Key. Tudo vive no
 * cofre cifrado (o mesmo das senhas): cartão é a entrada `card` do Agzos Key (sem CVV) e
 * endereço/documento é uma nota segura com `autofill` e o texto legível em `secureNote`
 * (o Agzos Key mostra a nota; o navegador usa os campos). Regras puras.
 */
export type WalletKind = "card" | "address" | "document";

export const WALLET_TAG = "agzos-autofill";

/** Campos de endereço e contato (tipos canônicos do electron/form-intel.cjs). */
export const ADDRESS_FIELDS = [
  { key: "name", label: "Nome completo", placeholder: "Maria Silva" },
  { key: "email", label: "E-mail", placeholder: "maria@exemplo.com" },
  { key: "tel", label: "Telefone", placeholder: "(11) 91234-5678" },
  { key: "company", label: "Empresa", placeholder: "Agzos Ltda." },
  { key: "postal-code", label: "CEP", placeholder: "01310-100" },
  { key: "street", label: "Rua / logradouro", placeholder: "Av. Paulista" },
  { key: "address-number", label: "Número", placeholder: "1000" },
  { key: "address-complement", label: "Complemento", placeholder: "Apto 12" },
  { key: "neighborhood", label: "Bairro", placeholder: "Bela Vista" },
  { key: "city", label: "Cidade", placeholder: "São Paulo" },
  { key: "state", label: "UF", placeholder: "SP" },
  { key: "country", label: "País", placeholder: "Brasil" },
] as const;
export type AddressField = (typeof ADDRESS_FIELDS)[number]["key"];

export const DOCUMENT_TYPES = [
  { id: "cpf", label: "CPF" },
  { id: "rg", label: "RG" },
  { id: "cnh", label: "CNH" },
  { id: "passaporte", label: "Passaporte" },
  { id: "cnpj", label: "CNPJ" },
  { id: "outro", label: "Outro documento" },
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number]["id"];

export const DOCUMENT_FIELDS = [
  { key: "number", label: "Número", placeholder: "000.000.000-00" },
  { key: "name", label: "Nome do titular", placeholder: "Maria Silva" },
  { key: "birth-date", label: "Nascimento", placeholder: "31/12/1990" },
  { key: "issuer", label: "Órgão emissor", placeholder: "SSP/SP" },
  { key: "expiry", label: "Validade", placeholder: "31/12/2030" },
] as const;
export type DocumentField = (typeof DOCUMENT_FIELDS)[number]["key"];

const ADDRESS_KEYS = new Set<string>(ADDRESS_FIELDS.map((field) => field.key));
const DOCUMENT_KEYS = new Set<string>(DOCUMENT_FIELDS.map((field) => field.key));
const DOCUMENT_IDS = new Set<string>(DOCUMENT_TYPES.map((type) => type.id));
const MAX_VALUE = 200;

export const digitsOf = (value: string | undefined | null) => (value ?? "").replace(/\D+/g, "");

/** Tipo de uma entrada da carteira (null: login, nota comum, wi-fi ou apagada). */
export function walletKindOf(entry: VaultEntry): WalletKind | null {
  if (entry.deletedAt) return null;
  if (entry.type === "card") return "card";
  if (entry.type === "secure_note" && entry.autofill) {
    if (entry.autofill.kind === "address") return "address";
    if (entry.autofill.kind === "document") return "document";
  }
  return null;
}

export function walletEntries(entries: readonly VaultEntry[], kind: WalletKind): VaultEntry[] {
  return entries
    .filter((entry) => walletKindOf(entry) === kind)
    .sort(
      (a, b) =>
        (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) ||
        a.title.localeCompare(b.title, "pt-BR") ||
        b.updatedAt - a.updatedAt,
    );
}

// --- Cartões --------------------------------------------------------------------------

/** Número válido pelo dígito verificador (Luhn), 12 a 19 dígitos. */
export function luhnValid(number: string): boolean {
  const digits = digitsOf(number);
  if (digits.length < 12 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** Bandeira pelo prefixo (só para o rótulo; nada depende dela). */
export function cardBrand(number: string): string {
  const digits = digitsOf(number);
  if (/^(4011|4312|4389|4514|4576|5041|5066|5067|509|6277|6362|6363|650|6516|6550)/.test(digits))
    return "Elo";
  if (/^(606282|3841)/.test(digits)) return "Hipercard";
  if (/^4/.test(digits)) return "Visa";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "Mastercard";
  if (/^3[47]/.test(digits)) return "American Express";
  if (/^3(0[0-5]|[68])/.test(digits)) return "Diners";
  return "Cartão";
}

/** Número mascarado para a interface: só os 4 últimos dígitos ("•••• 1234"). */
export function maskCardNumber(number: string | undefined | null): string {
  const digits = digitsOf(number);
  if (!digits) return "";
  return `•••• ${digits.slice(-4)}`;
}

/**
 * Validade digitada ("1/27", "01/2027", "0127", "01-27") → "MM/AA"; "" quando não dá
 * para ler (mês fora de 1–12).
 */
export function normalizeExpiry(value: string): string {
  const text = value.trim();
  let month = "";
  let year = "";
  const parts = text.split(/\s*[/\-.\s]\s*/).filter(Boolean);
  if (parts.length === 2) [month, year] = parts as [string, string];
  else {
    const digits = digitsOf(text);
    if (digits.length === 4) [month, year] = [digits.slice(0, 2), digits.slice(2)];
    else if (digits.length === 6) [month, year] = [digits.slice(0, 2), digits.slice(2)];
    else return "";
  }
  const m = Number(digitsOf(month));
  const y = digitsOf(year);
  if (!Number.isInteger(m) || m < 1 || m > 12 || (y.length !== 2 && y.length !== 4)) return "";
  return `${String(m).padStart(2, "0")}/${y.slice(-2)}`;
}

/** Cartão vencido em `now` (vale até o último dia do mês da validade). */
export function cardExpired(expiry: string | undefined, now: number): boolean {
  const normalized = normalizeExpiry(expiry ?? "");
  if (!normalized) return false;
  const [mm, yy] = normalized.split("/") as [string, string];
  const end = new Date(2000 + Number(yy), Number(mm), 1).getTime();
  return now >= end;
}

/** Entrada `card` pronta para o cofre. Nunca leva CVV. */
export function buildCardEntry(
  input: {
    id: string;
    title?: string | undefined;
    holder: string;
    number: string;
    expiry: string;
    category?: string | undefined;
    url?: string | undefined;
    favorite?: boolean | undefined;
  },
  now: number,
): VaultEntry {
  const number = digitsOf(input.number);
  const title = input.title?.trim() || `${cardBrand(number)} ${maskCardNumber(number)}`;
  const entry: VaultEntry = {
    id: input.id,
    type: "card",
    title: title.slice(0, 120),
    cardholderName: input.holder.trim().slice(0, MAX_VALUE),
    cardNumber: number,
    cardExpiry: normalizeExpiry(input.expiry),
    category: input.category?.trim() || "Finanças",
    tags: [WALLET_TAG],
    updatedAt: now,
  };
  if (input.url?.trim()) entry.url = input.url.trim();
  if (input.favorite) entry.favorite = true;
  return entry;
}

// --- Endereços e documentos -----------------------------------------------------------

function cleanFields(source: Record<string, string>, keys: Set<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (!keys.has(key) || typeof value !== "string") continue;
    const text = value.trim().slice(0, MAX_VALUE);
    if (text) out[key] = text;
  }
  return out;
}

const labelOfDocument = (key: string) =>
  DOCUMENT_FIELDS.find((field) => field.key === key)?.label ?? key;
export const documentTypeLabel = (id: string) =>
  DOCUMENT_TYPES.find((type) => type.id === id)?.label ?? "Documento";

/** Texto da nota segura: o que o Agzos Key mostra (linhas "Rótulo: valor"). */
export function secureNoteText(autofill: WalletAutofill): string {
  if (autofill.kind === "address") {
    return ADDRESS_FIELDS.filter((field) => autofill.fields[field.key])
      .map((field) => `${field.label}: ${autofill.fields[field.key]}`)
      .join("\n");
  }
  const lines = [`Tipo: ${documentTypeLabel(autofill.docType)}`];
  for (const field of DOCUMENT_FIELDS) {
    const value = autofill.fields[field.key];
    if (value) lines.push(`${labelOfDocument(field.key)}: ${value}`);
  }
  return lines.join("\n");
}

export function buildAddressEntry(
  input: {
    id: string;
    title?: string | undefined;
    fields: Record<string, string>;
    category?: string | undefined;
  },
  now: number,
): VaultEntry {
  const fields = cleanFields(input.fields, ADDRESS_KEYS);
  const autofill: WalletAutofill = { kind: "address", fields };
  const title =
    input.title?.trim() ||
    [fields["name"], fields["city"]].filter(Boolean).join(" · ") ||
    "Endereço";
  return {
    id: input.id,
    type: "secure_note",
    title: title.slice(0, 120),
    secureNote: secureNoteText(autofill),
    autofill,
    category: input.category?.trim() || "Pessoal",
    tags: [WALLET_TAG],
    updatedAt: now,
  };
}

export function buildDocumentEntry(
  input: {
    id: string;
    title?: string | undefined;
    docType: string;
    fields: Record<string, string>;
    category?: string | undefined;
  },
  now: number,
): VaultEntry {
  const docType = DOCUMENT_IDS.has(input.docType) ? input.docType : "outro";
  const fields = cleanFields(input.fields, DOCUMENT_KEYS);
  const autofill: WalletAutofill = { kind: "document", docType, fields };
  const title =
    input.title?.trim() ||
    `${documentTypeLabel(docType)}${fields["name"] ? ` · ${fields["name"]}` : ""}`;
  return {
    id: input.id,
    type: "secure_note",
    title: title.slice(0, 120),
    secureNote: secureNoteText(autofill),
    autofill,
    category: input.category?.trim() || "Pessoal",
    tags: [WALLET_TAG],
    updatedAt: now,
  };
}

/** Resumo de uma linha para listas e para o popup (cartão sempre mascarado). */
export function walletSummary(entry: VaultEntry): string {
  const kind = walletKindOf(entry);
  if (kind === "card") {
    return [maskCardNumber(entry.cardNumber), entry.cardExpiry, entry.cardholderName]
      .filter(Boolean)
      .join(" · ");
  }
  if (entry.autofill?.kind === "address") {
    const fields = entry.autofill.fields;
    return [
      fields["street"] && [fields["street"], fields["address-number"]].filter(Boolean).join(", "),
      fields["city"] && [fields["city"], fields["state"]].filter(Boolean).join("/"),
      fields["email"],
    ]
      .filter(Boolean)
      .join(" · ");
  }
  if (entry.autofill?.kind === "document") {
    const number = entry.autofill.fields["number"] ?? "";
    // Documento também não aparece inteiro: só o fim.
    const tail = number.length > 4 ? `•••${number.slice(-3)}` : number;
    return [documentTypeLabel(entry.autofill.docType), tail, entry.autofill.fields["name"]]
      .filter(Boolean)
      .join(" · ");
  }
  return "";
}

// --- Preenchimento --------------------------------------------------------------------

/** Tipos de cartão que o navegador preenche. O CVV (cc-csc) nunca. */
export const CARD_FILL_TYPES = ["cc-number", "cc-name", "cc-exp"] as const;

/** Valores de preenchimento (tipo canônico → valor) de uma entrada da carteira. */
export function walletValues(entry: VaultEntry): Record<string, string> {
  const kind = walletKindOf(entry);
  if (kind === "card") {
    const values: Record<string, string> = {};
    const number = digitsOf(entry.cardNumber);
    if (number) values["cc-number"] = number;
    if (entry.cardholderName?.trim()) values["cc-name"] = entry.cardholderName.trim();
    const expiry = normalizeExpiry(entry.cardExpiry ?? "");
    if (expiry) values["cc-exp"] = expiry;
    return values;
  }
  if (entry.autofill?.kind === "address") return cleanFields(entry.autofill.fields, ADDRESS_KEYS);
  if (entry.autofill?.kind === "document") {
    const { docType, fields } = entry.autofill;
    const values: Record<string, string> = {};
    if (fields["name"]) values["name"] = fields["name"];
    if (fields["birth-date"]) values["birth-date"] = fields["birth-date"];
    if (fields["number"] && (docType === "cpf" || docType === "rg" || docType === "cnpj")) {
      values[docType] = fields["number"];
    }
    return values;
  }
  return {};
}

/** O que oferecer para o campo clicado: cartão em campos cc-*, senão endereço e documento. */
export function walletKindsFor(formKind: string | null, field: string | null): WalletKind[] {
  if (formKind === "payment" || (field ?? "").startsWith("cc-")) return ["card"];
  if (field === "cpf" || field === "rg" || field === "cnpj" || field === "birth-date") {
    return ["document", "address"];
  }
  return ["address", "document"];
}

/**
 * Entradas da carteira que servem para a página aberta. Sem URL valem em qualquer site
 * (como no Chrome); com URL, só no mesmo endereço (`matchLevel` exato, 5.0.5): um
 * subdomínio irmão não recebe o cartão de outro. Só http(s).
 */
export function walletCandidates(
  entries: readonly VaultEntry[],
  pageUrl: string | null | undefined,
  kinds: readonly WalletKind[],
): VaultEntry[] {
  const host = hostOf(pageUrl);
  if (!host || !/^https?:/i.test(pageUrl ?? "")) return [];
  return kinds.flatMap((kind) =>
    walletEntries(entries, kind).filter(
      (entry) => !entry.url?.trim() || matchLevel(entry, host) === "exact",
    ),
  );
}

/** Tira o que nunca pode sair do cofre para a casca ou ser gravado pelo navegador. */
export function withoutCvv<T extends object>(entry: T): T {
  if (!("cardCvv" in entry)) return entry;
  const copy = { ...entry } as T & { cardCvv?: unknown };
  delete copy.cardCvv;
  return copy;
}
