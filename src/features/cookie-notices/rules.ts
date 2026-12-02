/**
 * 5.4.0: "Ocultar avisos de cookies" (como o Vivaldi). O main aplica a lista anti-aviso
 * (electron/adblock.cjs, motor "cookies"); aqui ficam as regras puras da casca: a opção
 * global (`prefs.cookieNotices`) e os sites onde os avisos continuam aparecendo
 * (`prefs.cookieNoticeHosts`, mesmo formato de host do "pausar neste site").
 */

/** Host no formato das exceções (sem "www."); null fora de http(s). */
export function cookieNoticeHostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Os avisos de cookies estão sendo ocultados nesta página? */
export function cookieNoticesHidden(
  prefs: { cookieNotices: boolean; cookieNoticeHosts: readonly string[] },
  url: string,
): boolean {
  if (!prefs.cookieNotices) return false;
  const host = cookieNoticeHostOf(url);
  return host !== null && !prefs.cookieNoticeHosts.includes(host);
}

/** Liga (`hide: true`, sai das exceções) ou desliga (entra nas exceções) num site. */
export function withCookieNoticeHost(
  hosts: readonly string[],
  host: string,
  hide: boolean,
): string[] {
  const others = hosts.filter((item) => item !== host);
  return hide ? others : [...others, host];
}
