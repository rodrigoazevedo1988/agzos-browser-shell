/**
 * 5.5: regras puras do painel do editor de cookies (busca, rascunho do formulário e
 * textos). A validação que vale é a do main (electron/cookie-rules.cjs); aqui só o que o
 * formulário precisa para mostrar e montar o cookie.
 */
import type { CookieIdentity, CookieItem, CookiePartition, CookieSameSite } from "./bridge";

export type CookieDraft = {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  session: boolean;
  /** `datetime-local` (hora local, "AAAA-MM-DDTHH:MM"). */
  expires: string;
  sameSite: CookieSameSite;
};

export const SAME_SITE_LABELS: Record<CookieSameSite, string> = {
  unspecified: "Sem definir",
  no_restriction: "None",
  lax: "Lax",
  strict: "Strict",
};

export const PARTITION_LABELS: Record<CookiePartition, string> = {
  default: "Sessão normal",
  private: "Guia anônima",
  session: "Session Tab",
  profile: "Perfil Google",
};

/** Busca por nome, valor ou domínio (sem diferenciar maiúsculas). */
export function filterCookies(items: CookieItem[], query: string): CookieItem[] {
  const text = query.trim().toLowerCase();
  if (!text) return items;
  return items.filter(
    (item) =>
      item.name.toLowerCase().includes(text) ||
      item.value.toLowerCase().includes(text) ||
      item.domain.toLowerCase().includes(text),
  );
}

export function identityOf(item: CookieItem): CookieIdentity {
  return {
    name: item.name,
    domain: item.domain,
    path: item.path,
    hostOnly: item.hostOnly,
    secure: item.secure,
  };
}

/** Chave estável de um cookie na lista. */
export function cookieKey(item: CookieIdentity): string {
  return `${item.name}\u0000${item.domain}\u0000${item.path}\u0000${item.hostOnly ? 1 : 0}`;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** Segundos → valor de `<input type="datetime-local">` na hora local. */
export function toLocalInput(seconds: number): string {
  const date = new Date(seconds * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** Valor do `datetime-local` → segundos (null se vazio ou inválido). */
export function fromLocalInput(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match.map(Number) as number[];
  const date = new Date(y!, mo! - 1, d!, h!, mi!, s || 0);
  const time = date.getTime();
  return Number.isNaN(time) ? null : Math.floor(time / 1000);
}

/** Rascunho de um cookie novo para o host da guia (sessão, caminho "/"). */
export function emptyDraft(host: string, secure: boolean, now = Date.now()): CookieDraft {
  return {
    name: "",
    value: "",
    domain: host,
    hostOnly: true,
    path: "/",
    secure,
    httpOnly: false,
    session: true,
    expires: toLocalInput(now / 1000 + 30 * 24 * 3600),
    sameSite: "lax",
  };
}

export function draftOf(item: CookieItem, now = Date.now()): CookieDraft {
  return {
    name: item.name,
    value: item.value,
    domain: item.domain.replace(/^\./, ""),
    hostOnly: item.hostOnly,
    path: item.path || "/",
    secure: item.secure,
    httpOnly: item.httpOnly,
    session: item.session,
    expires: toLocalInput(
      !item.session && item.expirationDate ? item.expirationDate : now / 1000 + 30 * 24 * 3600,
    ),
    sameSite: item.sameSite,
  };
}

/** Rascunho → cookie para o main (que valida tudo de novo). */
export function cookieOfDraft(draft: CookieDraft): CookieItem | { error: string } {
  const expirationDate = draft.session ? null : fromLocalInput(draft.expires);
  if (!draft.session && expirationDate === null) return { error: "Escolha a data de expiração." };
  const domain = draft.domain.trim().replace(/^\./, "").toLowerCase();
  return {
    name: draft.name,
    value: draft.value,
    domain: draft.hostOnly ? domain : `.${domain}`,
    hostOnly: draft.hostOnly,
    path: draft.path.trim() || "/",
    secure: draft.secure,
    httpOnly: draft.httpOnly,
    session: draft.session,
    ...(expirationDate === null ? {} : { expirationDate }),
    sameSite: draft.sameSite,
  };
}

/** "Sessão" ou a data/hora local da expiração. */
export function expiryText(item: CookieItem): string {
  if (item.session || !item.expirationDate) return "Sessão";
  const date = new Date(item.expirationDate * 1000);
  return Number.isNaN(date.getTime())
    ? "Sessão"
    : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

/** Aviso depois de importar. */
export function importText(imported: number, skipped: number): string {
  const one = imported === 1 ? "1 cookie importado" : `${imported} cookies importados`;
  if (!skipped) return `${one}.`;
  return `${one}; ${skipped} ${skipped === 1 ? "ficou" : "ficaram"} de fora (outro domínio ou inválido).`;
}

/** Mensagem de um erro do main sem `message`. */
export function errorText(error: string): string {
  switch (error) {
    case "page":
      return "Abra um site (http ou https) para ver os cookies dele.";
    case "tab":
      return "A guia não está carregada.";
    case "unavailable":
      return "O editor de cookies está desligado em Recursos.";
    case "canceled":
      return "";
    default:
      return "Não foi possível concluir.";
  }
}
