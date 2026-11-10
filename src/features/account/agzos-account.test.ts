import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const require = createRequire(import.meta.url);
const { createAgzosAccount } = require("../../../electron/agzos-account.cjs") as {
  createAgzosAccount: (options: {
    userDataDir: string;
    safeStorage: {
      isEncryptionAvailable(): boolean;
      encryptString(value: string): Buffer;
      decryptString(value: Buffer): string;
    };
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    baseUrl: string;
    device: string;
    clientVersion: string;
  }) => {
    login(value: {
      email: string;
      password: string;
    }): Promise<{ ok: boolean; state?: { email: string } }>;
    verifyPassword(password: string): Promise<{ ok: boolean }>;
    state(): { loggedIn: boolean; email: string };
  };
};

describe("Conta Agzos password confirmation", () => {
  it("logs a temporary password-check session out without replacing the saved token", async () => {
    const dir = mkdtempSync(join(tmpdir(), "agzos-account-check-"));
    try {
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (value: string) => Buffer.from(value),
        decryptString: (value: Buffer) => value.toString(),
      };
      let loginCount = 0;
      const calls: {
        path: string;
        authorization: string | null;
        redirect: RequestRedirect | undefined;
      }[] = [];
      const account = createAgzosAccount({
        userDataDir: dir,
        safeStorage,
        baseUrl: "https://accounts.invalid/browser-api/v1",
        device: "test",
        clientVersion: "test",
        fetch: async (url, init) => {
          const parsed = new URL(url);
          calls.push({
            path: parsed.pathname,
            authorization: new Headers(init.headers).get("Authorization"),
            redirect: init.redirect,
          });
          if (parsed.pathname.endsWith("/login")) {
            loginCount++;
            return Response.json({
              token: `token-${loginCount}`,
              user: { name: "Ana", email: "ana@example.com", plan: "free" },
              recoveryCodesLeft: 8,
            });
          }
          return Response.json({ ok: true });
        },
      });
      expect(
        (await account.login({ email: "ana@example.com", password: "senha" })).state?.email,
      ).toBe("ana@example.com");
      const result = await account.verifyPassword("senha");
      expect(result.ok).toBe(true);
      expect(account.state()).toMatchObject({ loggedIn: true, email: "ana@example.com" });
      expect(calls.filter((call) => call.path.endsWith("/logout"))).toEqual([
        { path: "/browser-api/v1/logout", authorization: "Bearer token-2", redirect: "error" },
      ]);
      expect(calls.every((call) => call.redirect === "error")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
