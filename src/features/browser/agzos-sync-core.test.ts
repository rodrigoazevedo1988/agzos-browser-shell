import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const sync = require("../../../electron/agzos-sync-core.cjs") as {
  parseCode: (s: string) => Buffer | null;
  encodeCode: (b: Buffer) => string;
  formatCode: (b: Buffer) => string;
  deriveKey: (b: Buffer) => Buffer;
  encrypt: (b: Buffer, e: string, p: string, n?: Buffer) => string;
  decrypt: (b: Buffer, e: string, p: string) => string | null;
  parseContent: (s: string) => Content | null;
  serializeContent: (c: Content) => string;
  mergeEntries: (a: Entries, b: Entries) => Entries;
  mergeForWrite: (a: Content, b: Content) => Content;
  checkRollback: (seen: number, c: Content) => void;
  reconcileLocal: (
    m: Entries,
    v: Record<string, string | null>,
    opts: { joining: boolean; now: number; deviceId: string; isKnown: (s: string) => boolean },
  ) => Entries;
};
type Entry = { v: string | null; t: number; d: string };
type Entries = Record<string, Entry>;
type Content = { schema: number; counter: number; entries: Entries };
const code = Buffer.from("000102030405060708090a0b0c0d0e0f", "hex");
const nonce = Buffer.from("a0a1a2a3a4a5a6a7a8a9aaab", "hex");
const email = "teste@example.com";
const plain =
  '{"schema":1,"counter":7,"entries":{"key:groq":{"v":"gsk_TESTE_NAO_REAL","t":1762790400000,"d":"aparelho-a"}}}';
const envelope =
  '{"v":1,"n":"oKGio6Slpqeoqaqr","c":"NgrNrWp6c2bXCGgjecHbVMVVu7K8OMQe5vo9QBAahYGx1oOvQELekc5K1UfyW7Fe9bz01slZPulWXWjn2Un6deVQrHfVl5LT1BaQEd8Zx+GEs//eHiYaWW4xIs3KBWAzVYcUOb5zIoNmap2bHAH0x/FPPPA5zBiCiNmeGfQ="}';

describe("Agzos Sync wire format", () => {
  it("reproduces and opens the Android vector byte for byte", () => {
    expect(sync.formatCode(code)).toBe("000G-40R4-0M30-E209-185G-R38E-1W");
    expect(sync.parseCode("OOOG-4OR4-OM3O-E2O9-l85G-R38E-lW")).toEqual(code);
    expect(sync.deriveKey(code).toString("hex")).toBe(
      "d2926e9bb369879da2db11756c5c43b7a54ced10f9d4b6b86b1cba059cc73904",
    );
    expect(sync.encrypt(code, email, plain, nonce)).toBe(envelope);
    expect(sync.decrypt(code, email, envelope)).toBe(plain);
    expect(sync.serializeContent(sync.parseContent(plain)!)).toBe(plain);
  });
  it("rejects invalid codes, altered envelopes and even a change of email case", () => {
    expect(sync.parseCode("000G-40R4-0M30-E209-185G-R38E-1X")).toBeNull();
    expect(sync.parseCode("000G-40R4-0M30-E209-185G-R38E-1!")).toBeNull();
    expect(sync.parseCode("short")).toBeNull();
    const wrongCode = Buffer.from(code);
    wrongCode[0] = wrongCode[0]! ^ 1;
    expect(sync.decrypt(wrongCode, email, envelope)).toBeNull();
    expect(sync.decrypt(code, "Teste@example.com", envelope)).toBeNull();
    const altered = JSON.parse(envelope) as { v: number; n: string; c: string };
    altered.n = Buffer.alloc(12).toString("base64");
    expect(sync.decrypt(code, email, JSON.stringify(altered))).toBeNull();
    altered.n = nonce.toString("base64");
    altered.c = Buffer.alloc(20).toString("base64");
    expect(sync.decrypt(code, email, JSON.stringify(altered))).toBeNull();
    altered.c = "%%%";
    expect(sync.decrypt(code, email, JSON.stringify(altered))).toBeNull();
    expect(sync.decrypt(code, email, "{")).toBeNull();
  });
  it("rejects invalid content and counters", () => {
    for (const value of [
      "{}",
      '{"schema":2,"counter":0,"entries":{}}',
      '{"schema":1,"counter":-1,"entries":{}}',
      '{"schema":1,"counter":1.5,"entries":{}}',
      '{"schema":1,"counter":0,"entries":{"x":{"t":0,"d":"a"}}}',
      '{"schema":1,"counter":0,"entries":{"x":{"v":1,"t":0,"d":"a"}}}',
    ])
      expect(sync.parseContent(value)).toBeNull();
    const content = sync.parseContent(plain)!;
    expect(() => sync.checkRollback(8, content)).toThrow();
    expect(() => sync.checkRollback(7, content)).not.toThrow();
  });
  it("joins entries as a semilattice, retaining unknown names and pool IDs", () => {
    const a = { x: { v: null, t: 1, d: "a" }, pool: { v: "groq,future-provider", t: 2, d: "a" } };
    const b = { x: { v: "z", t: 1, d: "a" }, "future:setting": { v: "ok", t: 1, d: "a" } };
    const c = { x: { v: "a", t: 1, d: "é" } };
    const merge = sync.mergeEntries;
    expect(merge(a, b)).toEqual(merge(b, a));
    expect(merge(merge(a, b), c)).toEqual(merge(a, merge(b, c)));
    expect(merge(a, a)).toEqual(a);
    expect(merge(merge(a, b), c)).toMatchObject({
      x: c.x,
      pool: a.pool,
      "future:setting": b["future:setting"],
    });
    expect(
      sync.mergeForWrite(
        { schema: 1, counter: 3, entries: a },
        { schema: 1, counter: 7, entries: b },
      ).counter,
    ).toBe(8);
  });
  it("imports never-synced local values at zero when joining", () => {
    const local: Record<string, { v: string | null; t: number; d: string }> = sync.reconcileLocal(
      {},
      { "key:groq": "local", pool: "groq,future" },
      { joining: true, now: 100, deviceId: "desktop", isKnown: () => true },
    );
    expect(local["key:groq"]!.t).toBe(0);
    const vault: Record<string, { v: string | null; t: number; d: string }> = {
      "key:groq": { v: "remote", t: 1, d: "phone" },
    };
    expect(sync.mergeEntries(local, vault)).toMatchObject({
      "key:groq": vault["key:groq"],
      pool: local["pool"],
    });
  });
});
