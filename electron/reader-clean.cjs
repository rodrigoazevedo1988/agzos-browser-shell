// 5.5 (bloco R, flag `reader_clean`): leitura limpa e página limpa.
//
// Limite combinado (docs/prd/v5.5.0-grupos-imagens-leitura-extensoes.md, "R"): só o texto
// que a página JÁ entregou ao navegador (DOM, JSON-LD, trechos recolhidos por CSS). Nada de
// listas por editora, apagar cookies, se passar por Googlebot/redes sociais ou bloquear o
// script de paywall. Sem o texto, a leitura diz "Conteúdo restrito a assinantes neste site".
//
// As funções de `PAGE_HELPERS` são puras e sem dependências: os testes chamam direto e os
// scripts da página (mundo isolado 4133 do leitor e 4140 da página limpa) recebem o código
// delas por `pageHelpersSource()`. Nada aqui roda no mundo da página.

const { registrableDomain, themeDomainOf } = require("./page-theme.cjs");

const READER_CLEAN_WORLD = 4140;
const CLEAN_ATTR = "data-agzos-clean";
const UNLOCK_ATTR = "data-agzos-clean-unlock";

/**
 * Tipo de "ruído" de um bloco da página pelo id, classes, papel, rótulo e (para blocos
 * curtos) pelo texto: "ad", "related", "share", "newsletter", "cookie", "comments",
 * "player", "paywall" ou null. `info`: { tag, id, cls, role, label, text, chars }.
 */
function noiseKind(info) {
  const value = info && typeof info === "object" ? info : {};
  const tag = String(value.tag || "").toLowerCase();
  const raw = `${value.id || ""} ${value.cls || ""} ${value.label || ""}`;
  // camelCase vira palavras ("adSlot" → "ad Slot") e tudo fica em minúsculas.
  const name = raw.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  const role = String(value.role || "").toLowerCase();
  if (
    /(^|[\s_-])(ads?|advert\w*|advertising|adslot|adunit|adbox|publicidade|publi|anuncios?|propaganda|patrocinad[oa]s?|sponsored|sponsor|dfp|banner-?ads?)([\s_-]|$)/.test(
      name,
    ) ||
    /gpt-ad|google_ads|adsbygoogle|taboola|outbrain|trc_|ob-widget|ad-?(container|wrapper|slot|unit|banner|box|placeholder)|(top|side|right)-?ad\b|mrec|billboard|skyscraper|halfpage|teads|criteo/.test(
      name,
    )
  ) {
    return "ad";
  }
  if (
    /(^|[\s_-])(paywall|regwall|metered|tp-modal|tp-container|piano-?\w*|barreira|assinantes?|subscriber-?only|premium-?wall)([\s_-]|$)/.test(
      name,
    )
  )
    return "paywall";
  if (/(^|[\s_-])(cookies?|consent|lgpd|gdpr|cmp|onetrust|privacy-?banner)([\s_-]|$)/.test(name))
    return "cookie";
  if (
    /(^|[\s_-])(newsletters?|subscribe-?box|signup|sign-?up|inscreva\w*|cadastre\w*|push-?notification\w*|notificac\w*|touchpoint|nf-?banner|journalism-?support|assine-?box|preferred-?source)([\s_-]|$)/.test(
      name,
    )
  )
    return "newsletter";
  if (
    /(^|[\s_-])(share|sharing|sharebar|compartilh\w*|social|social-?share|redes-?sociais|whatsapp-?share)([\s_-]|$)/.test(
      name,
    )
  )
    return "share";
  if (/(^|[\s_-])(comments?|comentarios?|disqus|coment\w*)([\s_-]|$)/.test(name)) return "comments";
  if (
    /(related|relacionad\w*|recommend\w*|recomend\w*|leia-?tambem|veja-?tambem|saiba-?mais|mais-?lidas|most-?read|most-?popular|read-?next|up-?next|continue-?lendo|you-?may-?like|voce-?pode-?gostar|ultimas-?noticias|outras-?noticias|more-?stories|trending|vale-?ler|tudo-?sobre|news-?tags|tags-?list|bug-?block)/.test(
      name,
    )
  )
    return "related";
  if (
    /(video-?player|player-?video|jwplayer|jw-?player|autoplay|sticky-?video|floating-?video|float-?player|mini-?player|video-?float|vjs-|globo-?play|player-?container|block-?video|backstage-?video)/.test(
      name,
    )
  )
    return "player";
  if (tag === "aside" || role === "complementary") return "related";
  const text = String(value.text || "");
  const chars = Number(value.chars) || text.length;
  if (chars > 0 && chars < 320 && isTeaserText(text)) return "related";
  return null;
}

/**
 * Chamada de "leia também", rótulo de propaganda ou convite (newsletter, seguir, assinar)
 * no começo de um bloco curto. Texto de artigo que só começa parecido passa (o teto de
 * tamanho fica com quem chama).
 */
function isTeaserText(text) {
  const value = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!value) return false;
  return /^(leia (também|tambem|mais)|veja (também|tambem|mais)|saiba mais|assista( também| tambem| ao vídeo| ao video)?|ouça( também| o podcast)?|mais lidas|mais lidos|relacionad[ao]s|recomendad[ao]s( para você)?|você (pode|vai) gostar|siga (o|a|nosso|nossa)\b|receba (as )?(notícias|noticias|newsletter|alertas)|inscreva-se|cadastre-se|assine (já|agora|a newsletter)|publicidade|anúncio|anuncio|continua (depois|após|apos) (da|a) publicidade|conteúdo patrocinado|conteudo patrocinado|patrocinado|read (more|also|next)|related( stories| articles)?|recommended|advertisement|sponsored)\b/i.test(
    value,
  );
}

/**
 * Rabicho do fim da matéria: linha curta de link, e-mail da redação, convite para assinar
 * ou "veja os anúncios". Só vale para os últimos blocos (quem chama corta da cauda).
 */
function isTailJunk(text) {
  const value = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!value || value.length > 240) return false;
  if (/^[\w.+-]+@[\w-]+\.[\w.]+$/i.test(value)) return true;
  // Aviso de carregamento do widget de resumo por IA (Estadão e afins): não é o artigo.
  if (/^(gerando|carregando|loading)\b/i.test(value)) return true;
  return /^(veja|confira|leia|acompanhe|assista)\b.{0,60}\b(an[úu]ncios?|missas?|mortes|mais|tamb[ée]m|aqui)\b|^(defenda a verdade|assine|j[áa] [ée] assinante|fa[çc]a login|conhe[çc]a|baixe|siga)\b|^o jornalismo [ée] o ant[í]doto|^mais do que uma compra|^onde (assistir|encontrar)\b|^(compartilhe|imprima|voltar ao topo)\b/i.test(
    value,
  );
}

/** Texto que diz que o artigo é só para assinantes (rótulo, não o artigo). */
function isPaywallText(text) {
  const value = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!value || value.length > 400) return false;
  return /(exclusivo para assinantes|conteúdo exclusivo|conteudo exclusivo|para assinantes|assine para (continuar|ler)|continue lendo com|para continuar lendo|já é assinante|ja e assinante|faça login para continuar|subscribe to (continue|read)|this (article|content) is for subscribers|you('|’)ve reached your (free )?(article )?limit)/i.test(
    value,
  );
}

/**
 * JSON-LD já parseado (um valor por <script type="application/ld+json">) → o artigo com
 * mais texto: { headline, body, author, date, free }. `free` é false quando a página
 * declara isAccessibleForFree = false, true quando declara true e null sem declaração.
 */
function articleFromJsonLd(values) {
  const types = [
    "article",
    "newsarticle",
    "reportagenewsarticle",
    "analysisnewsarticle",
    "opinionnewsarticle",
    "reviewnewsarticle",
    "backgroundnewsarticle",
    "askpublicnewsarticle",
    "blogposting",
    "liveblogposting",
    "socialmediaposting",
    "techarticle",
    "scholarlyarticle",
    "report",
  ];
  const found = [];
  const seen = new Set();
  const visit = (node, depth) => {
    if (!node || typeof node !== "object" || depth > 6 || seen.has(node) || found.length > 50)
      return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 100)) visit(item, depth + 1);
      return;
    }
    const kind = [].concat(node["@type"] ?? []).map((item) => String(item).toLowerCase());
    if (kind.some((item) => types.includes(item))) found.push(node);
    if (node["@graph"]) visit(node["@graph"], depth + 1);
    if (node.mainEntity) visit(node.mainEntity, depth + 1);
    if (node.mainEntityOfPage && typeof node.mainEntityOfPage === "object")
      visit(node.mainEntityOfPage, depth + 1);
  };
  visit(values, 0);
  const str = (value) => (typeof value === "string" ? value.trim() : "");
  const nameOf = (value) => {
    if (typeof value === "string") return value.trim();
    if (Array.isArray(value)) return value.map(nameOf).filter(Boolean).slice(0, 6).join(", ");
    if (value && typeof value === "object") return str(value.name);
    return "";
  };
  let best = null;
  for (const node of found) {
    const body = str(node.articleBody) || str(node.text);
    const free = node.isAccessibleForFree;
    const item = {
      headline: str(node.headline) || str(node.name),
      body: body.slice(0, 200_000),
      author: nameOf(node.author).slice(0, 200),
      date: str(node.datePublished) || str(node.dateCreated) || str(node.dateModified),
      free:
        free === false || /^false$/i.test(String(free ?? ""))
          ? false
          : free === true || /^true$/i.test(String(free ?? ""))
            ? true
            : null,
    };
    if (!best || item.body.length > best.body.length) best = item;
  }
  return best;
}

/** articleBody (texto puro) → parágrafos. Bloco único muito longo é quebrado em frases. */
function bodyParagraphs(body) {
  const text = String(body || "").replace(/\r\n?/g, "\n");
  let parts = text
    .split(/\n+/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 0);
  if (parts.length === 1 && parts[0].length > 1200) {
    const sentences = parts[0].match(/[^.!?…]+[.!?…]+["'”»)]*\s*|[^.!?…]+$/g) ?? [parts[0]];
    parts = [];
    let current = "";
    for (const sentence of sentences) {
      current += sentence;
      if (current.length >= 500) {
        parts.push(current.trim());
        current = "";
      }
    }
    if (current.trim()) parts.push(current.trim());
  }
  return parts.slice(0, 1500);
}

/** Palavras de um texto. */
function wordCount(text) {
  return String(text || "").match(/\S+/g)?.length ?? 0;
}

/**
 * O articleBody do JSON-LD substitui o texto do DOM quando traz bem mais (o DOM ficou
 * cortado por "carregar mais" que ainda não veio, por exemplo). O DOM ganha no empate:
 * guarda intertítulos, imagens e links.
 */
function preferJsonBody(domWords, jsonWords) {
  const dom = Math.max(0, Number(domWords) || 0);
  const json = Math.max(0, Number(jsonWords) || 0);
  return json >= 60 && json > dom * 1.4 + 40;
}

/**
 * Restrito a assinantes: a página declara que não é gratuito (JSON-LD) ou mostra a
 * barreira, e o texto que chegou é curto. Artigo inteiro com barreira (a editora entregou
 * o texto) não é restrito.
 */
function isRestricted({ free = null, marker = false, words = 0 } = {}) {
  if (free !== false && !marker) return false;
  return (Number(words) || 0) < 350;
}

/** Data ISO (ou texto) → "3 de dezembro de 2026" em pt-BR; texto curto sem data passa. */
function formatArticleDate(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return text.length <= 60 ? text : "";
  const months = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
  ];
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  return `${day} de ${months[month - 1]} de ${match[1]}`;
}

const PAGE_HELPERS = {
  noiseKind,
  isTeaserText,
  isTailJunk,
  isPaywallText,
  articleFromJsonLd,
  bodyParagraphs,
  wordCount,
  preferJsonBody,
  isRestricted,
};

/** As funções acima como objeto JS (para os scripts dos mundos isolados). */
function pageHelpersSource() {
  const names = Object.keys(PAGE_HELPERS);
  return `(() => { ${names.map((name) => PAGE_HELPERS[name].toString()).join("\n")}\n return { ${names.join(", ")} }; })()`;
}

// --- Escolha por site (meta `readerClean`): { [domínio registrável]: { reader?, page? } } ---

/** Mapa gravado → só domínios válidos com alguma opção ligada. */
function parseCleanSites(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [domain, value] of Object.entries(raw).slice(0, 5000)) {
    const clean = registrableDomain(domain);
    if (!clean || !value || typeof value !== "object") continue;
    const entry = {};
    if (value.reader === true) entry.reader = true;
    if (value.page === true) entry.page = true;
    if (entry.reader || entry.page) out[clean] = entry;
  }
  return out;
}

/** Opções de um domínio (falso quando não há escolha). */
function siteChoice(map, domain) {
  const entry = (domain && map && map[domain]) || {};
  return { reader: entry.reader === true, page: entry.page === true };
}

/** Novo mapa com a escolha do domínio (`reader`/`page` booleanos; o resto fica). */
function withSiteChoice(map, domain, patch) {
  const next = { ...parseCleanSites(map) };
  const clean = registrableDomain(domain);
  if (!clean || !patch || typeof patch !== "object") return next;
  const entry = { ...siteChoice(next, clean) };
  if (typeof patch.reader === "boolean") entry.reader = patch.reader;
  if (typeof patch.page === "boolean") entry.page = patch.page;
  const stored = {};
  if (entry.reader) stored.reader = true;
  if (entry.page) stored.page = true;
  if (stored.reader || stored.page) next[clean] = stored;
  else delete next[clean];
  return next;
}

/** Domínio de uma URL http(s) (reaproveita a regra do tema da página). */
function cleanDomainOf(url) {
  return themeDomainOf(url);
}

// --- Página limpa: CSS (insertCSS) + marcação no mundo isolado 4140 ---

// Seletores de anúncio que valem em qualquer site (redes de anúncio, não editoras) e os
// blocos que o script marcou. A barreira de assinante nunca entra aqui.
const CLEAN_PAGE_CSS = `[${CLEAN_ATTR}] { display: none !important; }
html[${UNLOCK_ATTR}], html[${UNLOCK_ATTR}] > body { overflow: auto !important; }
ins.adsbygoogle, [id^="div-gpt-ad"], [id^="google_ads_iframe"], [id^="taboola-"],
.trc_related_container, .OUTBRAIN, [data-google-query-id], [data-ad-slot], [data-ad-unit],
iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"],
iframe[src*="amazon-adsystem.com"], iframe[src*="taboola.com"], iframe[src*="outbrain.com"] {
  display: none !important;
}`;

/**
 * Roda no mundo isolado 4140: marca anúncios, "leia também", recomendações, barras de
 * compartilhar, players flutuantes e avisos de cookie/newsletter que cobrem a tela. O
 * artigo (e quem o contém) nunca é marcado; barreira de assinante fica como está. Observa
 * a página por um tempo para pegar anúncios que chegam depois. Devolve quantos marcou.
 */
function cleanPageScript(helpers, attr, unlockAttr) {
  const state = window.__agzosClean || (window.__agzosClean = { count: 0, runs: 0 });
  // O artigo mais específico primeiro (querySelector com lista pegaria o <main> de fora).
  const article = () => {
    for (const selector of [
      "[itemprop=articleBody]",
      "main article",
      "article",
      "[role=main]",
      "main",
    ]) {
      const found = document.querySelector(selector);
      if (found) return found;
    }
    return null;
  };
  const describe = (el) => {
    const short = el.childElementCount < 40 ? (el.textContent || "").trim().slice(0, 400) : "";
    return {
      tag: el.tagName,
      id: el.id || "",
      cls: typeof el.className === "string" ? el.className : el.getAttribute("class") || "",
      role: el.getAttribute("role") || "",
      label: el.getAttribute("aria-label") || el.getAttribute("data-testid") || "",
      text: short,
      chars: short.length,
    };
  };
  const mark = (el, kind) => {
    if (el.hasAttribute(attr)) return;
    el.setAttribute(attr, kind);
    state.count += 1;
  };
  const AD_HOSTS =
    /doubleclick|googlesyndication|adservice|amazon-adsystem|taboola|outbrain|criteo|teads|adnxs/;
  const scan = () => {
    state.runs += 1;
    const root = article();
    const keep = (el) =>
      el === document.body || el === document.documentElement || (root && el.contains(root));
    const viewport = window.innerWidth * window.innerHeight || 1;
    let overlayHidden = false;
    let paywallSeen = false;
    const nodes = document.body
      ? document.body.querySelectorAll(
          "div, section, aside, ins, iframe, figure, ul, ol, p, span, header, footer, nav, a, form",
        )
      : [];
    let seen = 0;
    for (const el of nodes) {
      if (++seen > 6000) break;
      if (el.hasAttribute(attr) || keep(el) || el.closest(`[${attr}]`)) continue;
      const inside = Boolean(root && root.contains(el));
      if (el.tagName === "IFRAME") {
        if (AD_HOSTS.test(el.getAttribute("src") || "")) mark(el, "ad");
        continue;
      }
      // Rótulo curto de propaganda/"leia também" só conta em bloco pequeno.
      const info = describe(el);
      let kind = helpers.noiseKind(info);
      if (
        kind === "paywall" ||
        (info.chars > 0 && info.chars < 400 && helpers.isPaywallText(info.text))
      ) {
        paywallSeen = true;
        continue;
      }
      if (kind === "related" && inside && info.chars > 600) kind = null;
      if (kind === "comments" && !inside) kind = null;
      if (inside && el.tagName === "SPAN" && kind !== "ad") kind = null;
      const style = getComputedStyle(el);
      const fixed = style.position === "fixed" || style.position === "sticky";
      if (!kind && fixed && !inside) {
        const rect = el.getBoundingClientRect();
        const area = Math.max(0, rect.width) * Math.max(0, rect.height);
        if (el.querySelector("video, iframe") && area < viewport * 0.4) kind = "player";
        else if (
          /cookie|consent|privacidade|lgpd|newsletter|notifica|e-?mail/i.test(info.text) &&
          area > 0
        )
          kind = "overlay";
      }
      if (kind === "cookie" || kind === "newsletter" || kind === "overlay") {
        if (helpers.isPaywallText(info.text)) {
          paywallSeen = true;
          continue;
        }
        if (fixed) overlayHidden = true;
      }
      if (kind) mark(el, kind);
    }
    // Fundo escuro que sobrou de um aviso marcado (tela inteira, sem texto).
    if (overlayHidden && !paywallSeen) {
      for (const el of document.body ? document.body.children : []) {
        if (el.hasAttribute(attr) || keep(el)) continue;
        const style = getComputedStyle(el);
        if (style.position !== "fixed" || (el.textContent || "").trim()) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width * rect.height >= viewport * 0.6) mark(el, "overlay");
      }
      const html = document.documentElement;
      if (
        getComputedStyle(html).overflow === "hidden" ||
        getComputedStyle(document.body).overflow === "hidden"
      )
        html.setAttribute(unlockAttr, "");
    }
    return state.count;
  };
  const count = scan();
  if (!state.observer && typeof MutationObserver === "function") {
    let timer = 0;
    state.observer = new MutationObserver(() => {
      if (timer || state.runs > 40) return;
      timer = setTimeout(() => {
        timer = 0;
        scan();
      }, 900);
    });
    state.observer.observe(document.documentElement, { childList: true, subtree: true });
    state.stop = setTimeout(() => state.observer && state.observer.disconnect(), 60_000);
  }
  return count;
}

function cleanPageSource() {
  return `(${cleanPageScript.toString()})(${pageHelpersSource()}, ${JSON.stringify(CLEAN_ATTR)}, ${JSON.stringify(UNLOCK_ATTR)})`;
}

/** Desfaz a página limpa no documento atual (marcas e observador). */
function cleanPageResetSource() {
  return `(() => {
  const state = window.__agzosClean;
  if (state && state.observer) state.observer.disconnect();
  if (state) clearTimeout(state.stop);
  delete window.__agzosClean;
  for (const el of document.querySelectorAll("[${CLEAN_ATTR}]")) el.removeAttribute("${CLEAN_ATTR}");
  document.documentElement.removeAttribute("${UNLOCK_ATTR}");
  return true;
})()`;
}

module.exports = {
  CLEAN_ATTR,
  CLEAN_PAGE_CSS,
  READER_CLEAN_WORLD,
  UNLOCK_ATTR,
  articleFromJsonLd,
  bodyParagraphs,
  cleanDomainOf,
  cleanPageResetSource,
  cleanPageSource,
  formatArticleDate,
  isPaywallText,
  isRestricted,
  isTailJunk,
  isTeaserText,
  noiseKind,
  pageHelpersSource,
  parseCleanSites,
  preferJsonBody,
  siteChoice,
  withSiteChoice,
  wordCount,
};
