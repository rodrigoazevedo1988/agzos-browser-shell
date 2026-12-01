import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// 5.3 bloco A: navegador padrão (electron/default-browser.cjs).
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const require = createRequire(import.meta.url);

type Args = string[];
type Result = { ok: boolean; action?: string; error?: string };
type State = { supported: boolean; isDefault: boolean | null; registered: boolean };
type ExecFile = (
  file: string,
  args: Args,
  options: object,
  callback: (error: Error | null, stdout?: string) => void,
) => void;

const db = require(path.join(root, "electron/default-browser.cjs")) as {
  APP_NAME: string;
  URL_PROGID: string;
  WINDOWS_SETTINGS_URI: string;
  LINUX_DESKTOP_FILE: string;
  windowsRegistration: (exe: string, options?: { appUserModelId?: string }) => Args[] | null;
  windowsChoiceQueries: (scheme: string) => Args[];
  parseRegProgId: (stdout: string) => string | null;
  parseRegValue: (stdout: string, name: string) => string | null;
  windowsIsDefault: (ids: Record<string, string | null>) => boolean;
  parseXdgDefault: (stdout: string) => { current: string | null; isDefault: boolean };
  xdgSetArgs: () => Args;
  shouldOfferDefault: (input: Record<string, unknown>) => boolean;
  registrationMark: (input: { version: string; execPath: string }) => string;
  createDefaultBrowser: (deps: Record<string, unknown>) => {
    state: () => Promise<State>;
    makeDefault: () => Promise<Result>;
  };
};

const EXE = "C:\\Users\\Ana\\AppData\\Local\\Programs\\Agzos Browser\\AgzosBrowser.exe";

/** Valor gravado por `reg add <chave> /v <nome>` (ou /ve) na lista de argumentos. */
function valueOf(all: Args[], key: string, name: string) {
  const hit = all.find(
    (args) => args[1] === key && (name === "" ? args[2] === "/ve" : args[3] === name),
  );
  return hit ? hit[hit.indexOf("/d") + 1] : undefined;
}

describe("5.3: registro de navegador no Windows", () => {
  const all = db.windowsRegistration(EXE, { appUserModelId: "br.agzos.browser" })!;
  const caps = "HKCU\\Software\\Clients\\StartMenuInternet\\AgzosBrowser\\Capabilities";

  it("grava tudo em HKCU com reg add e argv fixo", () => {
    expect(all.length).toBeGreaterThan(20);
    for (const args of all) {
      expect(args[0]).toBe("add");
      expect(args[1]).toMatch(/^HKCU\\Software\\/);
      expect(args.at(-1)).toBe("/f");
    }
  });

  it("tem o que o Windows 11 usa para listar o app (Capabilities, StartMenu, ProgID)", () => {
    expect(valueOf(all, `${caps}\\URLAssociations`, "https")).toBe("AgzosBrowserURL");
    expect(valueOf(all, `${caps}\\URLAssociations`, "http")).toBe("AgzosBrowserURL");
    expect(valueOf(all, caps, "ApplicationIcon")).toBe(`"${EXE}",0`);
    expect(valueOf(all, `${caps}\\Startmenu`, "StartMenuInternet")).toBe("AgzosBrowser");
    const url = "HKCU\\Software\\Classes\\AgzosBrowserURL";
    expect(valueOf(all, url, "URL Protocol")).toBe("");
    expect(valueOf(all, url, "FriendlyTypeName")).toBe("Agzos Browser URL");
    expect(valueOf(all, `${url}\\Application`, "ApplicationName")).toBe("Agzos Browser");
    expect(valueOf(all, `${url}\\Application`, "AppUserModelId")).toBe("br.agzos.browser");
    expect(valueOf(all, `${url}\\shell\\open\\command`, "")).toBe(`"${EXE}" "%1"`);
    // RegisteredApplications por último e com o nome usado em ms-settings.
    expect(all.at(-1)).toEqual([
      "add",
      "HKCU\\Software\\RegisteredApplications",
      "/v",
      "Agzos Browser",
      "/t",
      "REG_SZ",
      "/d",
      "Software\\Clients\\StartMenuInternet\\AgzosBrowser\\Capabilities",
      "/f",
    ]);
    expect(db.WINDOWS_SETTINGS_URI).toBe(
      "ms-settings:defaultapps?registeredAppUser=Agzos%20Browser",
    );
  });

  it("recusa caminhos estranhos e AppUserModelID inválido", () => {
    expect(db.windowsRegistration("AgzosBrowser.exe")).toBeNull();
    expect(db.windowsRegistration('C:\\a"b\\AgzosBrowser.exe')).toBeNull();
    expect(db.windowsRegistration("C:\\x\\%PATH%\\AgzosBrowser.exe")).toBeNull();
    expect(db.windowsRegistration("C:\\x\\agzos.sh")).toBeNull();
    const noAumid = db.windowsRegistration(EXE, { appUserModelId: "a b; c" })!;
    expect(noAumid.some((args) => args.includes("AppUserModelId"))).toBe(false);
  });

  it("o instalador grava os mesmos valores novos", () => {
    const nsi = fs.readFileSync(path.join(root, "scripts/windows-installer.nsi"), "utf8");
    for (const text of [
      '"URL Protocol" ""',
      '"FriendlyTypeName"',
      '"${CAPS_KEY}\\Startmenu" "StartMenuInternet" "AgzosBrowser"',
      '"${CAPS_KEY}" "ApplicationIcon"',
      '"ApplicationName" "${APP_NAME}"',
    ]) {
      expect(nsi, text).toContain(text);
    }
  });

  it("lê a escolha do usuário (UserChoiceLatest antes de UserChoice)", () => {
    const queries = db.windowsChoiceQueries("https");
    expect(queries[0]![1]).toMatch(/UrlAssociations\\https\\UserChoiceLatest$/);
    expect(queries[1]![1]).toMatch(/UrlAssociations\\https\\UserChoice$/);
    expect(db.windowsChoiceQueries("ftp")).toEqual([]);
    const out =
      "\r\nHKEY_CURRENT_USER\\Software\\...\\UserChoice\r\n    ProgId    REG_SZ    AgzosBrowserURL\r\n\r\n";
    expect(db.parseRegProgId(out)).toBe("AgzosBrowserURL");
    expect(db.parseRegProgId("ERRO: nada")).toBeNull();
    expect(
      db.parseRegValue(
        "HKEY_CURRENT_USER\\Software\\RegisteredApplications\r\n    Agzos Browser    REG_SZ    Software\\Clients\\x\r\n",
        "Agzos Browser",
      ),
    ).toBe("Software\\Clients\\x");
    expect(db.windowsIsDefault({ http: "AgzosBrowserURL", https: "AgzosBrowserURL" })).toBe(true);
    expect(db.windowsIsDefault({ http: "AgzosBrowserURL", https: "ChromeHTML" })).toBe(false);
    expect(db.windowsIsDefault({ http: null, https: null })).toBe(false);
  });
});

describe("5.3: Linux, aviso e marca", () => {
  it("xdg-settings", () => {
    expect(db.parseXdgDefault("agzos-browser.desktop\n")).toEqual({
      current: "agzos-browser.desktop",
      isDefault: true,
    });
    expect(db.parseXdgDefault("firefox.desktop\n").isDefault).toBe(false);
    expect(db.parseXdgDefault("").current).toBeNull();
    expect(db.xdgSetArgs()).toEqual(["set", "default-web-browser", "agzos-browser.desktop"]);
  });

  it("o aviso só aparece quando dá para mudar, não é padrão e não foi dispensado", () => {
    const base = { enabled: true, supported: true, isDefault: false, dismissed: false };
    expect(db.shouldOfferDefault(base)).toBe(true);
    expect(db.shouldOfferDefault({ ...base, dismissed: true })).toBe(false);
    expect(db.shouldOfferDefault({ ...base, isDefault: true })).toBe(false);
    expect(db.shouldOfferDefault({ ...base, isDefault: null })).toBe(false);
    expect(db.shouldOfferDefault({ ...base, supported: false })).toBe(false);
    expect(db.shouldOfferDefault({ ...base, enabled: false })).toBe(false);
  });

  it("marca muda com a versão ou o caminho", () => {
    const a = db.registrationMark({ version: "5.3.0", execPath: EXE });
    expect(db.registrationMark({ version: "5.3.0", execPath: EXE })).toBe(a);
    expect(db.registrationMark({ version: "5.3.1", execPath: EXE })).not.toBe(a);
    expect(db.registrationMark({ version: "5.3.0", execPath: "D:\\x\\AgzosBrowser.exe" })).not.toBe(
      a,
    );
  });
});

describe("5.3: serviço com dependências falsas", () => {
  function fakeExec(answers: Record<string, string | Error>) {
    const calls: { file: string; args: Args }[] = [];
    const execFile: ExecFile = (file, args, _options, callback) => {
      calls.push({ file, args });
      const key = `${file} ${args.join(" ")}`;
      const hit = Object.entries(answers).find(([prefix]) => key.startsWith(prefix))?.[1];
      if (hit instanceof Error) callback(hit);
      else callback(null, hit ?? "");
    };
    return { calls, execFile };
  }

  it("Windows: registra, avisa o Explorer e abre Apps padrão", async () => {
    const { calls, execFile } = fakeExec({});
    const opened: string[] = [];
    const service = db.createDefaultBrowser({
      platform: "win32",
      canRegister: true,
      execPath: EXE,
      appUserModelId: "br.agzos.browser",
      execFile,
      openExternal: async (url: string) => void opened.push(url),
      app: {},
      powershellArgs: (script: string) => ["-EncodedCommand", script],
    });
    expect(await service.makeDefault()).toEqual({ ok: true, action: "settings" });
    expect(calls.filter((call) => call.file === "reg.exe").length).toBeGreaterThan(20);
    const ps = calls.find((call) => call.file === "powershell.exe")!;
    expect(ps.args[1]).toContain("SHChangeNotify(0x08000000");
    expect(opened).toEqual([db.WINDOWS_SETTINGS_URI]);
  });

  it("Windows: estado pela escolha do usuário", async () => {
    const { execFile } = fakeExec({
      "reg.exe query HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoiceLatest":
        new Error("não existe"),
      "reg.exe query HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice":
        "    ProgId    REG_SZ    AgzosBrowserURL\r\n",
      "reg.exe query HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\https\\UserChoiceLatest":
        "    ProgId    REG_SZ    AgzosBrowserURL\r\n",
      "reg.exe query HKCU\\Software\\RegisteredApplications":
        "    Agzos Browser    REG_SZ    Software\\Clients\\StartMenuInternet\\AgzosBrowser\\Capabilities\r\n",
    });
    const service = db.createDefaultBrowser({
      platform: "win32",
      canRegister: true,
      execPath: EXE,
      execFile,
      openExternal: async () => {},
      app: {},
    });
    expect(await service.state()).toMatchObject({
      supported: true,
      isDefault: true,
      registered: true,
    });
  });

  it("macOS: diálogo do sistema para http e https", async () => {
    const asked: string[] = [];
    const service = db.createDefaultBrowser({
      platform: "darwin",
      canRegister: true,
      execPath: "/Applications/Agzos Browser.app/Contents/MacOS/Agzos Browser",
      execFile: () => {},
      openExternal: async () => {},
      app: {
        isDefaultProtocolClient: (scheme: string) => asked.includes(scheme),
        setAsDefaultProtocolClient: (scheme: string) => (asked.push(scheme), true),
      },
    });
    expect((await service.state()).isDefault).toBe(false);
    expect(await service.makeDefault()).toEqual({ ok: true, action: "system" });
    expect(asked).toEqual(["http", "https"]);
    expect((await service.state()).isDefault).toBe(true);
  });

  it("Linux: garante o .desktop e chama xdg-settings", async () => {
    let entry = false;
    const { calls, execFile } = fakeExec({
      "xdg-settings get default-web-browser": "firefox.desktop\n",
    });
    const service = db.createDefaultBrowser({
      platform: "linux",
      canRegister: true,
      execPath: "/opt/agzos/agzos-browser",
      execFile,
      openExternal: async () => {},
      app: {},
      ensureDesktopEntry: () => (entry = true),
    });
    expect(await service.state()).toMatchObject({ supported: true, isDefault: false });
    expect(await service.makeDefault()).toEqual({ ok: true, action: "done" });
    expect(entry).toBe(true);
    expect(calls.at(-1)).toEqual({
      file: "xdg-settings",
      args: ["set", "default-web-browser", "agzos-browser.desktop"],
    });
  });

  it("sem poder registrar (dev) ou sem xdg-settings, não mexe em nada", async () => {
    const { calls, execFile } = fakeExec({ "xdg-settings": new Error("ENOENT") });
    const service = db.createDefaultBrowser({
      platform: "linux",
      canRegister: false,
      execPath: "/x/electron",
      execFile,
      openExternal: async () => {},
      app: {},
    });
    expect(await service.makeDefault()).toEqual({ ok: false, error: "unsupported" });
    expect((await service.state()).supported).toBe(false);
    expect(calls.every((call) => call.args[0] === "get")).toBe(true);
  });
});
