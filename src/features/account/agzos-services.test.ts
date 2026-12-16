import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");

type Item = { slug: string; name: string; [key: string]: unknown };
const rules = require(path.join(root, "electron/agzos-services-rules.cjs")) as {
  parseCatalog(json: unknown): {
    items: Item[];
    flags: Record<string, boolean>;
    notices: { id: number }[];
    version: string;
    dropped: string[];
  };
  displayItem(item: unknown, extra?: unknown): Record<string, unknown>;
  manifestFromCatalog(item: unknown): Record<string, unknown> | null;
  matchServices(input: string, items: Item[]): Item[];
  serviceForApp(items: unknown[], app: { startUrl: string; scope?: string }): string | null;
  createRefreshThrottle(options: { now: () => number }): { allow(key: string): boolean };
};
const { readBytes } = require(path.join(root, "electron/agzos-account.cjs")) as {
  readBytes(response: unknown, maxBytes: number): Promise<Uint8Array | null>;
};
const flagsModule = require(path.join(root, "electron/feature-flags.cjs")) as {
  resolveFlags(input: Record<string, Record<string, boolean>>): Record<string, boolean>;
};
const { createAgzosServices } = require(path.join(root, "electron/agzos-services.cjs")) as {
  createAgzosServices(options: Record<string, unknown>): {
    list(): {
      items: { slug: string; icon: string | null }[];
      fetchedAt: number | null;
      loggedIn: boolean;
    };
    refresh(): Promise<{ ok: boolean; error?: string }>;
    item(slug: string): Record<string, unknown> | null;
    remoteFlags(): Record<string, boolean>;
    stop(): void;
  };
};

const good = (slug: string, extra: Record<string, unknown> = {}) => ({
  slug,
  name: slug.charAt(0).toUpperCase() + slug.slice(1),
  description: "d",
  url: `https://${slug}.example.com/`,
  openMode: "pwa",
  allowPanel: false,
  locked: false,
  position: 1,
  ...extra,
});

describe("parseCatalog", () => {
  it("descarta o item inválido e mantém o resto", () => {
    const parsed = rules.parseCatalog({
      version: '"abc"',
      items: [
        good("office"),
        good("httpsite", { url: "http://x.example.com/" }),
        good("Bad_Slug"),
        good("modo", { openMode: "janela" }),
        good("escopo", { scope: "http://x.example.com/" }),
        good("keyx"),
      ],
      flags: { cast: false, inexistente: true, kiosk: "sim" },
      notices: [
        { id: 1, text: "Oi", placement: "conta" },
        { id: 2, text: "Ruim", link: "http://x", placement: "conta" },
      ],
    });
    expect(parsed.items.map((item) => item.slug)).toEqual(["office", "keyx"]);
    expect(parsed.dropped).toEqual(expect.arrayContaining(["httpsite", "modo", "escopo", "?"]));
    expect(parsed.flags).toEqual({ cast: false });
    expect(parsed.notices.map((notice) => notice.id)).toEqual([1]);
    expect(parsed.version).toBe('"abc"');
    expect(rules.parseCatalog({ version: "x".repeat(65) }).version).toBe("");
    expect(rules.parseCatalog({ version: 3 }).version).toBe("");
  });

  it("item bloqueado não leva endereço", () => {
    const parsed = rules.parseCatalog({ items: [good("pro", { locked: true })] });
    expect(parsed.items[0]?.["url"]).toBeUndefined();
  });
});

describe("resolveFlags com a camada do CMS", () => {
  it("usuário vence o CMS, CMS vence o código, env vence tudo", () => {
    expect(
      flagsModule.resolveFlags({ remote: { cast: false }, user: { cast: true } })["cast"],
    ).toBe(true);
    expect(flagsModule.resolveFlags({ remote: { kiosk: true } })["kiosk"]).toBe(true);
    expect(flagsModule.resolveFlags({ remote: { cast: false } })["cast"]).toBe(false);
    expect(
      flagsModule.resolveFlags({
        remote: { cast: false },
        user: { cast: true },
        env: { cast: false },
      })["cast"],
    ).toBe(false);
    expect(flagsModule.resolveFlags({})["agzos_services"]).toBe(true);
  });
});

function setup(extra: Record<string, unknown> = {}, initialEmail = "a@x.com") {
  const meta = new Map<string, unknown>();
  const state = { loggedIn: true, email: initialEmail };
  const calls: { headers?: Record<string, string> }[] = [];
  let reply: { ok: boolean; status?: number; data?: unknown; etag?: string; error?: string } = {
    ok: true,
    status: 200,
    etag: '"e1"',
    data: {
      version: 1,
      items: [good("office", { iconEtag: "ic1" })],
      flags: { cast: false },
      notices: [],
    },
  };
  const onChange = vi.fn();
  let clock = 1000;
  const fetchIcon = vi.fn(async () => "data:image/png;base64,AAAA");
  const service = createAgzosServices({
    account: {
      state: () => state,
      authedRequest: async (
        _m: string,
        _r: string,
        options: { headers?: Record<string, string> },
      ) => {
        calls.push(options);
        return reply;
      },
    },
    database: {
      getMeta: (key: string) => meta.get(key),
      setMeta: (key: string, value: unknown) => meta.set(key, value),
    },
    fetchIcon,
    now: () => clock,
    onChange,
    intervalMs: 0,
    log: () => {},
    ...extra,
  });
  return {
    service,
    state,
    calls,
    onChange,
    fetchIcon,
    tick: (to: number) => (clock = to),
    setReply: (next: typeof reply) => (reply = next),
  };
}

describe("serviço do catálogo", () => {
  it("200 grava o cache, baixa o ícone e avisa", async () => {
    const t = setup();
    expect(await t.service.refresh()).toEqual({ ok: true });
    expect(t.onChange).toHaveBeenCalledWith({ flags: true });
    const list = t.service.list();
    expect(list.items[0]).toMatchObject({ slug: "office", icon: "data:image/png;base64,AAAA" });
    expect(list.fetchedAt).toBe(1000);
    expect(t.service.remoteFlags()).toEqual({ cast: false });
    expect(t.service.item("office")?.["url"]).toBe("https://office.example.com/");
  });

  it("flag desligada pelo usuário: não busca catálogo nem ícone", async () => {
    let on = false;
    const t = setup({ enabled: () => on });
    expect(await t.service.refresh()).toEqual({ ok: false, error: "disabled" });
    expect(t.calls.length).toBe(0);
    expect(t.fetchIcon).not.toHaveBeenCalled();
    on = true;
    expect(await t.service.refresh()).toEqual({ ok: true });
    expect(t.calls.length).toBe(1);
  });

  it("304 mantém o catálogo e manda If-None-Match", async () => {
    const t = setup();
    await t.service.refresh();
    t.onChange.mockClear();
    t.tick(2000);
    t.setReply({ ok: true, status: 304, data: {} });
    expect(await t.service.refresh()).toEqual({ ok: true });
    expect(t.calls[1]?.headers).toEqual({ "If-None-Match": '"e1"' });
    expect(t.service.list().items).toHaveLength(1);
    expect(t.onChange).toHaveBeenCalledWith({ flags: false });
  });

  it("erro de rede mantém o cache e o fetchedAt antigo", async () => {
    const t = setup();
    await t.service.refresh();
    t.tick(5000);
    t.setReply({ ok: false, status: 0, error: "offline" });
    const result = await t.service.refresh();
    expect(result.ok).toBe(false);
    expect(t.service.list().items).toHaveLength(1);
    expect(t.service.list().fetchedAt).toBe(1000);
  });

  it("outra conta não vê o cache e logout esvazia a lista", async () => {
    const t = setup();
    await t.service.refresh();
    t.state.email = "b@x.com";
    expect(t.service.list().items).toEqual([]);
    expect(t.service.remoteFlags()).toEqual({});
    t.state.email = "a@x.com";
    expect(t.service.list().items).toHaveLength(1);
    t.state.loggedIn = false;
    expect(t.service.list()).toMatchObject({ items: [], loggedIn: false });
    expect((await t.service.refresh()).ok).toBe(false);
  });

  it("304 avisa a casca para atualizar o 'Atualizado há X'", async () => {
    const t = setup();
    await t.service.refresh();
    t.onChange.mockClear();
    t.tick(3000);
    t.setReply({ ok: true, status: 304, data: {} });
    await t.service.refresh();
    expect(t.onChange).toHaveBeenCalledWith({ flags: false });
    expect(t.service.list().fetchedAt).toBe(3000);
  });

  it("refresh em andamento de outra conta não deixa a nova sem catálogo", async () => {
    const meta = new Map<string, unknown>();
    const state = { loggedIn: true, email: "a@x.com" };
    const release: (() => void)[] = [];
    const seen: string[] = [];
    const service = createAgzosServices({
      account: {
        state: () => state,
        authedRequest: async () => {
          const who = state.email;
          seen.push(who);
          if (who === "a@x.com") await new Promise<void>((resolve) => release.push(resolve));
          return {
            ok: true,
            status: 200,
            etag: `"${who}"`,
            data: {
              version: 1,
              items: [good(who === "a@x.com" ? "alfa" : "beta")],
              flags: {},
              notices: [],
            },
          };
        },
      },
      database: {
        getMeta: (k: string) => meta.get(k),
        setMeta: (k: string, v: unknown) => meta.set(k, v),
      },
      intervalMs: 0,
      log: () => {},
    });
    const first = service.refresh();
    await Promise.resolve();
    state.email = "b@x.com";
    const second = service.refresh();
    release.forEach((resolve) => resolve());
    await first;
    expect(await second).toEqual({ ok: true });
    expect(service.list().items.map((item) => item.slug)).toEqual(["beta"]);
    expect(seen).toContain("b@x.com");
  });

  it("não baixa de novo um ícone com o mesmo etag", async () => {
    const t = setup();
    await t.service.refresh();
    t.setReply({
      ok: true,
      status: 200,
      etag: '"e2"',
      data: { version: 2, items: [good("office", { iconEtag: "ic1" })], flags: {}, notices: [] },
    });
    await t.service.refresh();
    expect(t.fetchIcon).toHaveBeenCalledTimes(1);
    expect(t.service.list().items[0]?.icon).toBe("data:image/png;base64,AAAA");
  });
});

describe("serviceForApp", () => {
  const items = [
    good("office", {
      url: "https://office.example.com/app/",
      scope: "https://office.example.com/app/",
    }),
    good("wide", { url: "https://office.example.com/" }),
    good("pro", { url: "https://pro.example.com/", locked: true }),
    good("dup1", { url: "https://d.example.com/" }),
    good("dup2", { url: "https://d.example.com/" }),
  ];
  it("mesma origem e escopo; prefere o escopo mais longo", () => {
    expect(
      rules.serviceForApp(items, {
        startUrl: "https://office.example.com/app/home",
        scope: "https://office.example.com/app/",
      }),
    ).toBe("office");
    expect(rules.serviceForApp(items, { startUrl: "https://office.example.com/x" })).toBe("wide");
    expect(
      rules.serviceForApp(items, {
        startUrl: "https://office.example.com/",
        scope: "https://office.example.com/",
      }),
    ).toBe("office");
  });
  it("recusa host irmão, bloqueado, sem casar e empate", () => {
    expect(rules.serviceForApp(items, { startUrl: "https://sub.office.example.com/" })).toBeNull();
    expect(rules.serviceForApp(items, { startUrl: "https://pro.example.com/" })).toBeNull();
    expect(rules.serviceForApp(items, { startUrl: "https://other.com/" })).toBeNull();
    expect(rules.serviceForApp(items, { startUrl: "https://d.example.com/" })).toBeNull();
    expect(rules.serviceForApp(items, { startUrl: "lixo" })).toBeNull();
  });
});

describe("matchServices e manifesto", () => {
  const items = [
    { slug: "office", name: "Office" },
    { slug: "agzos-wiki", name: "Wiki Agzos" },
    { slug: "agzos-key", name: "Chaves" },
    { slug: "agzos-flix", name: "Flix" },
    { slug: "agzos-bundle", name: "Bundle" },
  ];
  it("começo do nome ou do slug, sem acento, até 3", () => {
    expect(rules.matchServices("OFF", items).map((i) => i.slug)).toEqual(["office"]);
    expect(rules.matchServices("chavés", items).map((i) => i.slug)).toEqual(["agzos-key"]);
    expect(rules.matchServices("agzos", items)).toHaveLength(3);
    expect(rules.matchServices("", items)).toEqual([]);
  });

  it("manifesto do catálogo", () => {
    const manifest = rules.manifestFromCatalog({
      ...good("office"),
      icon: "data:image/png;base64,AAAA",
    });
    expect(manifest).toMatchObject({
      name: "Office",
      start_url: "https://office.example.com/",
      scope: "https://office.example.com/",
      agzosService: "office",
    });
    expect(rules.manifestFromCatalog({ ...good("pro"), locked: true, url: undefined })).toBeNull();
    expect(rules.displayItem(good("office"), { installed: true })).toMatchObject({
      installed: true,
      hasExtension: false,
    });
  });
});

describe("limite de buscas e de tamanho", () => {
  it("uma busca de rede a cada 30 s por conta", () => {
    let clock = 0;
    const throttle = rules.createRefreshThrottle({ now: () => clock });
    expect(throttle.allow("a@x.com")).toBe(true);
    clock = 29_000;
    expect(throttle.allow("a@x.com")).toBe(false);
    clock = 30_000;
    expect(throttle.allow("a@x.com")).toBe(true);
    expect(throttle.allow("b@x.com")).toBe(true);
    expect(throttle.allow("a@x.com")).toBe(true);
  });

  const streamOf = (chunks: number[], length?: number) => ({
    headers: {
      get: (name: string) => (name === "content-length" && length ? String(length) : null),
    },
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const size of chunks) controller.enqueue(new Uint8Array(size));
        controller.close();
      },
    }),
  });

  it("readBytes recusa pelo Content-Length e pelo corpo lido", async () => {
    expect(await readBytes(streamOf([10], 999), 100)).toBeNull();
    expect(await readBytes(streamOf([60, 60]), 100)).toBeNull();
    expect((await readBytes(streamOf([60, 30]), 100))?.length).toBe(90);
  });
});

describe("lista de flags do servidor", () => {
  it("tem exatamente os nomes de FLAG_NAMES do navegador", () => {
    const text = fs.readFileSync(path.join(root, "services/accounts/src/catalog.ts"), "utf8");
    const block = /FLAG_NAMES: readonly string\[\] = \[([\s\S]*?)\];/.exec(text)?.[1] ?? "";
    const server = [...block.matchAll(/"([a-z0-9_]+)"/g)].map((match) => match[1]);
    const browser = (
      require(path.join(root, "electron/feature-flags.cjs")) as { FLAG_NAMES: string[] }
    ).FLAG_NAMES;
    expect([...server].sort()).toEqual([...browser].sort());
  });
});
