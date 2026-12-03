// Modo leitura (4.5): extrai título e corpo do artigo da guia (num mundo isolado, sem
// mexer na página) e devolve blocos estruturados. A casca desenha esses blocos com
// tipografia larga, sem o menu do site; sair só tira a capa e a página original volta.
// Nada de HTML cru: só texto, links http(s) e imagens http(s)/data.

const { formatArticleDate, pageHelpersSource } = require("./reader-clean.cjs");

const READER_WORLD = 4133;
const LIMITS = { blocks: 1500, text: 20_000, title: 300 };

/** Blocos vindos da página → só o formato esperado (a página pode ter sido adulterada). */
function cleanArticle(value) {
  if (!value || typeof value !== "object") return null;
  const text = (item, max = LIMITS.text) => (typeof item === "string" ? item.slice(0, max) : "");
  const safeUrl = (url, images = false) => {
    const href = text(url, 4000);
    if (/^https?:\/\//i.test(href)) return href;
    if (images && /^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(href)) return href;
    return null;
  };
  const inline = (list) =>
    (Array.isArray(list) ? list : [])
      .slice(0, 400)
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const content = text(item.text);
        if (!content) return null;
        const kind = ["text", "strong", "em", "code", "link"].includes(item.kind)
          ? item.kind
          : "text";
        if (kind === "link") {
          const href = safeUrl(item.href);
          return href ? { kind, text: content, href } : { kind: "text", text: content };
        }
        return { kind, text: content };
      })
      .filter(Boolean);
  const blocks = [];
  for (const block of Array.isArray(value.blocks) ? value.blocks : []) {
    if (!block || typeof block !== "object") continue;
    if (block.kind === "heading") {
      const level = Math.min(6, Math.max(2, Number(block.level) || 2));
      const children = inline(block.children);
      if (children.length) blocks.push({ kind: "heading", level, children });
    } else if (block.kind === "paragraph" || block.kind === "quote") {
      const children = inline(block.children);
      if (children.length) blocks.push({ kind: block.kind, children });
    } else if (block.kind === "list") {
      const items = (Array.isArray(block.items) ? block.items : [])
        .slice(0, 200)
        .map(inline)
        .filter((item) => item.length);
      if (items.length) blocks.push({ kind: "list", ordered: Boolean(block.ordered), items });
    } else if (block.kind === "code") {
      const content = text(block.text);
      if (content.trim()) blocks.push({ kind: "code", text: content });
    } else if (block.kind === "image") {
      const src = safeUrl(block.src, true);
      if (src)
        blocks.push({
          kind: "image",
          src,
          alt: text(block.alt, 300),
          caption: text(block.caption, 600),
        });
    }
    if (blocks.length >= LIMITS.blocks) break;
  }
  const title = text(value.title, LIMITS.title).trim();
  if (!blocks.length) return null;
  const words = blocks
    .flatMap((block) =>
      block.kind === "list"
        ? block.items.flat()
        : (block.children ?? (block.kind === "code" ? [{ text: block.text }] : [])),
    )
    .reduce((sum, item) => sum + (item.text.match(/\S+/g)?.length ?? 0), 0);
  return {
    title: title || "Artigo",
    byline: text(value.byline, 200).trim(),
    // 5.5: data legível e "restrito a assinantes" (o texto não chegou à página).
    date: formatArticleDate(text(value.date, 80)),
    restricted: value.restricted === true,
    site: text(value.site, 120).trim(),
    lang: /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/i.test(String(value.lang ?? "")) ? value.lang : "",
    url: safeUrl(value.url) ?? "",
    words,
    minutes: Math.max(1, Math.round(words / 220)),
    blocks,
  };
}

/**
 * Roda na página (mundo isolado): acha o corpo do artigo e devolve os blocos. Com
 * `options.clean` (5.5, flag reader_clean) também lê o JSON-LD do artigo, mostra trechos
 * que o próprio site recolheu por CSS ("carregar mais" já no DOM), tira anúncios, "leia
 * também", recomendações, players e compartilhar, e diz se o texto ficou restrito a
 * assinantes. Nunca busca nada na rede: só o que a página já entregou.
 */
function readerPageScript(helpers, options) {
  const clean = Boolean(options && options.clean && helpers);
  // `widget` não entra: a Folha chama as fotos do corpo de "widget-image". Quem decide
  // ruído por nome é `noiseKind` (ad, newsletter, related, player…), que é específico.
  const UNLIKELY =
    /(^|[\s_-])(nav|menu|header|footer|sidebar|aside|comment|share|social|related|promo|advert|ads?|banner|cookie|newsletter|subscribe|breadcrumb|popup|modal|sponsor)([\s_-]|$)/i;
  const SKIP_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "IFRAME",
    "FORM",
    "BUTTON",
    "INPUT",
    "SELECT",
    "TEXTAREA",
    "NAV",
    "FOOTER",
    "ASIDE",
    "SVG",
    "CANVAS",
    "VIDEO",
    "AUDIO",
    "OBJECT",
    "EMBED",
  ]);
  const hidden = (node) => {
    if (node.hidden || node.getAttribute("aria-hidden") === "true") return true;
    const style = getComputedStyle(node);
    return style.display === "none" || style.visibility === "hidden";
  };
  const describe = (node) => {
    const text = node.childElementCount < 40 ? (node.textContent || "").trim().slice(0, 400) : "";
    return {
      tag: node.tagName,
      id: node.id || "",
      cls: typeof node.className === "string" ? node.className : node.getAttribute("class") || "",
      role: node.getAttribute("role") || "",
      label: node.getAttribute("aria-label") || node.getAttribute("data-testid") || "",
      text,
      chars: text.length,
    };
  };
  // Barreira de assinante vista na página (para o aviso "restrito a assinantes").
  let paywallMarker = false;
  // Contêiner sem texto próprio cujo conteúdo é só figura/foto: não é ruído de nome.
  // A legenda (figcaption) não conta como texto do artigo — "widget-image" na Folha é a
  // foto do corpo, com crédito e legenda longos.
  const child_element_only_image = (node) => {
    const media = node.querySelector("img, picture, figure");
    if (!media) return false;
    if (node.querySelector("video, iframe, ins, [class*=ads], [id*=banner]")) return false;
    const caption = [...node.querySelectorAll("figcaption")]
      .map((item) => item.textContent || "")
      .join(" ");
    const own = (node.textContent || "").replace(caption, "").trim();
    return own.length <= 60;
  };
  const unlikely = (node) => {
    if (node.matches("article, main, [role=main], [itemprop=articleBody]")) return false;
    const role = node.getAttribute("role") ?? "";
    if (/navigation|banner|contentinfo|complementary|dialog/.test(role)) return true;
    if (clean) {
      const info = describe(node);
      // Linha de autor/data: já vai no cabeçalho da leitura.
      if (
        info.chars > 0 &&
        info.chars < 200 &&
        /(byline|author|autor|publication-?data|dateline|timestamp|data-?publica)/i.test(
          `${info.cls} ${info.id}`,
        )
      )
        return true;
      const kind = helpers.noiseKind(info);
      if (kind === "paywall") {
        paywallMarker = true;
        return true;
      }
      // Seção grande que só tem "related" no nome (corpo da matéria) não sai.
      if (kind && !(kind === "related" && (node.textContent || "").length > 1500)) return true;
      if (info.chars > 0 && info.chars < 400 && helpers.isPaywallText(info.text)) {
        paywallMarker = true;
        return true;
      }
      // Nome genérico de "widget" com uma figura dentro é foto do artigo (a Folha chama as
      // fotos do corpo de "widget-image"). Player dentro do widget continua fora.
      if (
        /widget/.test(`${info.cls} ${info.id}`) &&
        child_element_only_image(node) &&
        !helpers.noiseKind({ ...info, cls: info.cls.replace(/widget/gi, "") })
      )
        return false;
    }
    return UNLIKELY.test(
      `${node.className && typeof node.className === "string" ? node.className : ""} ${node.id}`,
    );
  };
  const textOf = (node) => (clean ? node.textContent : node.innerText) || "";

  // JSON-LD do artigo (texto já entregue pela página, como o leitor do Firefox).
  let ld = null;
  if (clean) {
    const values = [];
    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        values.push(JSON.parse(script.textContent || "null"));
      } catch {
        // JSON inválido do site: ignora.
      }
      if (values.length >= 20) break;
    }
    ld = helpers.articleFromJsonLd(values);
  }

  // Raiz: o corpo marcado (itemprop), o <article> com mais texto, senão a pontuação dos
  // parágrafos (estilo Readability).
  const textLength = (node) => textOf(node).trim().length;
  let root = null;
  if (clean) {
    const body = [...document.querySelectorAll("[itemprop=articleBody]")].sort(
      (a, b) => textLength(b) - textLength(a),
    )[0];
    if (body && textLength(body) > 200) root = body;
  }
  const articles = [...document.querySelectorAll("article, [itemprop=articleBody], main article")]
    .filter((node) => !hidden(node))
    .sort((a, b) => textLength(b) - textLength(a));
  if (!root && articles[0] && textLength(articles[0]) > 400) root = articles[0];
  if (!root) {
    const scores = new Map();
    for (const paragraph of document.querySelectorAll("p, pre, blockquote")) {
      const length = textOf(paragraph).trim().length;
      if (length < 40) continue;
      const score =
        1 + (textOf(paragraph).match(/[,;]/g)?.length ?? 0) + Math.min(3, Math.floor(length / 100));
      let parent = paragraph.parentElement;
      for (let depth = 0; parent && depth < 3; depth += 1) {
        if (unlikely(parent)) break;
        scores.set(parent, (scores.get(parent) ?? 0) + score / (depth + 1));
        parent = parent.parentElement;
      }
    }
    let best = 0;
    for (const [node, score] of scores) {
      if (score > best) {
        best = score;
        root = node;
      }
    }
  }
  root ??= document.querySelector("main, [role=main]") ?? document.body;

  // Dentro do artigo, o que o site recolheu por CSS (display/visibility, `hidden`) volta
  // quando é texto do artigo: "carregar mais" e páginas seguintes que já estão no DOM.
  // aria-hidden continua fora (cópias decorativas).
  const skip = (node) => {
    if (!clean || !root.contains(node)) return hidden(node);
    if (node.getAttribute("aria-hidden") === "true") return true;
    if (!hidden(node)) return false;
    if (helpers.noiseKind(describe(node))) return true;
    return (node.textContent || "").trim().length < 2;
  };

  const absolute = (url) => {
    try {
      return new URL(url, document.baseURI).href;
    } catch {
      return "";
    }
  };
  const inlineOf = (node) => {
    const out = [];
    const push = (kind, text, href) => {
      const value = text.replace(/\s+/g, " ");
      if (!value) return;
      const last = out[out.length - 1];
      if (last && last.kind === kind && kind === "text") last.text += value;
      else out.push(href ? { kind, text: value, href } : { kind, text: value });
    };
    const walk = (current, mark) => {
      for (const child of current.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) push(mark, child.textContent ?? "");
        else if (child.nodeType === Node.ELEMENT_NODE) {
          if (SKIP_TAGS.has(child.tagName) || skip(child)) continue;
          if (child.tagName === "BR") push("text", " ");
          else if (child.tagName === "A" && child.getAttribute("href")) {
            push(
              "link",
              (clean ? child.textContent : child.innerText || child.textContent) || "",
              absolute(child.getAttribute("href")),
            );
          } else if (child.tagName === "STRONG" || child.tagName === "B") walk(child, "strong");
          else if (child.tagName === "EM" || child.tagName === "I") walk(child, "em");
          else if (child.tagName === "CODE") push("code", child.textContent ?? "");
          else walk(child, mark);
        }
      }
    };
    walk(node, "text");
    if (out[0]) out[0].text = out[0].text.replace(/^\s+/, "");
    const last = out[out.length - 1];
    if (last) last.text = last.text.replace(/\s+$/, "");
    return out.filter((item) => item.text);
  };
  const plain = (children) =>
    children
      .map((item) => item.text)
      .join("")
      .trim();
  // "LEIA TAMBÉM: <link>" no meio do texto (parágrafo curto, quase todo link).
  const teaser = (children) => {
    if (!clean) return false;
    const text = plain(children);
    if (!text || text.length > 260) return false;
    if (helpers.isTeaserText(text)) return true;
    const linked = children
      .filter((item) => item.kind === "link")
      .reduce((sum, item) => sum + item.text.length, 0);
    return linked > 0 && linked / text.length > 0.85 && /^[A-ZÀ-Ú\s]{4,}[:—-]/.test(text);
  };

  const blocks = [];
  const title =
    document.querySelector('meta[property="og:title"]')?.getAttribute("content") ||
    root.querySelector("h1")?.innerText ||
    document.querySelector("h1")?.innerText ||
    (ld && ld.headline) ||
    document.title;
  const normalizedTitle = (title || "").trim().toLowerCase();
  const imageOf = (img, caption = "") => {
    // Imagem preguiçosa: o endereço de verdade fica num data-* até rolar a página.
    const lazy = clean
      ? img.getAttribute("data-src") ||
        img.getAttribute("data-lazy-src") ||
        img.getAttribute("data-original") ||
        (img.getAttribute("data-srcset") || "").trim().split(/\s+/)[0] ||
        ""
      : "";
    let src = img.currentSrc || img.src || img.getAttribute("data-src") || "";
    if (lazy && (!src || src.startsWith("data:"))) src = lazy;
    // srcset sem src (ou com o pixel de rastreio no src): fica a maior variante.
    if (clean && (!src || src.startsWith("data:"))) {
      const list = (img.getAttribute("srcset") || "")
        .split(",")
        .map((item) => item.trim().split(/\s+/))
        .filter((item) => item[0] && !item[0].startsWith("data:"));
      if (list.length) {
        list.sort(
          (a, b) =>
            (Number(b[1]?.replace(/\D/g, "")) || 0) - (Number(a[1]?.replace(/\D/g, "")) || 0),
        );
        src = list[0][0];
      }
    }
    // Pixel de rastreio e afins: endereço data: minúsculo, 1x1, avatar e ícone.
    if (
      clean &&
      /^data:/i.test(src) &&
      !/^data:image\/(png|jpe?g|gif|webp|avif);base64,[A-Za-z0-9+/=]{4000,}/.test(src)
    )
      src = "";
    const width = img.naturalWidth || img.width || 0;
    const height = img.naturalHeight || img.height || 0;
    const placeholder = Boolean(lazy) && width <= 2;
    if (!src) return;
    if (clean && !placeholder && ((width && width < 80) || (height && height < 60))) return;
    // URL inválida em src/srcset jogava exceção aqui e derrubava a extração inteira.
    let path = "";
    try {
      path = new URL(src, document.baseURI).pathname;
    } catch {
      return;
    }
    if (
      clean &&
      /(^|[/._-])(avatar|sprite|logo|icon|favicon|badge|selo|pixel|tracker|1x1|spacer)([/._-]|$)/i.test(
        path,
      )
    )
      return;
    blocks.push({ kind: "image", src: absolute(src), alt: img.alt || "", caption });
  };
  // Depois de um intertítulo "Leia também", a lista/os links que vêm em seguida saem juntos.
  let skipNext = false;
  const visit = (node) => {
    for (const child of node.children) {
      if (blocks.length >= 1500) return;
      if (SKIP_TAGS.has(child.tagName) || skip(child) || unlikely(child)) continue;
      const tag = child.tagName;
      const afterTeaser = skipNext;
      skipNext = false;
      if (/^H[1-6]$/.test(tag)) {
        const children = inlineOf(child);
        const text = plain(children).toLowerCase();
        if (clean && helpers.isTeaserText(text)) {
          skipNext = true;
          continue;
        }
        // O título já vai no topo; o h1 repetido some.
        if (children.length && text !== normalizedTitle) {
          blocks.push({ kind: "heading", level: Math.max(2, Number(tag[1])), children });
        }
      } else if (tag === "P") {
        const children = inlineOf(child);
        if (teaser(children)) {
          // Rótulo sozinho ("LEIA TAMBÉM"): os links logo abaixo também saem.
          skipNext = plain(children).length < 40;
          continue;
        }
        if (afterTeaser && child.querySelector("a") && plain(children).length < 200) continue;
        // Aviso de carregamento do widget de resumo/IA que fica no topo da matéria.
        if (clean && helpers.isTailJunk(plain(children).trim())) continue;
        if (children.length) blocks.push({ kind: "paragraph", children });
        for (const img of child.querySelectorAll("img")) imageOf(img);
      } else if (tag === "UL" || tag === "OL") {
        if (afterTeaser) continue;
        const items = [...child.children]
          .filter((item) => item.tagName === "LI" && !skip(item))
          .map((item) => inlineOf(item))
          .filter((item) => item.length);
        if (items.length) blocks.push({ kind: "list", ordered: tag === "OL", items });
      } else if (tag === "BLOCKQUOTE") {
        const children = inlineOf(child);
        if (children.length) blocks.push({ kind: "quote", children });
      } else if (tag === "PRE") {
        blocks.push({ kind: "code", text: child.innerText || child.textContent || "" });
      } else if (tag === "FIGURE") {
        // Figura que só tem player (vídeo, iframe) não entra.
        if (clean && child.querySelector("video, iframe") && !child.querySelector("img")) continue;
        const figcaption = child.querySelector("figcaption");
        const caption =
          (clean ? figcaption?.textContent?.replace(/\s+/g, " ").trim() : figcaption?.innerText) ??
          "";
        const img = child.querySelector("img");
        if (img) imageOf(img, caption);
      } else if (tag === "IMG") {
        imageOf(child);
      } else if (tag === "PICTURE" && clean) {
        const img = child.querySelector("img");
        if (img) imageOf(img);
      } else {
        if (afterTeaser && (child.textContent || "").trim().length < 400) continue;
        // Contêiner (div, section…): texto solto vira parágrafo; o resto desce.
        const hasBlocks = child.querySelector(
          "p, h1, h2, h3, h4, h5, h6, ul, ol, pre, blockquote, figure, img, div, section",
        );
        if (hasBlocks) visit(child);
        else {
          const children = inlineOf(child);
          if (teaser(children)) continue;
          if (plain(children).length > 30) {
            blocks.push({ kind: "paragraph", children });
          }
        }
      }
    }
  };
  visit(root);

  // Fim da matéria: o rodapé do site (links de serviço, e-mail da redação, convite para
  // assinar) vinha colado no texto e quebrava a leitura. Corta da cauda, do fim para o
  // começo, enquanto o bloco for link curto ou chamada — para no primeiro parágrafo real.
  if (clean && blocks.length > 3) {
    const flat = (block) =>
      block.kind === "list"
        ? block.items
            .flat()
            .map((item) => item.text)
            .join(" ")
        : (block.children ?? []).map((item) => item.text).join("");
    let kept = blocks.length;
    for (let index = blocks.length - 1; index >= 2; index -= 1) {
      const block = blocks[index];
      if (block.kind !== "paragraph" && block.kind !== "list") break;
      const text = flat(block).trim();
      if (!text) {
        kept = index;
        continue;
      }
      const linked = (block.children ?? [])
        .filter((item) => item.kind === "link")
        .reduce((sum, item) => sum + item.text.length, 0);
      const linkOnly = linked > 0 && linked / Math.max(1, text.length) > 0.7 && text.length < 200;
      const first = blocks.slice(0, index).some((item) => flat(item).trim().length > 200);
      // Só corta quando já houve texto de verdade antes (mata o rodapé, não a notícia).
      if (!first) break;
      if (linkOnly || helpers.isTailJunk(text) || helpers.isTeaserText(text)) kept = index;
      else break;
    }
    if (kept < blocks.length) blocks.length = kept;
  }

  let byline =
    document.querySelector('meta[name="author"]')?.getAttribute("content") ||
    root.querySelector('[rel="author"], .byline, .author, [itemprop="author"]')?.innerText ||
    "";
  let date = "";
  let restricted = false;
  if (clean) {
    byline =
      byline ||
      document
        .querySelector(
          '[itemprop="author"] [itemprop="name"], [rel="author"], .author-name, [class*="autor"], [class*="byline"]',
        )
        ?.textContent?.replace(/\s+/g, " ")
        .trim() ||
      (ld && ld.author) ||
      "";
    date =
      document.querySelector('meta[property="article:published_time"]')?.getAttribute("content") ||
      (ld && ld.date) ||
      document.querySelector("time[datetime]")?.getAttribute("datetime") ||
      "";
    const textOfBlock = (block) =>
      block.kind === "list"
        ? block.items
            .flat()
            .map((item) => item.text)
            .join(" ")
        : (block.children ?? []).map((item) => item.text).join(" ");
    let words = blocks.reduce((sum, block) => sum + helpers.wordCount(textOfBlock(block)), 0);
    // O DOM veio curto e o JSON-LD tem o texto: os parágrafos dele (a primeira imagem fica).
    const jsonBody = ld && ld.body ? helpers.bodyParagraphs(ld.body) : [];
    const jsonWords = helpers.wordCount(jsonBody.join(" "));
    if (helpers.preferJsonBody(words, jsonWords)) {
      const lead = blocks.find((block) => block.kind === "image");
      blocks.length = 0;
      if (lead) blocks.push(lead);
      for (const text of jsonBody)
        blocks.push({ kind: "paragraph", children: [{ kind: "text", text }] });
      words = jsonWords;
    }
    if (!paywallMarker) {
      paywallMarker = Boolean(
        document.querySelector(
          '[class*="paywall" i], [id*="paywall" i], [class*="regwall" i], [class*="subscriber-only" i], [class*="tp-modal" i]',
        ),
      );
    }
    if (!paywallMarker) {
      let seen = 0;
      for (const node of document.querySelectorAll("p, div, span, h2, h3, h4, strong")) {
        if (++seen > 4000) break;
        if (node.childElementCount > 4) continue;
        if (helpers.isPaywallText((node.textContent || "").trim())) {
          paywallMarker = true;
          break;
        }
      }
    }
    restricted = helpers.isRestricted({
      free: ld ? ld.free : null,
      marker: paywallMarker,
      words,
    });
  }
  return {
    title,
    byline,
    date,
    restricted,
    site:
      document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") ||
      location.hostname,
    lang: document.documentElement.lang || "",
    url: location.href,
    blocks,
  };
}

/**
 * Teste rápido (4.6): a página tem um artigo para ler? Parágrafos de verdade (texto
 * longo, fora de menus) dentro de <article>/<main> ou soltos. Decide se o caderno do modo
 * leitura aparece na barra de URL. Com `clean` (5.5) olha cada candidato (o primeiro
 * <article> de um portal costuma ser um card) e aceita o articleBody do JSON-LD.
 */
function readerProbeScript(clean) {
  if (!/^https?:$/.test(location.protocol) || !document.body) return false;
  const enough = (root) => {
    let paragraphs = 0;
    let chars = 0;
    for (const paragraph of root.querySelectorAll("p")) {
      if (paragraph.closest("nav, header, footer, aside, form, [role=navigation]")) continue;
      const length = (paragraph.textContent || "").trim().length;
      if (length < 80) continue;
      paragraphs += 1;
      chars += length;
      if (paragraphs >= 3 && chars >= 450) return true;
    }
    return false;
  };
  const root =
    document.querySelector("article, [itemprop=articleBody], main, [role=main]") ?? document.body;
  if (enough(root)) return true;
  if (!clean) return false;
  const candidates = [
    ...document.querySelectorAll("[itemprop=articleBody], article, main, [role=main]"),
  ].slice(0, 30);
  for (const node of candidates) if (node !== root && enough(node)) return true;
  if (root !== document.body && enough(document.body)) return true;
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    if (/"articleBody"\s*:\s*"[^"]{400}/.test(script.textContent || "")) return true;
  }
  return false;
}

function readerProbeSource(options = {}) {
  return `(${readerProbeScript.toString()})(${options.clean ? "true" : "false"})`;
}

/** `options.clean` (flag reader_clean): extração 5.5 com as regras de reader-clean.cjs. */
function readerSource(options = {}) {
  if (!options.clean) return `(${readerPageScript.toString()})(null, {})`;
  return `(${readerPageScript.toString()})(${pageHelpersSource()}, { clean: true })`;
}

module.exports = { READER_WORLD, cleanArticle, readerProbeSource, readerSource };
