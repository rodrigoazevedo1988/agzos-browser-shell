// Ferramentas avançadas do yt-dlp (5.1): playlists, testador de link e configuração da fila.
// Só funções puras: quem roda o processo é o serviço (ytdlp.cjs). Nada aqui toca em disco,
// em rede ou em shell; os argumentos são argv e a URL já chega limpa (cleanUrl) e vai depois
// de "--".

const path = require("node:path");

const PLAYLIST_PAGE = 50;
const PLAYLIST_PAGE_MAX = 200;
const PLAYLIST_CAP = 300;
const PLAYLIST_CAP_MAX = 2000;
const MAX_CONCURRENT = 2;
const MAX_CONCURRENT_LIMIT = 4;
const QUALITIES = ["best", "1080", "720", "audio-mp3", "audio-m4a"];
// Teste de trecho: segundos baixados com ffmpeg, ou bytes/segundos do plano sem ffmpeg.
const CHUNK_SECONDS = 5;
const CHUNK_BYTES = 2 * 1024 * 1024;
const CHUNK_TIMEOUT_MS = 45000;
const INFO_TIMEOUT_MS = 60000;
const MAX_FORMAT_ROWS = 80;
const MAX_TITLE = 200;

const textOf = (value, max = MAX_TITLE) =>
  typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

const intIn = (value, fallback, min, max) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
};

/** Configuração gravada (meta ytdlpConfig) → configuração válida; o que não serve volta ao padrão. */
function parseYtdlpConfig(raw) {
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    maxConcurrent: intIn(value.maxConcurrent, MAX_CONCURRENT, 1, MAX_CONCURRENT_LIMIT),
    playlistPage: intIn(value.playlistPage, PLAYLIST_PAGE, 10, PLAYLIST_PAGE_MAX),
    playlistCap: intIn(value.playlistCap, PLAYLIST_CAP, 10, PLAYLIST_CAP_MAX),
    dir: typeof value.dir === "string" && path.isAbsolute(value.dir) ? value.dir : "",
    quality: QUALITIES.includes(value.quality) ? value.quality : "best",
    notify: value.notify !== false,
  };
}

/** Mescla um pedido parcial da casca na configuração atual (sempre validada de novo). */
function mergeYtdlpConfig(current, patch) {
  const next = { ...current };
  if (patch && typeof patch === "object") {
    for (const key of Object.keys(current)) {
      if (key in patch) next[key] = patch[key];
    }
  }
  return parseYtdlpConfig(next);
}

/* ---------- Playlists ---------- */

/**
 * A URL parece de playlist? YouTube com list= (a "mix" RD… é infinita e vem marcada), página
 * /playlist e canais. Qualquer outro link pode ser playlist: quem decide é o yt-dlp (`_type`).
 */
function playlistHintOf(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return { playlist: false, mix: false };
  }
  const host = url.hostname.toLowerCase();
  const youtube = /(^|\.)youtube\.com$/.test(host) || host === "youtu.be";
  if (!youtube) return { playlist: false, mix: false };
  const list = url.searchParams.get("list") ?? "";
  if (/^[\w-]{10,}$/.test(list)) return { playlist: true, mix: /^RD/.test(list) };
  if (
    /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/(videos|streams|shorts)\/?$/.test(
      url.pathname,
    )
  )
    return { playlist: true, mix: false };
  return { playlist: false, mix: false };
}

/** Faixa "inicio:fim" (base 1) do --playlist-items; `from` e `count` já validados. */
function itemsRange(from, count) {
  const start = intIn(from, 1, 1, 1000000);
  const size = intIn(count, PLAYLIST_PAGE, 1, PLAYLIST_PAGE_MAX);
  return `${start}:${start + size - 1}`;
}

/**
 * Opções comuns dos processos de consulta (já limpas pelo serviço): runtime de JS, cookies,
 * impersonação, Referer e User-Agent.
 */
function commonProbeArgs({
  jsRuntime = null,
  deno = false,
  cookies = null,
  impersonate = false,
  referer = null,
  userAgent = null,
}) {
  const args = [];
  if (deno) args.push("--js-runtimes", "deno");
  if (jsRuntime) args.push("--js-runtimes", `node:${jsRuntime}`);
  if (cookies) args.push("--cookies", cookies);
  if (impersonate) args.push("--impersonate", "chrome");
  if (referer) args.push("--add-headers", `Referer:${referer}`);
  if (userAgent) args.push("--user-agent", userAgent);
  return args;
}

/** argv da leitura da lista (sem baixar nada): --flat-playlist -J com uma faixa de itens. */
function buildPlaylistArgs({ url, from = 1, count = PLAYLIST_PAGE, ...common }) {
  if (typeof url !== "string" || !url) return null;
  return [
    "--ignore-config",
    "--yes-playlist",
    "--flat-playlist",
    "-J",
    "--no-colors",
    "--playlist-items",
    itemsRange(from, count),
    ...commonProbeArgs(common),
    "--",
    url,
  ];
}

/** argv do teste de link: --simulate -J, só um vídeo (sem a lista), sem baixar. */
function buildInfoArgs({ url, ...common }) {
  if (typeof url !== "string" || !url) return null;
  return [
    "--ignore-config",
    "--no-playlist",
    "--simulate",
    "-J",
    "--no-colors",
    ...commonProbeArgs(common),
    "--",
    url,
  ];
}

/** Endereço http(s) de uma entrada achatada (url, webpage_url ou id do YouTube). */
function entryUrlOf(entry) {
  for (const key of ["url", "webpage_url"]) {
    const value = entry?.[key];
    if (typeof value === "string" && /^https?:\/\//i.test(value) && value.length <= 2048)
      return value;
  }
  const id = typeof entry?.id === "string" ? entry.id : "";
  const ie = String(entry?.ie_key ?? "").toLowerCase();
  if (/^[\w-]{11}$/.test(id) && (ie === "youtube" || ie === ""))
    return `https://www.youtube.com/watch?v=${id}`;
  return "";
}

/**
 * Resposta do `-J --flat-playlist` → { kind, title, total, entries }. `kind: "video"` quando o
 * link não é lista (o yt-dlp devolveu um vídeo só). Entradas sem endereço válido ficam de fora.
 */
function parsePlaylistJson(text, { from = 1 } = {}) {
  let json;
  try {
    json = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  if (json._type !== "playlist" && !Array.isArray(json.entries)) {
    return { kind: "video", title: textOf(json.title), total: 1, entries: [] };
  }
  const seen = new Set();
  const entries = [];
  const list = Array.isArray(json.entries) ? json.entries : [];
  list.forEach((entry, offset) => {
    if (!entry || typeof entry !== "object") return;
    const url = entryUrlOf(entry);
    if (!url || seen.has(url)) return;
    seen.add(url);
    entries.push({
      index: from + offset,
      url,
      title: textOf(entry.title) || url,
      duration: Number.isFinite(entry.duration) ? Math.round(entry.duration) : null,
      uploader: textOf(entry.uploader ?? entry.channel ?? "", 80),
    });
  });
  const count = Number.isFinite(json.playlist_count) ? json.playlist_count : null;
  return {
    kind: "playlist",
    title: textOf(json.title) || "Playlist",
    total: count,
    entries,
  };
}

/** Quantos itens faltam carregar dado o cap (0 quando acabou ou bateu no teto). */
function nextPlaylistPage({ loaded, total, page, cap }) {
  if (loaded >= cap) return 0;
  const left = total === null || total === undefined ? page : Math.max(0, total - loaded);
  return Math.min(page, left, cap - loaded);
}

/** Rótulo de grupo de uma playlist (curto, sem controles). */
function groupLabelOf(title) {
  return textOf(title, 80) || "Playlist";
}

/* ---------- Teste de link ---------- */

/** Resumo de um formato do `-J` para a tabela. */
function formatRow(format) {
  const height = Number.isFinite(format.height) ? format.height : null;
  const width = Number.isFinite(format.width) ? format.width : null;
  const video = format.vcodec && format.vcodec !== "none";
  const audio = format.acodec && format.acodec !== "none";
  return {
    id: textOf(String(format.format_id ?? ""), 40),
    ext: textOf(format.ext ?? "", 10),
    resolution:
      textOf(format.resolution ?? "", 20) || (width && height ? `${width}x${height}` : ""),
    height,
    fps: Number.isFinite(format.fps) ? Math.round(format.fps) : null,
    kind: video && audio ? "video+audio" : video ? "vídeo" : audio ? "áudio" : "outro",
    vcodec: video ? textOf(format.vcodec, 24) : "",
    acodec: audio ? textOf(format.acodec, 24) : "",
    size: Number.isFinite(format.filesize)
      ? Math.round(format.filesize)
      : Number.isFinite(format.filesize_approx)
        ? Math.round(format.filesize_approx)
        : null,
    bitrate: Number.isFinite(format.tbr) ? Math.round(format.tbr) : null,
    protocol: textOf(format.protocol ?? "", 20),
    note: textOf(format.format_note ?? "", 40),
    drm: Boolean(format.has_drm) || /drm/i.test(String(format.format_note ?? "")),
  };
}

/** `-J` de um vídeo → resumo para o painel (extrator, título, formatos, DRM, idade). */
function parseInfoJson(text) {
  let json;
  try {
    json = JSON.parse(String(text));
  } catch {
    return null;
  }
  if (!json || typeof json !== "object") return null;
  const all = (Array.isArray(json.formats) ? json.formats : [])
    .filter((item) => item && typeof item === "object")
    .map(formatRow)
    // Roteiros de storyboard (mhtml) não são mídia que alguém baixa.
    .filter((row) => row.ext !== "mhtml");
  all.sort((a, b) => (b.height ?? 0) - (a.height ?? 0) || (b.bitrate ?? 0) - (a.bitrate ?? 0));
  const formats = all.slice(0, MAX_FORMAT_ROWS);
  const drm = all.length > 0 && all.every((row) => row.drm);
  return {
    extractor: textOf(json.extractor_key ?? json.extractor ?? "", 60),
    title: textOf(json.title),
    id: textOf(String(json.id ?? ""), 60),
    uploader: textOf(json.uploader ?? json.channel ?? "", 80),
    duration: Number.isFinite(json.duration) ? Math.round(json.duration) : null,
    live: Boolean(json.is_live),
    ageLimit: Number.isFinite(json.age_limit) ? json.age_limit : 0,
    formats,
    formatCount: all.length,
    drm,
  };
}

/**
 * O que o erro do yt-dlp quer dizer, em categorias do painel. `classify` é o classifyError do
 * serviço; as categorias são: drm, geo, outdated, network, login, bot, private, removed,
 * rate, unsupported, offline, other.
 */
function errorKindOf(text, classify = () => ({})) {
  const message = String(text ?? "");
  if (/\bDRM\b|DRM protected|drm-protected/i.test(message)) return "drm";
  if (
    /(?:not\s+)?available in your country|blocked (?:it )?in your country|geo[- ]?restrict|geo[- ]?block/i.test(
      message,
    )
  )
    return "geo";
  if (/Unsupported URL/i.test(message)) return "unsupported";
  if (/private video|members[- ]only|Join this channel/i.test(message)) return "private";
  if (/confirm you.?re not a bot/i.test(message)) return "bot";
  if (
    /age[- ]restricted|confirm your age|login required|Sign in|log in|logged-in|cookies/i.test(
      message,
    )
  )
    return "login";
  if (/has been removed|removed by the uploader|Video unavailable/i.test(message)) return "removed";
  if (/HTTP Error 429|Too Many Requests/i.test(message)) return "rate";
  if (
    /Unable to download|getaddrinfo|Name or service not known|Temporary failure in name resolution|Network is unreachable|Connection refused|timed out|ENOTFOUND|ECONNRESET|Failed to resolve|URLError/i.test(
      message,
    )
  )
    return /Name or service not known|getaddrinfo|ENOTFOUND|Failed to resolve|Network is unreachable|Temporary failure in name resolution/i.test(
      message,
    )
      ? "offline"
      : "network";
  const c = classify(message);
  if (
    /nsig|PO Token|Requested format is not available|HTTP Error 403|Unable to extract|extractor error|Please report this issue|player response|Failed to parse JSON/i.test(
      message,
    ) ||
    c?.format
  )
    return "outdated";
  return "other";
}

const KIND_TEXT = {
  drm: "O vídeo tem DRM: nenhuma ferramenta o baixa.",
  geo: "Bloqueio regional: o vídeo não existe para o seu país.",
  outdated: "O extrator parece desatualizado: atualize o yt-dlp e tente de novo.",
  network: "Falha de rede ao falar com o site. Tente de novo.",
  offline: "Sem conexão com a internet (ou o site não existe).",
  login: "O site pede login. Teste com os cookies da guia ativa.",
  bot: "O YouTube pediu confirmação de que você não é um robô. Use os cookies da guia logada.",
  private: "O vídeo é privado ou exclusivo para membros.",
  removed: "O vídeo foi removido ou não está disponível.",
  rate: "O site limitou os pedidos. Espere alguns minutos.",
  unsupported: "O yt-dlp não reconhece vídeo neste link.",
  other: "O yt-dlp recusou o link. Veja o log abaixo.",
};

/** Mensagem curta em português de uma categoria. */
function errorKindText(kind) {
  return KIND_TEXT[kind] ?? KIND_TEXT.other;
}

/* ---------- Teste de trecho ---------- */

/**
 * Plano do teste de trecho: com ffmpeg baixa só os primeiros segundos (--download-sections);
 * sem ffmpeg baixa o fluxo único e o serviço mata o processo ao passar de `limitBytes`.
 */
function chunkPlan({ ffmpeg }) {
  if (ffmpeg) {
    return {
      mode: "sections",
      args: [
        "-f",
        "bv*[height<=480]+ba/b[height<=480]/b",
        "--download-sections",
        `*0-${CHUNK_SECONDS}`,
      ],
      limitBytes: 0,
      timeoutMs: CHUNK_TIMEOUT_MS,
    };
  }
  return {
    mode: "limit",
    args: ["-f", "b[height<=480]/b"],
    limitBytes: CHUNK_BYTES,
    timeoutMs: CHUNK_TIMEOUT_MS,
  };
}

/** argv do teste de trecho: pasta temporária própria, sem lista, progresso padrão do serviço. */
function buildChunkArgs({ url, outDir, ffmpeg = null, progressTemplate, ...common }) {
  if (typeof url !== "string" || !url || !outDir) return null;
  const plan = chunkPlan({ ffmpeg });
  const args = [
    "--ignore-config",
    "--no-playlist",
    "--newline",
    "--no-colors",
    "--progress-template",
    progressTemplate,
    ...plan.args,
    "-o",
    path.join(outDir.replace(/%/g, "%%"), "trecho.%(ext)s"),
  ];
  if (ffmpeg) args.push("--ffmpeg-location", ffmpeg);
  args.push(...commonProbeArgs(common), "--", url);
  return { args, plan };
}

/** Velocidade média (bytes/s) de um teste, ou null sem dado confiável. */
function averageSpeed(bytes, ms) {
  if (!Number.isFinite(bytes) || !Number.isFinite(ms) || bytes <= 0 || ms < 200) return null;
  return Math.round((bytes * 1000) / ms);
}

/** Opções do teste vindas da casca (UA, Referer, cookies): validadas e limitadas. */
function cleanLabOptions(raw, { cleanUrl, cleanHeader }) {
  const value = raw && typeof raw === "object" ? raw : {};
  return {
    cookies: value.cookies === true,
    userAgent: cleanHeader(value.userAgent, 300),
    referer:
      typeof value.referer === "string" && value.referer.trim() ? cleanUrl(value.referer) : null,
    // Campo preenchido e inválido: a casca avisa em vez de ignorar em silêncio.
    badReferer:
      typeof value.referer === "string" && value.referer.trim() !== "" && !cleanUrl(value.referer),
    badUserAgent:
      typeof value.userAgent === "string" &&
      value.userAgent.trim() !== "" &&
      !cleanHeader(value.userAgent, 300),
  };
}

module.exports = {
  PLAYLIST_PAGE,
  PLAYLIST_CAP,
  MAX_CONCURRENT,
  MAX_CONCURRENT_LIMIT,
  CHUNK_SECONDS,
  CHUNK_BYTES,
  CHUNK_TIMEOUT_MS,
  INFO_TIMEOUT_MS,
  averageSpeed,
  buildChunkArgs,
  buildInfoArgs,
  buildPlaylistArgs,
  chunkPlan,
  cleanLabOptions,
  entryUrlOf,
  errorKindOf,
  errorKindText,
  groupLabelOf,
  itemsRange,
  mergeYtdlpConfig,
  nextPlaylistPage,
  parseInfoJson,
  parsePlaylistJson,
  parseYtdlpConfig,
  textOf,
  playlistHintOf,
};
