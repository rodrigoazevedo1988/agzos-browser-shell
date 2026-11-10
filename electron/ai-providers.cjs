// AI provider transport, encrypted credentials and quota-only rotation. Main process only.
const fs = require("node:fs");
const path = require("node:path");

const PROVIDERS = Object.freeze([
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "claude", name: "Claude", baseUrl: "https://api.anthropic.com/v1", native: true },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  {
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com" },
  { id: "experiential", name: "Experiential", baseUrl: "https://api.experientiallabs.ai/v1" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "mistral", name: "Mistral", baseUrl: "https://api.mistral.ai/v1" },
  { id: "xai", name: "xAI", baseUrl: "https://api.x.ai/v1" },
  { id: "custom", name: "OpenAI-compatible", baseUrl: "" },
]);
const IDS = new Set(PROVIDERS.map(({ id }) => id));
const KEY_RE = /^[\x21-\x7e]{16,1024}$/;
const CLAUDE_VERSION = "2026-10-21";
const CLAUDE_FALLBACK_MODELS = new Set([
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);
const CLAUDE_FALLBACK_BETA = "server-side-fallback-2026-07-01";
const MAX_PAUSE_SECONDS = 3600;
const DEFAULT_MODELS = Object.freeze({
  groq: "llama-3.3-70b-versatile",
  claude: "claude-opus-5-5",
  openai: "chat-latest",
  deepseek: "deepseek-flash",
  mistral: "mistral-large-latest",
});

function validBaseUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return null;
    if (url.username || url.password || url.search || url.hash) return null;
    url.search = "";
    url.hash = "";
    url.pathname = url.pathname.replace(/\/chat\/completions\/?$/, "");
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

function retryAfterOf(headers, now = Date.now()) {
  const raw = headers?.get?.("retry-after");
  if (raw == null || String(raw).trim() === "") return null;
  const number = Number(raw);
  const seconds = Number.isFinite(number) ? number : (Date.parse(raw) - now) / 1000;
  return Number.isFinite(seconds) && seconds > 0
    ? Math.min(MAX_PAUSE_SECONDS, Math.ceil(seconds))
    : null;
}

function isQuotaError(status, body) {
  if (status === 429 || status === 402) return true;
  if (status && status !== 400 && status !== 403) return false;
  const message = String(
    body?.error?.message ?? body?.message ?? (typeof body?.error === "string" ? body.error : ""),
  );
  return /quota|insufficient|credit balance|billing|rate limit|rate_limit|too many requests/i.test(
    message,
  );
}

function parseConfig(value) {
  const raw = value && typeof value === "object" ? value : {};
  const rows = {};
  for (const { id } of PROVIDERS) {
    const row = raw.providers?.[id];
    rows[id] = {
      enabled: row?.enabled !== false,
      model: typeof row?.model === "string" ? row.model.slice(0, 200) : "",
      ...(id === "custom" ? { baseUrl: validBaseUrl(row?.baseUrl) ?? "" } : {}),
    };
  }
  const order = [
    ...new Set(
      (Array.isArray(raw.pool?.order) ? raw.pool.order : []).filter(
        (id) => typeof id === "string" && id && !id.includes(","),
      ),
    ),
  ];
  return {
    activeProvider: IDS.has(raw.activeProvider) ? raw.activeProvider : "groq",
    pool: {
      enabled: raw.pool?.enabled === true,
      order,
    },
    providers: rows,
  };
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function loadAnthropic() {
  let sdk;
  try {
    sdk = require("./anthropic.vendor.cjs");
  } catch (error) {
    if (error.code !== "MODULE_NOT_FOUND") throw error;
    sdk = require("@anthropic-ai/sdk");
  }
  return sdk.Anthropic ?? sdk.default ?? sdk;
}

function createProviders({
  userDataDir,
  safeStorage,
  fetch,
  database,
  baseUrl,
  chatModelsOf,
  pickModel,
  errorOfStatus,
  now = Date.now,
  anthropicFactory,
  allowTestKeyring = false,
}) {
  let config;
  try {
    config = parseConfig(database?.getMeta("aiProviders"));
  } catch {
    config = parseConfig(null);
  }
  const modelCache = new Map();
  const paused = new Map();
  const weakStorage = () => {
    try {
      return safeStorage?.getSelectedStorageBackend?.() === "basic_text";
    } catch {
      return false;
    }
  };
  const encryptionAvailable = () => {
    try {
      return Boolean(safeStorage?.isEncryptionAvailable()) && (!weakStorage() || allowTestKeyring);
    } catch {
      return false;
    }
  };
  const fileOf = (id) => path.join(userDataDir, id === "groq" ? "ai-key.bin" : `ai-key-${id}.bin`);
  function readKey(id = "groq") {
    if (!IDS.has(id)) return null;
    try {
      // Legacy Groq files remain usable on Linux's old basic_text backend. Never
      // downgrade new writes/imports to that backend (encryptionAvailable refuses it).
      if (!encryptionAvailable() && !(id === "groq" && safeStorage?.isEncryptionAvailable()))
        return null;
      const key = safeStorage.decryptString(fs.readFileSync(fileOf(id)));
      return KEY_RE.test(key) ? key : null;
    } catch {
      return null;
    }
  }
  const rowOf = (id) => PROVIDERS.find((row) => row.id === id);
  const baseOf = (id) =>
    id === "custom"
      ? config.providers.custom.baseUrl
      : id === "groq" && baseUrl
        ? baseUrl
        : rowOf(id)?.baseUrl;

  const state = () => ({
    activeProvider: config.activeProvider,
    pool: { ...config.pool, order: [...config.pool.order] },
    providers: PROVIDERS.map((row) => ({
      ...row,
      baseUrl: baseOf(row.id),
      enabled: config.providers[row.id].enabled,
      model:
        config.providers[row.id].model ||
        (modelCache.get(row.id)?.includes(DEFAULT_MODELS[row.id])
          ? DEFAULT_MODELS[row.id]
          : modelCache.get(row.id)?.[0] || ""),
      hasKey: Boolean(readKey(row.id)),
      models: [...(modelCache.get(row.id) ?? [])],
      pausedUntil: paused.get(row.id) ?? 0,
    })),
  });

  function configure(value) {
    if (!value || typeof value !== "object") return { ok: false, error: "request" };
    if (value.activeProvider !== undefined && !IDS.has(value.activeProvider))
      return { ok: false, error: "request" };
    if (value.provider !== undefined && !IDS.has(value.provider))
      return { ok: false, error: "request" };
    const next = parseConfig(config);
    if (value.activeProvider !== undefined) next.activeProvider = value.activeProvider;
    if (value.pool !== undefined) {
      if (!value.pool || typeof value.pool !== "object") return { ok: false, error: "request" };
      next.pool = parseConfig({ pool: { ...next.pool, ...value.pool } }).pool;
      // A newer client may have saved providers this build does not know yet.
      config.pool.order.forEach((id, index) => {
        if (!IDS.has(id) && !next.pool.order.includes(id)) next.pool.order.splice(index, 0, id);
      });
    }
    if (value.provider) {
      const row = next.providers[value.provider];
      if (value.enabled !== undefined) row.enabled = value.enabled === true;
      if (value.model !== undefined)
        row.model = typeof value.model === "string" ? value.model.slice(0, 200) : "";
      if (value.baseUrl !== undefined) {
        if (value.provider !== "custom") return { ok: false, error: "request" };
        const url = validBaseUrl(value.baseUrl);
        if (!url) return { ok: false, error: "request" };
        row.baseUrl = url;
        // Credentials are scoped to the endpoint they were validated against.
        if (url !== config.providers.custom.baseUrl && fs.existsSync(fileOf("custom"))) {
          return { ok: false, error: "remove-key-first" };
        }
      }
    }
    try {
      database?.setMeta("aiProviders", next);
    } catch {
      return { ok: false, error: "storage" };
    }
    config = next;
    return { ok: true, ...state() };
  }

  async function request(id, key, endpoint, init = {}) {
    return fetch(`${baseOf(id)}${endpoint}`, {
      ...init,
      redirect: "error",
      headers: {
        ...(init.headers ?? {}),
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
    });
  }
  function claudeClient(key) {
    const options = {
      apiKey: key,
      baseURL: "https://api.anthropic.com",
      maxRetries: 0,
      defaultHeaders: { "anthropic-version": CLAUDE_VERSION },
      fetch: (url, init) => fetch(url, { ...init, redirect: "error" }),
      fetchOptions: { redirect: "error" },
      logLevel: "off",
      logger: { debug() {}, info() {}, warn() {}, error() {} },
    };
    return anthropicFactory ? anthropicFactory(options) : new (loadAnthropic())(options);
  }
  const failure = (status, body, headers) => ({
    ok: false,
    error: isQuotaError(status, body) ? "rate-limit" : errorOfStatus(status, body),
    retryAfter: retryAfterOf(headers, now()),
  });
  const sdkFailure = (error, signal) =>
    typeof error?.status === "number" || isQuotaError(error?.status, error?.error)
      ? failure(error.status, error.error, error.headers)
      : { ok: false, error: signal?.aborted ? "aborted" : "network" };

  async function listModels(id, key) {
    if (!baseOf(id)) return { ok: false, error: "request" };
    if (id === "claude") {
      try {
        const body = await claudeClient(key).models.list({ limit: 1000 });
        return { ok: true, models: chatModelsOf(body, id) };
      } catch (error) {
        return sdkFailure(error);
      }
    }
    try {
      const response = await request(id, key, "/models");
      const body = await readJson(response);
      return response.ok
        ? { ok: true, models: chatModelsOf(body, id) }
        : failure(response.status, body, response.headers);
    } catch {
      return { ok: false, error: "network" };
    }
  }
  async function models({ provider = config.activeProvider, refresh = false } = {}) {
    if (!IDS.has(provider)) return { ok: false, error: "request" };
    const key = readKey(provider);
    if (!key) return { ok: false, error: "no-key" };
    if (modelCache.has(provider) && !refresh)
      return { ok: true, models: [...modelCache.get(provider)] };
    const result = await listModels(provider, key);
    if (result.ok) modelCache.set(provider, result.models);
    return result;
  }
  async function setKey(value) {
    const id = typeof value === "string" ? "groq" : (value?.provider ?? config.activeProvider);
    const raw = typeof value === "string" ? value : value?.key;
    const key = typeof raw === "string" ? raw.trim() : "";
    if (!IDS.has(id) || !KEY_RE.test(key)) return { ok: false, error: "invalid-key" };
    if (!encryptionAvailable()) return { ok: false, error: "insecure" };
    const result = await listModels(id, key);
    if (!result.ok && result.error !== "rate-limit") return result;
    try {
      fs.mkdirSync(userDataDir, { recursive: true });
      fs.writeFileSync(fileOf(id), safeStorage.encryptString(key), { mode: 0o600 });
      fs.chmodSync(fileOf(id), 0o600);
    } catch {
      return { ok: false, error: "storage" };
    }
    modelCache.delete(id);
    paused.delete(id);
    if (result.ok) modelCache.set(id, result.models);
    return { ok: true, models: result.ok ? result.models : [] };
  }
  function removeKey(provider = "groq") {
    if (!IDS.has(provider)) return { ok: false, error: "request" };
    try {
      fs.rmSync(fileOf(provider), { force: true });
    } catch {
      return { ok: false, error: "storage" };
    }
    modelCache.delete(provider);
    paused.delete(provider);
    return { ok: true };
  }

  // Internal main-process adapter for encrypted account sync. Never expose over IPC.
  function syncSnapshot() {
    const entries = {
      active: config.activeProvider,
      pool: config.pool.order.join(","),
      poolEnabled: String(config.pool.enabled),
      customUrl: config.providers.custom.baseUrl || null,
    };
    for (const { id } of PROVIDERS) {
      entries[`model:${id}`] = config.providers[id].model || null;
      // A temporarily unavailable keyring must not produce deletion tombstones.
      if (encryptionAvailable()) {
        const key = readKey(id);
        if (key !== null || !fs.existsSync(fileOf(id))) entries[`key:${id}`] = key;
      }
    }
    return entries;
  }
  function applySyncEntries(entries) {
    if (!entries || typeof entries !== "object" || Array.isArray(entries))
      return { ok: false, error: "request" };
    const next = parseConfig(config);
    const keys = [];
    for (const [name, value] of Object.entries(entries)) {
      if (value !== null && typeof value !== "string") continue;
      const [kind, id] = name.split(":");
      if (kind === "key" && IDS.has(id) && name === `key:${id}`) {
        if (value !== null && !KEY_RE.test(value)) continue;
        if (value !== null && !encryptionAvailable()) return { ok: false, error: "insecure" };
        keys.push([id, value]);
      } else if (kind === "model" && IDS.has(id) && name === `model:${id}`) {
        next.providers[id].model = value?.slice(0, 200) ?? "";
      } else if (name === "active") {
        if (value === null || IDS.has(value)) next.activeProvider = value ?? "groq";
      } else if (name === "poolEnabled") {
        if (value === null || ["true", "false"].includes(value))
          next.pool.enabled = value === "true";
      } else if (name === "pool") {
        const order = value === null ? [] : value.split(",");
        next.pool.order = parseConfig({ pool: { order } }).pool.order;
      } else if (name === "customUrl") {
        const url = value === null ? "" : validBaseUrl(value);
        if (url !== null) next.providers.custom.baseUrl = url;
      }
    }
    if (
      next.providers.custom.baseUrl !== config.providers.custom.baseUrl &&
      !keys.some(([id]) => id === "custom")
    ) {
      keys.push(["custom", null]);
    }
    try {
      if (keys.some(([, key]) => key !== null)) fs.mkdirSync(userDataDir, { recursive: true });
      for (const [id, key] of keys) {
        if (key === null) fs.rmSync(fileOf(id), { force: true });
        else {
          fs.writeFileSync(fileOf(id), safeStorage.encryptString(key), { mode: 0o600 });
          fs.chmodSync(fileOf(id), 0o600);
        }
        modelCache.delete(id);
        paused.delete(id);
      }
      database?.setMeta("aiProviders", next);
    } catch {
      return { ok: false, error: "storage" };
    }
    config = next;
    return { ok: true };
  }

  // Native Claude keeps system outside messages; only visible text reaches the renderer.
  async function claudeRun(key, { model, messages, maxTokens, json, signal, onDelta }) {
    const fallback = CLAUDE_FALLBACK_MODELS.has(model);
    const system = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n\n");
    const conversation = messages.filter((message) => message.role !== "system");
    while (conversation[0]?.role !== "user") conversation.shift();
    const body = {
      model,
      max_tokens: 16000,
      messages: conversation,
      ...(system || json
        ? {
            system:
              `${system}${json ? "\nResponda somente com um objeto JSON válido, sem cercas de código." : ""}`.trim(),
          }
        : {}),
      ...(fallback ? { fallbacks: "default" } : {}),
      stream: Boolean(onDelta),
    };
    const options = {
      signal,
      ...(fallback ? { headers: { "anthropic-beta": CLAUDE_FALLBACK_BETA } } : {}),
    };
    let answer = "";
    let actualModel = model;
    try {
      const response = await claudeClient(key).messages.create(body, options);
      if (!onDelta) {
        if (response.stop_reason === "refusal") return { ok: false, error: "refusal" };
        const text = (response.content ?? [])
          .filter((block) => block.type === "text")
          .map((block) => block.text)
          .join("");
        return { ok: true, text, model: response.model ?? model };
      }
      let refused = false;
      let stopped = false;
      for await (const event of response) {
        if (signal?.aborted) break;
        if (event.type === "error") {
          const detail = event.error ?? event;
          const status = Number.isSafeInteger(detail.status) ? detail.status : undefined;
          return {
            ...failure(status, { error: detail }, detail.headers),
            ...(answer ? { partial: answer } : {}),
            model: actualModel,
          };
        }
        if (event.type === "message_start" && typeof event.message?.model === "string")
          actualModel = event.message.model;
        if (
          event.type === "content_block_start" &&
          event.content_block?.type === "fallback" &&
          typeof event.content_block.to?.model === "string"
        )
          actualModel = event.content_block.to.model;
        if (event.type === "message_delta" && typeof event.delta?.stop_reason === "string")
          refused = event.delta.stop_reason === "refusal";
        if (event.type === "message_stop") stopped = true;
        if (
          event.type === "content_block_start" &&
          event.content_block?.type === "text" &&
          event.content_block.text
        ) {
          answer += event.content_block.text;
          onDelta(event.content_block.text);
        }
        if (
          event.type === "content_block_delta" &&
          event.delta?.type === "text_delta" &&
          typeof event.delta.text === "string"
        ) {
          answer += event.delta.text;
          onDelta(event.delta.text);
        }
      }
      if (!stopped && !signal?.aborted)
        return {
          ok: false,
          error: "server",
          ...(answer ? { partial: answer } : {}),
          model: actualModel,
        };
      return refused
        ? { ok: false, error: "refusal", partial: answer, model: actualModel }
        : { ok: true, text: answer, model: actualModel, aborted: signal?.aborted === true };
    } catch (error) {
      return {
        ...sdkFailure(error, signal),
        model: actualModel,
        ...(answer ? { partial: answer } : {}),
      };
    }
  }

  async function openAiRun(id, key, { model, messages, maxTokens, json, signal, onDelta }) {
    let answer = "";
    try {
      const response = await request(id, key, "/chat/completions", {
        method: "POST",
        signal,
        body: JSON.stringify({
          model,
          messages,
          ...(onDelta ? { stream: true } : { max_tokens: maxTokens }),
          ...(json ? { response_format: { type: "json_object" } } : {}),
        }),
      });
      if (!response.ok) return failure(response.status, await readJson(response), response.headers);
      if (!onDelta) {
        const body = await readJson(response);
        const message = body?.choices?.[0]?.message;
        if (message?.refusal || body?.choices?.[0]?.finish_reason === "content_filter")
          return { ok: false, error: "refusal" };
        return {
          ok: true,
          text: typeof message?.content === "string" ? message.content : "",
          model,
        };
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let done = false;
      let streamError = null;
      const parse = (line) => {
        if (signal?.aborted) return;
        if (!line.trimStart().startsWith("data:")) return;
        const data = line.trim().slice(5).trim();
        if (data === "[DONE]") {
          done = true;
          return;
        }
        let chunk;
        try {
          chunk = JSON.parse(data);
        } catch {
          return;
        }
        if (chunk?.error) {
          streamError = failure(0, chunk, null);
          return;
        }
        const choice = chunk?.choices?.[0];
        if (choice?.delta?.refusal || choice?.finish_reason === "content_filter") {
          streamError = { ok: false, error: "refusal" };
          return;
        }
        const delta = choice?.delta?.content;
        if (typeof delta === "string" && delta) {
          answer += delta;
          onDelta(delta);
        }
      };
      try {
        while (!done && !streamError && !signal?.aborted) {
          const part = await reader.read();
          if (part.done) break;
          buffer += decoder.decode(part.value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          for (const line of lines) {
            parse(line);
            if (done || streamError || signal?.aborted) break;
          }
        }
        if (!done && !streamError && !signal?.aborted) parse(buffer + decoder.decode());
      } finally {
        try {
          await reader.cancel();
        } catch {
          /* Already closed or aborted. */
        }
        reader.releaseLock();
      }
      return streamError
        ? { ...streamError, ...(answer ? { partial: answer } : {}) }
        : { ok: true, text: answer, model, aborted: signal?.aborted === true };
    } catch {
      return {
        ok: false,
        error: signal?.aborted ? "aborted" : "network",
        ...(answer ? { partial: answer } : {}),
      };
    }
  }

  async function execute({
    provider,
    model,
    messages,
    maxTokens = 2048,
    json = false,
    signal,
    onDelta,
  }) {
    const primary = provider ?? config.activeProvider;
    if (!IDS.has(primary)) return { ok: false, error: "request" };
    const ids = config.pool.enabled
      ? [primary, ...config.pool.order.filter((id) => id !== primary)]
      : [primary];
    const configured = ids.filter(
      (id) => IDS.has(id) && config.providers[id].enabled && readKey(id) && baseOf(id),
    );
    if (!configured.length) return { ok: false, error: "no-key" };
    let candidates = configured.filter((id) => (paused.get(id) ?? 0) <= now());
    // If every account is paused, probe the earliest one rather than blocking indefinitely.
    if (!candidates.length)
      candidates = [configured.reduce((a, b) => (paused.get(a) <= paused.get(b) ? a : b))];
    let last;
    for (const id of candidates) {
      if (signal?.aborted) return { ok: false, error: "aborted" };
      let chosen =
        id === primary && typeof model === "string" && model
          ? model
          : config.providers[id].model || null;
      let fallbackFrom = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!chosen || attempt > 0) {
          const list = await models({ provider: id, refresh: attempt > 0 });
          if (!list.ok) {
            last = { ...list, provider: id };
            break;
          }
          const available = list.models.filter((value) => value !== fallbackFrom);
          if (!available.length) {
            last = { ok: false, error: "model-unavailable", provider: id };
            break;
          }
          const preferred = DEFAULT_MODELS[id];
          chosen =
            preferred && available.includes(preferred) ? preferred : pickModel(null, available);
        }
        if (signal?.aborted) return { ok: false, error: "aborted" };
        const args = { model: chosen, messages, maxTokens, json, signal, onDelta };
        const result =
          id === "claude"
            ? await claudeRun(readKey(id), args)
            : await openAiRun(id, readKey(id), args);
        last = { ...result, model: result.model ?? chosen, provider: id, fallbackFrom };
        if (result.ok) {
          paused.delete(id);
          return last;
        }
        if (result.error === "model-unavailable" && attempt === 0 && !result.partial) {
          fallbackFrom = chosen;
          continue;
        }
        break;
      }
      // Only a quota error before any visible output may send a request to another provider.
      if (last.error === "rate-limit") paused.set(id, now() + (last.retryAfter ?? 60) * 1000);
      if (last.error !== "rate-limit" || last.partial || signal?.aborted) return last;
      if (!config.pool.enabled) return last;
    }
    return config.pool.enabled && last?.error === "rate-limit"
      ? { ...last, error: "pool-exhausted" }
      : last;
  }
  return {
    state,
    configure,
    models,
    setKey,
    removeKey,
    execute,
    readKey,
    encryptionAvailable,
    weakStorage,
    syncSnapshot,
    applySyncEntries,
  };
}

module.exports = {
  PROVIDERS,
  CLAUDE_VERSION,
  CLAUDE_FALLBACK_MODELS,
  CLAUDE_FALLBACK_BETA,
  DEFAULT_MODELS,
  MAX_PAUSE_SECONDS,
  validBaseUrl,
  retryAfterOf,
  isQuotaError,
  parseConfig,
  createProviders,
};
