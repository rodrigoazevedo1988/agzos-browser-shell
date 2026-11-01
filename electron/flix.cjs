"use strict";

// "Enviar ao Flix": manda a página, o link ou o vídeo da guia para o servidor Agzos Flix
// (POST /api/imports) junto com os cookies do próprio site, para o yt-dlp do servidor entrar
// logado. O token de integração fica cifrado pelo safeStorage em <userData>/flix-token.bin
// (recusado quando o sistema não tem cofre) e nunca volta para a casca, logs ou arquivos de
// estado. Os cookies saem só do domínio registrável do endereço enviado.

const fs = require("node:fs");
const path = require("node:path");

const {
  cleanUrl,
  cookieDomainsOf,
  isKnownVideoHost,
  netscapeCookies,
  rankMediaCandidates,
} = require("./ytdlp.cjs");

const TOKEN_FILE = "flix-token.bin";
const BASE_URL_META = "flixBaseUrl";
const TOKEN_RE = /^flx_[A-Za-z0-9_.~+/=-]{4,256}$/;
const REQUEST_TIMEOUT_MS = 30_000;
const POLL_INTERVAL_MS = 5_000;
const POLL_MAX_MS = 2 * 60 * 60 * 1000;
const POLL_MAX_ERRORS = 12;
const MAX_COOKIE_BYTES = 1_000_000;
const MAX_JOBS = 8;
const FINAL_STATUS = new Set(["done", "failed", "interrupted"]);
const MODES = new Set(["page", "link", "media"]);
const IPC_KEYS = {
  send: ["mode", "url", "tabId"],
  configure: ["baseUrl", "token"],
  job: ["id"],
};

const isLocalHost = (host) =>
  host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host.endsWith(".localhost");

/**
 * Endereço do Flix: https (http só para localhost), sem login, consulta nem âncora.
 * Devolve a forma normal sem barra no fim, ou null.
 */
function validateBaseUrl(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 300 || /[\u0000-\u001f\u007f\s]/.test(text)) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (!url.hostname || url.username || url.password || url.search || url.hash) return null;
  if (url.protocol === "http:") {
    if (!isLocalHost(url.hostname)) return null;
  } else if (url.protocol !== "https:") {
    return null;
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function validateToken(value) {
  const token = typeof value === "string" ? value.trim() : "";
  return TOKEN_RE.test(token) ? token : null;
}

/**
 * Cookies da guia → texto Netscape só do domínio do endereço (domínio registrável, mais o
 * apelido do site: youtu.be → youtube.com, twitter.com ↔ x.com). Cookies de outros domínios
 * (.google.com para quem envia youtube.com, trackers…) nunca saem. Null sem cookies.
 */
function scopedCookies(cookies, url) {
  const domains = cookieDomainsOf(url);
  if (!domains.length) return null;
  const text = netscapeCookies(cookies, domains);
  if (!text || Buffer.byteLength(text) > MAX_COOKIE_BYTES) return null;
  return text;
}

/**
 * O que enviar. page: a URL da guia; se o site não é um dos que o yt-dlp conhece e o
 * sniffer viu um mp4/m3u8, vai o melhor candidato. link/media: o endereço do clique direito
 * (media sem endereço direto, como blob:, cai na página). Devolve { url, via } ou { error }.
 */
function chooseTarget({ mode, pageUrl = "", linkUrl = "", srcUrl = "", candidates = [] }) {
  if (!MODES.has(mode)) return { error: "mode" };
  const page = cleanUrl(pageUrl);
  if (mode === "link") {
    const link = cleanUrl(linkUrl);
    return link ? { url: link, via: "link" } : { error: "url" };
  }
  if (mode === "media") {
    const src = cleanUrl(srcUrl);
    if (src) return { url: src, via: "media" };
  }
  if (!page) return { error: "url" };
  if (mode === "page" && !isKnownVideoHost(page)) {
    const best = rankMediaCandidates(candidates, { pageUrl: page, max: 5 }).find(
      (item) => item.kind === "hls" || item.kind === "video",
    );
    if (best) return { url: best.url, via: "sniffed" };
  }
  return { url: page, via: "page" };
}

/** Corpo do IPC com só as chaves esperadas e tipos certos; null se vier outra coisa. */
function parseIpcPayload(kind, payload) {
  const keys = IPC_KEYS[kind];
  if (!keys || !payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  for (const key of Object.keys(payload)) if (!keys.includes(key)) return null;
  if (kind === "send") {
    if (!MODES.has(payload.mode)) return null;
    if (payload.url !== undefined && typeof payload.url !== "string") return null;
    if (payload.tabId !== undefined && !Number.isSafeInteger(payload.tabId)) return null;
    return { mode: payload.mode, url: payload.url, tabId: payload.tabId };
  }
  if (kind === "configure") {
    if (typeof payload.baseUrl !== "string" || typeof payload.token !== "string") return null;
    return { baseUrl: payload.baseUrl, token: payload.token };
  }
  if (kind === "job") {
    return typeof payload.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(payload.id)
      ? { id: payload.id }
      : null;
  }
  return null;
}

/** Texto para o usuário de um erro da API (status HTTP + detail do Flix). */
function errorText(error, detail = "") {
  switch (error) {
    case "unauthorized":
      return "Token do Flix recusado. Gere outro com /token no bot do Flix.";
    case "invalid":
      return detail || "O Flix não aceitou esse link.";
    case "busy":
      return "O Flix já está com importações demais em andamento. Tente em instantes.";
    case "unavailable":
      return "O importador do Flix está fora do ar. Tente mais tarde.";
    case "network":
      return "Não consegui falar com o Flix. Confira o endereço e a conexão.";
    case "timeout":
      return "O Flix demorou demais para responder.";
    case "not-configured":
      return "Configure o Flix em Configurações > Ferramentas.";
    case "url":
      return "Não há um endereço válido para enviar.";
    case "no-target":
      return "Clique com o botão direito no link ou no vídeo para enviar.";
    case "page":
    case "tab":
      return "Abra uma página da web para enviar ao Flix.";
    case "insecure":
      return "O sistema não tem cofre de senhas disponível; o token não pode ser guardado.";
    case "storage":
      return "Não consegui guardar o token neste computador.";
    case "base-url":
      return "O endereço do Flix precisa começar com https:// (http só para localhost).";
    case "token":
      return "O token do Flix começa com flx_. Pegue o token no bot do Flix com /token.";
    case "payload":
      return "Pedido inválido.";
    default:
      return detail || "O Flix devolveu um erro inesperado.";
  }
}

function statusError(status) {
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 422 || status === 400) return "invalid";
  if (status === 429) return "busy";
  if (status === 503) return "unavailable";
  return "http";
}

const defaultSleep = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });

function createFlix({
  userDataDir,
  safeStorage,
  fetch,
  getMeta = () => null,
  setMeta = () => {},
  emit = () => {},
  cookiesOf = async () => [],
  mediaOf = async () => [],
  sleep = defaultSleep,
  now = Date.now,
  pollInterval = POLL_INTERVAL_MS,
  pollMax = POLL_MAX_MS,
}) {
  const tokenFile = path.join(userDataDir, TOKEN_FILE);
  const watching = new Set();

  const encryptionAvailable = () => {
    try {
      return Boolean(safeStorage?.isEncryptionAvailable());
    } catch {
      return false;
    }
  };

  function readToken() {
    if (!encryptionAvailable()) return null;
    try {
      return safeStorage.decryptString(fs.readFileSync(tokenFile));
    } catch {
      return null;
    }
  }

  function baseUrl() {
    return validateBaseUrl(getMeta(BASE_URL_META));
  }

  function status() {
    return {
      configured: Boolean(baseUrl() && readToken()),
      baseUrl: baseUrl(),
      hasToken: fs.existsSync(tokenFile),
      encryption: encryptionAvailable(),
    };
  }

  const changed = () => emit("agzos:flix-state", status());

  /** Chamada autenticada. { ok, status, body } ou { ok: false, error }. */
  async function call(base, token, method, pathName, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${base}${pathName}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: controller.signal,
      });
      let json = null;
      try {
        json = await response.json();
      } catch {
        json = null;
      }
      if (!response.ok) {
        const detail = typeof json?.detail === "string" ? json.detail : "";
        const error = statusError(response.status);
        return { ok: false, error, status: response.status, message: errorText(error, detail) };
      }
      return { ok: true, status: response.status, body: json };
    } catch (error) {
      const code = controller.signal.aborted ? "timeout" : "network";
      void error;
      return { ok: false, error: code, message: errorText(code) };
    } finally {
      clearTimeout(timer);
    }
  }

  const credentials = () => {
    const base = baseUrl();
    const token = readToken();
    return base && token ? { base, token } : null;
  };

  async function configure(payload) {
    const parsed = parseIpcPayload("configure", payload);
    if (!parsed) return { ok: false, error: "payload", message: errorText("payload") };
    const base = validateBaseUrl(parsed.baseUrl);
    if (!base) return { ok: false, error: "base-url", message: errorText("base-url") };
    const token = validateToken(parsed.token);
    if (!token) return { ok: false, error: "token", message: errorText("token") };
    if (!encryptionAvailable()) {
      return { ok: false, error: "insecure", message: errorText("insecure") };
    }
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(tokenFile, safeStorage.encryptString(token), { mode: 0o600 });
      setMeta(BASE_URL_META, base);
    } catch {
      return { ok: false, error: "storage", message: errorText("storage") };
    }
    changed();
    return { ok: true, ...status() };
  }

  function clear() {
    try {
      fs.rmSync(tokenFile, { force: true });
    } catch {
      // Arquivo travado: o status continua mostrando o token.
    }
    setMeta(BASE_URL_META, null);
    changed();
    return { ok: true, ...status() };
  }

  /** "Testar conexão": GET /api/imports?limit=1 com o token já guardado. */
  async function test() {
    const auth = credentials();
    if (!auth) return { ok: false, error: "not-configured", message: errorText("not-configured") };
    const result = await call(auth.base, auth.token, "GET", "/api/imports?limit=1");
    return result.ok ? { ok: true } : { ok: false, error: result.error, message: result.message };
  }

  async function job(payload) {
    const parsed = parseIpcPayload("job", payload);
    if (!parsed) return { ok: false, error: "payload", message: errorText("payload") };
    const auth = credentials();
    if (!auth) return { ok: false, error: "not-configured", message: errorText("not-configured") };
    const result = await call(
      auth.base,
      auth.token,
      "GET",
      `/api/imports/${encodeURIComponent(parsed.id)}`,
    );
    return result.ok
      ? { ok: true, job: result.body }
      : { ok: false, error: result.error, message: result.message };
  }

  const notice = (text, kind = "info") => emit("agzos:flix-notice", { text, kind });

  /** Acompanha a importação de 5 em 5 s (até 2 h) e avisa no fim. */
  async function watch(id, label) {
    if (watching.has(id)) return;
    watching.add(id);
    const started = now();
    let errors = 0;
    try {
      while (now() - started < pollMax) {
        await sleep(pollInterval);
        const result = await job({ id });
        if (!result.ok) {
          if (result.error === "unauthorized" || ++errors >= POLL_MAX_ERRORS) {
            notice(`⚠️ Não consegui acompanhar o envio ao Flix. ${result.message}`, "warn");
            return;
          }
          continue;
        }
        errors = 0;
        const current = result.job ?? {};
        if (!FINAL_STATUS.has(current.status)) continue;
        if (current.status === "done") {
          const name = current.name || current.files?.[0]?.name || label;
          notice(`✅ No Flix: ${name}`, "ok");
        } else if (current.status === "interrupted") {
          notice("⚠️ A importação no Flix foi interrompida.", "warn");
        } else {
          const detail = current.detail || current.error || "o Flix não conseguiu importar.";
          notice(`⚠️ ${detail}`, "warn");
        }
        return;
      }
      notice("⚠️ O Flix ainda não terminou a importação. Veja no bot do Flix.", "warn");
    } finally {
      watching.delete(id);
    }
  }

  /**
   * Envia. `contents` é a guia que pediu (sessão dos cookies e sniffer); `url`, `linkUrl` e
   * `srcUrl` vêm do clique direito. Nunca devolve o token nem os cookies.
   */
  async function send({ mode, contents = null, linkUrl = "", srcUrl = "" }) {
    const auth = credentials();
    if (!auth) return { ok: false, error: "not-configured", message: errorText("not-configured") };
    if (watching.size >= MAX_JOBS) {
      return { ok: false, error: "busy", message: errorText("busy") };
    }
    let pageUrl = "";
    let candidates = [];
    if (contents) {
      try {
        pageUrl = contents.getURL();
      } catch {
        pageUrl = "";
      }
      if (mode === "page") {
        try {
          candidates = await mediaOf(contents);
        } catch {
          candidates = [];
        }
      }
    }
    const target = chooseTarget({ mode, pageUrl, linkUrl, srcUrl, candidates });
    if (target.error) return { ok: false, error: target.error, message: errorText(target.error) };

    let cookies = null;
    if (contents) {
      try {
        cookies = scopedCookies(await cookiesOf(contents), target.url);
      } catch {
        cookies = null;
      }
    }
    const result = await call(auth.base, auth.token, "POST", "/api/imports", {
      url: target.url,
      ...(cookies ? { cookies } : {}),
    });
    if (!result.ok) {
      notice(`⚠️ ${result.message}`, "warn");
      return { ok: false, error: result.error, message: result.message };
    }
    const created = result.body ?? {};
    const label = created.name || target.url;
    notice(cookies ? "Enviado ao Flix (com o seu login)." : "Enviado ao Flix.", "info");
    if (typeof created.id === "string" && created.id) void watch(created.id, label);
    return { ok: true, id: created.id ?? null, via: target.via, cookies: Boolean(cookies) };
  }

  return { status, configure, clear, test, job, send, watch };
}

module.exports = {
  TOKEN_FILE,
  POLL_INTERVAL_MS,
  POLL_MAX_MS,
  REQUEST_TIMEOUT_MS,
  chooseTarget,
  createFlix,
  errorText,
  parseIpcPayload,
  scopedCookies,
  validateBaseUrl,
  validateToken,
};
