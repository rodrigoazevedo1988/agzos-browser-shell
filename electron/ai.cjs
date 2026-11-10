// Agzos AI. Tudo que toca as chaves roda aqui, no processo principal:
// - cada chave chega uma vez pelo campo mascarado da casca, é validada e fica só
//   cifrada pelo safeStorage; ai-providers.cjs mantém ai-key.bin para a Groq legada;
// - a casca nunca recebe a chave de volta, só "tem chave" ou não;
// - nenhuma mensagem de erro ou log leva a chave (os erros viram códigos curtos).
// As conversas (4.1.3: várias, com projetos; electron/ai-library.cjs) ficam no SQLite do
// app (meta aiChats); a conversa única da 4.0 (meta aiHistory) vira a primeira delas.

const crypto = require("node:crypto");

const library = require("./ai-library.cjs");
const providerModule = require("./ai-providers.cjs");
const translate = require("./translate.cjs");

const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";
/** Ordem de preferência; o primeiro disponível na conta é o padrão. */
const PREFERRED_MODELS = [
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "llama-3.1-8b-instant",
  "openai/gpt-oss-20b",
];
/** Modelos da lista que não conversam (áudio, moderação). */
const NON_CHAT_MODEL =
  /embedding|embed|audio|speech|whisper|tts|image|vision|moderation|guard|safety|rerank|transcri(?:ption|be)|video|orpheus|playai|distil/i;
/** Mensagens anteriores que vão junto com a pergunta (contexto da conversa). */
const CONTEXT_MESSAGES = 20;
const SELECTION_LIMIT = 8000;
const MESSAGE_LIMIT = 16000;
/** Modo voz do terminal (4.1): Whisper da Groq. */
const TRANSCRIBE_MODEL = "whisper-large-v3-turbo";
/** Plano B: há chaves/organizações em que o turbo vem desativado ou restrito. */
const TRANSCRIBE_FALLBACK = "whisper-large-v3";
/** Limite de upload da Groq para áudio. */
const AUDIO_LIMIT = 25 * 1024 * 1024;
const AUDIO_TYPES = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
};

/** Corpo multipart/form-data do /audio/transcriptions (sem depender de FormData no main). */
function transcriptionBody(audio, mime, language, boundary, model = TRANSCRIBE_MODEL) {
  const type = String(mime ?? "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  const extension = AUDIO_TYPES[type] ?? "webm";
  const field = (name, value) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`;
  const fields = [
    field("model", model),
    field("response_format", "json"),
    field("temperature", "0"),
    ...(language ? [field("language", language)] : []),
  ].join("");
  const head =
    `${fields}--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
    `filename="voz.${extension}"\r\nContent-Type: ${type || "audio/webm"}\r\n\r\n`;
  return Buffer.concat([
    Buffer.from(head, "utf8"),
    Buffer.from(audio),
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ]);
}

const SYSTEM_PROMPT =
  "Você é o Agzos AI, o assistente do navegador Agzos. Responda em português do Brasil, " +
  "de forma direta e correta. Quando não souber, diga que não sabe.";

/** Lista de /models → ids de modelos de conversa, ordenados com os preferidos na frente. */
function chatModelsOf(body, provider) {
  const data = Array.isArray(body?.data) ? body.data : [];
  const ids = data
    .filter((item) => item && typeof item.id === "string" && item.active !== false)
    .map((item) => (provider === "gemini" ? item.id.replace(/^models\//, "") : item.id))
    .filter((id) => !NON_CHAT_MODEL.test(id));
  const preferred = PREFERRED_MODELS.filter((id) => ids.includes(id));
  return [...preferred, ...ids.filter((id) => !preferred.includes(id)).sort()];
}

/** O modelo pedido se existe; senão o primeiro da lista (que já vem com os preferidos). */
function pickModel(requested, available) {
  if (requested && available.includes(requested)) return requested;
  return available[0] ?? PREFERRED_MODELS[0];
}

/** Código curto para a casca (nunca texto do servidor com dados da conta). */
function errorOfStatus(status, body) {
  const code = String(body?.error?.code ?? "");
  if (status === 401 || status === 403 || code === "invalid_api_key") return "invalid-key";
  if (status === 429) return "rate-limit";
  if (status === 404 || /model_not_found|model_decommissioned/.test(code)) {
    return "model-unavailable";
  }
  if (status === 400 && /model/i.test(String(body?.error?.message ?? ""))) {
    return "model-unavailable";
  }
  if (status >= 500) return "server";
  return "request";
}

function retryAfterOf(headers) {
  return providerModule.retryAfterOf(headers);
}

/** Linhas "data: {...}" do SSE → pedaços de texto. Devolve o que sobrou da última linha. */
function parseSse(buffer, onDelta) {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  let done = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    try {
      const chunk = JSON.parse(data);
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) onDelta(delta);
    } catch {
      // Linha cortada ou keep-alive: ignora.
    }
  }
  return { rest, done };
}

/** Contexto da aba que o usuário marcou para mandar nesta pergunta (e só nela). */
function contextOf(value) {
  if (!value || typeof value !== "object") return null;
  const url = typeof value.url === "string" ? value.url.slice(0, 2000) : "";
  const title = typeof value.title === "string" ? value.title.slice(0, 300) : "";
  const selection =
    typeof value.selection === "string" ? value.selection.slice(0, SELECTION_LIMIT) : "";
  if (!url && !title && !selection) return null;
  return { url, title, selection };
}

function contextText(context) {
  const lines = ["Contexto da aba, enviado pelo usuário junto com esta pergunta:"];
  if (context.url) lines.push(`URL: ${context.url}`);
  if (context.title) lines.push(`Título: ${context.title}`);
  if (context.selection) lines.push(`Texto selecionado:\n"""\n${context.selection}\n"""`);
  return lines.join("\n");
}

/**
 * Mensagens para a API: sistema (com a personalização do usuário), as últimas da conversa
 * e a pergunta (com o contexto).
 */
function buildMessages(history, question, context, instructions = "") {
  const previous = history.slice(-CONTEXT_MESSAGES).map((item) => ({
    role: item.role === "user" ? "user" : "assistant",
    content: item.text,
  }));
  const content = context ? `${contextText(context)}\n\nPergunta: ${question}` : question;
  const custom = typeof instructions === "string" ? instructions.trim() : "";
  const system = custom
    ? `${SYSTEM_PROMPT}\n\nInstruções do usuário (personalização):\n${custom}`
    : SYSTEM_PROMPT;
  return [{ role: "system", content: system }, ...previous, { role: "user", content }];
}

function createAi({
  userDataDir,
  safeStorage,
  fetch,
  baseUrl = DEFAULT_BASE_URL,
  database,
  now,
  anthropicFactory,
  allowTestKeyring,
}) {
  const running = new Map();
  const providers = providerModule.createProviders({
    userDataDir,
    safeStorage,
    fetch,
    database,
    baseUrl,
    chatModelsOf,
    pickModel,
    errorOfStatus,
    now,
    anthropicFactory,
    allowTestKeyring,
  });

  async function readJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  // Banco fechado (saída do app) ou indisponível: as conversas seguem só na memória.
  let cached = null;
  const loadLibrary = () => {
    if (cached) return cached;
    try {
      const saved = database?.getMeta("aiChats");
      cached = library.parseLibrary(saved, saved ? null : database?.getMeta("aiHistory"));
    } catch {
      cached = library.emptyLibrary();
    }
    return cached;
  };
  const saveLibrary = (next) => {
    cached = next;
    try {
      database?.setMeta("aiChats", next);
    } catch {
      // Ver acima.
    }
  };
  const newId = () => `c${crypto.randomUUID().replace(/-/g, "").slice(0, 15)}`;

  // Tradução: modelos sem raciocínio primeiro (o gpt-oss gasta o max_tokens pensando e
  // demora mais); null = o padrão de `complete`. Erro (sem chave, rede) volta como objeto.
  const TRANSLATION_MODELS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];
  async function translationModel() {
    const list = await api.models();
    // Let complete route quota failures through the configured pool.
    if (!list.ok) return null;
    return TRANSLATION_MODELS.find((id) => list.models.includes(id)) ?? null;
  }

  const api = {
    state() {
      return {
        hasKey: providers.state().providers.some((row) => row.hasKey && row.enabled),
        encryption: providers.encryptionAvailable(),
        weakStorage: providers.weakStorage(),
      };
    },

    providers: providers.state,
    configure: providers.configure,
    // Main-only account-sync adapter. These methods must never become IPC handlers.
    syncSnapshot: providers.syncSnapshot,
    applySyncEntries: providers.applySyncEntries,

    /** Valida a chave na API e grava cifrada. A chave nunca volta para a casca. */
    async setKey(value) {
      return providers.setKey(value);
    },

    removeKey(provider) {
      for (const controller of running.values()) controller.abort();
      return providers.removeKey(provider);
    },

    async models(options) {
      return providers.models(options);
    },

    /** Conversas, projetos e guias para a casca (sem as mensagens). */
    library() {
      return library.summaryOf(loadLibrary());
    },

    /** Mensagens de uma conversa (a ativa quando não diz qual). */
    messages(chatId) {
      const current = loadLibrary();
      return library.messagesOf(current, typeof chatId === "string" ? chatId : current.activeId);
    },

    /** Nova conversa, renomear, arquivar, projetos, guias e personalização. */
    libraryAction(action) {
      const result = library.applyAction(loadLibrary(), action, { newId, now: Date.now() });
      saveLibrary(result.library);
      return { ok: true, library: library.summaryOf(result.library), id: result.id ?? null };
    },

    /**
     * Pergunta com streaming. `onDelta` recebe cada pedaço; a promessa resolve com a
     * resposta inteira (ou o código do erro). O modelo indisponível cai no próximo da
     * lista uma vez (`fallbackFrom` avisa a casca).
     */
    async chat({ requestId, chatId, projectId, provider, model, text, context }, onDelta) {
      const question = typeof text === "string" ? text.trim().slice(0, MESSAGE_LIMIT) : "";
      if (!question) return { ok: false, error: "request" };
      const pageContext = contextOf(context);
      let id = typeof chatId === "string" ? chatId : null;
      const start = loadLibrary();
      if (!id || !start.chats.some((chat) => chat.id === id)) id = null;
      const previous = id ? library.messagesOf(start, id) : [];
      const messages = buildMessages(previous, question, pageContext, start.persona.instructions);
      const controller = new AbortController();
      running.set(requestId, controller);
      try {
        const result = await providers.execute({
          provider,
          model,
          messages,
          maxTokens: 4096,
          signal: controller.signal,
          onDelta,
        });
        const answer = result.ok ? result.text : result.partial;
        // A connection error or stop after the first delta must keep the visible answer.
        if (answer) {
          const now = Date.now();
          const entry = { role: "user", text: question, at: now };
          if (pageContext)
            entry.context = {
              url: pageContext.url,
              title: pageContext.title,
              selection: Boolean(pageContext.selection),
            };
          const reply = {
            role: "assistant",
            text: answer,
            at: now,
            model: result.model,
            provider: result.provider,
          };
          let current = loadLibrary();
          if (!id || !current.chats.some((chat) => chat.id === id)) {
            id = newId();
            current = library.newChat(current, { id, projectId: projectId ?? null, now });
          }
          saveLibrary(library.appendExchange(current, id, [entry, reply], now));
        }
        return {
          ...result,
          chatId: id,
          ...(result.ok ? { aborted: controller.signal.aborted } : {}),
        };
      } finally {
        running.delete(requestId);
      }
    },

    abort(requestId) {
      running.get(requestId)?.abort();
      return { ok: true };
    },

    /**
     * Modo voz do terminal: áudio gravado na casca → texto (Whisper). `language` é o código
     * ISO (pt, en…) ou vazio para detectar. Sem chave, nada sai do computador.
     */
    async transcribe({ audio, mime, language }) {
      const key = providers.readKey("groq");
      if (!key) return { ok: false, error: "no-key" };
      const bytes = audio instanceof Uint8Array ? audio : null;
      if (!bytes || !bytes.length || bytes.length > AUDIO_LIMIT)
        return { ok: false, error: "request" };
      const lang = typeof language === "string" && /^[a-z]{2}$/.test(language) ? language : "";
      let failure = null;
      for (const model of [TRANSCRIBE_MODEL, TRANSCRIBE_FALLBACK]) {
        const boundary = `agzos${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
        let response;
        try {
          response = await fetch(`${baseUrl}/audio/transcriptions`, {
            method: "POST",
            redirect: "error",
            headers: {
              Authorization: `Bearer ${key}`,
              "Content-Type": `multipart/form-data; boundary=${boundary}`,
            },
            body: transcriptionBody(bytes, mime, lang, boundary, model),
          });
        } catch {
          console.log("Agzos: voz: sem conexão com a Groq.");
          return { ok: false, error: "network" };
        }
        const body = await readJson(response);
        if (response.ok) {
          const text = typeof body?.text === "string" ? body.text.trim() : "";
          return { ok: true, text };
        }
        // Só o texto do erro da Groq (nunca a chave): explica o caso ao usuário e no log.
        const detail = String(body?.error?.message ?? "")
          .replaceAll(key, "…")
          .replace(/gsk_[\w-]+/g, "gsk_…")
          .slice(0, 200);
        console.log(
          `Agzos: voz: ${model} HTTP ${response.status} (${bytes.length} bytes, ${String(mime).split(";")[0]})${detail ? `: ${detail}` : ""}`,
        );
        // Modelo recusado (desativado, bloqueado na organização): tenta o outro Whisper.
        const status = errorOfStatus(response.status, body);
        const code = String(body?.error?.code ?? "");
        const modelProblem =
          status === "model-unavailable" ||
          /model/i.test(code) ||
          (response.status === 403 && /model/i.test(detail));
        failure = {
          ok: false,
          error: modelProblem ? "model-unavailable" : status,
          retryAfter: retryAfterOf(response.headers),
          ...(detail ? { detail } : {}),
        };
        if (!modelProblem) break;
      }
      return failure;
    },

    /**
     * Resposta inteira, sem streaming e sem histórico (4.1.1: planejar e rodar nós de
     * agente). `json` pede um objeto JSON (response_format).
     */
    async complete({ system, user, provider, model, json = false, maxTokens = 2048 }) {
      const question = typeof user === "string" ? user.trim().slice(0, MESSAGE_LIMIT * 2) : "";
      if (!question) return { ok: false, error: "request" };
      return providers.execute({
        provider,
        model,
        json,
        maxTokens: Math.max(1, Math.min(32768, Number(maxTokens) || 2048)),
        messages: [
          ...(system ? [{ role: "system", content: String(system).slice(0, 8000) }] : []),
          { role: "user", content: question },
        ],
      });
    },

    /**
     * Tradução (4.9.x): lote de trechos (cada um, uma lista de partes) → mesma forma no
     * idioma de destino. Só JSON na ida e na volta; o prompt manda só traduzir.
     */
    async translateSegments({ segments, source, target, tone, glossary }) {
      if (!Array.isArray(segments) || !segments.length) return { ok: false, error: "request" };
      const texts = segments.map((parts) => parts.join(" "));
      const model = await translationModel();
      if (model && typeof model === "object") return model;
      const result = await api.complete({
        system: translate.translateSystemPrompt({
          source,
          target,
          tone,
          glossary: translate.glossaryFor(glossary, texts),
        }),
        user: translate.translateUserPayload(segments),
        model,
        json: true,
        maxTokens: 8192,
      });
      if (!result.ok) return result;
      const parsed = translate.parseTranslateReply(result.text, segments);
      if (!parsed) return { ok: false, error: "request" };
      return { ok: true, ...parsed, model: result.model };
    },

    /** Trecho selecionado: "translate", "explain" ou "alternatives". */
    async translateText({ text, task = "translate", source, target, tone, glossary }) {
      const value =
        typeof text === "string" ? text.trim().slice(0, translate.LIMITS.selection) : "";
      if (!value) return { ok: false, error: "request" };
      const kind = ["translate", "explain", "alternatives"].includes(task) ? task : "translate";
      const model = await translationModel();
      if (model && typeof model === "object") return model;
      const result = await api.complete({
        system: translate.textSystemPrompt({
          task: kind,
          source,
          target,
          tone,
          glossary: translate.glossaryFor(glossary, [value]),
        }),
        user: JSON.stringify({ text: value }),
        model,
        json: true,
        maxTokens: 4096,
      });
      if (!result.ok) return result;
      const parsed = translate.parseTextReply(result.text, kind);
      if (!parsed) return { ok: false, error: "request" };
      return { ok: true, ...parsed, model: result.model };
    },

    /** A chave da Groq para o ambiente dos terminais (opção do usuário); nunca para a casca. */
    keyForTerminal() {
      return providers.readKey("groq");
    },
  };
  return api;
}

/** Pedido do modo agente: o objetivo vira etapas com a ferramenta de cada uma. */
const AGENT_PLAN_SYSTEM = [
  "Você planeja trabalho para vários agentes de IA de linha de comando que rodam no",
  "computador do usuário. Divida o objetivo em 2 a 8 etapas pequenas. Cada etapa usa",
  "uma ferramenta da lista e recebe a saída das etapas de que depende.",
  'Responda só com JSON: {"steps":[{"id":"s1","title":"…","tool":"…","prompt":"…","after":["s0"]}]}',
  "- title: até 40 caracteres; prompt: instrução completa e autossuficiente para a ferramenta;",
  "- after: ids das etapas anteriores necessárias (vazio = começa já; etapas sem dependência",
  "  entre si rodam em paralelo);",
  "- sem ciclos; escreva em português.",
].join("\n");

/** Resposta do planejador → etapas válidas (ferramentas da lista, sem ciclo). */
function parseAgentPlan(text, tools) {
  let value;
  try {
    value = JSON.parse(String(text ?? "").replace(/^```(?:json)?\s*|```\s*$/g, ""));
  } catch {
    return [];
  }
  const raw = Array.isArray(value?.steps) ? value.steps : Array.isArray(value) ? value : [];
  const allowed = new Set(tools);
  const steps = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id ?? `s${steps.length + 1}`).slice(0, 20);
    if (steps.some((step) => step.id === id)) continue;
    const prompt = typeof item.prompt === "string" ? item.prompt.trim().slice(0, 4000) : "";
    if (!prompt) continue;
    const tool = allowed.has(item.tool) ? item.tool : (tools[0] ?? "groq");
    const title =
      (typeof item.title === "string" ? item.title.trim() : "").slice(0, 60) ||
      `Etapa ${steps.length + 1}`;
    // Só dependências que já apareceram: sem ciclo por construção.
    const after = (Array.isArray(item.after) ? item.after : [])
      .map(String)
      .filter((dep) => steps.some((step) => step.id === dep));
    steps.push({ id, title, tool, prompt, after: [...new Set(after)] });
  }
  return steps;
}

module.exports = {
  AGENT_PLAN_SYSTEM,
  parseAgentPlan,
  TRANSCRIBE_FALLBACK,
  TRANSCRIBE_MODEL,
  transcriptionBody,
  DEFAULT_BASE_URL,
  PREFERRED_MODELS,
  createAi,
  chatModelsOf,
  pickModel,
  errorOfStatus,
  parseSse,
  buildMessages,
};
