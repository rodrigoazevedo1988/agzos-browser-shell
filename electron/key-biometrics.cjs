// Desbloqueio do Agzos Key por biometria (5.1). Opt-in, desligado por padrão: nenhum
// diálogo do sistema aparece enquanto o usuário não ligar. Sem módulo nativo:
//  - macOS: systemPreferences.canPromptTouchID()/promptTouchID();
//  - Windows: WinRT UserConsentVerifier (Windows Hello) via powershell.exe, com execFile e
//    argv fixo (o script vai em -EncodedCommand; nada vindo do usuário entra no comando);
//  - Linux: indisponível.
// A senha mestra fica só aqui no main, cifrada pelo safeStorage em <userData>
// (agzos-key-bio.bin, 0600). Nunca vai ao renderer, a logs nem a arquivos de estado.

const fs = require("node:fs");
const path = require("node:path");

const FILE_NAME = "agzos-key-bio.bin";
const CHECK_TIMEOUT_MS = 10_000;
const VERIFY_TIMEOUT_MS = 60_000;
const AVAILABILITY_TTL_MS = 30_000;
const REASON = "Desbloquear o Agzos Key";

// Ajuda do script: espera uma IAsyncOperation do WinRT como uma Task do .NET.
const PS_PRELUDE = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
} | Select-Object -First 1
function Await($operation, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
  [void]$task.Wait(-1)
  $task.Result
}
`;

// A mensagem do diálogo vem de variável de ambiente fixa, nunca é montada no script.
const PS_CHECK = `${PS_PRELUDE}
$result = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
Write-Output $result.ToString()
`;

const PS_VERIFY = `${PS_PRELUDE}
$result = Await ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:AGZOS_BIO_MESSAGE)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
Write-Output $result.ToString()
`;

/** Argumentos fixos do powershell.exe para um script (UTF-16LE em base64). */
function powershellArgs(script) {
  return [
    "-NoProfile",
    "-NonInteractive",
    "-NoLogo",
    "-ExecutionPolicy",
    "Bypass",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ];
}

/** Saída do CheckAvailabilityAsync → disponível ou não. */
function parseAvailability(stdout) {
  return String(stdout ?? "").trim() === "Available";
}

/** Saída do RequestVerificationAsync → "ok" ou o motivo da falha. */
function parseVerification(stdout) {
  const value = String(stdout ?? "").trim();
  if (value === "Verified") return "ok";
  if (value === "Canceled") return "bio_cancelled";
  if (
    value === "DeviceNotPresent" ||
    value === "NotConfiguredForUser" ||
    value === "DisabledByPolicy"
  )
    return "bio_unavailable";
  return "bio_failed";
}

function bioError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

/**
 * @param {object} deps
 * @param {string} deps.userDataDir
 * @param {{ isEncryptionAvailable(): boolean, encryptString(s: string): Buffer, decryptString(b: Buffer): string }} deps.safeStorage
 * @param {string} [deps.platform]
 * @param {{ canPromptTouchID(): boolean, promptTouchID(reason: string): Promise<void> }} [deps.systemPreferences]
 * @param {Function} [deps.execFile] child_process.execFile (injetável nos testes)
 * @param {() => number} [deps.now]
 */
function createKeyBiometrics({
  userDataDir,
  safeStorage,
  platform = process.platform,
  systemPreferences = null,
  execFile = require("node:child_process").execFile,
  now = Date.now,
}) {
  const file = path.join(userDataDir, FILE_NAME);
  let cached = null; // { at, value }

  function run(script, timeout, env) {
    return new Promise((resolve, reject) => {
      execFile(
        "powershell.exe",
        powershellArgs(script),
        { timeout, windowsHide: true, env: { ...process.env, ...env }, maxBuffer: 64 * 1024 },
        (error, stdout) => (error ? reject(error) : resolve(String(stdout))),
      );
    });
  }

  /** Há um jeito de verificar a pessoa neste computador? Sem diálogo. */
  async function availability(force = false) {
    if (!force && cached && now() - cached.at < AVAILABILITY_TTL_MS) return cached.value;
    let value = { available: false, kind: null };
    try {
      if (platform === "darwin") {
        if (systemPreferences?.canPromptTouchID?.()) value = { available: true, kind: "touchid" };
      } else if (platform === "win32") {
        const out = await run(PS_CHECK, CHECK_TIMEOUT_MS, {});
        if (parseAvailability(out)) value = { available: true, kind: "hello" };
      }
    } catch {
      value = { available: false, kind: null };
    }
    cached = { at: now(), value };
    return value;
  }

  /** Mostra o diálogo do sistema. Resolve se verificou; rejeita com bio_*. */
  async function verify() {
    if (platform === "darwin") {
      if (!systemPreferences?.canPromptTouchID?.()) throw bioError("bio_unavailable");
      try {
        await systemPreferences.promptTouchID(REASON);
      } catch (error) {
        // O Electron rejeita com "User canceled the authentication"/"...cancelled".
        throw bioError(/cancel/i.test(String(error?.message)) ? "bio_cancelled" : "bio_failed");
      }
      return;
    }
    if (platform === "win32") {
      let out;
      try {
        out = await run(PS_VERIFY, VERIFY_TIMEOUT_MS, { AGZOS_BIO_MESSAGE: REASON });
      } catch {
        throw bioError("bio_failed");
      }
      const result = parseVerification(out);
      if (result !== "ok") throw bioError(result);
      return;
    }
    throw bioError("bio_unavailable");
  }

  function enabled() {
    try {
      return fs.existsSync(file);
    } catch {
      return false;
    }
  }

  function remove() {
    try {
      fs.rmSync(file, { force: true });
    } catch {
      // Sem permissão para apagar: o próximo desbloqueio tenta de novo.
    }
  }

  async function state() {
    const info = await availability();
    return {
      available: info.available,
      kind: info.kind,
      enabled: info.available && enabled(),
      // Sem chaveiro não dá para guardar a senha: a interface explica em vez de ligar.
      keyring: Boolean(safeStorage?.isEncryptionAvailable?.()),
    };
  }

  /**
   * Liga: `validate(masterPassword)` precisa confirmar a senha (o unlock do cofre) e
   * lança se estiver errada. Só então a biometria é confirmada e a senha é gravada.
   */
  async function enable(masterPassword, validate) {
    if (typeof masterPassword !== "string" || !masterPassword) {
      throw bioError("invalid_master_password");
    }
    if (!safeStorage?.isEncryptionAvailable?.()) throw bioError("no_keyring");
    if (!(await availability(true)).available) throw bioError("bio_unavailable");
    await validate(masterPassword);
    await verify();
    const data = safeStorage.encryptString(masterPassword);
    fs.mkdirSync(userDataDir, { recursive: true });
    fs.writeFileSync(file, data, { mode: 0o600 });
    try {
      fs.chmodSync(file, 0o600);
    } catch {
      // Windows não tem modo POSIX; o arquivo fica na pasta do usuário.
    }
    return { enabled: true };
  }

  function disable() {
    remove();
    return { enabled: false };
  }

  /**
   * Desbloqueia: biometria → decifra → `unlock(senha)`. Senha mestra trocada (o unlock
   * recusa) apaga o arquivo e volta para a senha digitada; outros erros (rede) mantêm.
   */
  async function unlockWith(unlock) {
    if (!enabled()) throw bioError("bio_not_enabled");
    if (!safeStorage?.isEncryptionAvailable?.()) throw bioError("no_keyring");
    await verify();
    let password;
    try {
      password = safeStorage.decryptString(fs.readFileSync(file));
    } catch {
      remove();
      throw bioError("bio_stale");
    }
    try {
      return await unlock(password);
    } catch (error) {
      if (error?.message === "invalid_master_password") {
        remove();
        throw bioError("bio_stale");
      }
      throw error;
    } finally {
      password = "";
    }
  }

  return { state, availability, enable, disable, unlockWith, enabled };
}

module.exports = {
  createKeyBiometrics,
  // exportados para teste
  _internals: {
    parseAvailability,
    parseVerification,
    powershellArgs,
    PS_CHECK,
    PS_VERIFY,
    FILE_NAME,
  },
};
