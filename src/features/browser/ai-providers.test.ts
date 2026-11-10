import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
type Result = {
  ok: boolean;
  error?: string;
  models?: string[];
  provider?: string;
  model?: string;
  text?: string;
  partial?: string;
  retryAfter?: number;
  chatId?: string;
};
type ProviderState = {
  activeProvider: string;
  pool: { enabled: boolean; order: string[] };
  providers: {
    id: string;
    hasKey: boolean;
    baseUrl: string;
    pausedUntil: number;
    model?: string;
  }[];
};
type Service = {
  setKey(value: string | { provider: string; key: string }): Promise<Result>;
  removeKey(provider?: string): Result;
  state(): { hasKey: boolean; encryption: boolean };
  providers(): ProviderState;
  configure(value: object): Result;
  models(value?: object): Promise<Result>;
  chat(value: object, onDelta: (delta: string) => void): Promise<Result>;
  complete(value: object): Promise<Result>;
  abort(requestId: string): Result;
  messages(chatId?: string): { role: string; text: string; provider?: string }[];
  keyForTerminal(): string | null;
  syncSnapshot(): Record<string, string | null>;
  applySyncEntries(value: object): Result;
};
const { createAi } = require(path.join(process.cwd(), "electron/ai.cjs")) as {
  createAi(options: object): Service;
};
const transport = require(path.join(process.cwd(), "electron/ai-providers.cjs")) as {
  PROVIDERS: { id: string; baseUrl: string }[];
  retryAfterOf(headers: Headers, now?: number): number | null;
  validBaseUrl(value: string): string | null;
  isQuotaError(status: number, body: unknown): boolean;
};
const KEY = "test_secret_0123456789abcdefghijklmnop";
const OTHER_KEY = "test_other_0123456789abcdefghijklmnop";
const directories: string[] = [];
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value).reverse(),
  decryptString: (value: Buffer) => Buffer.from(value).reverse().toString(),
};
afterEach(() => {
  for (const directory of directories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true });
});
function setup(options: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-providers-"));
  directories.push(dir);
  const meta = new Map<string, unknown>();
  const db = {
    getMeta: (name: string) => meta.get(name),
    setMeta: (name: string, value: unknown) => meta.set(name, value),
  };
  const service = createAi({
    userDataDir: dir,
    safeStorage,
    database: db,
    fetch: async () => Response.json({ data: [{ id: "model-a" }, { id: "model-b" }] }),
    ...options,
  });
  return { service, dir, meta };
}
function stream(text = "answer") {
  return new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`,
  );
}
const ask = (service: Service, onDelta: (value: string) => void = () => {}) =>
  service.chat({ requestId: "r", text: "Hello" }, onDelta);
async function twoProviders(service: Service) {
  expect((await service.setKey(KEY)).ok).toBe(true);
  expect((await service.setKey({ provider: "openai", key: OTHER_KEY })).ok).toBe(true);
  service.configure({ pool: { enabled: true, order: ["groq", "openai"] } });
}

describe("AI providers and encrypted credentials", () => {
  it("keeps the fixed registry and validates custom HTTPS endpoints", () => {
    expect(Object.fromEntries(transport.PROVIDERS.map(({ id, baseUrl }) => [id, baseUrl]))).toEqual(
      {
        groq: "https://api.groq.com/openai/v1",
        claude: "https://api.anthropic.com/v1",
        openai: "https://api.openai.com/v1",
        gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
        deepseek: "https://api.deepseek.com",
        experiential: "https://api.experientiallabs.ai/v1",
        openrouter: "https://openrouter.ai/api/v1",
        mistral: "https://api.mistral.ai/v1",
        xai: "https://api.x.ai/v1",
        custom: "",
      },
    );
    expect(transport.validBaseUrl("https://example.com/v1/chat/completions/")).toBe(
      "https://example.com/v1",
    );
    for (const url of [
      "http://localhost:8000/v1",
      "file:///secret",
      "https://a:b@example.com",
      "https://example.com?key=x",
      "https://example.com#x",
    ]) {
      expect(transport.validBaseUrl(url)).toBeNull();
    }
  });

  it("filters non-chat model types and strips the Gemini models/ prefix", async () => {
    const { service } = setup({
      fetch: async () =>
        Response.json({
          data: [
            { id: "models/gemini-2.5-flash" },
            { id: "models/text-embedding-004" },
            { id: "models/gemini-image-generation" },
            { id: "models/gemini-moderation" },
            { id: "models/gemini-2.5-pro" },
          ],
        }),
    });
    expect((await service.setKey({ provider: "gemini", key: OTHER_KEY })).ok).toBe(true);
    expect(await service.models({ provider: "gemini" })).toMatchObject({
      ok: true,
      models: ["gemini-2.5-flash", "gemini-2.5-pro"],
    });
  });

  it("reads the legacy Groq file and scopes keys, model lists and selection per provider", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const { service, dir, meta } = setup({
      fetch: async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        if (url.endsWith("/models"))
          return Response.json({
            data: [{ id: url.includes("groq") ? "groq-model" : "openai-model" }],
          });
        return init.body && JSON.parse(String(init.body)).stream
          ? stream()
          : Response.json({ choices: [{ message: { content: "complete" } }] });
      },
    });
    fs.writeFileSync(path.join(dir, "ai-key.bin"), safeStorage.encryptString(KEY));
    expect(service.state().hasKey).toBe(true);
    await service.setKey({ provider: "openai", key: OTHER_KEY });
    service.configure({ activeProvider: "openai" });
    expect(await service.models()).toEqual({ ok: true, models: ["openai-model"] });
    expect(await service.models({ provider: "groq" })).toEqual({
      ok: true,
      models: ["groq-model"],
    });
    expect(service.providers().providers.find(({ id }) => id === "groq")?.model).toBe("groq-model");
    const result = await ask(service);
    expect(result).toMatchObject({ ok: true, provider: "openai", model: "openai-model" });
    expect(service.messages(result.chatId)[1]).toMatchObject({ provider: "openai" });
    expect(await service.complete({ user: "hello" })).toMatchObject({
      ok: true,
      provider: "openai",
      text: "complete",
    });
    expect(service.keyForTerminal()).toBe(KEY);
    expect(calls.every(({ init }) => init.redirect === "error")).toBe(true);
    expect((calls.at(-1)!.init.headers as Record<string, string>)["Authorization"]).toBe(
      `Bearer ${OTHER_KEY}`,
    );
    expect(JSON.stringify(service.providers())).not.toContain(KEY);
    expect(JSON.stringify([...meta])).not.toContain(KEY);
    for (const file of fs.readdirSync(dir))
      expect(fs.readFileSync(path.join(dir, file)).toString()).not.toContain(KEY);
    expect(fs.statSync(path.join(dir, "ai-key-openai.bin")).mode & 0o777).toBe(0o600);
    service.removeKey("openai");
    expect(service.providers().providers.find(({ id }) => id === "groq")!.hasKey).toBe(true);
    expect(service.providers().providers.find(({ id }) => id === "openai")!.hasKey).toBe(false);
  });

  it("refuses basic_text keyrings without sending credentials over the network", async () => {
    let calls = 0;
    const { service, dir } = setup({
      safeStorage: { ...safeStorage, getSelectedStorageBackend: () => "basic_text" },
      fetch: async () => {
        calls += 1;
        return Response.json({});
      },
    });
    expect(await service.setKey(KEY)).toMatchObject({ ok: false, error: "insecure" });
    expect(service.state().encryption).toBe(false);
    expect(calls).toBe(0);
    expect(fs.readdirSync(dir)).toEqual([]);
    expect(service.syncSnapshot()).not.toHaveProperty("key:groq");
  });

  it("allows basic_text only when the unpackaged test keyring override is explicit", async () => {
    const { service } = setup({
      safeStorage: { ...safeStorage, getSelectedStorageBackend: () => "basic_text" },
      allowTestKeyring: true,
      fetch: async () => Response.json({ data: [{ id: "test-model" }] }),
    });
    expect(service.state().encryption).toBe(true);
    expect(await service.setKey(KEY)).toMatchObject({ ok: true, models: ["test-model"] });
  });

  it("preserves an existing legacy Groq file on basic_text without allowing new weak writes", async () => {
    const { service, dir } = setup({
      safeStorage: { ...safeStorage, getSelectedStorageBackend: () => "basic_text" },
      fetch: async (url: string) =>
        url.endsWith("/models")
          ? Response.json({ data: [{ id: "legacy-model" }] })
          : stream("legacy works"),
    });
    fs.writeFileSync(path.join(dir, "ai-key.bin"), safeStorage.encryptString(KEY));
    expect(service.state().hasKey).toBe(true);
    expect(service.keyForTerminal()).toBe(KEY);
    expect(await ask(service)).toMatchObject({ ok: true, text: "legacy works", provider: "groq" });
    expect(await service.setKey(KEY)).toMatchObject({ ok: false, error: "insecure" });
    expect(service.syncSnapshot()).not.toHaveProperty("key:groq");
  });

  it("requires removing a custom endpoint's key before changing the host", async () => {
    const { service } = setup();
    expect(
      service.configure({ provider: "custom", baseUrl: "https://a.example/v1/chat/completions" })
        .ok,
    ).toBe(true);
    expect((await service.setKey({ provider: "custom", key: KEY })).ok).toBe(true);
    expect(
      service.configure({ provider: "custom", baseUrl: "https://b.example/v1" }),
    ).toMatchObject({ ok: false, error: "remove-key-first" });
    service.removeKey("custom");
    expect(service.configure({ provider: "custom", baseUrl: "https://b.example/v1" }).ok).toBe(
      true,
    );
  });

  it("syncs known entries internally, leaves unknown providers in the ordered pool, and keeps metadata key-free", () => {
    const { service, dir, meta } = setup();
    expect(
      service.applySyncEntries({
        "key:openai": OTHER_KEY,
        "key:groq": KEY,
        "model:openai": "gpt-sample",
        active: "openai",
        pool: "future,openai,groq,future-two",
        poolEnabled: "true",
        customUrl: "https://custom.example/v1/chat/completions",
        "key:unknown": KEY,
        unknown: "preserve at sync layer",
      }).ok,
    ).toBe(true);
    expect(service.syncSnapshot()).toMatchObject({
      "key:openai": OTHER_KEY,
      "key:groq": KEY,
      "model:openai": "gpt-sample",
      active: "openai",
      pool: "future,openai,groq,future-two",
      poolEnabled: "true",
      customUrl: "https://custom.example/v1",
    });
    service.configure({ pool: { order: ["groq", "openai"] } });
    expect(service.providers().pool.order).toEqual(["future", "groq", "openai", "future-two"]);
    expect(JSON.stringify([...meta])).not.toContain(KEY);
    expect(fs.readdirSync(dir).sort()).toEqual(["ai-key-openai.bin", "ai-key.bin"]);
    expect(service.applySyncEntries({ "key:groq": null }).ok).toBe(true);
    expect(service.syncSnapshot()["key:groq"]).toBeNull();
  });
});

describe("AI quota pool", () => {
  it.each([400, 403, 0])("classifies status %i only from explicit quota messages", (status) => {
    expect(
      transport.isQuotaError(status, { error: { message: "Insufficient credit balance" } }),
    ).toBe(true);
    expect(transport.isQuotaError(status, { error: { message: "RATE_LIMIT reached" } })).toBe(true);
    expect(
      transport.isQuotaError(status, {
        error: { code: "insufficient_quota", message: "invalid model" },
      }),
    ).toBe(false);
  });
  it("uses 402/429 as quota and parses bounded Retry-After seconds and dates", () => {
    expect(transport.isQuotaError(402, {})).toBe(true);
    expect(transport.isQuotaError(429, {})).toBe(true);
    expect(transport.isQuotaError(401, { error: { message: "quota" } })).toBe(false);
    expect(transport.isQuotaError(503, { error: { message: "rate limit" } })).toBe(false);
    const now = Date.parse("2026-11-10T12:00:00Z");
    const retry = (value: string) =>
      transport.retryAfterOf(new Headers({ "retry-after": value }), now);
    expect(retry("7200")).toBe(3600);
    expect(retry("2.2")).toBe(3);
    expect(retry("Tue, 10 Nov 2026 12:00:07 GMT")).toBe(7);
    expect(retry("Tue, 10 Nov 2026 11:00:00 GMT")).toBeNull();
    expect(retry("garbage")).toBeNull();
  });
  it("rotates before the first delta and skips the paused provider on the next request", async () => {
    const calls: string[] = [];
    let now = 1000;
    const { service } = setup({
      now: () => now,
      fetch: async (url: string) => {
        if (url.endsWith("/models"))
          return Response.json({
            data: [{ id: url.includes("groq") ? "groq-model" : "openai-model" }],
          });
        calls.push(url);
        return url.includes("groq")
          ? Response.json({}, { status: 429, headers: { "retry-after": "7" } })
          : stream("from OpenAI");
      },
    });
    await twoProviders(service);
    const deltas: string[] = [];
    expect(await ask(service, (value) => deltas.push(value))).toMatchObject({
      ok: true,
      provider: "openai",
      model: "openai-model",
      text: "from OpenAI",
    });
    expect(deltas).toEqual(["from OpenAI"]);
    expect(service.providers().providers.find(({ id }) => id === "groq")!.pausedUntil).toBe(8000);
    await ask(service);
    expect(calls.filter((url) => url.includes("groq"))).toHaveLength(1);
    now = 8001;
    await ask(service);
    expect(calls.filter((url) => url.includes("groq"))).toHaveLength(2);
  });
  it.each([401, 403, 400, 500])(
    "never switches provider for a non-quota HTTP %i error",
    async (status) => {
      const calls: string[] = [];
      const { service } = setup({
        fetch: async (url: string) => {
          if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
          calls.push(url);
          return Response.json({ error: { message: "Request rejected" } }, { status });
        },
      });
      await twoProviders(service);
      expect((await ask(service)).ok).toBe(false);
      expect(calls).toHaveLength(1);
      expect(calls[0]).toContain("groq");
    },
  );
  it("keeps partial output and its history on an in-stream quota error without switching providers", async () => {
    const calls: string[] = [];
    const { service } = setup({
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
        calls.push(url);
        return new Response(
          'data: {"choices":[{"delta":{"content":"partial"}}]}\n\ndata: {"error":{"message":"quota exceeded"}}\n\n',
        );
      },
    });
    await twoProviders(service);
    const deltas: string[] = [];
    const result = await ask(service, (value) => deltas.push(value));
    expect(result).toMatchObject({
      ok: false,
      error: "rate-limit",
      partial: "partial",
      provider: "groq",
    });
    expect(deltas).toEqual(["partial"]);
    expect(calls).toHaveLength(1);
    expect(service.messages(result.chatId)[1]).toMatchObject({ text: "partial", provider: "groq" });
  });
  it("rotates for an in-stream quota message before output, but ignores numeric codes alone", async () => {
    let quota = true;
    const calls: string[] = [];
    const { service } = setup({
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
        calls.push(url);
        return url.includes("groq")
          ? new Response(
              `data: ${JSON.stringify({ error: { code: 429, message: quota ? "too many requests" : "request failed" } })}\n\n`,
            )
          : stream();
      },
    });
    await twoProviders(service);
    expect(await ask(service)).toMatchObject({ ok: true, provider: "openai" });
    quota = false;
    // Saving the key clears its runtime quota pause.
    await service.setKey(KEY);
    calls.length = 0;
    expect(await ask(service)).toMatchObject({ ok: false, error: "request", provider: "groq" });
    expect(calls).toHaveLength(1);
  });
  it("keeps partial text after transport failure and never rotates for a network error", async () => {
    const calls: string[] = [];
    const encoder = new TextEncoder();
    const { service } = setup({
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
        calls.push(url);
        let read = 0;
        return new Response(
          new ReadableStream({
            pull(controller) {
              if (read++ === 0)
                controller.enqueue(
                  encoder.encode('data: {"choices":[{"delta":{"content":"kept"}}]}\n\n'),
                );
              else controller.error(new Error(KEY));
            },
          }),
        );
      },
    });
    await twoProviders(service);
    expect(await ask(service)).toMatchObject({ ok: false, error: "network", partial: "kept" });
    expect(calls).toHaveLength(1);
  });

  it("stops at the current delta when cancelled even if another delta is already buffered", async () => {
    let calls = 0;
    const { service } = setup({
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
        calls += 1;
        return new Response(
          'data: {"choices":[{"delta":{"content":"kept"}}]}\n\ndata: {"choices":[{"delta":{"content":"cancelled"}}]}\n\n',
        );
      },
    });
    await twoProviders(service);
    const deltas: string[] = [];
    expect(
      await ask(service, (delta) => {
        deltas.push(delta);
        service.abort("r");
      }),
    ).toMatchObject({ text: "kept", aborted: true });
    expect(deltas).toEqual(["kept"]);
    expect(calls).toBe(1);
  });
  it("probes the earliest expiry if every configured provider is paused, with a 60 s default", async () => {
    const calls: string[] = [];
    const { service } = setup({
      now: () => 1000,
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "model-a" }] });
        calls.push(url);
        return Response.json(
          {},
          { status: 402, ...(url.includes("groq") ? {} : { headers: { "retry-after": "9999" } }) },
        );
      },
    });
    await twoProviders(service);
    expect(await service.complete({ user: "hello" })).toMatchObject({
      ok: false,
      error: "pool-exhausted",
    });
    expect(service.providers().providers.find(({ id }) => id === "groq")!.pausedUntil).toBe(61000);
    expect(service.providers().providers.find(({ id }) => id === "openai")!.pausedUntil).toBe(
      3601000,
    );
    calls.length = 0;
    await ask(service);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("groq");
  });
});

describe("Claude native adapter", () => {
  it("uses the real official SDK with isolated authentication, exact wire headers and midstream fallback attribution", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const { service } = setup({
      fetch: async (input: string | URL, init: RequestInit) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.includes("/models"))
          return Response.json({ data: [{ id: "claude-opus-5-5" }], has_more: false });
        const events = [
          { type: "message_start", message: { model: "claude-opus-5-5" } },
          { type: "content_block_delta", delta: { type: "text_delta", text: "first " } },
          {
            type: "content_block_start",
            content_block: { type: "fallback", to: { model: "claude-sonnet-5" } },
          },
          { type: "content_block_delta", delta: { type: "text_delta", text: "second" } },
          { type: "message_delta", delta: { stop_reason: "end_turn" } },
          { type: "message_stop" },
        ];
        return new Response(
          events
            .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
            .join(""),
          { headers: { "content-type": "text/event-stream" } },
        );
      },
    });
    expect(await service.setKey({ provider: "claude", key: KEY })).toMatchObject({ ok: true });
    service.configure({ activeProvider: "claude" });
    expect(await ask(service)).toMatchObject({
      ok: true,
      provider: "claude",
      model: "claude-sonnet-5",
      text: "first second",
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe("https://api.anthropic.com/v1/models?limit=1000");
    expect(calls[1]!.url).toBe("https://api.anthropic.com/v1/messages");
    const headers = new Headers(calls[1]!.init.headers);
    // SDK 1.6 uses Bearer auth for explicit API keys on API version 2026-10-21.
    expect(headers.get("Authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("x-api-key")).toBeNull();
    expect(headers.get("anthropic-version")).toBe("2026-10-21");
    expect(headers.get("anthropic-beta")).toBe("server-side-fallback-2026-07-01");
    expect(calls.every(({ init }) => init.redirect === "error")).toBe(true);
    expect(JSON.parse(String(calls[1]!.init.body))).toMatchObject({
      fallbacks: "default",
      model: "claude-opus-5-5",
      stream: true,
    });
  });

  it.each([false, true])(
    "handles real SDK stream quota errors with partial=%s and no SDK retries",
    async (partial) => {
      const calls: string[] = [];
      const { service } = setup({
        fetch: async (input: string | URL) => {
          const url = String(input);
          if (url.includes("/models"))
            return Response.json({
              data: [{ id: url.includes("anthropic") ? "claude-opus-5-5" : "openai-model" }],
              has_more: false,
            });
          calls.push(url);
          if (!url.includes("anthropic")) return stream("fallback");
          return new Response(
            (partial
              ? 'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"kept"}}\n\n'
              : "") +
              'event: error\ndata: {"type":"error","error":{"type":"rate_limit_error","message":"Too many requests"}}\n\n',
            { headers: { "content-type": "text/event-stream" } },
          );
        },
      });
      await service.setKey({ provider: "claude", key: KEY });
      await service.setKey({ provider: "openai", key: OTHER_KEY });
      service.configure({
        activeProvider: "claude",
        pool: { enabled: true, order: ["claude", "openai"] },
      });
      expect(await ask(service)).toMatchObject(
        partial
          ? { ok: false, provider: "claude", error: "rate-limit", partial: "kept" }
          : { ok: true, provider: "openai", text: "fallback" },
      );
      expect(calls.filter((url) => url.includes("anthropic"))).toHaveLength(1);
      expect(calls.filter((url) => url.includes("openai"))).toHaveLength(partial ? 0 : 1);
    },
  );

  it("uses the official SDK contract, native system/messages, bounded model listing and opt-in fallback headers", async () => {
    const options: Record<string, unknown>[] = [];
    const requests: { body: Record<string, unknown>; options: Record<string, unknown> }[] = [];
    const lists: unknown[] = [];
    const { service } = setup({
      anthropicFactory: (value: Record<string, unknown>) => {
        options.push(value);
        return {
          models: {
            list: async (input: unknown) => {
              lists.push(input);
              return { data: [{ id: "claude-opus-5-5" }] };
            },
          },
          messages: {
            create: async (body: Record<string, unknown>, opts: Record<string, unknown>) => {
              requests.push({ body, options: opts });
              if (!body["stream"])
                return {
                  model: "claude-sonnet-5",
                  content: [
                    { type: "thinking", text: "hidden" },
                    { type: "text", text: "complete" },
                  ],
                };
              return (async function* () {
                yield { type: "message_start", message: { model: "claude-sonnet-5" } };
                yield {
                  type: "content_block_delta",
                  delta: { type: "thinking_delta", thinking: "secret reasoning" },
                };
                yield {
                  type: "content_block_delta",
                  delta: { type: "text_delta", text: "native" },
                };
                yield { type: "message_delta", delta: { stop_reason: "end_turn" } };
                yield { type: "message_stop" };
              })();
            },
          },
        };
      },
    });
    expect((await service.setKey({ provider: "claude", key: KEY })).ok).toBe(true);
    service.configure({ activeProvider: "claude" });
    const deltas: string[] = [];
    expect(await ask(service, (value) => deltas.push(value))).toMatchObject({
      ok: true,
      provider: "claude",
      model: "claude-sonnet-5",
      text: "native",
    });
    expect(deltas).toEqual(["native"]);
    expect(lists).toEqual([{ limit: 1000 }]);
    expect(options[0]).toMatchObject({
      maxRetries: 0,
      logLevel: "off",
      defaultHeaders: { "anthropic-version": "2026-10-21" },
      fetchOptions: { redirect: "error" },
    });
    expect(requests[0]!.body).toMatchObject({
      model: "claude-opus-5-5",
      stream: true,
      max_tokens: 16000,
      fallbacks: "default",
      messages: [{ role: "user", content: "Hello" }],
    });
    expect(requests[0]!.body["system"]).toContain("Agzos AI");
    expect(requests[0]!.options["headers"]).toEqual({
      "anthropic-beta": "server-side-fallback-2026-07-01",
    });
    expect(
      await service.complete({ user: "JSON please", json: true, model: "claude-older" }),
    ).toMatchObject({ ok: true, text: "complete", provider: "claude", model: "claude-sonnet-5" });
    expect(requests[1]!.body).not.toHaveProperty("fallbacks");
    expect(requests[1]!.options).not.toHaveProperty("headers");
    expect(requests[1]!.body["system"]).toContain("JSON");
  });

  it("reports native stream refusal without rotating or accepting it as a finished answer", async () => {
    let groqRequests = 0;
    const { service } = setup({
      anthropicFactory: () => ({
        models: { list: async () => ({ data: [{ id: "claude-opus-5-5" }] }) },
        messages: {
          create: async () =>
            (async function* () {
              yield {
                type: "content_block_delta",
                delta: { type: "text_delta", text: "incomplete" },
              };
              yield { type: "message_delta", delta: { stop_reason: "refusal" } };
              yield { type: "message_stop" };
            })(),
        },
      }),
      fetch: async (url: string) => {
        if (url.endsWith("/models")) return Response.json({ data: [{ id: "groq-model" }] });
        groqRequests += 1;
        return stream();
      },
    });
    await service.setKey(KEY);
    await service.setKey({ provider: "claude", key: OTHER_KEY });
    service.configure({
      activeProvider: "claude",
      pool: { enabled: true, order: ["claude", "groq"] },
    });
    expect(await ask(service)).toMatchObject({
      ok: false,
      error: "refusal",
      partial: "incomplete",
      provider: "claude",
    });
    expect(groqRequests).toBe(0);
  });
});
