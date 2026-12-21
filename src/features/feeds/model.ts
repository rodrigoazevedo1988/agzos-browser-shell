// 5.4 Leitor de feeds: assinaturas, pastas e itens lidos, gravados na seção "feeds" do
// BrowserStore (os itens em si ficam no cache do main, meta feedCache). Regras puras:
// validar o que veio do disco, assinar, mover, renomear, marcar lido e importar/exportar OPML.

export const FEEDS_URL = "agzos://feeds";
export const FEEDS_TITLE = "Feeds";

export const FEEDS_LIMIT = 500;
export const FOLDERS_LIMIT = 100;
/** Ids de itens lidos guardados (os mais antigos saem primeiro). */
export const READ_LIMIT = 5000;
const NAME_LIMIT = 160;

/** 5.6.0: `parentId` põe a pasta dentro de outra; `collapsed` é a sanfona fechada. */
export type FeedFolder = { id: string; name: string; parentId?: string; collapsed?: boolean };

/**
 * 5.5.6 monitor de páginas: página sem RSS vigiada pelo próprio app. "auto" tenta achar a lista
 * pelo HTML; "render" renderiza a página (view oculta) e aplica o seletor. `every` em minutos.
 */
export type FeedWatch = { selector?: string; mode: "auto" | "render"; every: 15 | 60 | 360 };

export type FeedSubscription = {
  id: string;
  url: string;
  title: string;
  folderId: string | null;
  siteUrl?: string;
  addedAt: number;
  watch?: FeedWatch;
};

export type FeedsLibrary = {
  version: 1;
  folders: FeedFolder[];
  subscriptions: FeedSubscription[];
  read: string[];
};

export const emptyFeedsLibrary = (): FeedsLibrary => ({
  version: 1,
  folders: [],
  subscriptions: [],
  read: [],
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Assinaturas com `watch` no máximo (cada uma vira uma renderização periódica). */
export const WATCH_LIMIT = 50;
const SELECTOR_LIMIT = 500;
const WATCH_EVERY: FeedWatch["every"][] = [15, 60, 360];

/** Valor do disco ou do IPC validado; o que não presta cai no padrão, e não ser objeto some. */
export function parseWatch(value: unknown): FeedWatch | undefined {
  if (!isObject(value)) return undefined;
  const mode = value["mode"] === "render" ? "render" : "auto";
  const every = WATCH_EVERY.find((minutes) => minutes === value["every"]) ?? 60;
  const selector = typeof value["selector"] === "string" ? value["selector"].trim() : "";
  return {
    mode,
    every,
    ...(selector && selector.length <= SELECTOR_LIMIT ? { selector } : {}),
  };
}

const cleanName = (value: unknown, limit = NAME_LIMIT) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";

/** Só http(s); devolve a URL normalizada ou null. */
export function httpUrl(value: unknown, base?: string): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = base ? new URL(value.trim(), base) : new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

export function newFeedsId(prefix: string): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}-${random.toLowerCase()}`;
}

export function parseFeedsLibrary(value: unknown): FeedsLibrary {
  if (!isObject(value)) return emptyFeedsLibrary();
  const folders: FeedFolder[] = [];
  for (const raw of Array.isArray(value["folders"]) ? value["folders"] : []) {
    if (!isObject(raw)) continue;
    const id = cleanName(raw["id"], 64);
    const name = cleanName(raw["name"]);
    if (!id || !name || folders.some((folder) => folder.id === id)) continue;
    const parentId = cleanName(raw["parentId"], 64);
    folders.push({
      id,
      name,
      ...(parentId ? { parentId } : {}),
      ...(raw["collapsed"] === true ? { collapsed: true } : {}),
    });
    if (folders.length >= FOLDERS_LIMIT) break;
  }
  const folderIds = new Set(folders.map((folder) => folder.id));
  // Pai que sumiu ou que fecha um ciclo: a pasta volta para o nível de cima.
  for (const folder of folders) {
    if (!folder.parentId) continue;
    if (!folderIds.has(folder.parentId) || folderTreeIds(folders, folder.id).has(folder.parentId))
      delete folder.parentId;
  }
  const subscriptions: FeedSubscription[] = [];
  for (const raw of Array.isArray(value["subscriptions"]) ? value["subscriptions"] : []) {
    if (!isObject(raw)) continue;
    const id = cleanName(raw["id"], 64);
    const url = httpUrl(raw["url"]);
    if (!id || !url || subscriptions.some((sub) => sub.id === id || sub.url === url)) continue;
    const folderId = typeof raw["folderId"] === "string" ? raw["folderId"] : null;
    const siteUrl = httpUrl(raw["siteUrl"]);
    const watch = parseWatch(raw["watch"]);
    subscriptions.push({
      id,
      url,
      title: cleanName(raw["title"]) || hostLabel(url),
      folderId: folderId && folderIds.has(folderId) ? folderId : null,
      ...(siteUrl ? { siteUrl } : {}),
      addedAt: typeof raw["addedAt"] === "number" ? raw["addedAt"] : 0,
      ...(watch ? { watch } : {}),
    });
    if (subscriptions.length >= FEEDS_LIMIT) break;
  }
  const read = (Array.isArray(value["read"]) ? value["read"] : [])
    .filter((id): id is string => typeof id === "string" && /^[\w-]{1,64}$/.test(id))
    .slice(-READ_LIMIT);
  return { version: 1, folders, subscriptions, read };
}

export function hostLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const watchedCount = (library: FeedsLibrary) =>
  library.subscriptions.filter((sub) => sub.watch).length;

export function addSubscription(
  library: FeedsLibrary,
  feed: {
    url: string;
    title?: string;
    siteUrl?: string;
    folderId?: string | null;
    watch?: FeedWatch;
  },
  now: number,
  id = newFeedsId("feed"),
): FeedsLibrary {
  const url = httpUrl(feed.url);
  if (!url || library.subscriptions.length >= FEEDS_LIMIT) return library;
  const existing = library.subscriptions.find((sub) => sub.url === url);
  if (existing) return library;
  const watch = parseWatch(feed.watch);
  if (watch && watchedCount(library) >= WATCH_LIMIT) return library;
  const folderId =
    feed.folderId && library.folders.some((folder) => folder.id === feed.folderId)
      ? feed.folderId
      : null;
  const siteUrl = httpUrl(feed.siteUrl);
  return {
    ...library,
    subscriptions: [
      ...library.subscriptions,
      {
        id,
        url,
        title: cleanName(feed.title) || hostLabel(url),
        folderId,
        ...(siteUrl ? { siteUrl } : {}),
        addedAt: now,
        ...(watch ? { watch } : {}),
      },
    ],
  };
}

/** Troca só o `watch` da assinatura do id; passar do WATCH_LIMIT devolve a biblioteca igual. */
export function setWatch(library: FeedsLibrary, id: string, watch: FeedWatch): FeedsLibrary {
  const next = parseWatch(watch);
  const target = library.subscriptions.find((sub) => sub.id === id);
  if (!next || !target) return library;
  if (!target.watch && watchedCount(library) >= WATCH_LIMIT) return library;
  return {
    ...library,
    subscriptions: library.subscriptions.map((sub) =>
      sub.id === id ? { ...sub, watch: next } : sub,
    ),
  };
}

export const removeSubscription = (library: FeedsLibrary, id: string): FeedsLibrary => ({
  ...library,
  subscriptions: library.subscriptions.filter((sub) => sub.id !== id),
});

export function renameSubscription(library: FeedsLibrary, id: string, title: string) {
  const name = cleanName(title);
  if (!name) return library;
  return {
    ...library,
    subscriptions: library.subscriptions.map((sub) =>
      sub.id === id ? { ...sub, title: name } : sub,
    ),
  };
}

export function moveSubscription(library: FeedsLibrary, id: string, folderId: string | null) {
  const target =
    folderId && library.folders.some((folder) => folder.id === folderId) ? folderId : null;
  return {
    ...library,
    subscriptions: library.subscriptions.map((sub) =>
      sub.id === id ? { ...sub, folderId: target } : sub,
    ),
  };
}

/** Pastas direto dentro de `parentId` (null: as do nível de cima), na ordem gravada. */
export const childFolders = (folders: FeedFolder[], parentId: string | null): FeedFolder[] =>
  folders.filter((folder) => (folder.parentId ?? null) === parentId);

/** A pasta e tudo que está dentro dela, em qualquer nível. */
export function folderTreeIds(folders: FeedFolder[], id: string): Set<string> {
  const ids = new Set([id]);
  // O Set cresce durante a volta: cada pasta entra uma vez só, mesmo com ciclo no disco.
  for (const current of ids) {
    for (const folder of folders) if (folder.parentId === current) ids.add(folder.id);
  }
  return ids;
}

/** Pastas na ordem da árvore com o caminho inteiro ("Notícias / Esportes"), para os seletores. */
export function folderOptions(
  folders: FeedFolder[],
  parentId: string | null = null,
  prefix = "",
): { id: string; label: string }[] {
  return childFolders(folders, parentId).flatMap((folder) => {
    const label = `${prefix}${folder.name}`;
    return [{ id: folder.id, label }, ...folderOptions(folders, folder.id, `${label} / `)];
  });
}

const folderNamed = (folders: FeedFolder[], name: string, parentId: string | null) =>
  childFolders(folders, parentId).find(
    (folder) => folder.name.toLowerCase() === cleanName(name).toLowerCase(),
  );

/** Cria a pasta; o nome só não pode repetir dentro da mesma pasta de cima. */
export function addFolder(
  library: FeedsLibrary,
  name: string,
  id = newFeedsId("pasta"),
  parentId: string | null = null,
): FeedsLibrary {
  const label = cleanName(name);
  if (!label || library.folders.length >= FOLDERS_LIMIT) return library;
  if (parentId && !library.folders.some((folder) => folder.id === parentId)) return library;
  if (folderNamed(library.folders, label, parentId)) return library;
  return {
    ...library,
    folders: [...library.folders, { id, name: label, ...(parentId ? { parentId } : {}) }],
  };
}

/** Põe a pasta dentro de outra (null: nível de cima); nunca dentro dela mesma. */
export function moveFolder(
  library: FeedsLibrary,
  id: string,
  parentId: string | null,
): FeedsLibrary {
  if (parentId) {
    if (!library.folders.some((folder) => folder.id === parentId)) return library;
    if (folderTreeIds(library.folders, id).has(parentId)) return library;
  }
  return {
    ...library,
    folders: library.folders.map((folder) => {
      if (folder.id !== id) return folder;
      const { parentId: _old, ...rest } = folder;
      return parentId ? { ...rest, parentId } : rest;
    }),
  };
}

/** Abre ou fecha a sanfona da pasta. */
export function setFolderCollapsed(
  library: FeedsLibrary,
  id: string,
  collapsed: boolean,
): FeedsLibrary {
  return {
    ...library,
    folders: library.folders.map((folder) => {
      if (folder.id !== id) return folder;
      const { collapsed: _old, ...rest } = folder;
      return collapsed ? { ...rest, collapsed } : rest;
    }),
  };
}

export function renameFolder(library: FeedsLibrary, id: string, name: string) {
  const label = cleanName(name);
  if (!label) return library;
  return {
    ...library,
    folders: library.folders.map((folder) =>
      folder.id === id ? { ...folder, name: label } : folder,
    ),
  };
}

/** Apaga a pasta; feeds e subpastas dela sobem para a pasta de cima (ou "Sem pasta"). */
export function removeFolder(library: FeedsLibrary, id: string): FeedsLibrary {
  const parentId = library.folders.find((folder) => folder.id === id)?.parentId ?? null;
  const lifted = childFolders(library.folders, id).reduce(
    (current, folder) => moveFolder(current, folder.id, parentId),
    library,
  );
  return {
    ...lifted,
    folders: lifted.folders.filter((folder) => folder.id !== id),
    subscriptions: lifted.subscriptions.map((sub) =>
      sub.folderId === id ? { ...sub, folderId: parentId } : sub,
    ),
  };
}

/** Marca (ou desmarca) itens como lidos. */
export function setRead(library: FeedsLibrary, ids: string[], read: boolean): FeedsLibrary {
  const wanted = new Set(ids);
  const rest = library.read.filter((id) => !wanted.has(id));
  return { ...library, read: read ? [...rest, ...ids].slice(-READ_LIMIT) : rest };
}

export const isRead = (library: FeedsLibrary, id: string) => library.read.includes(id);

/** Não lido: itens `baseline` (já estavam na página monitorada) nunca contam. */
export const isUnreadItem = (read: ReadonlySet<string>, item: { id: string; baseline?: boolean }) =>
  !item.baseline && !read.has(item.id);

/** Contagem de não lidos por URL do feed. */
export function unreadByFeed(
  library: FeedsLibrary,
  items: { id: string; feedUrl: string; baseline?: boolean }[],
): Map<string, number> {
  const read = new Set(library.read);
  const counts = new Map<string, number>();
  for (const item of items) {
    if (!isUnreadItem(read, item)) continue;
    counts.set(item.feedUrl, (counts.get(item.feedUrl) ?? 0) + 1);
  }
  return counts;
}

// --- OPML ------------------------------------------------------------------------------

const xmlEscape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function exportOpml(library: FeedsLibrary, now = Date.now()): string {
  const outline = (sub: FeedSubscription, indent: string) =>
    `${indent}<outline type="${sub.watch ? "link" : "rss"}" text="${xmlEscape(sub.title)}" title="${xmlEscape(sub.title)}" xmlUrl="${xmlEscape(sub.url)}"${sub.siteUrl ? ` htmlUrl="${xmlEscape(sub.siteUrl)}"` : ""}${sub.watch ? ` agzos:watch="${xmlEscape(JSON.stringify(sub.watch))}"` : ""}/>`;
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<opml version="2.0" xmlns:agzos="https://agzosagency.com.br/ns/opml">',
    "  <head>",
    "    <title>Feeds do Agzos Browser</title>",
    `    <dateCreated>${new Date(now).toUTCString()}</dateCreated>`,
    "  </head>",
    "  <body>",
  ];
  const pushFolder = (folder: FeedFolder, indent: string) => {
    const name = xmlEscape(folder.name);
    lines.push(`${indent}<outline text="${name}" title="${name}">`);
    for (const child of childFolders(library.folders, folder.id)) pushFolder(child, `${indent}  `);
    for (const sub of library.subscriptions.filter((item) => item.folderId === folder.id))
      lines.push(outline(sub, `${indent}  `));
    lines.push(`${indent}</outline>`);
  };
  for (const folder of childFolders(library.folders, null)) pushFolder(folder, "    ");
  for (const sub of library.subscriptions.filter((item) => item.folderId === null)) {
    lines.push(outline(sub, "    "));
  }
  lines.push("  </body>", "</opml>", "");
  return lines.join("\n");
}

const decodeXml = (value: string) =>
  value.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (_whole, body: string) => {
    const lower = body.toLowerCase();
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    if (lower === "amp") return "&";
    if (lower === "quot") return '"';
    if (lower === "apos") return "'";
    const code = lower.startsWith("#x") ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1));
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

function attributesOf(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = match[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeXml(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

export type OpmlFeed = {
  url: string;
  title: string;
  siteUrl?: string;
  /** Pasta de cima. */
  folder: string | null;
  /** Caminho completo, só quando o feed está numa subpasta. */
  path?: string[];
  /** Página monitorada (atributo `agzos:watch`); sem ele é um feed comum. */
  watch?: FeedWatch;
};

/** `agzos:watch` do OPML: JSON validado por `parseWatch`; lixo vira feed comum. */
function watchOfOutline(raw: string | undefined): FeedWatch | undefined {
  if (!raw || raw.length > 2000) return undefined;
  try {
    return parseWatch(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

/**
 * Feeds de um OPML. Outlines sem xmlUrl com filhos são pastas, e as aninhadas viram subpastas
 * (`path`). Sem DOMParser: funciona igual na casca e nos testes.
 */
export function parseOpml(text: string): OpmlFeed[] {
  const feeds: OpmlFeed[] = [];
  const folders: (string | null)[] = [];
  const body = text.replace(/<!--[\s\S]*?-->/g, "");
  for (const match of body.matchAll(/<(\/?)outline\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/gi)) {
    if (match[1]) {
      folders.pop();
      continue;
    }
    const attrs = attributesOf(match[2] ?? "");
    const selfClosing = match[3] === "/";
    const url = httpUrl(attrs["xmlurl"]);
    const title = cleanName(attrs["title"] || attrs["text"]);
    const path = folders.filter((folder) => folder !== null);
    if (url) {
      if (!feeds.some((feed) => feed.url === url)) {
        const siteUrl = httpUrl(attrs["htmlurl"]);
        const watch = watchOfOutline(attrs["agzos:watch"]);
        feeds.push({
          url,
          title: title || hostLabel(url),
          ...(siteUrl ? { siteUrl } : {}),
          ...(watch ? { watch } : {}),
          folder: path[0] ?? null,
          ...(path.length > 1 ? { path } : {}),
        });
      }
      if (!selfClosing) folders.push(null);
      continue;
    }
    if (!selfClosing) folders.push(title || null);
  }
  return feeds.slice(0, FEEDS_LIMIT);
}

/** Junta um OPML à biblioteca: cria as pastas que faltam e pula feeds já assinados. */
export function importOpml(
  library: FeedsLibrary,
  feeds: OpmlFeed[],
  now: number,
): { library: FeedsLibrary; added: number } {
  let next = library;
  let added = 0;
  for (const feed of feeds) {
    let folderId: string | null = null;
    for (const name of feed.path ?? (feed.folder ? [feed.folder] : [])) {
      next = addFolder(next, name, undefined, folderId);
      // No limite de pastas a subpasta não nasce: o feed fica na última que existe.
      const folder = folderNamed(next.folders, name, folderId);
      if (!folder) break;
      folderId = folder.id;
    }
    const before = next.subscriptions.length;
    next = addSubscription(next, { ...feed, folderId }, now);
    if (next.subscriptions.length > before) added += 1;
  }
  return { library: next, added };
}
