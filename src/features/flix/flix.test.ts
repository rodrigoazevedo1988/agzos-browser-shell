import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
type Target = { url?: string; via?: string; error?: string };
type Service = {
  status: () => { configured: boolean; baseUrl: string | null; hasToken: boolean };
  configure: (payload: unknown) => Promise<Record<string, unknown>>;
  clear: () => unknown;
  test: () => Promise<Record<string, unknown>>;
  send: (options: Record<string, unknown>) => Promise<Record<string, unknown>>;
};
const flix = require("../../../electron/flix.cjs") as {
  validateBaseUrl: (value: unknown) => string | null;
  validateToken: (value: unknown) => string | null;
  scopedCookies: (cookies: unknown[], url: string) => string | null;
  chooseTarget: (options: Record<string, unknown>) => Target;
  parseIpcPayload: (kind: string, payload: unknown) => Record<string, unknown> | null;
  createFlix: (options: Record<string, unknown>) => Service;
};
type Call = {
  url: string;
  init: { method: string; headers: Record<string, string>; body: string };
};

const cookie = (domain: string, name: string, extra: Record<string, unknown> = {}) => ({
  domain,
  name,
  value: `v-${name}`,
  path: "/",
  secure: true,
  hostOnly: !domain.startsWith("."),
  ...extra,
});

describe("validateBaseUrl", () => {
  it.each([
    ["https://flix.rsolutionsbr.com", "https://flix.rsolutionsbr.com"],
    ["  https://flix.exemplo.com/  ", "https://flix.exemplo.com"],
    ["https://exemplo.com/flix/", "https://exemplo.com/flix"],
    ["http://localhost:8000", "http://localhost:8000"],
    ["http://127.0.0.1:8000/", "http://127.0.0.1:8000"],
  ])("aceita %s", (input, expected) => {
    expect(flix.validateBaseUrl(input)).toBe(expected);
  });

  it.each([
    "http://flix.exemplo.com",
    "ftp://flix.exemplo.com",
    "https://user:pass@flix.exemplo.com",
    "https://flix.exemplo.com/?a=1",
    "https://flix.exemplo.com/#x",
    "flix.exemplo.com",
    "",
    "https://a b.com",
  ])("recusa %s", (input) => {
    expect(flix.validateBaseUrl(input)).toBeNull();
  });

  it("recusa o que não é texto", () => {
    expect(flix.validateBaseUrl(42 as unknown as string)).toBeNull();
  });
});

describe("validateToken", () => {
  it("só aceita flx_", () => {
    expect(flix.validateToken(" flx_abcdEF123-_ ")).toBe("flx_abcdEF123-_");
    expect(flix.validateToken("gsk_abcdef")).toBeNull();
    expect(flix.validateToken("flx_")).toBeNull();
    expect(flix.validateToken("flx_a b c d")).toBeNull();
    expect(flix.validateToken(null as unknown as string)).toBeNull();
  });
});

describe("scopedCookies", () => {
  const jar = [
    cookie(".youtube.com", "SID", { httpOnly: true }),
    cookie("www.youtube.com", "PREF"),
    cookie(".google.com", "SAPISID"),
    cookie(".doubleclick.net", "IDE"),
    cookie(".notyoutube.com", "evil"),
    cookie(".x.com", "auth_token"),
  ];

  it("envia só o domínio registrável do endereço", () => {
    const text = flix.scopedCookies(jar, "https://www.youtube.com/watch?v=1") ?? "";
    expect(text).toContain("SID");
    expect(text).toContain("PREF");
    expect(text).toContain("#HttpOnly_.youtube.com");
    expect(text).not.toContain("SAPISID");
    expect(text).not.toContain("IDE");
    expect(text).not.toContain("evil");
    expect(text).not.toContain("auth_token");
  });

  it("youtu.be usa os cookies do youtube.com", () => {
    expect(flix.scopedCookies(jar, "https://youtu.be/abc")).toContain("SID");
  });

  it("twitter.com e x.com se equivalem", () => {
    const text = flix.scopedCookies(jar, "https://twitter.com/u/status/1") ?? "";
    expect(text).toContain("auth_token");
    expect(text).not.toContain("SID");
  });

  it("sem cookie do site devolve null", () => {
    expect(flix.scopedCookies(jar, "https://vimeo.com/1")).toBeNull();
    expect(flix.scopedCookies([], "https://vimeo.com/1")).toBeNull();
    expect(flix.scopedCookies(jar, "not a url")).toBeNull();
  });

  it("formato Netscape com os campos separados por tab", () => {
    const text = flix.scopedCookies([cookie(".vimeo.com", "a")], "https://vimeo.com/1") ?? "";
    expect(text.startsWith("# Netscape HTTP Cookie File")).toBe(true);
    expect(
      text
        .split("\n")
        .find((line: string) => line.includes("\ta\t"))
        ?.split("\t"),
    ).toHaveLength(7);
  });
});

describe("chooseTarget", () => {
  const candidates = [
    { url: "https://cdn.exemplo.com/v/master.m3u8", kind: "hls", source: "net", at: 1 },
    { url: "https://cdn.exemplo.com/seg.ts", kind: "video", source: "net", at: 2 },
  ];

  it("página conhecida vai direto, sem olhar o sniffer", () => {
    expect(
      flix.chooseTarget({ mode: "page", pageUrl: "https://www.youtube.com/watch?v=1", candidates }),
    ).toEqual({ url: "https://www.youtube.com/watch?v=1", via: "page" });
  });

  it("página desconhecida com m3u8 usa o candidato", () => {
    const target = flix.chooseTarget({
      mode: "page",
      pageUrl: "https://site.exemplo.com/filme",
      candidates,
    });
    expect(target).toEqual({ url: "https://cdn.exemplo.com/v/master.m3u8", via: "sniffed" });
  });

  it("página desconhecida sem candidato envia a página", () => {
    expect(flix.chooseTarget({ mode: "page", pageUrl: "https://site.exemplo.com/filme" })).toEqual({
      url: "https://site.exemplo.com/filme",
      via: "page",
    });
  });

  it("áudio solto não vira candidato", () => {
    const target = flix.chooseTarget({
      mode: "page",
      pageUrl: "https://site.exemplo.com/",
      candidates: [{ url: "https://cdn.exemplo.com/a.mp3", kind: "audio", source: "net" }],
    });
    expect(target.via).toBe("page");
  });

  it("link usa o link; sem link é erro", () => {
    expect(flix.chooseTarget({ mode: "link", linkUrl: "https://vimeo.com/1" })).toEqual({
      url: "https://vimeo.com/1",
      via: "link",
    });
    expect(flix.chooseTarget({ mode: "link", linkUrl: "javascript:alert(1)" })).toEqual({
      error: "url",
    });
  });

  it("vídeo: endereço direto, ou a página quando é blob:", () => {
    expect(
      flix.chooseTarget({
        mode: "media",
        pageUrl: "https://site.exemplo.com/p",
        srcUrl: "https://cdn.exemplo.com/a.mp4",
      }),
    ).toEqual({ url: "https://cdn.exemplo.com/a.mp4", via: "media" });
    expect(
      flix.chooseTarget({
        mode: "media",
        pageUrl: "https://site.exemplo.com/p",
        srcUrl: "blob:https://site.exemplo.com/xyz",
      }),
    ).toEqual({ url: "https://site.exemplo.com/p", via: "page" });
  });

  it("modo inválido e página que não é web", () => {
    expect(flix.chooseTarget({ mode: "x" })).toEqual({ error: "mode" });
    expect(flix.chooseTarget({ mode: "page", pageUrl: "agzos://downloads" })).toEqual({
      error: "url",
    });
  });
});

describe("parseIpcPayload", () => {
  it("send", () => {
    expect(flix.parseIpcPayload("send", { mode: "page", tabId: 3 })).toEqual({
      mode: "page",
      url: undefined,
      tabId: 3,
    });
    expect(flix.parseIpcPayload("send", { mode: "evil" })).toBeNull();
    expect(flix.parseIpcPayload("send", { mode: "page", tabId: "3" })).toBeNull();
    expect(flix.parseIpcPayload("send", { mode: "page", extra: 1 })).toBeNull();
    expect(flix.parseIpcPayload("send", null)).toBeNull();
    expect(flix.parseIpcPayload("send", [])).toBeNull();
  });
  it("configure e job", () => {
    expect(flix.parseIpcPayload("configure", { baseUrl: "a", token: "b" })).toEqual({
      baseUrl: "a",
      token: "b",
    });
    expect(flix.parseIpcPayload("configure", { baseUrl: "a" })).toBeNull();
    expect(flix.parseIpcPayload("job", { id: "abc-123" })).toEqual({ id: "abc-123" });
    expect(flix.parseIpcPayload("job", { id: "../x" })).toBeNull();
    expect(flix.parseIpcPayload("nope", {})).toBeNull();
  });
});

describe("createFlix", () => {
  function setup(options: { encryption?: boolean; responses?: Array<[number, unknown]> } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-flix-"));
    const meta = new Map<string, unknown>();
    const events: Array<[string, unknown]> = [];
    const responses = [...(options.responses ?? [])];
    const calls: Call[] = [];
    const safeStorage = {
      isEncryptionAvailable: () => options.encryption !== false,
      encryptString: (text: string) => Buffer.from(`enc:${text}`),
      decryptString: (buffer: Buffer) => buffer.toString().replace(/^enc:/, ""),
    };
    const fetch = vi.fn(async (url: string, init: Call["init"]) => {
      calls.push({ url, init });
      const [status, body] = responses.shift() ?? [200, {}];
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    });
    const service = flix.createFlix({
      userDataDir: dir,
      safeStorage,
      fetch,
      getMeta: (key: string) => (meta.get(key) as string) ?? null,
      setMeta: (key: string, value: unknown) => void meta.set(key, value),
      emit: (channel: string, payload: unknown) => void events.push([channel, payload]),
      cookiesOf: async () => [cookie(".vimeo.com", "sess"), cookie(".google.com", "g")],
      mediaOf: async () => [],
      sleep: async () => {},
      pollInterval: 1,
    });
    const contents = { getURL: () => "https://vimeo.com/123" };
    return { dir, meta, events, calls, service, contents };
  }

  const good = { baseUrl: "https://flix.exemplo.com/", token: "flx_segredo123" };

  it("guarda o token cifrado e nunca o devolve", async () => {
    const { dir, service, meta, events } = setup();
    const result = await service.configure(good);
    expect(result["ok"]).toBe(true);
    expect(JSON.stringify(result)).not.toContain("segredo");
    expect(JSON.stringify(service.status())).not.toContain("segredo");
    expect(meta.get("flixBaseUrl")).toBe("https://flix.exemplo.com");
    expect(fs.readFileSync(path.join(dir, "flix-token.bin")).toString()).toContain("enc:");
    expect(service.status().configured).toBe(true);
    expect(events.at(-1)?.[0]).toBe("agzos:flix-state");
    expect(JSON.stringify(events)).not.toContain("segredo");
  });

  it("recusa sem cofre do sistema, token ruim e endereço http", async () => {
    const noKeyring = setup({ encryption: false });
    expect(await noKeyring.service.configure(good)).toMatchObject({ ok: false, error: "insecure" });
    expect(fs.existsSync(path.join(noKeyring.dir, "flix-token.bin"))).toBe(false);
    const { service } = setup();
    expect(await service.configure({ ...good, token: "gsk_x" })).toMatchObject({ error: "token" });
    expect(await service.configure({ ...good, baseUrl: "http://flix.exemplo.com" })).toMatchObject({
      error: "base-url",
    });
  });

  it("desconectar apaga token e endereço", async () => {
    const { dir, service } = setup();
    await service.configure(good);
    service.clear();
    expect(fs.existsSync(path.join(dir, "flix-token.bin"))).toBe(false);
    expect(service.status()).toMatchObject({ configured: false, baseUrl: null, hasToken: false });
  });

  it("send: POST com Bearer e só os cookies do domínio, depois acompanha até o fim", async () => {
    const { service, calls, events, contents } = setup({
      responses: [
        [202, { id: "job1", name: "Filme", status: "running" }],
        [200, { id: "job1", status: "running" }],
        [
          200,
          { id: "job1", status: "done", name: "Filme", files: [{ id: "f", name: "Filme.mp4" }] },
        ],
      ],
    });
    await service.configure(good);
    const result = await service.send({ mode: "page", contents });
    expect(result).toMatchObject({ ok: true, id: "job1", cookies: true });
    const first = calls[0] as Call;
    expect(first.url).toBe("https://flix.exemplo.com/api/imports");
    expect(first.init.method).toBe("POST");
    expect(first.init.headers["Authorization"]).toBe("Bearer flx_segredo123");
    const body = JSON.parse(first.init.body);
    expect(body.url).toBe("https://vimeo.com/123");
    expect(body.cookies).toContain("sess");
    expect(body.cookies).not.toContain("\tg\t");
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    await vi.waitFor(() =>
      expect(events.map((event) => (event[1] as { text?: string }).text)).toContain(
        "✅ No Flix: Filme",
      ),
    );
    expect((calls[2] as Call).url).toBe("https://flix.exemplo.com/api/imports/job1");
  });

  it("send: erros da API viram aviso em português", async () => {
    const unauthorized = setup({ responses: [[401, { detail: "x" }]] });
    await unauthorized.service.configure(good);
    expect(
      await unauthorized.service.send({ mode: "page", contents: unauthorized.contents }),
    ).toMatchObject({
      ok: false,
      error: "unauthorized",
    });
    const invalid = setup({
      responses: [[422, { detail: "Álbum do Google Fotos não é suportado." }]],
    });
    await invalid.service.configure(good);
    const result = await invalid.service.send({ mode: "page", contents: invalid.contents });
    expect(result).toMatchObject({ ok: false, error: "invalid" });
    expect(invalid.events.at(-1)?.[1]).toEqual({
      text: "⚠️ Álbum do Google Fotos não é suportado.",
      kind: "warn",
    });
  });

  it("send sem configurar", async () => {
    const { service, contents } = setup();
    expect(await service.send({ mode: "page", contents })).toMatchObject({
      ok: false,
      error: "not-configured",
    });
  });

  it("falha de importação mostra o detalhe", async () => {
    const { service, events, contents } = setup({
      responses: [
        [202, { id: "j2", status: "running" }],
        [200, { id: "j2", status: "failed", detail: "Login necessário." }],
      ],
    });
    await service.configure(good);
    await service.send({ mode: "page", contents });
    await vi.waitFor(() =>
      expect(events.map((event) => (event[1] as { text?: string }).text)).toContain(
        "⚠️ Login necessário.",
      ),
    );
  });

  it("test chama GET /api/imports?limit=1", async () => {
    const { service, calls } = setup({ responses: [[200, []]] });
    await service.configure(good);
    expect(await service.test()).toEqual({ ok: true });
    expect((calls[0] as Call).url).toBe("https://flix.exemplo.com/api/imports?limit=1");
    expect((calls[0] as Call).init.method).toBe("GET");
  });
});
