// 5.5 (flag cookie_editor): editor de cookies nativo, como a extensão Cookie-Editor, mas
// sem extensão. Tudo aqui no main com `session.cookies` da própria guia: a casca manda
// só o id da guia (da janela dela) e recebe os cookies do site aberto nela, da partição
// dela (normal, anônima, Session Tab ou perfil Google). O endereço vem do webContents da
// guia, nunca da casca. Regras puras em electron/cookie-rules.cjs.

const path = require("node:path");

const rules = require("./cookie-rules.cjs");

const FILTERS = {
  json: [{ name: "JSON (Cookie-Editor)", extensions: ["json"] }],
  netscape: [{ name: "cookies.txt (Netscape)", extensions: ["txt"] }],
};

const identityOf = (value) =>
  value && typeof value === "object"
    ? {
        name: typeof value.name === "string" ? value.name : "",
        domain: typeof value.domain === "string" ? value.domain : "",
        path: typeof value.path === "string" ? value.path : "/",
        hostOnly: value.hostOnly === true,
        secure: value.secure === true,
      }
    : null;

/**
 * IPC `cookies:*`, só da casca de uma janela (`targetOf` acha a guia na janela do evento)
 * e com a flag ligada.
 *
 * - `targetOf(event, tabId)` → `{ contents, parent, partition }` ou null;
 * - `clipboard`, `dialog`, `fs` do Electron/Node; `defaultDir()` para os diálogos.
 */
function installCookieEditor({ ipcMain, dialog, fs, clipboard, targetOf, enabled, defaultDir }) {
  /** Guia, página http(s) e cookies dela (ou o erro para a casca). */
  function resolve(event, payload) {
    if (!enabled()) return { error: { ok: false, error: "unavailable" } };
    const target = targetOf(event, Number(payload?.tabId));
    if (!target) return { error: { ok: false, error: "tab" } };
    const page = rules.pageOf(target.contents.getURL());
    if (!page) return { error: { ok: false, error: "page", partition: target.partition } };
    return { target, page, cookies: target.contents.session.cookies };
  }

  async function listOf(cookies, page) {
    const all = await cookies.get({}).catch(() => []);
    return rules.cookiesForHost(all, page.host);
  }

  async function done(target, cookies, page, reload, extra = {}) {
    if (typeof cookies.flushStore === "function") await cookies.flushStore().catch(() => {});
    if (reload && !target.contents.isDestroyed()) target.contents.reload();
    return { ok: true, ...extra, ...(await snapshot(target, cookies, page)) };
  }

  async function snapshot(target, cookies, page) {
    return {
      url: page.url,
      host: page.host,
      partition: target.partition,
      cookies: await listOf(cookies, page),
    };
  }

  /** Grava o cookie validado; se falhar, devolve a mensagem. */
  async function setChecked(cookies, checked) {
    try {
      await cookies.set(checked.details);
      return null;
    } catch (error) {
      return String(error?.message ?? error).slice(0, 200) || "O Chromium recusou o cookie.";
    }
  }

  /** Tira um cookie exato e devolve os que o Chromium levou junto (mesmo nome e URL). */
  async function removeExact(cookies, page, items, target) {
    const collateral = rules.collateralOf(items, target, page);
    await cookies.remove(rules.urlOfCookie(target, page), target.name);
    const after = await cookies.get({}).catch(() => []);
    for (const item of collateral) {
      if (after.some((cookie) => rules.sameCookie(rules.toItem(cookie), item))) continue;
      const checked = rules.validateCookie(item, page);
      if (checked.ok) await setChecked(cookies, checked);
    }
  }

  ipcMain.handle("cookies:list", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    return { ok: true, ...(await snapshot(resolved.target, resolved.cookies, resolved.page)) };
  });

  // Criar (sem `original`) ou editar (com o cookie como estava).
  ipcMain.handle("cookies:save", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const { target, page, cookies } = resolved;
    const checked = rules.validateCookie(payload?.cookie, page);
    if (!checked.ok) return checked;
    const items = await listOf(cookies, page);
    const original = identityOf(payload?.original);
    const before = original ? items.find((item) => rules.sameCookie(item, original)) : null;
    if (original && !before)
      return { ok: false, error: "missing", message: "O cookie mudou ou sumiu: atualize a lista." };
    if (before && !rules.sameCookie(before, checked.cookie)) {
      await removeExact(cookies, page, items, before);
    }
    const failed = await setChecked(cookies, checked);
    if (failed) {
      // Volta o cookie de antes (a troca de nome, domínio ou caminho não pela metade).
      if (before && !rules.sameCookie(before, checked.cookie)) {
        const restore = rules.validateCookie(before, page);
        if (restore.ok) await setChecked(cookies, restore);
      }
      return { ok: false, error: "set", message: failed };
    }
    return done(target, cookies, page, payload?.reload === true);
  });

  ipcMain.handle("cookies:remove", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const { target, page, cookies } = resolved;
    const wanted = identityOf(payload?.cookie);
    const items = await listOf(cookies, page);
    const item = wanted ? items.find((entry) => rules.sameCookie(entry, wanted)) : null;
    if (!item) return { ok: false, error: "missing", message: "O cookie já não existe." };
    await removeExact(cookies, page, items, item);
    return done(target, cookies, page, payload?.reload === true);
  });

  // Apagar todos os cookies que valem para o site da guia (host e domínios pais).
  ipcMain.handle("cookies:clear", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const { target, page, cookies } = resolved;
    const items = await listOf(cookies, page);
    for (const item of items) {
      await cookies.remove(rules.urlOfCookie(item, page), item.name).catch(() => {});
    }
    return done(target, cookies, page, payload?.reload === true, { removed: items.length });
  });

  ipcMain.handle("cookies:copy", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const wanted = identityOf(payload?.cookie);
    const items = await listOf(resolved.cookies, resolved.page);
    const item = wanted ? items.find((entry) => rules.sameCookie(entry, wanted)) : null;
    if (!item) return { ok: false, error: "missing", message: "O cookie já não existe." };
    clipboard.writeText(item.value);
    return { ok: true };
  });

  // Exportar os cookies do site: para a área de transferência ou um arquivo (diálogo aqui).
  ipcMain.handle("cookies:export", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const { target, page, cookies } = resolved;
    const format = payload?.format === "netscape" ? "netscape" : "json";
    const items = await listOf(cookies, page);
    const text = format === "netscape" ? rules.toNetscape(items) : rules.toCookieEditorJson(items);
    if (payload?.to !== "file") {
      clipboard.writeText(text);
      return { ok: true, count: items.length, to: "clipboard" };
    }
    const dir = defaultDir();
    const fileName = rules.exportFileName(page.host, format);
    const result = await dialog.showSaveDialog(target.parent, {
      title: "Exportar cookies",
      defaultPath: dir ? path.join(dir, fileName) : fileName,
      filters: FILTERS[format],
    });
    if (result.canceled || !result.filePath) return { ok: false, error: "canceled" };
    try {
      await fs.promises.writeFile(result.filePath, text, { encoding: "utf8", mode: 0o600 });
    } catch {
      return { ok: false, error: "write", message: "Não foi possível gravar o arquivo." };
    }
    return { ok: true, count: items.length, to: "file", fileName: path.basename(result.filePath) };
  });

  // Importar de texto colado ou de um arquivo escolhido no diálogo do main.
  ipcMain.handle("cookies:import", async (event, payload) => {
    const resolved = await resolve(event, payload);
    if (resolved.error) return resolved.error;
    const { target, page, cookies } = resolved;
    let text = typeof payload?.text === "string" ? payload.text : null;
    if (text === null) {
      const result = await dialog.showOpenDialog(target.parent, {
        title: "Importar cookies",
        properties: ["openFile"],
        filters: [
          { name: "Cookies (JSON ou cookies.txt)", extensions: ["json", "txt"] },
          { name: "Todos os arquivos", extensions: ["*"] },
        ],
      });
      const file = result.canceled ? null : result.filePaths?.[0];
      if (!file) return { ok: false, error: "canceled" };
      try {
        const stat = await fs.promises.stat(file);
        if (!stat.isFile()) return { ok: false, error: "read", message: "Escolha um arquivo." };
        if (stat.size > rules.MAX_IMPORT_BYTES) {
          return { ok: false, error: "size", message: "Arquivo grande demais (máximo de 1 MB)." };
        }
        text = await fs.promises.readFile(file, "utf8");
      } catch {
        return { ok: false, error: "read", message: "Não foi possível ler o arquivo." };
      }
    }
    const parsed = rules.parseImport(text);
    if (!parsed.ok) return parsed;
    const plan = rules.planImport(parsed.entries, page);
    let imported = 0;
    const skipped = [...plan.skipped];
    for (const checked of plan.valid) {
      const failed = await setChecked(cookies, checked);
      if (failed) skipped.push({ name: checked.details.name.slice(0, 80), reason: "set" });
      else imported += 1;
    }
    return done(target, cookies, page, payload?.reload === true && imported > 0, {
      imported,
      skipped: skipped.slice(0, 50),
      skippedCount: skipped.length,
      format: parsed.format,
    });
  });
}

module.exports = { installCookieEditor };
