import { afterEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { createAgzosSync } = require("../../../electron/agzos-sync.cjs") as {
  createAgzosSync: (args: Record<string, unknown>) => {
    activate: (
      code: string,
      options?: { joining?: boolean },
    ) => Promise<{ ok: boolean; code?: string }>;
    syncNow: () => Promise<{ ok: boolean; code?: string }>;
    regenerateCode: () => Promise<{ ok: boolean; code?: string }>;
    generateCode: () => { ok: boolean; code?: string; error?: string };
    state: () => { active: boolean; hasCode?: boolean };
  };
};
const core = require("../../../electron/agzos-sync-core.cjs") as {
  generateCode: () => Buffer;
  formatCode: (code: Buffer) => string;
  parseCode: (code: string) => Buffer | null;
  encrypt: (code: Buffer, email: string, plaintext: string) => string;
  decrypt: (code: Buffer, email: string, envelope: string) => string | null;
  parseContent: (
    text: string,
  ) => { entries: Record<string, { v: string | null; t: number; d: string }> } | null;
};
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixture({
  email = "ana@example.com",
  entries = { "key:groq": "local-key" },
  now = 1000,
  basicText = false,
  allowTestKeyring = false,
}: {
  email?: string;
  entries?: Record<string, string>;
  now?: number;
  basicText?: boolean;
  allowTestKeyring?: boolean;
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), "agzos-sync-test-"));
  dirs.push(dir);
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => (basicText ? "basic_text" : "gnome_libsecret"),
    encryptString: (value: string) => Buffer.from(`enc:${value}`),
    decryptString: (value: Buffer) => {
      const text = value.toString();
      if (!text.startsWith("enc:")) throw new Error("bad");
      return text.slice(4);
    },
  };
  const ai: {
    values: Record<string, string>;
    syncSnapshot(): Record<string, string>;
    applySyncEntries(next: Record<string, string | null>): void;
  } = {
    values: { ...entries },
    syncSnapshot() {
      return { ...this.values };
    },
    applySyncEntries(next: Record<string, string | null>) {
      for (const [key, value] of Object.entries(next)) {
        if (value === null) delete this.values[key];
        else this.values[key] = value;
      }
    },
  };
  const accountState = { email };
  const server: { version: number; ciphertext: string | null } = { version: 0, ciphertext: null };
  let clock = now;
  let conflictOnce: { version: number; ciphertext: string } | null = null;
  let failPutOnce = false;
  let putCount = 0;
  const account = {
    state: () => accountState,
    isLoggedIn: () => true,
    async syncDevices() {
      return { ok: true, data: { devices: [{ id: "desktop-id", current: true }] } };
    },
    async syncVaultGet() {
      return server.ciphertext
        ? { ok: true, data: { version: server.version, ciphertext: server.ciphertext } }
        : { ok: false, status: 404, code: "vault_not_found" };
    },
    async syncVaultPut(baseVersion: number, ciphertext: string) {
      putCount++;
      if (failPutOnce) {
        failPutOnce = false;
        return { ok: false, status: 0, code: "offline" };
      }
      if (conflictOnce) {
        server.version = conflictOnce.version;
        server.ciphertext = conflictOnce.ciphertext;
        conflictOnce = null;
        return {
          ok: false,
          status: 409,
          code: "vault_conflict",
          data: { version: server.version, ciphertext: server.ciphertext },
        };
      }
      if (baseVersion !== server.version)
        return {
          ok: false,
          status: 409,
          code: "vault_conflict",
          data: { version: server.version, ciphertext: server.ciphertext },
        };
      server.version++;
      server.ciphertext = ciphertext;
      return { ok: true, data: { version: server.version } };
    },
    async syncVaultDelete() {
      server.version = 0;
      server.ciphertext = null;
      return { ok: true };
    },
    async syncRevokeDevice() {
      return { ok: true };
    },
    async verifyPassword() {
      return { ok: true };
    },
  };
  const service = createAgzosSync({
    userDataDir: dir,
    safeStorage,
    account,
    getAi: () => ai,
    clipboard: { readText: () => "", writeText() {}, clear() {} },
    now: () => clock,
    allowTestKeyring,
  });
  return {
    service,
    dir,
    ai,
    server,
    readDeviceId: () =>
      JSON.parse(safeStorage.decryptString(readFileSync(join(dir, "agzos-sync.bin")))).deviceId,
    setNow: (value: number) => {
      clock = value;
    },
    setConflict: (value: { version: number; ciphertext: string }) => {
      conflictOnce = value;
    },
    failPut: () => {
      failPutOnce = true;
    },
    puts: () => putCount,
    email,
  };
}

describe("Agzos Sync coordinator", () => {
  it("refuses basic_text without the test override and persists neither state nor code", () => {
    const { service, dir } = fixture({ basicText: true });
    expect(service.generateCode()).toMatchObject({ ok: false, code: "insecure" });
    expect(service.state().hasCode).toBe(false);
    expect(existsSync(join(dir, "agzos-sync.bin"))).toBe(false);
  });

  it("allows basic_text only with the explicit test override", () => {
    const { service, dir } = fixture({ basicText: true, allowTestKeyring: true });
    expect(service.generateCode()).toMatchObject({ ok: true, code: expect.any(String) });
    expect(service.state().hasCode).toBe(false);
    expect(existsSync(join(dir, "agzos-sync.bin"))).toBe(false);
  });

  it("joins with local t=0, keeps the remote key, and preserves unknown names and pool IDs", async () => {
    const code = core.generateCode();
    const email = "ana@example.com";
    const remote = {
      schema: 1,
      counter: 6,
      entries: {
        "key:groq": { v: "phone-key", t: 12, d: "phone" },
        pool: { v: "groq,future-provider", t: 12, d: "phone" },
        "future:setting": { v: "kept", t: 12, d: "phone" },
      },
    };
    const f = fixture({ entries: { "key:groq": "local-key", "key:openai": "desktop-key" } });
    f.server.version = 1;
    f.server.ciphertext = core.encrypt(code, email, JSON.stringify(remote));
    const result = await f.service.activate(core.formatCode(code), { joining: true });
    expect(result.ok).toBe(true);
    expect(f.ai.values["key:groq"]).toBe("phone-key");
    const opened = core.parseContent(core.decrypt(code, email, f.server.ciphertext!)!);
    expect(opened?.entries["future:setting"]?.v).toBe("kept");
    expect(opened?.entries["pool"]?.v).toBe("groq,future-provider");
    expect(opened?.entries["key:openai"]?.d).toBe(f.readDeviceId());
  });

  it("restores local keys after a failed code activation", async () => {
    const correct = core.generateCode();
    const email = "ana@example.com";
    const f = fixture();
    f.server.version = 1;
    f.server.ciphertext = core.encrypt(
      correct,
      email,
      JSON.stringify({
        schema: 1,
        counter: 1,
        entries: { "key:groq": { v: "remote", t: 10, d: "phone" } },
      }),
    );
    const result = await f.service.activate(core.formatCode(core.generateCode()), {
      joining: true,
    });
    expect(result.ok).toBe(false);
    expect(f.ai.values["key:groq"]).toBe("local-key");
  });

  it("retries a 409 by merging the newest ciphertext", async () => {
    const f = fixture();
    const code = core.generateCode();
    const initial = await f.service.activate(core.formatCode(code));
    expect(initial.ok).toBe(true);
    f.setNow(1500);
    f.ai.values["key:groq"] = "desktop-edit";
    const conflict = {
      schema: 1,
      counter: 2,
      entries: {
        "key:groq": { v: "phone-new", t: 2000, d: "phone" },
        "future:name": { v: "preserved", t: 2, d: "phone" },
      },
    };
    f.setConflict({
      version: f.server.version + 1,
      ciphertext: core.encrypt(code, f.email, JSON.stringify(conflict)),
    });
    const result = await f.service.syncNow();
    expect(result.ok).toBe(true);
    expect(f.ai.values["key:groq"]).toBe("phone-new");
    expect(f.puts()).toBe(3);
    const opened = core.parseContent(core.decrypt(code, f.email, f.server.ciphertext!)!);
    expect(opened?.entries["future:name"]?.v).toBe("preserved");
  });

  it("refuses an old counter and does not recreate a removed vault", async () => {
    const f = fixture();
    const code = core.generateCode();
    expect((await f.service.activate(core.formatCode(code))).ok).toBe(true);
    f.server.ciphertext = core.encrypt(
      code,
      f.email,
      JSON.stringify({ schema: 1, counter: 0, entries: {} }),
    );
    expect((await f.service.syncNow()).code).toBe("rollback");
    f.server.ciphertext = null;
    f.server.version = 0;
    expect((await f.service.syncNow()).code).toBe("vault_removed");
    expect(f.service.state()).toMatchObject({ hasCode: false, active: false });
    expect(f.puts()).toBe(1);
    expect(f.ai.values["key:groq"]).toBe("local-key");
    const fresh = core.generateCode();
    expect((await f.service.activate(core.formatCode(fresh))).ok).toBe(true);
    expect(f.puts()).toBe(2);
    expect(core.decrypt(fresh, f.email, f.server.ciphertext!)).not.toBeNull();
  });

  it("rotates using a persisted pending code and keeps AAD bound to the login email", async () => {
    const f = fixture({ email: "CaseSensitive@example.com" });
    const oldCode = core.generateCode();
    expect((await f.service.activate(core.formatCode(oldCode))).ok).toBe(true);
    const rotated = await f.service.regenerateCode();
    expect(rotated.ok).toBe(true);
    expect(rotated.code).toBeTruthy();
    const newCode = core.parseCode(rotated.code!)!;
    expect(core.decrypt(newCode, f.email, f.server.ciphertext!)).not.toBeNull();
    expect(core.decrypt(newCode, f.email.toLowerCase(), f.server.ciphertext!)).toBeNull();
  });

  it("retains a pending code after an uncertain failed write and completes it on retry", async () => {
    const f = fixture();
    const oldCode = core.generateCode();
    expect((await f.service.activate(core.formatCode(oldCode))).ok).toBe(true);
    f.failPut();
    const failed = await f.service.regenerateCode();
    expect(failed.ok).toBe(false);
    expect(core.decrypt(oldCode, f.email, f.server.ciphertext!)).not.toBeNull();
    const retried = await f.service.syncNow();
    expect(retried.ok).toBe(true);
    const state = await f.service.state();
    expect(state.active).toBe(true);
    expect(core.decrypt(oldCode, f.email, f.server.ciphertext!)).toBeNull();
  });
});
