// 5.3: Agzos Browser como navegador padrão (flag `default_browser`).
//
// - Windows: desde o 8 nenhum app consegue se tornar padrão sozinho. O que dá para fazer é
//   registrar o app em HKCU (Capabilities, URLAssociations, RegisteredApplications,
//   StartMenuInternet), avisar o Explorer (SHChangeNotify) e abrir Configurações → Apps
//   padrão já na página do Agzos (`ms-settings:defaultapps?registeredAppUser=...`). O
//   instalador (scripts/windows-installer.nsi) grava as mesmas chaves; a cópia portátil (ZIP)
//   só fica registrada quando o usuário pede ("Tornar padrão"). Tudo via reg.exe com argv
//   montado aqui (nada vindo do renderer além do clique), nunca por shell.
// - macOS: app.setAsDefaultProtocolClient("http"/"https") abre o diálogo do sistema.
// - Linux: o .desktop do navegador (files.cjs, MimeType x-scheme-handler/http(s)) e
//   `xdg-settings set default-web-browser agzos-browser.desktop` (execFile, argv fixo).
//
// As regras puras ficam exportadas para os testes (src/features/browser/v530-default-browser.test.ts).

const path = require("node:path");

const APP_NAME = "Agzos Browser";
const APP_EXE = "AgzosBrowser.exe";
const COMPANY = "Agzos";
const DESCRIPTION = "Navegador da Agzos";
// Mesmos nomes de electron/win-install.cjs e scripts/windows-installer.nsi.
const HANDLER_PROGID = "AgzosBrowserHTML";
const URL_PROGID = "AgzosBrowserURL";
const CLIENT_NAME = "AgzosBrowser";
const CLIENT_KEY = `HKCU\\Software\\Clients\\StartMenuInternet\\${CLIENT_NAME}`;
const CAPS_KEY = `${CLIENT_KEY}\\Capabilities`;
const CAPS_PATH = `Software\\Clients\\StartMenuInternet\\${CLIENT_NAME}\\Capabilities`;
const REGISTERED_APPS_KEY = "HKCU\\Software\\RegisteredApplications";
const CLASSES = "HKCU\\Software\\Classes";
const WINDOWS_SETTINGS_URI = `ms-settings:defaultapps?registeredAppUser=${encodeURIComponent(APP_NAME)}`;
const URL_SCHEMES = ["http", "https"];
// Tipos oferecidos em "Apps padrão" (o instalador registra mais tipos no "Abrir com").
const FILE_TYPES = [".htm", ".html", ".xhtml", ".svg", ".pdf", ".webp"];
const LINUX_DESKTOP_FILE = "agzos-browser.desktop";
// SHCNE_ASSOCCHANGED: o Explorer relê as associações sem reiniciar a sessão.
const SHELL_NOTIFY_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -Namespace Agzos -Name Shell -MemberDefinition '[DllImport(\"shell32.dll\")] public static extern void SHChangeNotify(int eventId, uint flags, System.IntPtr item1, System.IntPtr item2);'",
  "[Agzos.Shell]::SHChangeNotify(0x08000000, 0, [System.IntPtr]::Zero, [System.IntPtr]::Zero)",
].join("\n");

/** Caminho do executável aceito no registro (absoluto, .exe, sem aspas nem metacaracteres). */
function validExe(execPath) {
  const exe = String(execPath ?? "");
  if (!path.win32.isAbsolute(exe) || /["<>|%\r\n]/.test(exe) || !/\.exe$/i.test(exe)) return null;
  return exe;
}

function regSz(key, name, data) {
  return name === ""
    ? ["add", key, "/ve", "/t", "REG_SZ", "/d", data, "/f"]
    : ["add", key, "/v", name, "/t", "REG_SZ", "/d", data, "/f"];
}

function regDword(key, name, data) {
  return ["add", key, "/v", name, "/t", "REG_DWORD", "/d", String(data), "/f"];
}

/**
 * Argumentos do reg.exe (um array por chamada) que registram o Agzos como navegador em
 * HKCU, no mesmo formato que Chrome e Firefox gravam numa instalação por usuário:
 * ProgIDs com FriendlyTypeName/"URL Protocol"/subchave Application (nome, ícone e
 * AppUserModelID), StartMenuInternet com Capabilities (ApplicationIcon, Startmenu,
 * URLAssociations, FileAssociations) e a entrada em RegisteredApplications, que é o que
 * põe o app na lista "Selecione um aplicativo" e em Apps padrão. Null se o caminho não
 * servir.
 */
function windowsRegistration(execPath, { appUserModelId } = {}) {
  const exe = validExe(execPath);
  if (!exe) return null;
  const aumid = /^[\w.-]{1,128}$/.test(String(appUserModelId ?? "")) ? appUserModelId : null;
  const command = `"${exe}" "%1"`;
  const icon = `"${exe}",0`;
  const args = [];
  const progId = (id, label, isUrl) => {
    const key = `${CLASSES}\\${id}`;
    args.push(regSz(key, "", label), regSz(key, "FriendlyTypeName", label));
    if (isUrl) args.push(regSz(key, "URL Protocol", ""), regDword(key, "EditFlags", 2));
    if (aumid) args.push(regSz(key, "AppUserModelId", aumid));
    args.push(
      regSz(`${key}\\DefaultIcon`, "", icon),
      regSz(`${key}\\shell\\open\\command`, "", command),
      regSz(`${key}\\Application`, "ApplicationName", APP_NAME),
      regSz(`${key}\\Application`, "ApplicationIcon", icon),
      regSz(`${key}\\Application`, "ApplicationCompany", COMPANY),
      regSz(`${key}\\Application`, "ApplicationDescription", DESCRIPTION),
    );
    if (aumid) args.push(regSz(`${key}\\Application`, "AppUserModelId", aumid));
  };
  progId(URL_PROGID, `${APP_NAME} URL`, true);
  progId(HANDLER_PROGID, `${APP_NAME} HTML Document`, false);

  const apps = `${CLASSES}\\Applications\\${APP_EXE}`;
  args.push(
    regSz(apps, "FriendlyAppName", APP_NAME),
    regSz(`${apps}\\DefaultIcon`, "", icon),
    regSz(`${apps}\\shell\\open\\command`, "", command),
  );

  args.push(
    regSz(CLIENT_KEY, "", APP_NAME),
    regSz(`${CLIENT_KEY}\\DefaultIcon`, "", icon),
    regSz(`${CLIENT_KEY}\\shell\\open\\command`, "", `"${exe}"`),
    regDword(`${CLIENT_KEY}\\InstallInfo`, "IconsVisible", 1),
    regSz(CAPS_KEY, "ApplicationName", APP_NAME),
    regSz(CAPS_KEY, "ApplicationDescription", DESCRIPTION),
    regSz(CAPS_KEY, "ApplicationIcon", icon),
    regSz(`${CAPS_KEY}\\Startmenu`, "StartMenuInternet", CLIENT_NAME),
  );
  for (const scheme of URL_SCHEMES) {
    args.push(regSz(`${CAPS_KEY}\\URLAssociations`, scheme, URL_PROGID));
  }
  for (const ext of FILE_TYPES) {
    args.push(regSz(`${CAPS_KEY}\\FileAssociations`, ext, HANDLER_PROGID));
  }
  for (const ext of [".htm", ".html"]) {
    args.push([
      "add",
      `${CLASSES}\\${ext}\\OpenWithProgids`,
      "/v",
      HANDLER_PROGID,
      "/t",
      "REG_NONE",
      "/f",
    ]);
  }
  // Por último: só aparece na lista quando o resto já está gravado.
  args.push(regSz(REGISTERED_APPS_KEY, APP_NAME, CAPS_PATH));
  return args;
}

/** Consultas da escolha do usuário (UserChoiceLatest é o formato novo do Windows 11). */
function windowsChoiceQueries(scheme) {
  if (!URL_SCHEMES.includes(scheme)) return [];
  const base = `HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\${scheme}`;
  return [
    ["query", `${base}\\UserChoiceLatest`, "/v", "ProgId"],
    ["query", `${base}\\UserChoice`, "/v", "ProgId"],
  ];
}

/** Consulta de "o Agzos está em RegisteredApplications?". */
function windowsRegisteredQuery() {
  return ["query", REGISTERED_APPS_KEY, "/v", APP_NAME];
}

/** ProgId na saída do `reg query ... /v ProgId` (null se não houver). */
function parseRegProgId(stdout) {
  const match = /^\s*ProgId\s+REG_SZ\s+(.+?)\s*$/im.exec(String(stdout ?? ""));
  return match ? match[1] : null;
}

/** Valor na saída do `reg query <chave> /v <nome>` (null se não houver). */
function parseRegValue(stdout, name) {
  for (const line of String(stdout ?? "").split(/\r?\n/)) {
    const parts = line.trim().split(/\s{2,}|\t/);
    if (parts[0] === name && parts[1]?.startsWith("REG_")) return parts.slice(2).join(" ");
  }
  return null;
}

/** É o padrão no Windows quando http e https apontam para o ProgID do Agzos. */
function windowsIsDefault(progIds) {
  return URL_SCHEMES.every((scheme) => progIds?.[scheme] === URL_PROGID);
}

/** `xdg-settings get default-web-browser` → é o Agzos? */
function parseXdgDefault(stdout) {
  const name = String(stdout ?? "").trim();
  return { current: name || null, isDefault: name === LINUX_DESKTOP_FILE };
}

function xdgGetArgs() {
  return ["get", "default-web-browser"];
}

function xdgSetArgs() {
  return ["set", "default-web-browser", LINUX_DESKTOP_FILE];
}

/** O aviso "Tornar padrão?" aparece uma vez: só se der para mudar e ainda não for. */
function shouldOfferDefault({ enabled, supported, isDefault, dismissed }) {
  return Boolean(enabled && supported && isDefault === false && !dismissed);
}

/** Marca do último registro automático (versão + caminho): só regrava quando muda. */
function registrationMark({ version, execPath }) {
  return `${String(version ?? "")}|${String(execPath ?? "")}`;
}

/**
 * Serviço com as dependências do Electron injetadas (para os testes).
 *
 * @param {object} deps
 * @param {string} deps.platform process.platform
 * @param {boolean} deps.canRegister app empacotado (ou teste): pode gravar registro/.desktop
 * @param {string} deps.execPath executável do app
 * @param {string} [deps.appUserModelId]
 * @param {Function} deps.execFile child_process.execFile
 * @param {Function} deps.openExternal shell.openExternal
 * @param {object} deps.app app do Electron (isDefaultProtocolClient/setAsDefaultProtocolClient)
 * @param {Function} [deps.ensureDesktopEntry] grava o .desktop (Linux); true se existe
 * @param {Function} [deps.powershellArgs] argv do powershell.exe para um script
 */
function createDefaultBrowser(deps) {
  const {
    platform,
    canRegister,
    execPath,
    appUserModelId,
    execFile,
    openExternal,
    app,
    ensureDesktopEntry = () => false,
    powershellArgs = null,
  } = deps;

  const run = (file, args) =>
    new Promise((resolve) => {
      execFile(file, args, { windowsHide: true, timeout: 15_000 }, (error, stdout) =>
        resolve({ ok: !error, stdout: String(stdout ?? "") }),
      );
    });

  async function windowsChoice(scheme) {
    for (const args of windowsChoiceQueries(scheme)) {
      const result = await run("reg.exe", args);
      const progId = result.ok ? parseRegProgId(result.stdout) : null;
      if (progId) return progId;
    }
    return null;
  }

  async function registerWindows() {
    const all = windowsRegistration(execPath, { appUserModelId });
    if (!all) return false;
    let ok = true;
    for (const args of all) {
      const result = await run("reg.exe", args);
      if (!result.ok) ok = false;
    }
    if (powershellArgs) await run("powershell.exe", powershellArgs(SHELL_NOTIFY_SCRIPT));
    return ok;
  }

  async function state() {
    if (platform === "win32") {
      const [http, https, registered] = await Promise.all([
        windowsChoice("http"),
        windowsChoice("https"),
        run("reg.exe", windowsRegisteredQuery()),
      ]);
      return {
        platform,
        supported: true,
        isDefault: windowsIsDefault({ http, https }),
        registered: Boolean(registered.ok && parseRegValue(registered.stdout, APP_NAME)),
        current: https,
      };
    }
    if (platform === "darwin") {
      const isDefault = URL_SCHEMES.every((scheme) => app.isDefaultProtocolClient(scheme));
      return { platform, supported: canRegister, isDefault, registered: true, current: null };
    }
    if (platform === "linux") {
      const result = await run("xdg-settings", xdgGetArgs());
      if (!result.ok) {
        return { platform, supported: false, isDefault: null, registered: false, current: null };
      }
      const parsed = parseXdgDefault(result.stdout);
      return {
        platform,
        supported: canRegister,
        isDefault: parsed.isDefault,
        registered: canRegister,
        current: parsed.current,
      };
    }
    return { platform, supported: false, isDefault: null, registered: false, current: null };
  }

  /**
   * Pede para ser o padrão. Windows: registra e abre Apps padrão (quem escolhe é o
   * usuário). macOS: diálogo do sistema. Linux: xdg-settings.
   */
  async function makeDefault() {
    if (!canRegister) return { ok: false, error: "unsupported" };
    if (platform === "win32") {
      const registered = await registerWindows();
      if (!registered) return { ok: false, error: "register_failed" };
      try {
        await openExternal(WINDOWS_SETTINGS_URI);
      } catch {
        return { ok: false, error: "settings_failed" };
      }
      return { ok: true, action: "settings" };
    }
    if (platform === "darwin") {
      const ok = URL_SCHEMES.map((scheme) => app.setAsDefaultProtocolClient(scheme)).every(Boolean);
      return ok ? { ok: true, action: "system" } : { ok: false, error: "refused" };
    }
    if (platform === "linux") {
      if (!ensureDesktopEntry()) return { ok: false, error: "desktop_entry" };
      const result = await run("xdg-settings", xdgSetArgs());
      return result.ok ? { ok: true, action: "done" } : { ok: false, error: "xdg_failed" };
    }
    return { ok: false, error: "unsupported" };
  }

  return { state, makeDefault, registerWindows };
}

module.exports = {
  APP_NAME,
  CAPS_PATH,
  HANDLER_PROGID,
  LINUX_DESKTOP_FILE,
  URL_PROGID,
  WINDOWS_SETTINGS_URI,
  createDefaultBrowser,
  parseRegProgId,
  parseRegValue,
  parseXdgDefault,
  registrationMark,
  shouldOfferDefault,
  windowsChoiceQueries,
  windowsIsDefault,
  windowsRegisteredQuery,
  windowsRegistration,
  xdgGetArgs,
  xdgSetArgs,
};
