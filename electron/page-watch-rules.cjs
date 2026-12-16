"use strict";

// Monitor de páginas (5.5.6): regras puras que transformam o HTML de qualquer página (sem RSS)
// numa lista de itens (artigos, vídeos, fotos, produtos...). Sem Electron, sem rede e sem
// dependências: o main chama `extractItems` com o HTML da rota leve ou do navegador escondido.
// O HTML do site nunca é guardado, só texto e URLs http(s). Nada daqui executa o que lê.
// `selectorFromPath` e `stableClass` também seguem como código (`rulesSource`) para o mundo
// isolado 4142, onde o usuário aponta o item na página.

const crypto = require("node:crypto");
const { absoluteHttp, decodeEntities } = require("./feeds.cjs");

const PAGE_WATCH_WORLD = 4142;
const MAX_HTML = 5 * 1024 * 1024;
const MAX_NODES = 200000;
const MAX_DEPTH = 512;
const MAX_BLOCK_NODES = 2000;
const MAX_BLOCKS = 3000;
const MAX_STEPS = 12;
const MAX_JSON_BLOCK = 2 * 1024 * 1024;
const MAX_ITEMS = 100;
const TEXT_LIMIT = 300;
const SELECTOR_LIMIT = 500;
const MIN_LIST = 3;

const VOID = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const RAW = new Set(["script", "style", "textarea", "title", "noscript"]);
const SELF_CLOSING = new Set(["li", "p", "option", "dt", "dd", "tr", "td", "th"]);

// --- Funções que também viram código para o mundo isolado (sem usar nada de fora) ---

/** Classe estável: curta, sem número longo e sem cara de hash gerado (css-1x2y3z). */
function stableClass(name) {
  if (typeof name !== "string" || !/^[a-z][\w-]{1,40}$/i.test(name)) return false;
  if (!/^[a-z]/.test(name)) return false;
  if (/\d{4,}/.test(name)) return false;
  if (/[a-z]+-[a-z0-9]{5,}$/i.test(name) && /\d/.test(name.slice(name.lastIndexOf("-"))))
    return false;
  if (/^[a-z]{1,4}-[a-z0-9]*[a-z][A-Z]/.test(name)) return false;
  return true;
}

/**
 * Seletor CSS do item apontado. `path` vai do item clicado até o `body` (cada nó com `tag`,
 * `id`, `classes`, `index` e `sameSigSiblings`). Sobe até o primeiro nó que se repete entre
 * irmãos (a "linha" da lista), usa só classes estáveis e prende ao pai: "div.grid > a.card".
 */
function selectorFromPath(path) {
  if (!Array.isArray(path) || !path.length) return "";
  const part = (node) => {
    const tag = String((node && node.tag) || "").toLowerCase();
    if (!tag || tag === "body" || tag === "html") return "";
    let out = tag;
    const classes = Array.isArray(node.classes) ? node.classes : [];
    let used = 0;
    for (const cls of classes) {
      if (used >= 2) break;
      if (stableClass(cls)) {
        out += "." + cls;
        used++;
      }
    }
    return out;
  };
  let at = 0;
  for (let i = 0; i < path.length; i++) {
    if ((path[i].sameSigSiblings || 0) >= 2) {
      at = i;
      break;
    }
  }
  const own = part(path[at]);
  if (!own) return "";
  const parent = path[at + 1];
  let up = "";
  if (parent) {
    const parentTag = String(parent.tag || "").toLowerCase();
    if (parentTag && parentTag !== "body" && parentTag !== "html") {
      const id = parent.id && stableClass(parent.id) ? "#" + parent.id : "";
      up = id || part(parent);
    }
  }
  return up ? up + " > " + own : own;
}

function rulesSource() {
  return `(() => { ${stableClass.toString()}\n${selectorFromPath.toString()}\n return { stableClass, selectorFromPath }; })()`;
}

// --- Texto e URLs ---

function clip(value, limit = TEXT_LIMIT) {
  const text = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > limit ? text.slice(0, limit).trim() : text;
}

function httpUrl(value, base) {
  if (typeof value !== "string") return undefined;
  return absoluteHttp(value, base) || undefined;
}

/** Chave estável do item (ver spec): URL sem rastreio, ou id, ou sha1(título + imagem). */
function itemKey(raw, pageUrl) {
  try {
    const source = raw || {};
    const href = httpUrl(source.url, pageUrl);
    if (href) {
      const url = new URL(href);
      for (const name of [...url.searchParams.keys()]) {
        if (/^utm_/i.test(name) || name === "fbclid" || name === "gclid")
          url.searchParams.delete(name);
      }
      if (url.hash === "#" || url.hash === "") url.hash = "";
      return url.href;
    }
    if (source.id !== undefined && source.id !== null && String(source.id) !== "") {
      return String(source.id);
    }
    return crypto
      .createHash("sha1")
      .update(`${source.title ?? ""}\n${source.image ?? ""}`)
      .digest("hex");
  } catch {
    return "";
  }
}

// --- Bloqueio, agendamento e rota ---

function isBlocked(html, status) {
  try {
    const text = String(html ?? "").slice(0, 400000);
    const strong =
      /<title[^>]*>\s*(just a moment|attention required|um momento|checking your browser|verifying you are human)/i.test(
        text,
      ) || /cf-chl|cf-browser-verification|challenge-platform|__cf_chl/i.test(text);
    if (strong) return true;
    if (status === 403 || status === 429 || status === 503) {
      return /cloudflare|captcha|ddos-guard|are you a robot|access denied/i.test(text);
    }
    return false;
  } catch {
    return false;
  }
}

/** Instante (ms) do próximo check: `every × 2^min(falhas, 5)` minutos, com teto de 24 h. */
function dueAt(entry, everyMin) {
  const checked = Number(entry && entry.checkedAt) || 0;
  const failures = Math.max(0, Math.floor(Number(entry && entry.failures) || 0));
  const every = Number(everyMin) > 0 ? Number(everyMin) : 60;
  const minutes = Math.min(every * 2 ** Math.min(failures, 5), 24 * 60);
  return checked + minutes * 60000;
}

function needsRender(mode, lightCount, blocked) {
  if (mode === "render") return true;
  return Boolean(blocked) || !(lightCount >= MIN_LIST);
}

// --- Parser de HTML leve ---

function parseAttrs(source) {
  const attrs = {};
  const pattern = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match;
  while ((match = pattern.exec(source))) {
    const name = match[1].toLowerCase();
    if (Object.prototype.hasOwnProperty.call(attrs, name)) continue;
    attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/** Acha o `>` que fecha a tag, respeitando aspas. Devolve -1 se a tag ficou aberta. */
function tagEnd(html, from) {
  let quote = "";
  for (let i = from; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

/** Árvore `{ tag, attrs, children, parent }` (texto: `{ text }`) e a lista de `<script>`. */
function parseHtml(input) {
  const html = String(input ?? "").slice(0, MAX_HTML);
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  const scripts = [];
  const stack = [root];
  // Quantas vezes cada tag está aberta na pilha: fechamento sem par não varre a pilha.
  const openCount = new Map();
  const rawClose = new Map();
  const pushOpen = (node) => {
    stack.push(node);
    openCount.set(node.tag, (openCount.get(node.tag) || 0) + 1);
  };
  const popTo = (length) => {
    while (stack.length > length) {
      const gone = stack.pop();
      openCount.set(gone.tag, (openCount.get(gone.tag) || 1) - 1);
    }
  };
  let count = 0;
  let index = 0;
  const top = () => stack[stack.length - 1];
  const addText = (raw) => {
    if (!raw || !/\S/.test(raw)) return;
    top().children.push({ text: decodeEntities(raw) });
    count++;
  };
  while (index < html.length && count < MAX_NODES) {
    const open = html.indexOf("<", index);
    if (open < 0) {
      addText(html.slice(index));
      break;
    }
    if (open > index) addText(html.slice(index, open));
    if (html.startsWith("<!--", open)) {
      const close = html.indexOf("-->", open + 4);
      index = close < 0 ? html.length : close + 3;
      continue;
    }
    if (html[open + 1] === "!" || html[open + 1] === "?") {
      const close = html.indexOf(">", open);
      index = close < 0 ? html.length : close + 1;
      continue;
    }
    if (html[open + 1] === "/") {
      const close = html.indexOf(">", open);
      const end = close < 0 ? html.length : close;
      const name = html
        .slice(open + 2, end)
        .trim()
        .toLowerCase();
      if (openCount.get(name) > 0) {
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tag === name) {
            popTo(i);
            break;
          }
        }
      }
      index = close < 0 ? html.length : close + 1;
      continue;
    }
    const nameMatch = /^<([a-zA-Z][^\s/>]*)/.exec(html.slice(open, open + 60));
    if (!nameMatch) {
      addText("<");
      index = open + 1;
      continue;
    }
    const end = tagEnd(html, open + nameMatch[0].length);
    if (end < 0) break;
    const tag = nameMatch[1].toLowerCase();
    let attrSource = html.slice(open + nameMatch[0].length, end);
    const selfClose = attrSource.endsWith("/");
    if (selfClose) attrSource = attrSource.slice(0, -1);
    const node = { tag, attrs: parseAttrs(attrSource), children: [], parent: null };
    if (SELF_CLOSING.has(tag) && top().tag === tag) popTo(stack.length - 1);
    node.parent = top();
    top().children.push(node);
    count++;
    index = end + 1;
    if (RAW.has(tag) && !selfClose) {
      let pattern = rawClose.get(tag);
      if (!pattern) {
        pattern = new RegExp(`</${tag}`, "gi");
        rawClose.set(tag, pattern);
      }
      pattern.lastIndex = index;
      const found = pattern.exec(html);
      const close = found ? found.index : html.length;
      const body = html.slice(index, close);
      if (tag === "script") scripts.push({ attrs: node.attrs, text: body });
      else if (tag !== "style" && /\S/.test(body))
        node.children.push({ text: decodeEntities(body) });
      const after = html.indexOf(">", close);
      index = after < 0 ? html.length : after + 1;
      continue;
    }
    if (!VOID.has(tag) && !selfClose && stack.length < MAX_DEPTH) pushOpen(node);
  }
  return { root, scripts };
}

function isEl(node) {
  return Boolean(node && node.tag);
}

function textOf(node, limit = TEXT_LIMIT) {
  const parts = [];
  let size = 0;
  const walk = (current) => {
    if (size > limit * 3) return;
    if (!isEl(current)) {
      parts.push(current.text);
      size += current.text.length;
      return;
    }
    if (current.tag === "script" || current.tag === "style" || current.tag === "noscript") return;
    for (const child of current.children) walk(child);
  };
  walk(node);
  return clip(parts.join(" "), limit);
}

function* elements(node, max = Infinity) {
  const queue = [node];
  let seen = 0;
  while (queue.length && seen++ < max) {
    const current = queue.pop();
    if (isEl(current)) {
      yield current;
      for (let i = current.children.length - 1; i >= 0; i--) queue.push(current.children[i]);
    }
  }
}

function firstEl(node, test) {
  for (const el of elements(node, MAX_BLOCK_NODES)) if (test(el)) return el;
  return null;
}

// --- Seletor CSS simples (tag, #id, .classe, [attr], [attr=valor], " " e ">") ---

function parseSelector(text) {
  if (typeof text !== "string" || !text.trim() || text.length > SELECTOR_LIMIT) return null;
  const steps = [];
  const tokens = text
    .trim()
    .replace(/\s*>\s*/g, " > ")
    .split(/\s+/);
  let direct = false;
  for (const token of tokens) {
    if (token === ">") {
      if (!steps.length || direct) return null;
      direct = true;
      continue;
    }
    if (steps.length >= MAX_STEPS) return null;
    const step = { tag: "", id: "", classes: [], attrs: [], direct };
    direct = false;
    let rest = token;
    const head = /^(\*|[a-zA-Z][\w-]*)/.exec(rest);
    if (head) {
      step.tag = head[1] === "*" ? "" : head[1].toLowerCase();
      rest = rest.slice(head[0].length);
    }
    while (rest) {
      let m;
      if ((m = /^#([\w-]+)/.exec(rest))) step.id = m[1];
      else if ((m = /^\.([\w-]+)/.exec(rest))) step.classes.push(m[1]);
      else if ((m = /^\[([\w:-]+)(?:([~^$*|]?=)(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/.exec(rest)))
        step.attrs.push({
          name: m[1].toLowerCase(),
          op: m[2] || "",
          value: m[3] ?? m[4] ?? m[5] ?? "",
        });
      else return null;
      rest = rest.slice(m[0].length);
    }
    if (!step.tag && !step.id && !step.classes.length && !step.attrs.length && token !== "*")
      return null;
    steps.push(step);
  }
  return direct || !steps.length ? null : steps;
}

function stepMatches(step, el) {
  if (!isEl(el) || el.tag === "#root") return false;
  if (step.tag && el.tag !== step.tag) return false;
  if (step.id && el.attrs.id !== step.id) return false;
  if (step.classes.length) {
    const have = (el.attrs.class || "").split(/\s+/);
    if (!step.classes.every((cls) => have.includes(cls))) return false;
  }
  for (const attr of step.attrs) {
    const value = el.attrs[attr.name];
    if (value === undefined) return false;
    if (attr.op === "=" && value !== attr.value) return false;
    if (attr.op === "^=" && !value.startsWith(attr.value)) return false;
    if (attr.op === "$=" && !value.endsWith(attr.value)) return false;
    if (attr.op === "*=" && !value.includes(attr.value)) return false;
    if (attr.op === "~=" && !value.split(/\s+/).includes(attr.value)) return false;
  }
  return true;
}

/** Casamento com memória por (elemento, passo): custo linear mesmo em DOM fundo. */
function createMatcher(steps) {
  const matchMemo = steps.map(() => new Map());
  const ancMemo = steps.map(() => new Map());
  const match = (el, at) => {
    if (!el) return false;
    const memo = matchMemo[at];
    if (memo.has(el)) return memo.get(el);
    let ok = stepMatches(steps[at], el);
    if (ok && at > 0) ok = steps[at].direct ? match(el.parent, at - 1) : anc(el, at - 1);
    memo.set(el, ok);
    return ok;
  };
  // Algum ancestral de `el` casa os passos 0..at.
  const anc = (el, at) => {
    const memo = ancMemo[at];
    if (memo.has(el)) return memo.get(el);
    const parent = el.parent;
    const ok = parent ? match(parent, at) || anc(parent, at) : false;
    memo.set(el, ok);
    return ok;
  };
  return (el) => match(el, steps.length - 1);
}

// --- Item a partir de um bloco do DOM ---

const DATE_MIN = Date.UTC(2000, 0, 1);
const DATE_SLACK = 2 * 24 * 3600 * 1000;

/** Só datas plausíveis (2000-01-01 até agora + 2 dias): nunca inventa nem aceita lixo. */
function dateOf(value) {
  const inRange = (time) =>
    Number.isFinite(time) && time >= DATE_MIN && time <= Date.now() + DATE_SLACK ? time : undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    // Abaixo de 1e11 é segundos (1e11 s seria o ano 5138); acima, milissegundos.
    return inRange(value > 0 && value < 1e11 ? value * 1000 : value);
  }
  if (typeof value === "string" && value.trim()) {
    const text = value.trim();
    if (/^\d{9,13}$/.test(text)) return dateOf(Number(text));
    if (/^\d+(\.\d+)?$/.test(text)) return undefined;
    return inRange(Date.parse(text));
  }
  return undefined;
}

function imageOfEl(img, pageUrl) {
  const attrs = img.attrs;
  const first = /^\s*(\S+)/.exec(attrs.srcset || attrs["data-srcset"] || "");
  const srcset = first ? first[1].replace(/,$/, "") : "";
  for (const value of [
    attrs.src,
    attrs["data-src"],
    attrs["data-lazy-src"],
    attrs["data-original"],
    srcset,
  ]) {
    if (value && !value.startsWith("data:")) {
      const url = httpUrl(value, pageUrl);
      if (url) return url;
    }
  }
  return undefined;
}

/** `background-image:url(...)` (aspas opcionais) de um atributo style. */
function backgroundOfEl(el, pageUrl) {
  const style = el.attrs.style;
  if (!style || style.length > 2000) return undefined;
  const match = /background(?:-image)?\s*:[^;]*?url\(\s*(["']?)([^"')]+)\1\s*\)/i.exec(style);
  if (!match || match[2].startsWith("data:")) return undefined;
  return httpUrl(match[2].trim(), pageUrl);
}

/** Imagem do bloco: `<img>`/`<source>` (src, data-src, srcset...) e, sem eles, fundo por style. */
function blockImage(block, pageUrl) {
  let img = null;
  let image;
  let background;
  for (const el of elements(block, MAX_BLOCK_NODES)) {
    if (el.tag === "img" || el.tag === "source") {
      const found = imageOfEl(el, pageUrl);
      if (el.tag === "img" && !img) img = el;
      if (found) {
        image = found;
        break;
      }
    }
    if (!background) background = backgroundOfEl(el, pageUrl);
  }
  return { img, image: image || background };
}

function itemOfBlock(block, pageUrl) {
  const validLink = (el) => {
    if (el.tag !== "a" || !el.attrs.href) return false;
    const href = el.attrs.href.trim();
    return Boolean(href) && !href.startsWith("#") && !/^javascript:/i.test(href);
  };
  const heading = firstEl(block, (el) => /^h[1-6]$/.test(el.tag));
  const anchor = (heading && firstEl(heading, validLink)) || firstEl(block, validLink);
  const url = anchor ? httpUrl(anchor.attrs.href, pageUrl) : undefined;
  const { img, image } = blockImage(block, pageUrl);
  if (!url && !image) return null;
  const title =
    clip(heading ? textOf(heading) : "") ||
    clip(anchor ? anchor.attrs.title || "" : "") ||
    clip(anchor ? textOf(anchor) : "") ||
    clip(img ? img.attrs.alt || img.attrs.title || "" : "") ||
    undefined;
  const text = textOf(block);
  const time = firstEl(block, (el) => el.tag === "time" && el.attrs.datetime);
  const item = { key: itemKey({ url, title, image }, pageUrl) };
  if (url) item.url = url;
  if (title) item.title = title;
  if (image) item.image = image;
  if (text && text !== title) item.text = text;
  const published = time ? dateOf(time.attrs.datetime) : undefined;
  if (published) item.published = published;
  return item.key ? item : null;
}

// Id numérico de itens de JSON (só inteiro ou texto só de dígitos), para ordenar sem data.
const numericIds = new WeakMap();

/**
 * Tira repetidos, põe os mais novos primeiro e só então corta em 100 (listas em JSON vêm
 * muitas vezes do mais antigo para o mais novo): por `published` se >= 80 % têm, senão por id
 * numérico se >= 80 % têm, senão a ordem do documento. Cada item ganha `rank` (0 = mais novo).
 */
function finish(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!item || !item.key || seen.has(item.key)) continue;
    seen.add(item.key);
    out.push(item);
  }
  const share = (test) => out.filter(test).length >= out.length * 0.8;
  let value = null;
  if (out.length && share((item) => typeof item.published === "number")) {
    value = (item) => (typeof item.published === "number" ? item.published : -Infinity);
  } else if (out.length && share((item) => numericIds.has(item))) {
    value = (item) => (numericIds.has(item) ? numericIds.get(item) : -Infinity);
  }
  const ordered = value
    ? out
        .map((item, at) => ({ item, at, v: value(item) }))
        .sort((a, b) => (a.v === b.v ? a.at - b.at : b.v > a.v ? 1 : -1))
        .map((entry) => entry.item)
    : out;
  const top = ordered.slice(0, MAX_ITEMS);
  top.forEach((item, index) => {
    item.rank = index;
  });
  return top;
}

function fromSelector(root, selector, pageUrl) {
  const steps = parseSelector(selector);
  if (!steps) return [];
  const matches = createMatcher(steps);
  const items = [];
  // Todo casamento conta para o limite (com ou sem item): cada bloco custa varreduras próprias.
  let matched = 0;
  // Fim (exclusivo, em ordem de visita) do último bloco processado: filhos dele não repetem o trabalho.
  let skipped = null;
  for (const el of elements(root)) {
    if (skipped && skipped.has(el)) continue;
    if (!matches(el)) continue;
    if (++matched > MAX_ITEMS * 9) break;
    const item = itemOfBlock(el, pageUrl);
    if (item) items.push(item);
    else {
      // Bloco sem link nem imagem: os casamentos aninhados nele também não teriam.
      skipped ??= new Set();
      for (const inner of elements(el, MAX_BLOCK_NODES)) skipped.add(inner);
    }
    if (items.length >= MAX_ITEMS * 3) break;
  }
  return finish(items);
}

// --- JSON embutido e JSON-LD ---

const URL_FIELDS = ["url", "href", "link", "permalink", "@id"];
const IMAGE_FIELDS = [
  "image",
  "thumbnail",
  "thumbnailUrl",
  "thumb",
  "src",
  "poster",
  "cover",
  "img",
];
const TITLE_FIELDS = ["title", "name", "headline", "caption"];
const TEXT_FIELDS = ["description", "summary", "excerpt"];
const DATE_FIELDS = [
  "datePublished",
  "uploadDate",
  "dateCreated",
  "published",
  "publishedAt",
  "date",
  "created",
  "createdAt",
  "timestamp",
  "uploaded",
  "added",
  "date_added",
  "postedAt",
];
const ID_FIELDS = ["id", "pid", "slug", "uuid"];

function pick(obj, names) {
  for (const name of names) {
    const value = obj[name];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

/** Primeiro campo de data com valor plausível (número fora da faixa não bloqueia os seguintes). */
function dateField(obj) {
  for (const name of DATE_FIELDS) {
    const time = dateOf(obj[name]);
    if (time) return time;
  }
  return undefined;
}

// Ajuste por site: sites cujo JSON embutido lista só ids (sem título, url nem imagem) e cujos
// endereços de miniatura/arquivo seguem um molde. Chave = host sem "www."; `{id}` vem de
// `idField` e as demais variáveis do objeto raiz do mesmo bloco JSON. É só dado: sites novos
// entram aqui, sem código novo espalhado.
const SITE_HINTS = {
  "wikifeet.com": {
    idField: "pid",
    image: "https://thumbs.wikifeet.com/{id}.jpg",
    url: "https://pics.wikifeet.com/{cname}-Feet-{id}.jpg",
    vars: { cname: { jsonPath: ["cname"], transform: "dashName" } },
  },
};

const HINT_TRANSFORMS = {
  dashName: (text) =>
    text
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^A-Za-z-]/g, ""),
};

function hintOf(pageUrl) {
  try {
    const host = new URL(pageUrl).hostname.toLowerCase().replace(/^www\./, "");
    return Object.prototype.hasOwnProperty.call(SITE_HINTS, host) ? SITE_HINTS[host] : null;
  } catch {
    return null;
  }
}

/** Resolve as variáveis do molde no objeto raiz; as que faltam ficam de fora. */
function hintVars(hint, rootValue) {
  const vars = {};
  const raw = {};
  for (const [name, spec] of Object.entries(hint.vars || {})) {
    let at = rootValue;
    for (const key of spec.jsonPath) at = isPlain(at) ? at[key] : undefined;
    if (typeof at !== "string" || !at.trim()) continue;
    const apply = HINT_TRANSFORMS[spec.transform];
    const text = apply ? apply(at) : at.trim();
    if (text) {
      vars[name] = text;
      raw[name] = clip(at);
    }
  }
  return { vars, raw };
}

function fillTemplate(template, values) {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_all, name) => {
    if (values[name] === undefined) missing = true;
    return values[name] ?? "";
  });
  return missing ? undefined : out;
}

/** Aplica o molde do site a um item que só tem id (não mexe no que a página já trouxe). */
function applyHint(item, entry, hint, resolved, pageUrl) {
  const idValue = entry[hint.idField];
  if (typeof idValue !== "string" && typeof idValue !== "number") return;
  const id = String(idValue);
  if (!/^[\w-]{1,40}$/.test(id)) return;
  const values = { ...resolved.vars, id };
  if (!item.image && hint.image) {
    const image = httpUrl(fillTemplate(hint.image, values) || "", pageUrl);
    if (image) item.image = image;
  }
  const url = hint.url ? httpUrl(fillTemplate(hint.url, values) || "", pageUrl) : undefined;
  if (url && (!item.url || syntheticUrls.has(item))) item.url = url;
  if (!item.title && resolved.raw.cname) item.title = clip(`${resolved.raw.cname} · #${id}`);
}

function imageField(obj, pageUrl) {
  for (const name of IMAGE_FIELDS) {
    let value = obj[name];
    if (Array.isArray(value)) value = value[0];
    if (value && typeof value === "object") value = pick(value, ["url", "src", "contentUrl"]);
    if (typeof value === "string") {
      const url = httpUrl(value, pageUrl);
      if (url) return url;
    }
  }
  return undefined;
}

function isPlain(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasUsefulField(obj) {
  return (
    pick(obj, ID_FIELDS) !== undefined ||
    pick(obj, URL_FIELDS) !== undefined ||
    imageField(obj, "https://x.invalid/") !== undefined
  );
}

// Itens cuja url é só o `pagina#id` sintético: o molde do site pode trocá-la; a url real, não.
const syntheticUrls = new WeakSet();

function itemOfObject(input, pageUrl) {
  if (!isPlain(input)) return null;
  let obj = input;
  if (typeof input.item === "string") obj = { ...input, url: input.item };
  else if (isPlain(input.item)) obj = { ...input, ...input.item };
  const base = pageUrl.split("#")[0];
  const rawUrl = pick(obj, URL_FIELDS);
  let url = typeof rawUrl === "string" ? httpUrl(rawUrl, pageUrl) : undefined;
  const idValue = pick(obj, ID_FIELDS);
  const id = idValue !== undefined ? String(idValue) : undefined;
  const image = imageField(obj, pageUrl);
  const titleRaw = pick(obj, TITLE_FIELDS);
  let title = typeof titleRaw === "string" ? clip(plain(titleRaw)) : undefined;
  let textRaw = pick(obj, TEXT_FIELDS);
  let text = typeof textRaw === "string" ? clip(plain(textRaw)) : undefined;
  if (!text && Array.isArray(obj.tags)) {
    const tags = obj.tags.filter((tag) => typeof tag === "string").join(", ");
    if (tags) text = clip(tags);
  }
  let key;
  let synthetic = false;
  if (url) {
    key = itemKey({ url }, pageUrl);
  } else if (id !== undefined) {
    key = itemKey({ id }, pageUrl);
    url = `${base}#${encodeURIComponent(id)}`;
    synthetic = true;
  } else if (image || title) {
    key = itemKey({ title, image }, pageUrl);
  } else {
    return null;
  }
  const item = { key };
  if (synthetic) syntheticUrls.add(item);
  if (url) item.url = url;
  if (title) item.title = title;
  if (image) item.image = image;
  if (text) item.text = text;
  const published = dateField(obj);
  if (published) item.published = published;
  if (
    (typeof idValue === "number" && Number.isSafeInteger(idValue) && idValue >= 0) ||
    (typeof idValue === "string" && /^\d{1,15}$/.test(idValue))
  ) {
    numericIds.set(item, Number(idValue));
  }
  return item;
}

function plain(value) {
  return decodeEntities(String(value).replace(/<[^>]*>/g, " "));
}

/** Balanceia `{}`/`[]` a partir de `start` (sabe de strings) e devolve o trecho ou null. */
function balanced(text, start) {
  const open = text[start];
  if (open !== "{" && open !== "[") return null;
  let depth = 0;
  let inString = "";
  const limit = Math.min(text.length, start + MAX_JSON_BLOCK);
  for (let i = start; i < limit; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === inString) inString = "";
    } else if (ch === '"') {
      inString = '"';
    } else if (ch === "{" || ch === "[") {
      depth++;
    } else if (ch === "}" || ch === "]") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Todos os valores JSON achados nos `<script>`: tipo json, `__NEXT_DATA__` ou `x = {...}`. */
function jsonBlocks(scripts) {
  const out = [];
  for (const script of scripts) {
    const type = String(script.attrs.type || "").toLowerCase();
    if (type === "application/ld+json") continue;
    const body = script.text;
    if (!body || body.length > MAX_JSON_BLOCK * 2) continue;
    if (type.includes("json") || script.attrs.id === "__NEXT_DATA__") {
      const value = parseJson(body.trim());
      if (value !== null) out.push(value);
      continue;
    }
    const pattern = /(?<![=!<>])=\s*(?=[[{])/g;
    let match;
    let guard = 0;
    while ((match = pattern.exec(body)) && guard++ < 40) {
      const start = match.index + match[0].length;
      const block = balanced(body, start);
      if (!block) continue;
      const value = parseJson(block);
      if (value !== null) {
        out.push(value);
        pattern.lastIndex = start + block.length;
      }
    }
  }
  return out;
}

/** Maior array (≥ 3) de objetos com id, URL ou imagem, em até 6 níveis. */
function biggestArray(value) {
  let best = null;
  let visited = 0;
  const walk = (node, depth) => {
    if (depth > 6 || visited++ > 60000 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      const useful = node.filter((entry) => isPlain(entry) && hasUsefulField(entry));
      if (useful.length >= MIN_LIST && useful.length * 2 >= node.length) {
        if (!best || useful.length > best.length) best = useful;
      }
      for (const entry of node.slice(0, 500)) walk(entry, depth + 1);
      return;
    }
    for (const child of Object.values(node)) walk(child, depth + 1);
  };
  walk(value, 0);
  return best;
}

function fromJson(scripts, pageUrl) {
  let best = [];
  const hint = hintOf(pageUrl);
  for (const value of jsonBlocks(scripts)) {
    const array = biggestArray(value);
    if (!array) continue;
    const resolved = hint ? hintVars(hint, value) : null;
    const items = finish(
      array.map((entry) => {
        const item = itemOfObject(entry, pageUrl);
        if (item && hint) applyHint(item, entry, hint, resolved, pageUrl);
        return item;
      }),
    );
    if (items.length > best.length) best = items;
  }
  return best;
}

const LD_LIST_TYPES = new Set([
  "Article",
  "NewsArticle",
  "BlogPosting",
  "VideoObject",
  "ImageObject",
  "Product",
]);

function ldTypes(node) {
  const type = node && node["@type"];
  return Array.isArray(type) ? type : type ? [type] : [];
}

function fromJsonLd(scripts, pageUrl) {
  const found = [];
  const loose = [];
  const visit = (node, depth) => {
    if (depth > 6 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, depth);
      return;
    }
    const types = ldTypes(node);
    if (types.includes("ItemList") && Array.isArray(node.itemListElement)) {
      found.push(node.itemListElement);
    } else if (types.includes("CollectionPage") && Array.isArray(node.hasPart)) {
      found.push(node.hasPart);
    } else if (types.some((t) => LD_LIST_TYPES.has(t))) {
      loose.push(node);
    }
    if (Array.isArray(node["@graph"])) visit(node["@graph"], depth + 1);
    if (isPlain(node.mainEntity) || Array.isArray(node.mainEntity))
      visit(node.mainEntity, depth + 1);
  };
  for (const script of scripts) {
    if (String(script.attrs.type || "").toLowerCase() !== "application/ld+json") continue;
    if (script.text.length > MAX_JSON_BLOCK) continue;
    visit(parseJson(script.text.trim()), 0);
  }
  if (loose.length >= MIN_LIST) found.push(loose);
  let best = [];
  for (const list of found) {
    const items = finish(list.map((entry) => itemOfObject(entry, pageUrl)));
    if (items.length > best.length) best = items;
  }
  return best.length >= 2 ? best : [];
}

// --- Blocos repetidos no DOM ---

function signatureOf(el) {
  const classes = (el.attrs.class || "")
    .split(/\s+/)
    .filter((cls) => stableClass(cls))
    .sort();
  return `${el.tag}.${classes.join(".")}`;
}

function inChrome(el) {
  for (let p = el.parent; p; p = p.parent) {
    if (p.tag === "nav" || p.tag === "footer" || p.tag === "header") return true;
  }
  return false;
}

function fromDom(root, pageUrl) {
  let best = [];
  let bestScore = 0;
  let budget = MAX_BLOCKS;
  for (const parent of elements(root)) {
    if (parent.tag === "#root" || parent.tag === "script" || parent.tag === "select") continue;
    const kids = parent.children.filter((child) => isEl(child) && child.tag !== "script");
    if (kids.length < MIN_LIST) continue;
    if (parent.tag === "nav" || inChrome(parent)) continue;
    const groups = new Map();
    for (const kid of kids) {
      const sig = signatureOf(kid);
      if (!groups.has(sig)) groups.set(sig, []);
      groups.get(sig).push(kid);
    }
    for (const group of groups.values()) {
      if (group.length < MIN_LIST) continue;
      if (budget <= 0) return best;
      budget -= group.length;
      const items = finish(group.slice(0, MAX_ITEMS * 3).map((el) => itemOfBlock(el, pageUrl)));
      if (items.length < MIN_LIST) continue;
      const rich =
        items.reduce(
          (sum, item) =>
            sum +
            (item.url ? 1 : 0) +
            (item.image ? 1 : 0) +
            (item.text && item.text.length >= 20 ? 1 : 0),
          0,
        ) / items.length;
      const score = items.length * rich;
      if (score > bestScore) {
        best = items;
        bestScore = score;
      }
    }
  }
  return best;
}

/** Item sem título e sem imagem quase não diz nada: o serviço tenta a rota navegador. */
function isPoor(items) {
  return (
    items.length > 0 && items.filter((item) => !item.title && !item.image).length * 2 > items.length
  );
}

/** Extrai os itens da página (mais novos primeiro, com `rank`); a ordem das fontes está na spec. Nunca lança. */
function extractItems(html, pageUrl, selector) {
  const none = { items: [], source: "none", poor: false };
  try {
    const base = httpUrl(String(pageUrl ?? ""));
    if (!base) return none;
    const { root, scripts } = parseHtml(html);
    const done = (items, source) => ({ items, source, poor: isPoor(items) });
    if (typeof selector === "string" && selector.trim()) {
      return done(fromSelector(root, selector.trim(), base), "selector");
    }
    const ld = fromJsonLd(scripts, base);
    if (ld.length) return done(ld, "jsonld");
    const json = fromJson(scripts, base);
    if (json.length) return done(json, "json");
    const dom = fromDom(root, base);
    if (dom.length) return done(dom, "dom");
    return none;
  } catch {
    return none;
  }
}

module.exports = {
  PAGE_WATCH_WORLD,
  extractItems,
  isBlocked,
  itemKey,
  selectorFromPath,
  stableClass,
  dueAt,
  needsRender,
  rulesSource,
};
