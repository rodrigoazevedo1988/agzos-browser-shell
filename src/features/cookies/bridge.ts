/**
 * 5.5 (flag `cookie_editor`): editor de cookies da guia visto pela casca. Quem lê e grava
 * é o main (electron/cookie-editor.cjs, `session.cookies` da guia); a casca manda só o id
 * da guia ativa e recebe os cookies do site dela, da partição dela.
 */
export type CookieSameSite = "unspecified" | "no_restriction" | "lax" | "strict";

export type CookieItem = {
  name: string;
  value: string;
  domain: string;
  hostOnly: boolean;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  session: boolean;
  /** Segundos desde 1970 (só quando `session` é false). */
  expirationDate?: number;
  sameSite: CookieSameSite;
};

/** Partição da guia: normal, anônima, Session Tab (4.5) ou perfil Google. */
export type CookiePartition = "default" | "private" | "session" | "profile";

export type CookieSnapshot = {
  url: string;
  host: string;
  partition: CookiePartition;
  cookies: CookieItem[];
};

export type CookieResult =
  | ({ ok: true; imported?: number; skippedCount?: number; removed?: number } & CookieSnapshot)
  | {
      ok: false;
      error: string;
      message?: string;
      partition?: CookiePartition;
    };

export type CookieExportResult =
  | { ok: true; count: number; to: "clipboard" | "file"; fileName?: string }
  | { ok: false; error: string; message?: string };

export type CookieIdentity = Pick<CookieItem, "name" | "domain" | "path" | "hostOnly" | "secure">;
export type CookieFormat = "json" | "netscape";

type CookieOps = {
  list: { payload: { tabId: number }; result: CookieResult };
  save: {
    payload: {
      tabId: number;
      cookie: CookieItem;
      original?: CookieIdentity | undefined;
      reload?: boolean;
    };
    result: CookieResult;
  };
  remove: {
    payload: { tabId: number; cookie: CookieIdentity; reload?: boolean };
    result: CookieResult;
  };
  clear: { payload: { tabId: number; reload?: boolean }; result: CookieResult };
  copy: {
    payload: { tabId: number; cookie: CookieIdentity };
    result: { ok: boolean; error?: string; message?: string };
  };
  export: {
    payload: { tabId: number; format: CookieFormat; to: "clipboard" | "file" };
    result: CookieExportResult;
  };
  import: { payload: { tabId: number; text?: string; reload?: boolean }; result: CookieResult };
};

export type CookieOp = keyof CookieOps;

export type DesktopCookies = {
  cookies<K extends CookieOp>(
    op: K,
    payload: CookieOps[K]["payload"],
  ): Promise<CookieOps[K]["result"]>;
};
