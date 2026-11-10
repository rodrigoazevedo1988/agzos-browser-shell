"use strict";

// Agzos Sync v1 coordinator. Secrets, vault plaintext and API tokens stay in the main process.
const fs = require("node:fs");
const path = require("node:path");
const { randomBytes } = require("node:crypto");
const core = require("./agzos-sync-core.cjs");

const FILE_NAME = "agzos-sync.bin";
const PROVIDERS = [
  "groq",
  "claude",
  "openai",
  "gemini",
  "deepseek",
  "experiential",
  "openrouter",
  "mistral",
  "xai",
  "custom",
];
const KNOWN_NAMES = new Set([
  ...PROVIDERS.flatMap((id) => [`key:${id}`, `model:${id}`]),
  "active",
  "pool",
  "poolEnabled",
  "customUrl",
]);
const ERROR_TEXT = {
  inactive: "Ative a sincronização para continuar.",
  wrong_code: "Código incorreto ou cofre alterado. Nada foi aplicado.",
  rollback: "O servidor devolveu um cofre mais antigo que o já visto. Nada foi aplicado.",
  vault_removed:
    "O cofre foi removido em outro aparelho. Suas chaves locais foram mantidas; ative a sincronização novamente.",
  offline:
    "Sem conexão com o servidor. Suas chaves continuam neste aparelho; tente de novo mais tarde.",
  server:
    "O servidor Agzos está indisponível. Suas chaves continuam neste aparelho; tente de novo mais tarde.",
  conflict: "O cofre mudou em outro aparelho durante a sincronização. Tente novamente.",
  rate_limited: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  unauthorized:
    "Sua sessão da Conta Agzos expirou. Entre novamente; suas chaves locais foram mantidas.",
  too_large: "O cofre ficou grande demais para o servidor.",
  insecure: "Este sistema não oferece armazenamento protegido para a sincronização.",
  account_changed: "Confirme como tratar as chaves locais antes de sincronizar esta conta.",
  invalid: "Não foi possível sincronizar. Confira o código e tente de novo.",
};
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const obj = (value) => value && typeof value === "object" && !Array.isArray(value);
const accountKey = (email) => String(email || "").toLocaleLowerCase("en-US");

function createAgzosSync({
  userDataDir,
  safeStorage,
  account,
  getAi,
  clipboard,
  now = Date.now,
  allowTestKeyring = false,
}) {
  const file = path.join(userDataDir, FILE_NAME);
  let cache = null;
  let queue = Promise.resolve();
  let lastCopied = null;
  let changeTimer = null;

  const canEncrypt = () => {
    try {
      const available = Boolean(safeStorage?.isEncryptionAvailable?.());
      const weak = safeStorage?.getSelectedStorageBackend?.() === "basic_text";
      return available && (!weak || allowTestKeyring);
    } catch {
      return false;
    }
  };
  function load() {
    if (cache) return cache;
    const empty = () => ({
      version: 1,
      deviceId: `desktop-${randomBytes(12).toString("hex")}`,
      lastEmail: "",
      accounts: {},
    });
    if (!canEncrypt()) return (cache = empty());
    try {
      const raw = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
      if (obj(raw) && raw.version === 1 && obj(raw.accounts)) {
        cache = {
          version: 1,
          deviceId:
            typeof raw.deviceId === "string" && /^desktop-[0-9a-f]{24}$/.test(raw.deviceId)
              ? raw.deviceId
              : `desktop-${randomBytes(12).toString("hex")}`,
          lastEmail: String(raw.lastEmail || ""),
          accounts: raw.accounts,
        };
      }
    } catch {
      /* sem arquivo ainda */
    }
    return (cache ||= empty());
  }
  function save() {
    if (!canEncrypt()) throw new Error("keyring");
    fs.mkdirSync(userDataDir, { recursive: true });
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, safeStorage.encryptString(JSON.stringify(cache)), { mode: 0o600 });
    try {
      fs.chmodSync(temp, 0o600);
    } catch {
      /* Windows */
    }
    fs.renameSync(temp, file);
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      /* Windows */
    }
  }
  function serial(work) {
    const result = queue.then(work, work);
    queue = result.catch(() => {});
    return result;
  }
  function loggedEmail() {
    return account.state()?.email || "";
  }
  function dataFor(email) {
    const store = load();
    const key = accountKey(email);
    if (!key) return null;
    return (store.accounts[key] ||= {
      code: null,
      pendingCode: null,
      counter: 0,
      entries: {},
      lastSyncAt: 0,
      lastStatus: "inactive",
      knownVault: false,
      accountChangePending: false,
    });
  }
  function report(email = loggedEmail()) {
    const current = dataFor(email);
    const pending = current?.accountChangePending === true;
    return {
      active: Boolean(account.isLoggedIn?.() && current?.code && !pending),
      hasCode: Boolean(current?.code),
      syncing: false,
      lastSyncAt: Number(current?.lastSyncAt) || 0,
      lastStatus: current?.lastStatus || "inactive",
      accountChangePending: pending,
      accountChangeEmail: pending ? String(current?.fromEmail || "") : "",
    };
  }
  function fail(code) {
    return { ok: false, code, error: ERROR_TEXT[code] || ERROR_TEXT.invalid };
  }
  function apiError(result) {
    if (!result || result.status === 0) return "offline";
    if (result.status === 401) return "unauthorized";
    if (result.status === 404 && result.code === "vault_not_found") return "vault_not_found";
    if (result.status === 409 || result.code === "vault_conflict") return "conflict";
    if (result.status === 413 || result.code === "too_large") return "too_large";
    if (result.status === 429 || result.code === "rate_limited") return "rate_limited";
    if (result.status >= 500) return "server";
    return "invalid";
  }
  function localSnapshot(ai) {
    const value = ai.syncSnapshot();
    if (!obj(value)) throw new Error("invalid_local");
    return value;
  }
  function clearTemporary(code) {
    const bytes = core.parseCode(code);
    if (!bytes) return;
    try {
      if (clipboard?.readText?.() === core.formatCode(bytes)) clipboard.clear?.();
    } catch {
      /* Clipboard may be unavailable. */
    }
    lastCopied = null;
  }

  async function cycle({ email, code, joining = false, activation = false, pendingCode = null }) {
    const local = dataFor(email);
    if (!local || !code) return fail("inactive");
    const ai = getAi();
    const priorAi = localSnapshot(ai);
    const initialCode = code;
    const deviceId = load().deviceId;

    let baseVersion = 0;
    let remote = null;
    let shouldWrite = false;
    for (let attempt = 0; attempt <= 3; attempt += 1) {
      const got = await account.syncVaultGet();
      if (got.ok) {
        baseVersion = Number(got.data?.version);
        if (
          !Number.isSafeInteger(baseVersion) ||
          baseVersion < 1 ||
          typeof got.data?.ciphertext !== "string"
        )
          return fail("invalid");
        const plain = core.decrypt(code, email, got.data.ciphertext);
        const parsed = plain === null ? null : core.parseContent(plain);
        if (!parsed) {
          if (pendingCode) {
            const pendingPlain = core.decrypt(pendingCode, email, got.data.ciphertext);
            const pendingParsed = pendingPlain === null ? null : core.parseContent(pendingPlain);
            if (pendingParsed) {
              code = pendingCode;
              remote = pendingParsed;
              local.code = core.encodeCode(pendingCode);
              local.pendingCode = null;
            }
          }
          if (!remote) return fail("wrong_code");
        } else {
          remote = parsed;
          // Regeneration always writes with the pending key, even when the current
          // ciphertext was successfully opened with the previous one.
          if (pendingCode) code = pendingCode;
        }
        try {
          core.checkRollback(local.counter, remote);
        } catch {
          return fail("rollback");
        }
        break;
      }
      const kind = apiError(got);
      if (kind === "vault_not_found") {
        if (local.knownVault || local.counter > 0) {
          if (!(activation && !joining)) {
            local.code = null;
            local.pendingCode = null;
            local.lastStatus = "vault_removed";
            save();
            return fail("vault_removed");
          }
          local.counter = 0;
          local.knownVault = false;
        }
        remote = { schema: 1, counter: 0, entries: {} };
        baseVersion = 0;
        shouldWrite = true;
        break;
      }
      if (kind === "unauthorized") return fail("unauthorized");
      return fail(kind);
    }

    const live = localSnapshot(ai);
    const reconciled = core.reconcileLocal(local.entries || {}, live, {
      joining,
      now: now(),
      deviceId,
      isKnown: (name) => KNOWN_NAMES.has(name),
    });
    let merged = {
      schema: 1,
      counter: remote.counter,
      entries: core.mergeEntries(remote.entries, reconciled),
    };
    const mergedWire = core.serializeContent(merged);
    const remoteWire = remote ? core.serializeContent(remote) : "";
    shouldWrite ||= mergedWire !== remoteWire;
    if (shouldWrite) merged = core.mergeForWrite(remote, merged);
    const mergedMap = merged.entries;
    let desired = Object.fromEntries(
      Object.entries(mergedMap)
        .filter(([name]) => KNOWN_NAMES.has(name))
        .map(([name, entry]) => [name, entry.v]),
    );
    // A pending rotation must re-encrypt the current remote data with the new code even
    // when the entry map itself is unchanged.
    shouldWrite ||= Boolean(pendingCode);

    // On first activation, rollback all local effects unless the server confirms the write.
    if (Object.keys(desired).length) ai.applySyncEntries(desired);
    if (shouldWrite) {
      let payload = core.encrypt(code, email, core.serializeContent(merged));
      let wrote = false;
      for (let attempt = 0; attempt <= 3; attempt += 1) {
        const result = await account.syncVaultPut(baseVersion, payload);
        if (result.ok) {
          wrote = true;
          baseVersion = Number(result.data?.version) || baseVersion + 1;
          break;
        }
        const kind = apiError(result);
        if (kind === "vault_not_found") {
          if ((local.knownVault || local.counter > 0) && !activation) {
            local.code = null;
            local.pendingCode = null;
            local.lastStatus = "vault_removed";
            save();
            return fail("vault_removed");
          }
          return fail("invalid");
        }
        if (kind === "conflict" && attempt < 3 && typeof result.data?.ciphertext === "string") {
          const candidates = [code, pendingCode, initialCode].filter(Boolean);
          let conflict = null;
          for (const candidate of candidates) {
            const conflictPlain = core.decrypt(candidate, email, result.data.ciphertext);
            const parsedConflict = conflictPlain === null ? null : core.parseContent(conflictPlain);
            if (parsedConflict) {
              conflict = parsedConflict;
              break;
            }
          }
          if (!conflict) return fail("wrong_code");
          if (pendingCode) code = pendingCode;
          try {
            core.checkRollback(local.counter, conflict);
          } catch {
            return fail("rollback");
          }
          merged = core.mergeForWrite(conflict, merged);
          desired = Object.fromEntries(
            Object.entries(merged.entries)
              .filter(([name]) => KNOWN_NAMES.has(name))
              .map(([name, entry]) => [name, entry.v]),
          );
          ai.applySyncEntries(desired);
          baseVersion = Number(result.data.version);
          payload = core.encrypt(code, email, core.serializeContent(merged));
          continue;
        }
        if (kind === "unauthorized") return fail("unauthorized");
        return fail(kind);
      }
      if (!wrote) return fail("conflict");
    }

    local.entries = mergedMap;
    local.counter = Math.max(local.counter, merged.counter);
    local.knownVault = true;
    local.lastSyncAt = now();
    local.lastStatus = "success";
    if (activation) {
      local.code = core.encodeCode(code);
      local.pendingCode = null;
    } else if (pendingCode) {
      local.code = core.encodeCode(code);
      local.pendingCode = null;
    }
    save();
    return { ok: true, uploaded: shouldWrite, lastSyncAt: local.lastSyncAt, ...report(email) };
  }

  async function rollbackActivation(email, old) {
    const current = dataFor(email);
    if (old.ai) getAi().applySyncEntries(old.ai);
    Object.assign(current, old.local);
    save();
  }

  return {
    serial,
    state() {
      return report();
    },
    scheduleSync() {
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => {
        if (report().active) void this.syncNow();
      }, 2000);
      changeTimer.unref?.();
    },
    async onAppOpen() {
      const status = report();
      if (!status.active || now() - status.lastSyncAt < 15 * 60 * 1000)
        return { ok: false, skipped: true };
      return this.syncNow();
    },
    async accountChanged(email) {
      return serial(async () => {
        const store = load();
        const key = accountKey(email);
        if (!key) return;
        const previous = store.lastEmail;
        const ai = getAi();
        const local = localSnapshot(ai);
        const hasKeys = Object.entries(local).some(
          ([name, value]) =>
            name.startsWith("key:") && typeof value === "string" && value.length > 0,
        );
        if (previous && previous !== key && hasKeys) {
          const state = dataFor(email);
          state.accountChangePending = true;
          state.fromEmail = previous;
        } else {
          dataFor(email);
          store.lastEmail = key;
          save();
        }
        return report(email);
      });
    },
    async resolveAccountChange(keepKeys) {
      return serial(async () => {
        const email = loggedEmail();
        const local = dataFor(email);
        if (!local?.accountChangePending) return { ok: true, ...report(email) };
        if (!keepKeys) {
          const ai = getAi();
          const removals = Object.fromEntries(PROVIDERS.map((id) => [`key:${id}`, null]));
          ai.applySyncEntries(removals);
          local.entries = {};
        }
        local.accountChangePending = false;
        local.fromEmail = "";
        load().lastEmail = accountKey(email);
        save();
        return { ok: true, ...report(email) };
      });
    },
    generateCode() {
      if (!account.isLoggedIn?.())
        return { ok: false, code: "unauthorized", error: "Entre na Conta Agzos primeiro." };
      if (!canEncrypt()) return fail("insecure");
      return { ok: true, code: core.formatCode(core.generateCode()) };
    },
    async activate(codeText, { joining = false } = {}) {
      return serial(async () => {
        if (!canEncrypt()) return fail("insecure");
        const email = loggedEmail();
        const local = dataFor(email);
        if (!local || local.accountChangePending) return fail("account_changed");
        const bytes = core.parseCode(codeText);
        if (!bytes) return fail("wrong_code");
        const before = {
          ai: localSnapshot(getAi()),
          local: { ...local, entries: { ...(local.entries || {}) } },
        };
        const result = await cycle({
          email,
          code: bytes,
          joining,
          activation: true,
          pendingCode: local.pendingCode ? core.parseCode(local.pendingCode) : null,
        });
        if (!result.ok) await rollbackActivation(email, before);
        return result;
      });
    },
    async syncNow() {
      return serial(async () => {
        const email = loggedEmail();
        const local = dataFor(email);
        if (!local?.code || local.accountChangePending)
          return fail(local?.accountChangePending ? "account_changed" : "inactive");
        const bytes = core.parseCode(local.code);
        const pending = local.pendingCode ? core.parseCode(local.pendingCode) : null;
        return cycle({ email, code: bytes, pendingCode: pending });
      });
    },
    async copyCode() {
      return serial(async () => {
        const state = dataFor(loggedEmail());
        if (!state?.code) return fail("inactive");
        const code = core.parseCode(state.code);
        if (!code) return fail("invalid");
        const formatted = core.formatCode(code);
        clipboard?.writeText?.(formatted);
        lastCopied = formatted;
        return { ok: true };
      });
    },
    clearCopiedCode() {
      clearTemporary(lastCopied);
    },
    async displayCode(password) {
      return serial(async () => {
        const email = loggedEmail();
        const state = dataFor(email);
        if (!state?.code) return fail("inactive");
        const code = core.parseCode(state.code);
        if (!code) return fail("invalid");
        if (password !== undefined) {
          const verified = await account.verifyPassword(password);
          if (!verified.ok) {
            if (verified.status === 429 || verified.code === "rate_limited")
              return { ok: false, code: "rate_limited", error: ERROR_TEXT.rate_limited };
            return {
              ok: false,
              code: verified.code || "password",
              error:
                verified.status === 401
                  ? "Senha da Conta Agzos incorreta."
                  : "Não foi possível confirmar sua senha.",
            };
          }
        }
        if (email !== loggedEmail()) return fail("inactive");
        return { ok: true, code: core.formatCode(code) };
      });
    },
    async regenerateCode() {
      return serial(async () => {
        const email = loggedEmail();
        const local = dataFor(email);
        if (!local?.code || local.accountChangePending) return fail("inactive");
        const fresh = local.pendingCode ? core.parseCode(local.pendingCode) : core.generateCode();
        if (!fresh) return fail("invalid");
        const before = {
          ai: localSnapshot(getAi()),
          local: { ...local, entries: { ...(local.entries || {}) } },
        };
        local.pendingCode = core.encodeCode(fresh);
        save(); // Persist before the request so an accepted PUT can never strand the code.
        const result = await cycle({ email, code: core.parseCode(local.code), pendingCode: fresh });
        if (!result.ok && result.code !== "wrong_code") {
          // Keep pendingCode until we know no accepted write can still arrive.
          local.lastStatus = result.code;
          save();
        }
        if (!result.ok && result.code === "wrong_code") await rollbackActivation(email, before);
        return result.ok ? { ...result, code: core.formatCode(fresh) } : result;
      });
    },
    async devices() {
      const result = await account.syncDevices();
      if (!result.ok)
        return {
          ok: false,
          error:
            apiError(result) === "unauthorized"
              ? "Entre na Conta Agzos novamente."
              : ERROR_TEXT[apiError(result)] || ERROR_TEXT.invalid,
        };
      return {
        ok: true,
        devices: Array.isArray(result.data?.devices)
          ? result.data.devices.map(({ id, label, createdAt, expiresAt, current }) => ({
              id,
              label,
              createdAt,
              expiresAt,
              current,
            }))
          : [],
      };
    },
    async revokeDevice(id) {
      const result = await account.syncRevokeDevice(id);
      return result.ok
        ? { ok: true }
        : {
            ok: false,
            error:
              apiError(result) === "unauthorized"
                ? "Entre na Conta Agzos novamente."
                : ERROR_TEXT[apiError(result)] || ERROR_TEXT.invalid,
          };
    },
    async lostCode(password) {
      return serial(async () => {
        const result = await account.syncVaultDelete(password);
        if (!result.ok) {
          if (result.status === 429 || result.code === "rate_limited")
            return { ok: false, error: ERROR_TEXT.rate_limited };
          return {
            ok: false,
            error:
              result.status === 403
                ? "Senha da Conta Agzos incorreta."
                : ERROR_TEXT[apiError(result)] || ERROR_TEXT.invalid,
          };
        }
        const local = dataFor(loggedEmail());
        if (local)
          Object.assign(local, {
            code: null,
            pendingCode: null,
            counter: 0,
            entries: {},
            knownVault: false,
            lastSyncAt: 0,
            lastStatus: "inactive",
          });
        save();
        return { ok: true };
      });
    },
    async logout(performLogout, keepKeys) {
      return serial(async () => {
        clearTimeout(changeTimer);
        const email = loggedEmail();
        const result = await performLogout();
        const local = dataFor(email);
        if (local)
          Object.assign(local, {
            code: null,
            pendingCode: null,
            counter: 0,
            entries: {},
            knownVault: false,
            lastSyncAt: 0,
            lastStatus: "inactive",
          });
        if (!keepKeys)
          getAi().applySyncEntries(Object.fromEntries(PROVIDERS.map((id) => [`key:${id}`, null])));
        save();
        return result;
      });
    },
    async forgetAfterDelete(performDelete) {
      return serial(async () => {
        clearTimeout(changeTimer);
        const email = loggedEmail();
        const result = await performDelete();
        if (result?.ok && email) {
          const local = dataFor(email);
          Object.assign(local, {
            code: null,
            pendingCode: null,
            counter: 0,
            entries: {},
            knownVault: false,
            lastSyncAt: 0,
            lastStatus: "inactive",
          });
          save();
        }
        return result;
      });
    },
    async runAccountMutation(work) {
      return serial(async () => {
        const result = await work();
        const email = account.state()?.email;
        if (result?.ok && email) {
          const store = load();
          const previous = store.lastEmail;
          const local = localSnapshot(getAi());
          const hasKeys = Object.entries(local).some(
            ([name, value]) =>
              name.startsWith("key:") && typeof value === "string" && value.length > 0,
          );
          if (previous && previous !== accountKey(email) && hasKeys) {
            const state = dataFor(email);
            state.accountChangePending = true;
            state.fromEmail = previous;
          } else {
            dataFor(email);
            store.lastEmail = accountKey(email);
            save();
          }
        }
        return result;
      });
    },
  };
}

module.exports = { createAgzosSync, _internals: { FILE_NAME, PROVIDERS, KNOWN_NAMES, ERROR_TEXT } };
