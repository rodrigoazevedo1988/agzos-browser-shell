// Cabeçalhos do CMS (host próprio do CMS): CSP estrita, sem iframe, sem cache e sem referrer.
export const COOKIE_NAME = "__Host-agzos-admin";

export const SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
  "Strict-Transport-Security": "max-age=31536000",
};

/** Cookie da sessão: Secure/HttpOnly/SameSite=Strict e Path=/ (exigências do prefixo __Host-). */
export const sessionCookie = (token: string, maxAgeSeconds: number): string =>
  `${COOKIE_NAME}=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}`;

export const clearCookie = (): string => sessionCookie("", 0);

/** Valor do cookie do CMS na requisição, ou null. */
export function cookieToken(header: string | null): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE_NAME) return rest.join("=") || null;
  }
  return null;
}

/** Origem do CMS: o host vem da configuração (nunca da requisição); o esquema, do nginx. */
export function siteOrigin(request: Request, adminHost: string): string {
  const proto = request.headers.get("x-forwarded-proto");
  const scheme =
    proto === "https" || proto === "http" ? proto : new URL(request.url).protocol.replace(":", "");
  return `${scheme}://${adminHost}`;
}
