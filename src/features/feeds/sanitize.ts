// 5.4: HTML de um item de feed → árvore segura, que a casca transforma em elementos React
// (content.tsx). Nunca vira innerHTML: só tags de uma lista curta passam, links e imagens só
// http(s), e scripts, estilos, iframes e formulários somem com o conteúdo. Sem DOMParser,
// para valer igual na casca e nos testes.

export type SafeTag =
  | "p"
  | "div"
  | "br"
  | "strong"
  | "em"
  | "code"
  | "pre"
  | "blockquote"
  | "ul"
  | "ol"
  | "li"
  | "h3"
  | "h4"
  | "a"
  | "img"
  | "figure"
  | "figcaption"
  | "hr";

export type SafeElement = {
  tag: SafeTag;
  href?: string;
  src?: string;
  alt?: string;
  children: SafeNode[];
};
export type SafeNode = string | SafeElement;

const MAP: Record<string, SafeTag> = {
  p: "p",
  div: "div",
  section: "div",
  article: "div",
  header: "div",
  footer: "div",
  main: "div",
  aside: "div",
  table: "div",
  tbody: "div",
  thead: "div",
  tr: "div",
  center: "div",
  br: "br",
  hr: "hr",
  strong: "strong",
  b: "strong",
  em: "em",
  i: "em",
  cite: "em",
  code: "code",
  kbd: "code",
  tt: "code",
  pre: "pre",
  blockquote: "blockquote",
  ul: "ul",
  ol: "ol",
  li: "li",
  h1: "h3",
  h2: "h3",
  h3: "h3",
  h4: "h4",
  h5: "h4",
  h6: "h4",
  a: "a",
  img: "img",
  figure: "figure",
  figcaption: "figcaption",
};

/** Somem junto com tudo o que têm dentro. */
const DROP = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "noscript",
  "template",
  "svg",
  "math",
  "form",
  "input",
  "button",
  "select",
  "textarea",
  "option",
  "head",
  "title",
  "meta",
  "link",
  "base",
  "video",
  "audio",
  "canvas",
  "dialog",
]);
const VOID = new Set([
  "br",
  "hr",
  "img",
  "input",
  "meta",
  "link",
  "source",
  "wbr",
  "col",
  "area",
  "base",
  "param",
  "track",
  "embed",
]);
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "noscript", "template", "xmp"]);
const NODES_LIMIT = 5000;
const DEPTH_LIMIT = 32;

const ENTITIES: Record<string, string> = {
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
  deg: "°",
  times: "×",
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
  uuml: "ü",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Atilde: "Ã",
  Otilde: "Õ",
  Ccedil: "Ç",
};

export function decodeHtmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1));
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      if (code >= 0xd800 && code <= 0xdfff) return "";
      return String.fromCodePoint(code);
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, body) ? ENTITIES[body]! : whole;
  });
}

function attributesOf(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([^\s=/"'<>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source))) {
    const name = match[1]!.toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function httpOnly(value: string | undefined, base: string | undefined): string | null {
  if (!value || !value.trim()) return null;
  try {
    const url = base ? new URL(value.trim(), base) : new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

type Building = { tag: string; safe: SafeElement | null; drop: boolean; children: SafeNode[] };

/**
 * HTML → nós seguros. `base` resolve links relativos (URL do item); `images: false` tira as
 * imagens (só o texto alternativo fica).
 */
export function sanitizeHtml(
  html: string,
  { base, images = true }: { base?: string | undefined; images?: boolean | undefined } = {},
): SafeNode[] {
  const root: Building = { tag: "#root", safe: null, drop: false, children: [] };
  const stack: Building[] = [root];
  let nodes = 0;
  let index = 0;
  const text = String(html ?? "");
  const length = text.length;
  const top = () => stack[stack.length - 1]!;
  const dropping = () => stack.some((entry) => entry.drop);
  const pushText = (value: string) => {
    if (!value || dropping()) return;
    const decoded = decodeHtmlEntities(value);
    const parent = top();
    const last = parent.children[parent.children.length - 1];
    if (typeof last === "string") parent.children[parent.children.length - 1] = last + decoded;
    else parent.children.push(decoded);
  };
  const close = (at: number) => {
    while (stack.length > at) {
      const entry = stack.pop()!;
      const parent = top();
      if (entry.drop) continue;
      if (entry.safe) {
        entry.safe.children = entry.children;
        // Link sem texto (só imagem removida, por exemplo) não fica.
        if (entry.safe.tag === "a" && !entry.children.length) continue;
        parent.children.push(entry.safe);
      } else {
        parent.children.push(...entry.children);
      }
    }
  };

  while (index < length && nodes < NODES_LIMIT) {
    const open = text.indexOf("<", index);
    if (open < 0) {
      pushText(text.slice(index));
      break;
    }
    if (open > index) pushText(text.slice(index, open));
    if (text.startsWith("<!--", open)) {
      const end = text.indexOf("-->", open + 4);
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", open)) {
      const end = text.indexOf("]]>", open + 9);
      pushText(text.slice(open + 9, end < 0 ? length : end).replace(/&/g, "&amp;"));
      index = end < 0 ? length : end + 3;
      continue;
    }
    if (text[open + 1] === "!" || text[open + 1] === "?") {
      const end = text.indexOf(">", open);
      index = end < 0 ? length : end + 1;
      continue;
    }
    const nameMatch = /^<(\/?)([a-zA-Z][\w:-]*)/.exec(text.slice(open, open + 64));
    if (!nameMatch) {
      pushText("<");
      index = open + 1;
      continue;
    }
    // Fim da tag, respeitando aspas.
    let cursor = open + nameMatch[0].length;
    let quote = "";
    while (cursor < length) {
      const char = text[cursor]!;
      if (quote) {
        if (char === quote) quote = "";
      } else if (char === '"' || char === "'") quote = char;
      else if (char === ">") break;
      cursor += 1;
    }
    const closing = nameMatch[1] === "/";
    const name = nameMatch[2]!.toLowerCase();
    const rawAttrs = text.slice(open + nameMatch[0].length, cursor);
    index = cursor + 1;
    if (closing) {
      for (let at = stack.length - 1; at > 0; at -= 1) {
        if (stack[at]!.tag === name) {
          close(at);
          break;
        }
      }
      continue;
    }
    nodes += 1;
    if (RAW_TEXT.has(name)) {
      // Conteúdo de <script>/<style>: pula até o fechamento, sem interpretar.
      const end = text.toLowerCase().indexOf(`</${name}`, index);
      index = end < 0 ? length : text.indexOf(">", end) + 1 || length;
      continue;
    }
    const selfClosing = VOID.has(name) || rawAttrs.trimEnd().endsWith("/");
    if (DROP.has(name)) {
      if (!selfClosing) stack.push({ tag: name, safe: null, drop: true, children: [] });
      continue;
    }
    const tag = MAP[name];
    let safe: SafeElement | null = null;
    if (tag && !dropping()) {
      const attrs = attributesOf(rawAttrs);
      if (tag === "a") {
        const href = httpOnly(attrs["href"], base);
        safe = href ? { tag, href, children: [] } : null;
      } else if (tag === "img") {
        const src = httpOnly(attrs["src"], base);
        const alt = (attrs["alt"] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
        if (images && src) top().children.push({ tag, src, alt, children: [] });
        else if (alt) pushText(` ${alt} `);
        continue;
      } else {
        safe = { tag, children: [] };
      }
    }
    if (selfClosing) {
      if (safe && (safe.tag === "br" || safe.tag === "hr")) top().children.push(safe);
      continue;
    }
    // <p> dentro de <p> (HTML solto): fecha o anterior, como o navegador faria.
    if (name === "p" || name === "li") {
      let same = -1;
      for (let at = stack.length - 1; at > 0; at -= 1) {
        if (stack[at]!.tag === name) {
          same = at;
          break;
        }
      }
      if (same > 0 && stack.length - same <= 2) close(same);
    }
    if (stack.length >= DEPTH_LIMIT) continue;
    stack.push({ tag: name, safe, drop: false, children: [] });
  }
  close(1);
  return trimNodes(root.children);
}

/** Tira texto só de espaços entre blocos e elementos vazios que não dizem nada. */
function trimNodes(nodes: SafeNode[]): SafeNode[] {
  const out: SafeNode[] = [];
  for (const node of nodes) {
    if (typeof node === "string") {
      if (node.trim() || (out.length && typeof out[out.length - 1] !== "string")) {
        out.push(node.replace(/\s+/g, " "));
      }
      continue;
    }
    if (node.tag === "pre") {
      out.push(node);
      continue;
    }
    const children = trimNodes(node.children);
    const empty = !children.some((child) => typeof child !== "string" || child.trim());
    if (empty && !["br", "hr", "img"].includes(node.tag)) continue;
    out.push({ ...node, children });
  }
  while (
    out.length &&
    typeof out[out.length - 1] === "string" &&
    !(out[out.length - 1] as string).trim()
  ) {
    out.pop();
  }
  return out;
}

/** Texto puro de uma árvore segura (busca, testes). */
export function textOfNodes(nodes: SafeNode[]): string {
  return nodes
    .map((node) =>
      typeof node === "string"
        ? node
        : ["strong", "em", "code", "a"].includes(node.tag)
          ? textOfNodes(node.children)
          : ` ${textOfNodes(node.children)} `,
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}
