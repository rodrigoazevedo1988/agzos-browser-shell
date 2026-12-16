// 5.4 Leitor de feeds (flag `feeds`), lado do main:
// - parser XML pequeno e tolerante (sem dependência) e leitura de RSS 2.0, Atom e RDF/RSS 1.0;
// - descoberta de feeds numa página HTML (<link rel=alternate>) e URL de canal do YouTube;
// - busca só http(s), com limite de tamanho, tempo máximo e ETag/Last-Modified;
// - cache dos itens no meta `feedCache` (as assinaturas, pastas e lidos ficam na seção
//   `feeds` do BrowserStore, gravada pela casca) e atualização periódica.
// O HTML dos itens fica como texto: quem mostra é a casca, que converte em elementos React
// (src/features/feeds/sanitize.ts), nunca em innerHTML.

const crypto = require("node:crypto");

const FEED_MAX_BYTES = 5 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20_000;
const ITEMS_PER_FEED = 60;
const CONTENT_LIMIT = 12_000;
const TEXT_LIMIT = 300;
const SNIPPET_LIMIT = 220;
const FEEDS_LIMIT = 500;
const XML_DEPTH_LIMIT = 64;
const XML_NODES_LIMIT = 200_000;
/** Atualização periódica: cada feed no máximo a cada hora; a checagem roda a cada 15 min. */
const REFRESH_EVERY_MS = 60 * 60 * 1000;
const TICK_MS = 15 * 60 * 1000;
const FIRST_TICK_MS = 20_000;
const CONCURRENCY = 4;

const FEED_TYPES = [
  "application/rss+xml",
  "application/atom+xml",
  "application/rdf+xml",
  "application/xml",
  "text/xml",
];

// --- XML -----------------------------------------------------------------------------

const NAMED_ENTITIES = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  copy: "©",
  reg: "®",
  trade: "™",
  euro: "€",
  middot: "·",
  bull: "•",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  atilde: "ã",
  otilde: "õ",
  ccedil: "ç",
  acirc: "â",
  ecirc: "ê",
  ocirc: "ô",
  agrave: "à",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Atilde: "Ã",
  Otilde: "Õ",
  Ccedil: "Ç",
};

function decodeEntities(text) {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1));
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      if (code >= 0xd800 && code <= 0xdfff) return "";
      return String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body)
      ? NAMED_ENTITIES[body]
      : whole;
  });
}

function parseAttributes(source) {
  const attrs = {};
  const pattern = /([^\s=/]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match;
  while ((match = pattern.exec(source))) {
    const name = match[1];
    if (!name || Object.prototype.hasOwnProperty.call(attrs, name)) continue;
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/**
 * XML em árvore `{ name, attrs, children }` (filhos: elementos ou texto). Tolerante a feeds
 * mal formados: fecha o que ficou aberto e ignora fechamentos sem par. Sem DTD/entidades
 * externas (nada é buscado nem expandido além das entidades conhecidas).
 */
function parseXml(text) {
  const root = { name: "#document", attrs: {}, children: [] };
  const stack = [root];
  let index = 0;
  let nodes = 0;
  const length = text.length;
  const top = () => stack[stack.length - 1];
  const pushText = (value) => {
    if (!value) return;
    const parent = top();
    const last = parent.children[parent.children.length - 1];
    if (typeof last === "string") parent.children[parent.children.length - 1] = last + value;
    else parent.children.push(value);
  };
  while (index < length) {
    const open = text.indexOf("<", index);
    if (open < 0) {
      pushText(decodeEntities(text.slice(index)));
      break;
    }
    if (open > index) pushText(decodeEntities(text.slice(index, open)));
    if (text.startsWith("<!--", open)) {
      const end = text.indexOf("-->", open + 4);
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", open)) {
      const end = text.indexOf("]]>", open + 9);
      pushText(text.slice(open + 9, end < 0 ? length : end));
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (text.startsWith("<?", open)) {
      const end = text.indexOf("?>", open + 2);
      index = end < 0 ? length : end + 2;
      continue;
    }
    if (text.startsWith("<!", open)) {
      // <!DOCTYPE ...> com ou sem subconjunto interno [...]: ignorado.
      let depth = 0;
      let cursor = open + 2;
      while (cursor < length) {
        const char = text[cursor];
        if (char === "[") depth += 1;
        else if (char === "]") depth -= 1;
        else if (char === ">" && depth <= 0) break;
        cursor += 1;
      }
      index = cursor + 1;
      continue;
    }
    // Fim da tag, respeitando aspas nos atributos.
    let cursor = open + 1;
    let quote = "";
    while (cursor < length) {
      const char = text[cursor];
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      cursor += 1;
    }
    const body = text.slice(open + 1, cursor);
    index = cursor + 1;
    if (body.startsWith("/")) {
      const name = body.slice(1).trim();
      for (let at = stack.length - 1; at > 0; at -= 1) {
        if (stack[at].name === name) {
          stack.length = at;
          break;
        }
      }
      continue;
    }
    const selfClosing = body.endsWith("/");
    const inner = selfClosing ? body.slice(0, -1) : body;
    const nameMatch = /^[^\s/>]+/.exec(inner);
    if (!nameMatch) {
      pushText("<");
      index = open + 1;
      continue;
    }
    nodes += 1;
    if (nodes > XML_NODES_LIMIT) break;
    const element = {
      name: nameMatch[0],
      attrs: parseAttributes(inner.slice(nameMatch[0].length)),
      children: [],
    };
    top().children.push(element);
    if (!selfClosing && stack.length < XML_DEPTH_LIMIT) stack.push(element);
  }
  return root;
}

const localName = (name) => {
  const at = name.indexOf(":");
  return at < 0 ? name : name.slice(at + 1);
};
const prefixOf = (name) => {
  const at = name.indexOf(":");
  return at < 0 ? "" : name.slice(0, at);
};
// Prefixos que são "o próprio formato" (atom:link num RSS continua sendo outro elemento).
const PLAIN_PREFIXES = new Set(["", "rss", "rss1", "rdf1"]);

const elementsOf = (node) => node.children.filter((child) => typeof child !== "string");

/** Filhos com o nome pedido: "title" casa sem prefixo; "media:thumbnail" casa exato. */
function childrenNamed(node, name) {
  const wantPrefix = prefixOf(name);
  const wantLocal = localName(name);
  return elementsOf(node).filter((child) => {
    const prefix = prefixOf(child.name);
    if (localName(child.name) !== wantLocal) return false;
    return wantPrefix ? prefix === wantPrefix : PLAIN_PREFIXES.has(prefix);
  });
}
const childNamed = (node, ...names) => {
  for (const name of names) {
    const found = childrenNamed(node, name)[0];
    if (found) return found;
  }
  return null;
};

function textOf(node) {
  if (!node) return "";
  let out = "";
  for (const child of node.children) out += typeof child === "string" ? child : textOf(child);
  return out;
}

const escapeHtml = (value) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Atom type="xhtml": os filhos voltam a ser HTML (texto; a casca é quem interpreta). */
function serialize(node) {
  let out = "";
  for (const child of node.children) {
    if (typeof child === "string") {
      out += escapeHtml(child);
      continue;
    }
    const name = localName(child.name);
    const attrs = Object.entries(child.attrs)
      .filter(([key]) => !key.startsWith("xmlns"))
      .map(([key, value]) => ` ${localName(key)}="${escapeHtml(value)}"`)
      .join("");
    out += `<${name}${attrs}>${serialize(child)}</${name}>`;
  }
  return out;
}

const clean = (value, limit = TEXT_LIMIT) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";

/** Texto sem marcação, para títulos e trechos (o HTML do título vira texto). */
function plainText(html, limit = TEXT_LIMIT) {
  const stripped = String(html ?? "")
    .replace(/<(script|style)[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ");
  return clean(decodeEntities(stripped), limit);
}

function absoluteHttp(value, base) {
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    const url = base ? new URL(value.trim(), base) : new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function parseDate(value) {
  const text = clean(value, 80);
  if (!text) return undefined;
  let time = Date.parse(text);
  if (!Number.isFinite(time)) {
    // RFC 822 com dia da semana em outro idioma ou fuso por extenso: tenta sem o dia.
    time = Date.parse(text.replace(/^[^,]*,\s*/, ""));
  }
  return Number.isFinite(time) ? time : undefined;
}

function itemId(feedUrl, key) {
  return crypto.createHash("sha1").update(`${feedUrl}\n${key}`).digest("hex").slice(0, 16);
}

function atomLink(node, base, rel = "alternate") {
  // No RSS, o <atom:link> também conta (depois do <link> do próprio formato).
  const links = [...childrenNamed(node, "link"), ...childrenNamed(node, "atom:link")];
  const pick =
    links.find((link) => (link.attrs.rel ?? "alternate") === rel && link.attrs.href) ??
    (rel === "alternate" ? links.find((link) => link.attrs.href && !link.attrs.rel) : null);
  return pick ? absoluteHttp(pick.attrs.href, base) : null;
}

function mediaThumbnail(node, base) {
  const group = childNamed(node, "media:group") ?? node;
  const thumb = childNamed(group, "media:thumbnail") ?? childNamed(node, "media:thumbnail");
  if (thumb?.attrs.url) return absoluteHttp(thumb.attrs.url, base);
  const content = childrenNamed(group, "media:content").find(
    (item) => /^image\//.test(item.attrs.type ?? "") || item.attrs.medium === "image",
  );
  if (content?.attrs.url) return absoluteHttp(content.attrs.url, base);
  const itunes = childNamed(node, "itunes:image");
  return itunes?.attrs.href ? absoluteHttp(itunes.attrs.href, base) : null;
}

function contentOf(node, names) {
  for (const name of names) {
    const element = childNamed(node, name);
    if (!element) continue;
    const type = (element.attrs.type ?? "").toLowerCase();
    if (type === "xhtml") return serialize(childNamed(element, "div") ?? element);
    const text = textOf(element);
    if (!text.trim()) continue;
    // Atom type="text" (ou sem tipo, no Atom) é texto puro.
    if (type === "text") return escapeHtml(text).replace(/\n/g, "<br>");
    return text;
  }
  return "";
}

function finishItem(feedUrl, raw) {
  const title = plainText(raw.title) || plainText(raw.content, 120) || "(sem título)";
  const key = raw.guid || raw.url || `${title}|${raw.published ?? ""}`;
  const content = String(raw.content ?? "").slice(0, CONTENT_LIMIT);
  return {
    id: itemId(feedUrl, key),
    title,
    url: raw.url ?? undefined,
    published: raw.published,
    author: clean(raw.author, 120) || undefined,
    image: raw.image ?? undefined,
    enclosure: raw.enclosure ?? undefined,
    snippet: plainText(content, SNIPPET_LIMIT) || undefined,
    content,
  };
}

function rssItem(item, feedUrl, base) {
  const linkText = clean(textOf(childNamed(item, "link")), 2000);
  const guidNode = childNamed(item, "guid");
  const guid = clean(textOf(guidNode), 2000);
  const guidIsLink = guidNode && guidNode.attrs.isPermaLink !== "false" ? absoluteHttp(guid) : null;
  const enclosureNode = childNamed(item, "enclosure");
  const enclosureUrl = enclosureNode ? absoluteHttp(enclosureNode.attrs.url, base) : null;
  const description = contentOf(item, ["content:encoded", "description"]);
  return finishItem(feedUrl, {
    title: textOf(childNamed(item, "title")),
    url: absoluteHttp(linkText, base) ?? atomLink(item, base) ?? guidIsLink ?? enclosureUrl ?? null,
    guid,
    published: parseDate(textOf(childNamed(item, "pubDate", "dc:date", "published", "updated"))),
    author: textOf(childNamed(item, "dc:creator", "author", "itunes:author")),
    image: mediaThumbnail(item, base),
    enclosure: enclosureUrl
      ? { url: enclosureUrl, type: clean(enclosureNode.attrs.type, 80) || undefined }
      : null,
    content: description,
  });
}

function atomEntry(entry, feedUrl, base) {
  const group = childNamed(entry, "media:group");
  const videoId = clean(textOf(childNamed(entry, "yt:videoId")), 40);
  let content = contentOf(entry, ["content", "summary"]);
  if (!content && group) {
    const description = textOf(childNamed(group, "media:description"));
    if (description) content = escapeHtml(description).replace(/\n/g, "<br>");
  }
  const image = mediaThumbnail(entry, base);
  const enclosureLink = childrenNamed(entry, "link").find(
    (link) => link.attrs.rel === "enclosure" && link.attrs.href,
  );
  const enclosureUrl = enclosureLink ? absoluteHttp(enclosureLink.attrs.href, base) : null;
  const author = childNamed(entry, "author");
  return finishItem(feedUrl, {
    title: textOf(childNamed(entry, "title")) || textOf(group && childNamed(group, "media:title")),
    url: atomLink(entry, base),
    guid: clean(textOf(childNamed(entry, "id")), 2000) || videoId,
    published: parseDate(textOf(childNamed(entry, "published", "updated", "dc:date"))),
    author: author ? textOf(childNamed(author, "name")) || textOf(author) : "",
    image,
    enclosure: enclosureUrl
      ? { url: enclosureUrl, type: clean(enclosureLink.attrs.type, 80) || undefined }
      : null,
    content,
  });
}

/**
 * Feed a partir do XML. Devolve null se não for RSS, Atom nem RDF.
 * `feedUrl` identifica os itens e resolve links relativos.
 */
function parseFeed(xml, feedUrl) {
  if (typeof xml !== "string" || !xml.trim()) return null;
  const doc = parseXml(xml.replace(/^﻿/, ""));
  const root = elementsOf(doc)[0];
  if (!root) return null;
  const rootName = localName(root.name).toLowerCase();
  if (rootName === "rss" || rootName === "rdf") {
    const channel = childNamed(root, "channel");
    if (!channel && rootName === "rss") return null;
    const items = (rootName === "rdf" ? childrenNamed(root, "item") : []).concat(
      channel ? childrenNamed(channel, "item") : [],
    );
    const siteUrl = channel
      ? (absoluteHttp(clean(textOf(childNamed(channel, "link")), 2000), feedUrl) ??
        atomLink(channel, feedUrl))
      : null;
    return {
      kind: rootName === "rss" ? "rss" : "rdf",
      title: plainText(textOf(channel && childNamed(channel, "title"))) || hostOf(feedUrl),
      siteUrl: siteUrl ?? undefined,
      description: plainText(textOf(channel && childNamed(channel, "description"))) || undefined,
      podcast: items.some((item) => childNamed(item, "enclosure")),
      items: dedupe(items.map((item) => rssItem(item, feedUrl, siteUrl ?? feedUrl))),
    };
  }
  if (rootName === "feed") {
    const base = root.attrs["xml:base"] ? absoluteHttp(root.attrs["xml:base"], feedUrl) : feedUrl;
    const entries = childrenNamed(root, "entry");
    return {
      kind: "atom",
      title: plainText(textOf(childNamed(root, "title"))) || hostOf(feedUrl),
      siteUrl: atomLink(root, base ?? feedUrl) ?? undefined,
      description: plainText(textOf(childNamed(root, "subtitle"))) || undefined,
      podcast: false,
      items: dedupe(entries.map((entry) => atomEntry(entry, feedUrl, base ?? feedUrl))),
    };
  }
  return null;
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Feed";
  }
}

// --- Descoberta ------------------------------------------------------------------------

/** <link rel=alternate type=rss/atom> de uma página HTML, com href absoluto http(s). */
function discoverFeedLinks(html, baseUrl) {
  if (typeof html !== "string") return [];
  const head = html.slice(0, 512 * 1024);
  let base = baseUrl;
  const baseTag = /<base\s[^>]*>/i.exec(head);
  if (baseTag) base = absoluteHttp(parseAttributes(baseTag[0].slice(5, -1)).href, baseUrl) ?? base;
  const found = [];
  const seen = new Set();
  for (const match of head.matchAll(/<link\s[^>]*>/gi)) {
    const attrs = parseAttributes(match[0].slice(5, -1));
    const rel = String(attrs.rel ?? "")
      .toLowerCase()
      .split(/\s+/);
    const type = String(attrs.type ?? "")
      .toLowerCase()
      .trim();
    if (!rel.includes("alternate") || !FEED_TYPES.slice(0, 3).includes(type)) continue;
    const url = absoluteHttp(attrs.href, base);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    found.push({ url, title: clean(attrs.title, 160) || undefined, type });
  }
  return found;
}

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);

/** Canal (/channel/UC…), playlist ou o próprio feed do YouTube → URL do feed. */
function youtubeFeedUrl(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOSTS.has(url.hostname)) return null;
  const feed = "https://www.youtube.com/feeds/videos.xml";
  if (url.pathname === "/feeds/videos.xml") {
    const channel = url.searchParams.get("channel_id");
    const playlist = url.searchParams.get("playlist_id");
    if (channel && /^UC[\w-]{20,24}$/.test(channel)) return `${feed}?channel_id=${channel}`;
    if (playlist && /^[\w-]{10,64}$/.test(playlist)) return `${feed}?playlist_id=${playlist}`;
    return null;
  }
  const channel = /^\/channel\/(UC[\w-]{20,24})(\/|$)/.exec(url.pathname);
  if (channel) return `${feed}?channel_id=${channel[1]}`;
  const list = url.searchParams.get("list");
  if (url.pathname === "/playlist" && list && /^[\w-]{10,64}$/.test(list)) {
    return `${feed}?playlist_id=${list}`;
  }
  return null;
}

/** O que o usuário digitou → URL http(s) (sem esquema vira https). */
function normalizeInput(input) {
  const text = typeof input === "string" ? input.trim() : "";
  if (!text || text.length > 2048) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  const feedScheme = withScheme.replace(/^feed:(\/\/)?/i, (_whole, slashes) =>
    slashes ? "https://" : "",
  );
  return absoluteHttp(feedScheme);
}

// --- Busca -----------------------------------------------------------------------------

function charsetOf(contentType, bytes) {
  const header = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType ?? "");
  if (header) return header[1].toLowerCase();
  const head = Buffer.from(bytes.subarray(0, 256)).toString("latin1");
  const declared = /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head);
  if (declared) return declared[1].toLowerCase();
  const meta = /<meta[^>]+charset\s*=\s*["']?([\w.:-]+)/i.exec(
    Buffer.from(bytes.subarray(0, 4096)).toString("latin1"),
  );
  return meta ? meta[1].toLowerCase() : "utf-8";
}

function decodeBytes(bytes, contentType) {
  const charset = charsetOf(contentType, bytes);
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/**
 * GET http(s) com tempo máximo e corpo limitado. `etag`/`lastModified` viram pedido
 * condicional (304 → `notModified`). Nunca lança: erros voltam em `error`.
 */
async function fetchLimited(
  fetchImpl,
  url,
  {
    etag,
    lastModified,
    maxBytes = FEED_MAX_BYTES,
    timeoutMs = FETCH_TIMEOUT_MS,
    accept = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.5, */*;q=0.1",
  } = {},
) {
  if (!absoluteHttp(url)) return { ok: false, error: "url" };
  const controller = new AbortController();
  let timer = null;
  // O tempo vale para a resposta e o corpo; um fetch que ignore o sinal não prende a fila.
  const expired = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ ok: false, error: "timeout" });
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      expired,
      readResponse(fetchImpl, url, { etag, lastModified, maxBytes, accept }, controller),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function readResponse(fetchImpl, url, { etag, lastModified, maxBytes, accept }, controller) {
  try {
    const headers = { Accept: accept };
    if (etag) headers["If-None-Match"] = etag;
    if (lastModified) headers["If-Modified-Since"] = lastModified;
    const response = await fetchImpl(url, {
      headers,
      signal: controller.signal,
      redirect: "follow",
    });
    const finalUrl = absoluteHttp(response.url || url);
    if (!finalUrl) return { ok: false, error: "url" };
    if (response.status === 304) return { ok: true, notModified: true, url: finalUrl };
    if (!response.ok) return { ok: false, error: `http-${response.status}` };
    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxBytes) return { ok: false, error: "too-large" };
    const chunks = [];
    let size = 0;
    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          void reader.cancel().catch(() => {});
          return { ok: false, error: "too-large" };
        }
        chunks.push(value);
      }
    } else {
      const buffer = new Uint8Array(await response.arrayBuffer());
      if (buffer.byteLength > maxBytes) return { ok: false, error: "too-large" };
      chunks.push(buffer);
      size = buffer.byteLength;
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const contentType = response.headers.get("content-type") ?? "";
    return {
      ok: true,
      notModified: false,
      url: finalUrl,
      contentType,
      text: decodeBytes(bytes, contentType),
      etag: clean(response.headers.get("etag") ?? "", 200) || undefined,
      lastModified: clean(response.headers.get("last-modified") ?? "", 100) || undefined,
    };
  } catch {
    return { ok: false, error: controller.signal.aborted ? "timeout" : "network" };
  }
}

const looksLikeHtml = (result) =>
  /text\/html|application\/xhtml/i.test(result.contentType ?? "") ||
  /^\s*(<!doctype html|<html)/i.test(result.text ?? "");

// --- Cache -----------------------------------------------------------------------------

/** Mais novos primeiro; sem data e com o mesmo `seenAt`, o `rank` da página (0 = mais novo) desempata. */
function newestFirst(a, b) {
  const diff = (b.published ?? b.seenAt ?? 0) - (a.published ?? a.seenAt ?? 0);
  if (diff) return diff;
  if (a.published === undefined && b.published === undefined) {
    return (a.rank ?? Infinity) - (b.rank ?? Infinity) || 0;
  }
  return 0;
}

/** Junta os itens novos aos guardados (mais novos primeiro, no máximo ITEMS_PER_FEED). */
function mergeItems(previous, fresh, now) {
  const byId = new Map();
  for (const item of Array.isArray(previous) ? previous : []) {
    if (item && typeof item.id === "string") byId.set(item.id, item);
  }
  for (const item of fresh) {
    const old = byId.get(item.id);
    byId.set(item.id, { ...item, seenAt: old?.seenAt ?? now });
  }
  const sorted = [...byId.values()].sort(newestFirst);
  return sorted.slice(0, ITEMS_PER_FEED);
}

function emptyCache() {
  return { version: 1, feeds: {} };
}

function parseCache(value) {
  if (!value || typeof value !== "object" || typeof value.feeds !== "object" || !value.feeds) {
    return emptyCache();
  }
  return { version: 1, feeds: { ...value.feeds } };
}

/** Assinaturas de páginas monitoradas (5.5.6): `watch` é objeto. Igual a WATCH_LIMIT do model.ts. */
const WATCH_LIMIT = 50;
const WATCH_EVERY = [15, 60, 360];
const WATCH_SELECTOR_LIMIT = 500;

const isPlainObject = (value) =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isWatched = (entry) => isPlainObject(entry?.watch);

/** URLs assinadas como RSS na seção `feeds` (gravada pela casca); as com `watch` ficam de fora. */
function subscribedUrls(section) {
  const list = section && Array.isArray(section.subscriptions) ? section.subscriptions : [];
  const urls = [];
  for (const entry of list) {
    if (isWatched(entry)) continue;
    const url = absoluteHttp(entry?.url);
    if (url && !urls.includes(url)) urls.push(url);
    if (urls.length >= FEEDS_LIMIT) break;
  }
  return urls;
}

/** `watch` do disco com os valores válidos; o resto cai no padrão (como parseWatch no model.ts). */
function watchOf(value) {
  const selector = typeof value.selector === "string" ? value.selector.trim() : "";
  return {
    mode: value.mode === "render" ? "render" : "auto",
    every: WATCH_EVERY.includes(value.every) ? value.every : 60,
    ...(selector && selector.length <= WATCH_SELECTOR_LIMIT ? { selector } : {}),
  };
}

/** Páginas monitoradas: só http(s), sem repetir, com `watch` normalizado, até WATCH_LIMIT. */
function watchedSubscriptions(section) {
  const list = section && Array.isArray(section.subscriptions) ? section.subscriptions : [];
  const out = [];
  for (const entry of list) {
    if (!isWatched(entry)) continue;
    const url = absoluteHttp(entry.url);
    if (!url || out.some((item) => item.url === url)) continue;
    out.push({ url, watch: watchOf(entry.watch) });
    if (out.length >= WATCH_LIMIT) break;
  }
  return out;
}

/** Item sem o HTML (lista da casca); o conteúdo vem por `content`. */
function summaryOf(feedUrl, feed, item) {
  return {
    id: item.id,
    feedUrl,
    feedTitle: feed.title,
    title: item.title,
    url: item.url,
    published: item.published,
    seenAt: item.seenAt,
    author: item.author,
    image: item.image,
    enclosure: item.enclosure,
    snippet: item.snippet,
    rank: typeof item.rank === "number" ? item.rank : undefined,
    baseline: item.baseline === true ? true : undefined,
  };
}

/**
 * Serviço do main. Dependências injetadas para os testes:
 *  fetchImpl(url, init)  fetch (net.fetch com o do Node de reserva)
 *  getMeta/setMeta       meta do SQLite (chave `feedCache`)
 *  loadSection()         seção `feeds` do BrowserStore (assinaturas)
 *  emit(payload)         avisa as janelas que os itens mudaram
 *  enabled()             flag `feeds`
 */
function createFeedService({
  fetchImpl,
  getMeta,
  setMeta,
  loadSection,
  emit = () => {},
  enabled = () => true,
  now = () => Date.now(),
  log = () => {},
}) {
  let cache = null;
  let running = null;
  let timer = null;
  const current = () => {
    if (!cache) cache = parseCache(getMeta("feedCache"));
    return cache;
  };
  const persist = () => setMeta("feedCache", current());

  async function fetchFeed(url, previous) {
    const result = await fetchLimited(fetchImpl, url, {
      etag: previous?.etag,
      lastModified: previous?.lastModified,
    });
    if (!result.ok) return { ok: false, error: result.error };
    if (result.notModified) return { ok: true, notModified: true };
    const feed = parseFeed(result.text, url);
    if (!feed) return { ok: false, error: looksLikeHtml(result) ? "html" : "parse" };
    return { ok: true, feed, etag: result.etag, lastModified: result.lastModified };
  }

  function store(url, fetched, previous) {
    const at = now();
    const entry = previous ? { ...previous } : { title: hostOf(url), items: [] };
    entry.checkedAt = at;
    if (!fetched.ok) {
      entry.error = fetched.error;
    } else if (!fetched.notModified) {
      entry.title = fetched.feed.title;
      entry.siteUrl = fetched.feed.siteUrl;
      entry.podcast = fetched.feed.podcast;
      entry.etag = fetched.etag;
      entry.lastModified = fetched.lastModified;
      entry.fetchedAt = at;
      entry.items = mergeItems(entry.items, fetched.feed.items, at);
      delete entry.error;
    } else {
      delete entry.error;
    }
    current().feeds[url] = entry;
    return entry;
  }

  /**
   * Endereço digitado (site, feed, canal do YouTube, podcast) → feed. Guarda os itens no
   * cache; a casca grava a assinatura na seção `feeds`.
   */
  async function resolve(input) {
    if (!enabled()) return { ok: false, error: "disabled" };
    const url = normalizeInput(input);
    if (!url) return { ok: false, error: "url" };
    const candidates = [youtubeFeedUrl(url) ?? url];
    for (let attempt = 0; attempt < 3 && candidates.length; attempt += 1) {
      const target = candidates.shift();
      const result = await fetchLimited(fetchImpl, target);
      if (!result.ok) return { ok: false, error: result.error };
      const feed = parseFeed(result.text, result.url);
      if (feed) {
        const entry = store(result.url, {
          ok: true,
          feed,
          etag: result.etag,
          lastModified: result.lastModified,
        });
        persist();
        emit({ at: now() });
        return {
          ok: true,
          feed: { url: result.url, title: entry.title, siteUrl: entry.siteUrl },
        };
      }
      if (looksLikeHtml(result)) {
        const links = discoverFeedLinks(result.text, result.url);
        const youtube = youtubeFeedUrl(result.url);
        if (youtube) candidates.push(youtube);
        candidates.push(...links.map((link) => youtubeFeedUrl(link.url) ?? link.url));
        if (!candidates.length) return { ok: false, error: "no-feed" };
        continue;
      }
      return { ok: false, error: "parse" };
    }
    return { ok: false, error: "no-feed" };
  }

  /** Atualiza os feeds assinados (todos com `force`, ou só os vencidos). */
  function refresh({ urls = null, force = false } = {}) {
    if (!enabled()) return Promise.resolve({ ok: false, updated: 0 });
    if (running) return running;
    running = (async () => {
      const section = loadSection();
      const subscribed = subscribedUrls(section);
      // Só o RSS é buscado aqui; as páginas monitoradas ficam no cache sem ser tocadas.
      const wanted = urls ? subscribed.filter((url) => urls.includes(url)) : subscribed;
      const kept = new Set([
        ...subscribed,
        ...watchedSubscriptions(section).map((item) => item.url),
      ]);
      const state = current();
      // Cache sem assinatura (feed removido na casca) sai.
      for (const url of Object.keys(state.feeds)) {
        if (!kept.has(url)) delete state.feeds[url];
      }
      const due = wanted.filter(
        (url) =>
          force ||
          !state.feeds[url] ||
          now() - (state.feeds[url].checkedAt ?? 0) >= REFRESH_EVERY_MS,
      );
      let updated = 0;
      const queue = [...due];
      const worker = async () => {
        while (queue.length) {
          const url = queue.shift();
          const previous = current().feeds[url];
          try {
            const fetched = await fetchFeed(url, previous);
            store(url, fetched, previous);
            if (fetched.ok && !fetched.notModified) updated += 1;
          } catch (error) {
            log(`feeds: ${url}: ${error?.message ?? error}`);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
      persist();
      emit({ at: now() });
      return { ok: true, updated, checked: due.length };
    })().finally(() => {
      running = null;
    });
    return running;
  }

  /** Entrada do cache de uma URL (feed ou página monitorada), ou null. */
  function cacheEntry(url) {
    return current().feeds[url] ?? null;
  }

  /** Grava a entrada de uma página monitorada (só http(s)), persiste e avisa as janelas. */
  function putEntry(url, entry) {
    const key = absoluteHttp(url);
    if (!key) return;
    current().feeds[key] = entry;
    persist();
    emit({ at: now() });
  }

  /** Itens (sem HTML) das assinaturas, RSS e páginas monitoradas, mais novos primeiro. */
  function items() {
    const section = loadSection();
    const state = current();
    const urls = [
      ...subscribedUrls(section),
      ...watchedSubscriptions(section).map((item) => item.url),
    ];
    const feeds = {};
    const list = [];
    for (const url of urls) {
      const feed = state.feeds[url];
      if (!feed) continue;
      feeds[url] = {
        title: feed.title,
        siteUrl: feed.siteUrl,
        fetchedAt: feed.fetchedAt,
        checkedAt: feed.checkedAt,
        error: feed.error,
        podcast: feed.podcast === true,
        watch: feed.watch === true,
        lastRoute:
          feed.lastRoute === "light" || feed.lastRoute === "render" ? feed.lastRoute : undefined,
      };
      for (const item of feed.items ?? []) list.push(summaryOf(url, feed, item));
    }
    list.sort(newestFirst);
    return { feeds, items: list };
  }

  function content(feedUrl, id) {
    const feed = current().feeds[feedUrl];
    const item = feed?.items?.find((entry) => entry.id === id);
    return item ? { ...summaryOf(feedUrl, feed, item), content: item.content ?? "" } : null;
  }

  function start() {
    stop();
    const tick = () => {
      if (enabled()) void refresh().catch(() => {});
    };
    timer = setTimeout(function loop() {
      tick();
      timer = setTimeout(loop, TICK_MS);
      timer.unref?.();
    }, FIRST_TICK_MS);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  return { resolve, refresh, items, content, cacheEntry, putEntry, start, stop };
}

/** Links de feed que a page-preload mandou: só http(s), sem repetir, no máximo 8. */
function cleanDetected(list, pageUrl) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const entry of list) {
    const url = absoluteHttp(entry?.url, pageUrl);
    if (!url || out.some((item) => item.url === url)) continue;
    out.push({ url, title: clean(entry?.title, 160) || undefined });
    if (out.length >= 8) break;
  }
  const youtube = youtubeFeedUrl(pageUrl);
  if (youtube && !out.some((item) => item.url === youtube))
    out.unshift({ url: youtube, title: "YouTube" });
  return out;
}

module.exports = {
  FEED_MAX_BYTES,
  ITEMS_PER_FEED,
  CONTENT_LIMIT,
  REFRESH_EVERY_MS,
  parseXml,
  parseFeed,
  discoverFeedLinks,
  youtubeFeedUrl,
  normalizeInput,
  fetchLimited,
  mergeItems,
  subscribedUrls,
  watchedSubscriptions,
  absoluteHttp,
  itemId,
  decodeEntities,
  cleanDetected,
  createFeedService,
};
