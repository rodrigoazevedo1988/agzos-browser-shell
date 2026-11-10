import { afterEach, describe, expect, it } from "bun:test";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { API_PREFIX, createApp } from "../src/app.ts";
import { openDatabase } from "../src/db.ts";

const require = createRequire(import.meta.url);
type TestAccount = {
  signup: (input: Record<string, unknown>) => Promise<{ ok: boolean; state?: { email?: string } }>;
  login: (input: Record<string, unknown>) => Promise<{ ok: boolean; state?: { email?: string } }>;
  logout: () => Promise<unknown>;
  syncVaultPut: (version: number, ciphertext: string) => Promise<{ ok: boolean; status?: number }>;
  syncVaultGet: () => Promise<{ ok: boolean; data?: { ciphertext?: string } }>;
  syncDevices: () => Promise<{ ok: boolean }>;
};
const { createAgzosAccount } = require("../../../electron/agzos-account.cjs") as {
  createAgzosAccount: (args: Record<string, unknown>) => TestAccount;
};
const sync = require("../../../electron/agzos-sync-core.cjs") as {
  encrypt: (code: Buffer, email: string, plaintext: string, nonce: Buffer) => string;
  decrypt: (code: Buffer, email: string, ciphertext: string) => string | null;
};
const PASSWORD = "senha-temporaria-123";
const servers: ReturnType<typeof Bun.serve>[] = [];
const databases: Database[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop(true);
  for (const db of databases.splice(0)) db.close();
});

describe("Agzos Sync local HTTP interoperability", () => {
  it("uses a temporary SQLite server, the Android vector and the exact signup/login email for AAD", async () => {
    const db = openDatabase(":memory:");
    databases.push(db);
    const app = createApp({ db });
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request, server) =>
        app.handle(request, server.requestIP(request)?.address ?? "127.0.0.1"),
    });
    servers.push(server);
    const vector = JSON.parse(
      await readFile(
        "/var/www/agzos-browser-mobile/agzos-browser-mobile/docs/superpowers/specs/agzos-sync-vectors.json",
        "utf8",
      ),
    );
    const dir = await import("node:fs/promises").then(({ mkdtemp }) =>
      mkdtemp(join(tmpdir(), "agzos-interoperability-")),
    );
    const safeStorage = {
      isEncryptionAvailable: () => true,
      encryptString: (text: string) => Buffer.from(text),
      decryptString: (bytes: Buffer) => bytes.toString(),
    };
    const account = createAgzosAccount({
      userDataDir: dir,
      safeStorage,
      baseUrl: `http://${server.hostname}:${server.port}${API_PREFIX}`,
      fetch,
      device: "local test",
      clientVersion: "test",
    });
    try {
      const created = await account.signup({
        name: "Vetor",
        email: vector.email,
        password: PASSWORD,
      });
      expect(created.ok).toBe(true);
      const aadEmail = created.state.email;
      expect(aadEmail).toBe(vector.email);
      await account.logout();
      const loggedIn = await account.login({ email: vector.email, password: PASSWORD });
      expect(loggedIn.ok).toBe(true);
      expect(loggedIn.state.email).toBe(aadEmail);
      const code = Buffer.from(vector.codeBytesHex, "hex");
      expect(
        sync.encrypt(code, aadEmail, vector.plaintext, Buffer.from(vector.nonceHex, "hex")),
      ).toBe(vector.envelope);
      const wrote = await account.syncVaultPut(0, vector.envelope);
      expect(wrote.ok).toBe(true);
      const opened = await account.syncVaultGet();
      expect(opened.data.ciphertext).toBe(vector.envelope);
      expect(sync.decrypt(code, aadEmail, opened.data.ciphertext)).toBe(vector.plaintext);
      expect(sync.decrypt(code, `${aadEmail.toUpperCase()}`, opened.data.ciphertext)).toBeNull();
      const conflict = await account.syncVaultPut(0, vector.envelope);
      expect(conflict.status).toBe(409);
      const listed = await account.syncDevices();
      expect(listed.ok).toBe(true);
    } finally {
      await account.logout();
      await import("node:fs/promises").then(({ rm }) => rm(dir, { recursive: true, force: true }));
    }
  });
});
