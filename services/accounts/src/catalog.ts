// Catálogo dos Serviços Agzos (5.5.8): regras puras de validação e as consultas que o
// navegador (GET /catalog) e o CMS usam. Nada aqui lê token nem senha.
import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { avatarTypeOf } from "./avatar.ts";
import { normalizeEmail } from "./security.ts";

/** Cópia de FLAG_DEFAULTS de electron/feature-flags.cjs + agzos_services (um teste confere). */
export const FLAG_NAMES: readonly string[] = [
  "devtools",
  "print_shield",
  "scroll_stitch",
  "copilot",
  "rewind",
  "kiosk",
  "pwa_mac_apps",
  "ytdlp",
  "editor",
  "cast",
  "default_browser",
  "command_chains",
  "tab_tiling",
  "named_sessions",
  "focus_tools",
  "tab_stacks",
  "spatial_nav",
  "status_bar",
  "auto_hide_ui",
  "toolbar_editor",
  "theme_share",
  "feeds",
  "calendar",
  "dashboard",
  "cookie_notices",
  "history_stats",
  "cookie_editor",
  "reader_clean",
  "paywall_bypass",
  "volume_boost",
  "tab_groups_v2",
  "tab_rename",
  "page_watch",
  "agzos_services",
];

export const OPEN_MODES = ["pwa", "tab", "panel"] as const;
export const ACCESS_LEVELS = ["free", "premium", "emails"] as const;
export const PLACEMENTS = ["conta", "newtab"] as const;
export const ICON_MAX_BYTES = 256 * 1024;
export const SLUG_PATTERN = /^[a-z0-9-]{2,26}$/;
const EMAILS_MAX = 200;

export type OpenMode = (typeof OPEN_MODES)[number];
export type Access = (typeof ACCESS_LEVELS)[number];
export type Placement = (typeof PLACEMENTS)[number];

/** Item como o navegador recebe. url/scope/extensão somem quando locked. */
export type CatalogItem = {
  slug: string;
  name: string;
  description: string;
  url?: string;
  scope?: string;
  openMode: OpenMode;
  allowPanel: boolean;
  locked: boolean;
  iconEtag?: string;
  extensionStoreId?: string;
  extensionCrxUrl?: string;
  position: number;
};
export type CatalogNotice = { id: number; text: string; link?: string; placement: Placement };

/** Item validado para gravar (campos do CMS). */
export type ItemInput = {
  slug: string;
  name: string;
  description: string;
  url: string;
  scope: string | null;
  openMode: OpenMode;
  allowPanel: boolean;
  position: number;
  enabled: boolean;
  access: Access;
  emails: string[];
  extensionStoreId: string | null;
  extensionCrxUrl: string | null;
};
export type NoticeInput = {
  text: string;
  link: string | null;
  startsAt: number | null;
  endsAt: number | null;
  placement: Placement;
  access: Access;
  emails: string[];
};
export type Checked<T> = { ok: true; item: T } | { ok: false; field: string };

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Só https, sem usuário/senha e dentro do limite; devolve a URL normalizada. */
export function httpsUrl(value: unknown, max = 2000): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > max) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

const text = (value: unknown, max: number, required: boolean): string | null => {
  if (typeof value !== "string") return required ? null : "";
  const clean = value.trim();
  if (required && clean.length === 0) return null;
  return clean.length > max ? null : clean;
};

/** Lista de e-mails normalizados e sem repetição; null quando passa de 200 ou algum não vale. */
export function cleanEmails(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  const list = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[\s,;]+/).filter(Boolean)
      : null;
  if (!list || list.length > EMAILS_MAX) return null;
  const out = new Set<string>();
  for (const entry of list) {
    const email = normalizeEmail(entry);
    if (!email) return null;
    out.add(email);
  }
  return [...out];
}

const pick = (input: Raw, camel: string, snake: string): unknown =>
  input[camel] !== undefined ? input[camel] : input[snake];

export function validateItem(input: unknown): Checked<ItemInput> {
  if (!isRaw(input)) return { ok: false, field: "item" };
  const slug = input.slug;
  if (typeof slug !== "string" || !SLUG_PATTERN.test(slug)) return { ok: false, field: "slug" };
  const name = text(input.name, 60, true);
  if (name === null) return { ok: false, field: "name" };
  const description = text(input.description, 200, false);
  if (description === null) return { ok: false, field: "description" };
  const url = httpsUrl(input.url);
  if (!url) return { ok: false, field: "url" };
  let scope: string | null = null;
  if (input.scope !== undefined && input.scope !== null && input.scope !== "") {
    scope = httpsUrl(input.scope);
    if (!scope) return { ok: false, field: "scope" };
  }
  const openMode = pick(input, "openMode", "open_mode") ?? "pwa";
  if (!(OPEN_MODES as readonly unknown[]).includes(openMode)) {
    return { ok: false, field: "openMode" };
  }
  const allowPanel = pick(input, "allowPanel", "allow_panel") ?? true;
  if (typeof allowPanel !== "boolean") return { ok: false, field: "allowPanel" };
  const position = input.position ?? 0;
  if (!Number.isInteger(position) || Math.abs(position as number) > 100000) {
    return { ok: false, field: "position" };
  }
  const enabled = input.enabled ?? true;
  if (typeof enabled !== "boolean") return { ok: false, field: "enabled" };
  const access = input.access ?? "free";
  if (!(ACCESS_LEVELS as readonly unknown[]).includes(access))
    return { ok: false, field: "access" };
  const emails = cleanEmails(input.emails);
  if (!emails) return { ok: false, field: "emails" };
  if (access === "emails" && emails.length === 0) return { ok: false, field: "emails" };
  const storeId = pick(input, "extensionStoreId", "extension_store_id");
  if (storeId !== undefined && storeId !== null && storeId !== "") {
    if (typeof storeId !== "string" || !/^[a-p]{32}$/.test(storeId)) {
      return { ok: false, field: "extensionStoreId" };
    }
  }
  const crxRaw = pick(input, "extensionCrxUrl", "extension_crx_url");
  let crx: string | null = null;
  if (crxRaw !== undefined && crxRaw !== null && crxRaw !== "") {
    crx = httpsUrl(crxRaw);
    if (!crx) return { ok: false, field: "extensionCrxUrl" };
  }
  return {
    ok: true,
    item: {
      slug,
      name,
      description,
      url,
      scope,
      openMode: openMode as OpenMode,
      allowPanel,
      position: position as number,
      enabled,
      access: access as Access,
      emails: access === "emails" ? emails : [],
      extensionStoreId: typeof storeId === "string" && storeId ? storeId : null,
      extensionCrxUrl: crx,
    },
  };
}

export function validateNotice(input: unknown): Checked<NoticeInput> {
  if (!isRaw(input)) return { ok: false, field: "notice" };
  const body = text(input.text, 280, true);
  if (body === null) return { ok: false, field: "text" };
  let link: string | null = null;
  if (input.link !== undefined && input.link !== null && input.link !== "") {
    link = httpsUrl(input.link);
    if (!link) return { ok: false, field: "link" };
  }
  const time = (value: unknown): number | null | undefined => {
    if (value === undefined || value === null) return null;
    return Number.isInteger(value) && (value as number) >= 0 ? (value as number) : undefined;
  };
  const startsAt = time(pick(input, "startsAt", "starts_at"));
  if (startsAt === undefined) return { ok: false, field: "startsAt" };
  const endsAt = time(pick(input, "endsAt", "ends_at"));
  if (endsAt === undefined) return { ok: false, field: "endsAt" };
  if (startsAt !== null && endsAt !== null && endsAt <= startsAt)
    return { ok: false, field: "endsAt" };
  const placement = input.placement ?? "conta";
  if (!(PLACEMENTS as readonly unknown[]).includes(placement)) {
    return { ok: false, field: "placement" };
  }
  const access = input.access ?? "free";
  if (!(ACCESS_LEVELS as readonly unknown[]).includes(access))
    return { ok: false, field: "access" };
  const emails = cleanEmails(input.emails);
  if (!emails) return { ok: false, field: "emails" };
  if (access === "emails" && emails.length === 0) return { ok: false, field: "emails" };
  return {
    ok: true,
    item: {
      text: body,
      link,
      startsAt,
      endsAt,
      placement: placement as Placement,
      access: access as Access,
      emails: access === "emails" ? emails : [],
    },
  };
}

/** Tipo do ícone pela assinatura (PNG/JPEG/WebP até 256 KB); SVG e o resto são recusados. */
export function iconProblem(bytes: Uint8Array): "empty" | "too_big" | "bad_type" | null {
  if (bytes.byteLength === 0) return "empty";
  if (bytes.byteLength > ICON_MAX_BYTES) return "too_big";
  return avatarTypeOf(bytes) ? null : "bad_type";
}

/** Versão curta do conteúdo do ícone, usada em ?v= e no cache imutável. */
export const iconEtagOf = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex").slice(0, 16);

// --- Consultas ---

export type Viewer = { plan: "free" | "premium"; email: string };

type ItemRow = {
  slug: string;
  name: string;
  description: string;
  url: string;
  scope: string | null;
  icon_etag: string | null;
  open_mode: OpenMode;
  allow_panel: number;
  position: number;
  access: Access;
  emails: string | null;
  extension_store_id: string | null;
  extension_crx_url: string | null;
};

const parseEmails = (json: string | null): string[] => {
  if (!json) return [];
  try {
    const list: unknown = JSON.parse(json);
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === "string") : [];
  } catch {
    return [];
  }
};

/** Quem enxerga: premium vale para qualquer plano (vem trancado); emails só para a lista. */
export function canSee(row: { access: Access; emails: string | null }, viewer: Viewer): boolean {
  if (row.access !== "emails") return true;
  const email = normalizeEmail(viewer.email);
  return email !== null && parseEmails(row.emails).includes(email);
}

export function catalogFor(
  db: Database,
  viewer: Viewer,
  now: number,
): {
  version: string;
  items: CatalogItem[];
  flags: Record<string, boolean>;
  notices: CatalogNotice[];
} {
  const rows = db
    .query(
      `SELECT slug, name, description, url, scope, icon_etag, open_mode, allow_panel, position,
              access, emails, extension_store_id, extension_crx_url
       FROM catalog_items WHERE enabled = 1 ORDER BY position, id`,
    )
    .all() as ItemRow[];
  const items: CatalogItem[] = [];
  for (const row of rows) {
    if (!canSee(row, viewer)) continue;
    const locked = row.access === "premium" && viewer.plan !== "premium";
    const item: CatalogItem = {
      slug: row.slug,
      name: row.name,
      description: row.description,
      openMode: row.open_mode,
      allowPanel: row.allow_panel === 1,
      locked,
      position: row.position,
    };
    if (row.icon_etag) item.iconEtag = row.icon_etag;
    if (!locked) {
      item.url = row.url;
      item.scope = row.scope ?? new URL(row.url).origin;
      if (row.extension_store_id) item.extensionStoreId = row.extension_store_id;
      if (row.extension_crx_url) item.extensionCrxUrl = row.extension_crx_url;
    }
    items.push(item);
  }
  const flags: Record<string, boolean> = {};
  const flagRows = db.query("SELECT name, value FROM catalog_flags ORDER BY name").all() as {
    name: string;
    value: number;
  }[];
  for (const row of flagRows) {
    if (FLAG_NAMES.includes(row.name)) flags[row.name] = row.value === 1;
  }
  const noticeRows = db
    .query(
      `SELECT id, text, link, placement, access, emails FROM catalog_notices
       WHERE (starts_at IS NULL OR starts_at <= ?1) AND (ends_at IS NULL OR ends_at > ?1)
       ORDER BY id`,
    )
    .all(now) as {
    id: number;
    text: string;
    link: string | null;
    placement: Placement;
    access: Access;
    emails: string | null;
  }[];
  const notices: CatalogNotice[] = [];
  for (const row of noticeRows) {
    if (!canSee(row, viewer)) continue;
    if (row.access === "premium" && viewer.plan !== "premium") continue;
    const notice: CatalogNotice = { id: row.id, text: row.text, placement: row.placement };
    if (row.link) notice.link = row.link;
    notices.push(notice);
  }
  const version = `"${createHash("sha256")
    .update(JSON.stringify({ items, flags, notices }))
    .digest("hex")
    .slice(0, 32)}"`;
  return { version, items, flags, notices };
}

export type IconRow = {
  mime: string;
  data: Uint8Array;
  etag: string;
  access: Access;
  emails: string | null;
};

/** Ícone de um item ativo (ou null). Quem chama confere canSee. */
export function iconOf(db: Database, slug: string): IconRow | null {
  const row = db
    .query(
      `SELECT icon_mime AS mime, icon AS data, icon_etag AS etag, access, emails
       FROM catalog_items WHERE slug = ? AND enabled = 1 AND icon IS NOT NULL`,
    )
    .get(slug) as IconRow | null;
  return row;
}
