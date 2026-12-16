import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeCrx, makeZip } from "@/features/extensions/crx-fixtures";

// 5.5.8: abrir e instalar Serviços Agzos (app sem manifesto, extensão por URL).
const require = createRequire(import.meta.url);
const electronDir = path.join(process.cwd(), "electron");

type Json = Record<string, unknown>;
type Rec = { id: string; scope: string; agzosService?: string } & Json;
const pwa = require(path.join(electronDir, "pwa.cjs")) as {
  appIdOf(id: string): string;
  parseApps(value: unknown): Rec[];
  recordFromCatalog(item: unknown, now?: number): Rec | null;
  hasManifestLink(html: string): boolean;
};
const rules = require(path.join(electronDir, "agzos-services-rules.cjs")) as {
  manifestFromCatalog(item: unknown): Json | null;
};
const crx = require(path.join(electronDir, "crx.cjs")) as {
  extensionIdOfKey(key: Buffer): string;
  parseCrx(buffer: Buffer, expectedId?: string | null): { zip: Buffer; publicKey: string };
  isSafeHttps(value: string): boolean;
  readBodyLimited(
    response: unknown,
    max: number,
    options?: { truncate?: boolean },
  ): Promise<Buffer>;
};
const extensions = require(path.join(electronDir, "extensions.cjs")) as {
  createExtensions(deps: object): {
    installFromCrxUrl(url: string): Promise<{ ok: boolean; error?: string; id?: string }>;
    checkUpdates(): Promise<number>;
    list(): { id: string | null; name: string; loaded: boolean; source: string }[];
  };
};

const item = {
  slug: "talkie",
  name: "Agzos Talkie",
  url: "https://agzosagency.com.br/talkie/",
  scope: "https://agzosagency.com.br/talkie/",
  locked: false,
};

describe("app sem manifesto", () => {
  it("manifestFromCatalog e recordFromCatalog concordam em start, scope e display", () => {
    const manifest = rules.manifestFromCatalog(item)!;
    const record = pwa.recordFromCatalog(item, 5)!;
    expect(manifest).toMatchObject({
      start_url: item.url,
      scope: item.scope,
      display: "standalone",
    });
    expect(record).toMatchObject({
      name: "Agzos Talkie",
      startUrl: item.url,
      scope: item.scope,
      origin: "https://agzosagency.com.br",
      display: "standalone",
      agzosService: "talkie",
      installedAt: 5,
    });
    expect(record.id).toBe(pwa.appIdOf(item.url));
    expect(pwa.recordFromCatalog(item, 9)!.id).toBe(record.id);
  });

  it("escopo de outra origem ou que não contém a URL cai no padrão; http e bloqueado recusam", () => {
    expect(pwa.recordFromCatalog({ ...item, scope: "https://outro.example/" })!.scope).toBe(
      item.scope,
    );
    expect(
      pwa.recordFromCatalog({ ...item, scope: "https://agzosagency.com.br/wiki/" })!.scope,
    ).toBe(item.scope);
    expect(pwa.recordFromCatalog({ ...item, url: "http://x.example/" })).toBeNull();
    expect(pwa.recordFromCatalog({ ...item, locked: true })).toBeNull();
    expect(pwa.recordFromCatalog({ ...item, slug: "Ruim!" })).toBeNull();
  });

  it("parseApps mantém agzosService válido e descarta o inválido", () => {
    const base = pwa.recordFromCatalog(item)!;
    const [ok] = pwa.parseApps([base]);
    expect(ok!.agzosService).toBe("talkie");
    const [bad] = pwa.parseApps([{ ...base, agzosService: "../x" }]);
    expect(bad).toBeDefined();
    expect("agzosService" in bad!).toBe(false);
    const [none] = pwa.parseApps([{ ...base, agzosService: 7 }]);
    expect("agzosService" in none!).toBe(false);
  });

  it("hasManifestLink acha o link só em tags link com rel manifest", () => {
    expect(pwa.hasManifestLink('<head><link rel="manifest" href="/m.json"></head>')).toBe(true);
    expect(pwa.hasManifestLink("<link href=/m.json rel='Manifest'>")).toBe(true);
    expect(pwa.hasManifestLink('<link rel="icon" href="/manifest.png">')).toBe(false);
    expect(pwa.hasManifestLink("<p>rel=manifest</p>")).toBe(false);
  });
});

describe("installFromCrxUrl", () => {
  const key = Buffer.from("autor-do-servico");
  const GOOGLE = Buffer.from("chave-do-google");
  const zip = makeZip([
    {
      name: "manifest.json",
      data: Buffer.from(JSON.stringify({ manifest_version: 3, name: "Ext", version: "1" })),
    },
  ]);
  function make(download: (url: string) => Promise<Buffer>) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-svcext-"));
    const loaded = new Map<string, string>();
    let saved: unknown = [];
    const manager = extensions.createExtensions({
      ses: {
        extensions: {
          loadExtension: vi.fn(async (dir: string) => {
            const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
            const id = crx.extensionIdOfKey(Buffer.from(manifest.key, "base64"));
            loaded.set(id, dir);
            return { id };
          }),
          removeExtension: (id: string) => loaded.delete(id),
          getExtension: (id: string) => (loaded.has(id) ? { id } : null),
        },
      },
      fs,
      store: { get: () => saved, set: (list: unknown) => (saved = list) },
      download,
      extensionsDir: path.join(root, "Extensions"),
      chromeVersion: "144.0.0.0",
    });
    return { manager, root };
  }

  it("recusa http:, URL inválida e pacote sem prova", async () => {
    const download = vi.fn(async () => makeCrx(zip, GOOGLE));
    const { manager, root } = make(download);
    await expect(manager.installFromCrxUrl("http://x.example/a.crx")).resolves.toEqual({
      ok: false,
      error: "url",
    });
    await expect(manager.installFromCrxUrl("não é url")).resolves.toEqual({
      ok: false,
      error: "url",
    });
    expect(download).not.toHaveBeenCalled();
    // Sem prova alguma no cabeçalho, recusa.
    const none = Buffer.concat([Buffer.from("Cr24"), Buffer.alloc(8), zip]);
    none.writeUInt32LE(3, 4);
    none.writeUInt32LE(0, 8);
    download.mockResolvedValueOnce(none);
    await expect(manager.installFromCrxUrl("https://x.example/b.crx")).resolves.toEqual({
      ok: false,
      error: "proof",
    });
    expect(manager.list()).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("instala pacote https com chave de autor e repete como já instalado", async () => {
    const { manager, root } = make(async () => makeCrx(zip, key));
    const first = await manager.installFromCrxUrl("https://x.example/a.crx");
    expect(first).toMatchObject({ ok: true, id: crx.extensionIdOfKey(key) });
    expect(manager.list().map((entry) => entry.loaded)).toEqual([true]);
    await expect(manager.installFromCrxUrl("https://x.example/a.crx")).resolves.toEqual({
      ok: false,
      error: "exists",
    });
    fs.rmSync(root, { recursive: true, force: true });
  });
});

const varint = (value: number) => {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>>= 7;
  }
  bytes.push(rest);
  return Buffer.from(bytes);
};
const field = (number: number, data: Buffer) =>
  Buffer.concat([varint(number * 8 + 2), varint(data.length), data]);

/** CRX3 com provas na ordem dada e, opcionalmente, signed_header_data.crx_id. */
function crx3(zip: Buffer, keys: Buffer[], crxId?: Buffer) {
  const parts = keys.map((key) => field(2, field(1, key)));
  if (crxId) parts.push(field(10000, field(1, crxId)));
  const header = Buffer.concat(parts);
  const head = Buffer.alloc(12);
  head.write("Cr24", 0, "latin1");
  head.writeUInt32LE(3, 4);
  head.writeUInt32LE(header.length, 8);
  return Buffer.concat([head, header, zip]);
}
const idBytes = (id: string) =>
  Buffer.from(
    [...id].reduce<number[]>((acc, ch, i) => {
      if (i % 2 === 0) acc.push((ch.charCodeAt(0) - 97) << 4);
      else acc[acc.length - 1]! |= ch.charCodeAt(0) - 97;
      return acc;
    }, []),
  );

describe("parseCrx sem id esperado (pacote de endereço próprio)", () => {
  const google = Buffer.from("chave-do-google");
  const author = Buffer.from("chave-do-autor");
  const zip = Buffer.from("zip-de-teste-com-tamanho");
  it("vale a chave cujo id é o crx_id, mesmo sendo a segunda", () => {
    const parsed = crx.parseCrx(
      crx3(zip, [google, author], idBytes(crx.extensionIdOfKey(author))),
      null,
    );
    expect(parsed.publicKey).toBe(author.toString("base64"));
  });
  it("crx_id que não casa com nenhuma chave: proof", () => {
    expect(() =>
      crx.parseCrx(
        crx3(zip, [google, author], idBytes(crx.extensionIdOfKey(Buffer.from("x")))),
        null,
      ),
    ).toThrow("proof");
  });
  it("sem crx_id e duas chaves: proof; com uma só: ela", () => {
    expect(() => crx.parseCrx(crx3(zip, [google, author]), null)).toThrow("proof");
    expect(crx.parseCrx(crx3(zip, [author]), null).publicKey).toBe(author.toString("base64"));
  });
  it("sem nenhuma chave: proof", () => {
    expect(() => crx.parseCrx(crx3(zip, []), null)).toThrow("proof");
  });
});

describe("guardas de download", () => {
  it("isSafeHttps só aceita https sem credenciais", () => {
    expect(crx.isSafeHttps("https://x.example/a.crx")).toBe(true);
    expect(crx.isSafeHttps("http://x.example/a.crx")).toBe(false);
    expect(crx.isSafeHttps("https://u:p@x.example/")).toBe(false);
    expect(crx.isSafeHttps("lixo")).toBe(false);
  });
  const stream = (chunks: number[]) =>
    new Response(
      new ReadableStream({
        start(controller) {
          for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(65));
          controller.close();
        },
      }),
    );
  it("readBodyLimited recusa acima do limite e corta quando truncate", async () => {
    await expect(crx.readBodyLimited(stream([600, 600]), 1000)).rejects.toThrow("toolarge");
    expect((await crx.readBodyLimited(stream([600, 600]), 1000, { truncate: true })).length).toBe(
      1000,
    );
    expect((await crx.readBodyLimited(stream([10, 20]), 1000)).length).toBe(30);
  });
});

describe("extensão por URL", () => {
  it("grava source url e a checagem de atualização a ignora", async () => {
    const key = Buffer.from("autor-update");
    const zip = makeZip([
      {
        name: "manifest.json",
        data: Buffer.from(
          JSON.stringify({
            manifest_version: 3,
            name: "U",
            version: "1",
            update_url: "https://x.example/up.xml",
          }),
        ),
      },
    ]);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-svcext-"));
    const loaded = new Set<string>();
    const fetchText = vi.fn(async () => "");
    const manager = extensions.createExtensions({
      ses: {
        extensions: {
          loadExtension: async (dir: string) => {
            const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
            const id = crx.extensionIdOfKey(Buffer.from(m.key, "base64"));
            loaded.add(id);
            return { id };
          },
          removeExtension: () => {},
          getExtension: () => ({}),
        },
      },
      fs,
      store: { get: () => [], set: () => {} },
      download: async () => makeCrx(zip, key),
      fetchText,
      extensionsDir: path.join(root, "Extensions"),
      chromeVersion: "144.0.0.0",
    });
    await expect(manager.installFromCrxUrl("https://x.example/a.crx")).resolves.toMatchObject({
      ok: true,
    });
    expect(manager.list()[0]!.source).toBe("url");
    await expect(manager.checkUpdates()).resolves.toBe(0);
    expect(fetchText).not.toHaveBeenCalled();
    fs.rmSync(root, { recursive: true, force: true });
  });
});
