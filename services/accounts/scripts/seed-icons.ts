// Baixa o ícone de cada serviço que ainda não tem um (manifesto do site, depois os <link rel=icon>).
// Só https, até 256 KB, tipo conferido pela assinatura (PNG/JPEG/WebP). Rodar uma vez, à mão:
//   ACCOUNTS_DB=/caminho/accounts.db bun scripts/seed-icons.ts
import type { Database } from "bun:sqlite";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { avatarTypeOf } from "../src/avatar.ts";
import { ICON_MAX_BYTES, iconEtagOf, iconProblem } from "../src/catalog.ts";
import { openDatabase } from "../src/db.ts";

const sizeOf = (sizes: unknown): number => {
  const first = typeof sizes === "string" ? /(\d+)x\d+/.exec(sizes) : null;
  return first?.[1] ? Number(first[1]) : 0;
};

const attr = (tag: string, name: string): string | null =>
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.[1] ??
  new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag)?.[2] ??
  null;

const resolveHttps = (value: string | null, base: string): string | null => {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
};

/** Endereços de ícone que a página declara (maiores primeiro), e o do manifesto se houver. */
export function pageIcons(
  html: string,
  base: string,
): { icons: string[]; manifest: string | null } {
  const icons: { url: string; size: number }[] = [];
  let manifest: string | null = null;
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
    const url = resolveHttps(attr(tag, "href"), base);
    if (!url) continue;
    if (rel.includes("manifest")) manifest ??= url;
    else if (rel.includes("icon") || rel.includes("apple-touch-icon")) {
      icons.push({ url, size: sizeOf(attr(tag, "sizes")) });
    }
  }
  icons.sort((a, b) => b.size - a.size);
  return { icons: icons.map((icon) => icon.url), manifest };
}

/** Ícones de um manifesto JSON, maiores primeiro. */
export function manifestIcons(json: string, base: string): string[] {
  try {
    const manifest = JSON.parse(json) as { icons?: { src?: string; sizes?: string }[] };
    return (manifest.icons ?? [])
      .map((icon) => ({ url: resolveHttps(icon.src ?? null, base), size: sizeOf(icon.sizes) }))
      .filter((icon): icon is { url: string; size: number } => icon.url !== null)
      .sort((a, b) => b.size - a.size)
      .map((icon) => icon.url);
  } catch {
    return [];
  }
}

const blockedV4 = (a: number, b: number): boolean =>
  a === 0 ||
  a === 10 ||
  a === 127 ||
  a >= 224 ||
  (a === 100 && b >= 64 && b <= 127) ||
  (a === 169 && b === 254) ||
  (a === 172 && b >= 16 && b <= 31) ||
  (a === 192 && b === 168) ||
  (a === 192 && b === 0) ||
  (a === 198 && (b === 18 || b === 19));

/** IPv6 em 8 grupos de 16 bits (aceita :: e IPv4 pontuado no fim); null se não for IPv6. */
function hextets(address: string): number[] | null {
  if (isIP(address) !== 6) return null;
  let text = address.toLowerCase().split("%")[0] ?? "";
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [, a = 0, b = 0, c = 0, d = 0] = dotted.map(Number);
    text =
      text.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ":" + ((c << 8) | d).toString(16);
  }
  const [head = "", tail] = text.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const fill = tail === undefined ? 0 : 8 - left.length - right.length;
  const all = [...left, ...Array<string>(Math.max(fill, 0)).fill("0"), ...right];
  return all.length === 8 ? all.map((part) => Number.parseInt(part, 16)) : null;
}

/** Endereço que um ícone nunca pode usar: loopback, privado, link-local, CGNAT, único-local etc. */
export function blockedAddress(address: string): boolean {
  if (isIP(address) === 4) {
    const [a = 0, b = 0] = address.split(".").map(Number);
    return blockedV4(a, b);
  }
  const g = hextets(address);
  if (!g) return true;
  const v4 = (): boolean => blockedV4((g[6] ?? 0) >> 8, (g[6] ?? 0) & 255);
  const zeros = (count: number) => g.slice(0, count).every((part) => part === 0);
  if (zeros(6)) return true; // ::, ::1 e ::/96 (IPv4 compatível, obsoleto)
  if (zeros(5) && g[5] === 0xffff) return v4(); // ::ffff:0:0/96 (IPv4 mapeado)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((part) => part === 0)) return v4();
  const first = g[0] ?? 0;
  return (
    (first & 0xfe00) === 0xfc00 || // fc00::/7 único-local
    (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (first & 0xff00) === 0xff00 // multicast
  );
}

/** Só segue para hosts cujos endereços resolvidos são todos públicos. */
async function hostIsPublic(host: string): Promise<boolean> {
  const name = host.replace(/^\[|\]$/g, "");
  if (isIP(name)) return !blockedAddress(name);
  try {
    const found = await lookup(name, { all: true });
    return found.length > 0 && found.every((entry) => !blockedAddress(entry.address));
  } catch {
    return false;
  }
}

/** GET https com até 3 redirecionamentos (todos https) e corpo limitado. */
async function fetchLimited(url: string, limit: number): Promise<Uint8Array | null> {
  let current = url;
  for (let hop = 0; hop < 4; hop += 1) {
    if (!(await hostIsPublic(new URL(current).hostname))) return null;
    const response = await fetch(current, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: { "User-Agent": "agzos-seed-icons/1.0" },
    });
    if (response.status >= 300 && response.status < 400) {
      const next = resolveHttps(response.headers.get("location"), current);
      if (!next) return null;
      current = next;
      continue;
    }
    if (!response.ok || !response.body) return null;
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      total += chunk.byteLength;
      if (total > limit) return null;
      chunks.push(chunk);
    }
    return new Uint8Array(Buffer.concat(chunks));
  }
  return null;
}

async function findIcon(pageUrl: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const page = await fetchLimited(pageUrl, 1024 * 1024).catch(() => null);
  const html = page ? new TextDecoder().decode(page) : "";
  const found = pageIcons(html, pageUrl);
  const candidates: string[] = [];
  if (found.manifest) {
    const raw = await fetchLimited(found.manifest, 256 * 1024).catch(() => null);
    if (raw) candidates.push(...manifestIcons(new TextDecoder().decode(raw), found.manifest));
  }
  candidates.push(...found.icons, new URL("/favicon.ico", pageUrl).href);
  for (const candidate of candidates) {
    const bytes = await fetchLimited(candidate, ICON_MAX_BYTES).catch(() => null);
    if (bytes && iconProblem(bytes) === null) {
      return { bytes, mime: avatarTypeOf(bytes) as string };
    }
  }
  return null;
}

export async function seedIcons(db: Database, log: (line: string) => void = console.log) {
  const rows = db
    .query("SELECT slug, url FROM catalog_items WHERE icon IS NULL ORDER BY position, id")
    .all() as { slug: string; url: string }[];
  const save = db.query(
    "UPDATE catalog_items SET icon = ?, icon_mime = ?, icon_etag = ?, updated_at = ? WHERE slug = ?",
  );
  for (const row of rows) {
    const icon = await findIcon(row.url);
    if (!icon) {
      log(`${row.slug}: sem ícone aceitável (fica a inicial do nome)`);
      continue;
    }
    save.run(icon.bytes, icon.mime, iconEtagOf(icon.bytes), Date.now(), row.slug);
    log(`${row.slug}: ${icon.mime}, ${icon.bytes.byteLength} bytes`);
  }
}

if (import.meta.main) {
  const db = openDatabase(process.env["ACCOUNTS_DB"] ?? "./data/accounts.db");
  await seedIcons(db);
  db.close();
}
