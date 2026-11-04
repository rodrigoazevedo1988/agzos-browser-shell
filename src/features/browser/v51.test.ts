import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const electronDir = path.join(root, "electron");

const guard = require(path.join(electronDir, "passkey-guard.cjs")) as {
  passkeyDecision: (mode: string, call: Record<string, unknown>) => string;
  cleanPasskeyMode: (value: unknown) => string;
};
const bioModule = require(path.join(electronDir, "key-biometrics.cjs")) as {
  createKeyBiometrics: (deps: Record<string, unknown>) => {
    state(): Promise<{
      available: boolean;
      kind: string | null;
      enabled: boolean;
      keyring: boolean;
    }>;
    enable(password: string, validate: (p: string) => Promise<unknown>): Promise<unknown>;
    disable(): { enabled: boolean };
    unlockWith(unlock: (p: string) => Promise<unknown>): Promise<unknown>;
    enabled(): boolean;
  };
  _internals: {
    parseAvailability(out: string): boolean;
    parseVerification(out: string): string;
    powershellArgs(script: string): string[];
    PS_VERIFY: string;
    FILE_NAME: string;
  };
};

describe("5.1 passkeyDecision", () => {
  const { passkeyDecision } = guard;
  it("allow não muda nada", () => {
    expect(passkeyDecision("allow", { kind: "get", conditional: true })).toBe("pass");
    expect(passkeyDecision("allow", { kind: "conditional-probe" })).toBe("pass");
  });
  it("click: condicional some, o resto exige gesto", () => {
    expect(passkeyDecision("click", { kind: "conditional-probe" })).toBe("false");
    expect(passkeyDecision("click", { kind: "get", conditional: true, userActive: true })).toBe(
      "reject",
    );
    expect(passkeyDecision("click", { kind: "get", userActive: false })).toBe("reject");
    expect(passkeyDecision("click", { kind: "create", userActive: true })).toBe("pass");
    expect(passkeyDecision("click", { kind: "uvpaa" })).toBe("pass");
  });
  it("block recusa tudo", () => {
    expect(passkeyDecision("block", { kind: "get", userActive: true })).toBe("reject");
    expect(passkeyDecision("block", { kind: "create", userActive: true })).toBe("reject");
    expect(passkeyDecision("block", { kind: "uvpaa" })).toBe("false");
  });
  it("modo inválido volta para click", () => {
    expect(guard.cleanPasskeyMode("x")).toBe("click");
    expect(guard.cleanPasskeyMode("block")).toBe("block");
  });
});

/** Roda o chromePageShim real (extraído do main.cjs) numa página falsa. */
function runShim(mode: string, userActive: boolean) {
  const source = fs.readFileSync(path.join(electronDir, "main.cjs"), "utf8");
  const start = source.indexOf("function chromePageShim(");
  const end = source.indexOf("\n}\n", start) + 2;
  const calls: string[] = [];
  class CredentialsContainer {
    get(options: unknown) {
      calls.push(`get:${JSON.stringify(options)}`);
      return Promise.resolve("ok");
    }
    create(options: unknown) {
      calls.push(`create:${JSON.stringify(options)}`);
      return Promise.resolve("ok");
    }
  }
  class PublicKeyCredential {
    static isConditionalMediationAvailable() {
      return Promise.resolve(true);
    }
    static isUserVerifyingPlatformAuthenticatorAvailable() {
      return Promise.resolve(true);
    }
  }
  const navigator = {
    credentials: new CredentialsContainer(),
    userActivation: { isActive: userActive },
  };
  const sandbox: Record<string, unknown> = {
    window: { chrome: { app: {} } },
    navigator,
    CredentialsContainer,
    PublicKeyCredential,
    DOMException,
    performance: { timeOrigin: 0, getEntriesByType: () => [], now: () => 0 },
    Function,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(
    `(${source.slice(start, end)})(${JSON.stringify(mode)}, ${guard.passkeyDecision.toString()});`,
    context,
  );
  return { navigator, PublicKeyCredential, calls };
}

describe("5.1 shim de passkeys", () => {
  it("click: get condicional e sem gesto são recusados; senha passa", async () => {
    const { navigator, PublicKeyCredential, calls } = runShim("click", false);
    await expect(
      navigator.credentials.get({ publicKey: {}, mediation: "conditional" }),
    ).rejects.toMatchObject({ name: "NotAllowedError" });
    await expect(navigator.credentials.get({ publicKey: {} })).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    await expect(navigator.credentials.get({ password: true })).resolves.toBe("ok");
    expect(calls).toHaveLength(1);
    await expect(PublicKeyCredential.isConditionalMediationAvailable()).resolves.toBe(false);
    await expect(PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()).resolves.toBe(
      true,
    );
  });
  it("click com gesto deixa passar o pedido normal", async () => {
    const { navigator } = runShim("click", true);
    await expect(navigator.credentials.create({ publicKey: {} })).resolves.toBe("ok");
    await expect(
      navigator.credentials.get({ publicKey: {}, mediation: "conditional" }),
    ).rejects.toMatchObject({ name: "NotAllowedError" });
  });
  it("block recusa e responde falso", async () => {
    const { navigator, PublicKeyCredential } = runShim("block", true);
    await expect(navigator.credentials.create({ publicKey: {} })).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    await expect(PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()).resolves.toBe(
      false,
    );
  });
  it("allow não troca nada", async () => {
    const { navigator, calls } = runShim("allow", false);
    await expect(
      navigator.credentials.get({ publicKey: {}, mediation: "conditional" }),
    ).resolves.toBe("ok");
    expect(calls).toHaveLength(1);
  });
});

describe("5.1 key-biometrics", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });
  const safeStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (text: string) => Buffer.from(`enc:${text}`),
    decryptString: (buffer: Buffer) => buffer.toString().replace(/^enc:/, ""),
  };
  function make(
    opts: { platform?: string; stdout?: string; touch?: boolean; keyring?: boolean } = {},
  ) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-bio-"));
    dirs.push(dir);
    const execFile = vi.fn(
      (_cmd: string, _args: string[], _o: unknown, cb: (e: null, out: string) => void) =>
        cb(null, opts.stdout ?? "Available"),
    );
    const promptTouchID = vi.fn(() => Promise.resolve());
    const bio = bioModule.createKeyBiometrics({
      userDataDir: dir,
      safeStorage:
        opts.keyring === false
          ? { ...safeStorage, isEncryptionAvailable: () => false }
          : safeStorage,
      platform: opts.platform ?? "win32",
      systemPreferences: { canPromptTouchID: () => opts.touch ?? true, promptTouchID },
      execFile,
    });
    return { bio, dir, execFile, promptTouchID };
  }

  it("parse das saídas do WinRT", () => {
    const { parseAvailability, parseVerification } = bioModule._internals;
    expect(parseAvailability("Available\r\n")).toBe(true);
    expect(parseAvailability("DeviceNotPresent")).toBe(false);
    expect(parseVerification("Verified")).toBe("ok");
    expect(parseVerification("Canceled")).toBe("bio_cancelled");
    expect(parseVerification("NotConfiguredForUser")).toBe("bio_unavailable");
    expect(parseVerification("RetriesExhausted")).toBe("bio_failed");
  });

  it("powershell recebe só argv fixo, o script em base64", () => {
    const args = bioModule._internals.powershellArgs("Write-Output 1");
    expect(args.slice(0, 2)).toEqual(["-NoProfile", "-NonInteractive"]);
    expect(Buffer.from(args[args.length - 1]!, "base64").toString("utf16le")).toBe(
      "Write-Output 1",
    );
  });

  it("desligado por padrão e sem diálogo ao consultar o estado", async () => {
    const { bio, promptTouchID, execFile } = make();
    const state = await bio.state();
    expect(state).toMatchObject({ available: true, kind: "hello", enabled: false });
    expect(promptTouchID).not.toHaveBeenCalled();
    expect(execFile).toHaveBeenCalledTimes(1); // só CheckAvailability, nunca Request
    expect(String(execFile.mock.calls[0]![1]!.at(-1))).not.toContain(
      Buffer.from(bioModule._internals.PS_VERIFY, "utf16le").toString("base64"),
    );
  });

  it("Linux é indisponível e não roda nada", async () => {
    const { bio, execFile } = make({ platform: "linux" });
    expect(await bio.state()).toMatchObject({ available: false, enabled: false });
    expect(execFile).not.toHaveBeenCalled();
  });

  it("liga com a senha validada, desbloqueia e desliga apagando o arquivo", async () => {
    const { bio, dir, promptTouchID } = make({ platform: "darwin" });
    await bio.enable("segredo", async () => ({ unlocked: true }));
    const file = path.join(dir, bioModule._internals.FILE_NAME);
    expect(fs.existsSync(file)).toBe(true);
    if (process.platform !== "win32") expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(fs.readFileSync(file, "utf8")).not.toContain("segredo".toUpperCase());
    const unlock = vi.fn(async () => ({ unlocked: true }));
    await bio.unlockWith(unlock);
    expect(unlock).toHaveBeenCalledWith("segredo");
    expect(promptTouchID).toHaveBeenCalledTimes(2); // ligar + desbloquear
    expect(bio.disable()).toEqual({ enabled: false });
    expect(fs.existsSync(file)).toBe(false);
    await expect(bio.unlockWith(unlock)).rejects.toThrow("bio_not_enabled");
  });

  it("senha errada ao ligar não grava nada", async () => {
    const { bio, dir } = make({ platform: "darwin" });
    await expect(
      bio.enable("errada", async () => {
        throw new Error("invalid_master_password");
      }),
    ).rejects.toThrow("invalid_master_password");
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("senha mestra trocada apaga o arquivo; erro de rede mantém", async () => {
    const { bio } = make({ platform: "darwin" });
    await bio.enable("velha", async () => ({}));
    await expect(
      bio.unlockWith(async () => {
        throw new Error("http_500");
      }),
    ).rejects.toThrow("http_500");
    expect(bio.enabled()).toBe(true);
    await expect(
      bio.unlockWith(async () => {
        throw new Error("invalid_master_password");
      }),
    ).rejects.toThrow("bio_stale");
    expect(bio.enabled()).toBe(false);
  });

  it("sem chaveiro não liga", async () => {
    const { bio } = make({ platform: "darwin", keyring: false });
    await expect(bio.enable("x", async () => ({}))).rejects.toThrow("no_keyring");
  });

  it("biometria negada no Windows não libera a senha", async () => {
    const { bio } = make({ platform: "win32", stdout: "Canceled" });
    await expect(bio.enable("x", async () => ({}))).rejects.toThrow("bio_unavailable");
  });
});
