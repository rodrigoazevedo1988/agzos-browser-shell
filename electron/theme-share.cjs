// 5.4 (flag theme_share): exportar e importar temas (`.agzostheme`). Os diálogos de
// arquivo ficam aqui no main: a casca só manda o texto do tema para gravar e recebe o
// texto do arquivo que o usuário escolheu, nunca um caminho. A validação estrita do tema
// é a da casca (src/features/themes/theme.ts); aqui só o teto de tamanho e o formato.

const path = require("node:path");

const THEME_FORMAT = "agzos-theme";
const THEME_EXTENSION = "agzostheme";
// Mesmo teto de MAX_THEME_FILE_BYTES em theme.ts.
const MAX_THEME_FILE_BYTES = 2_000_000;
const FILTERS = [{ name: "Tema do Agzos", extensions: [THEME_EXTENSION] }];

/** Texto de um `.agzostheme`: dentro do teto, JSON e com o marcador de formato. */
function checkThemeText(text) {
  if (typeof text !== "string" || !text) return { ok: false, error: "format" };
  if (Buffer.byteLength(text, "utf8") > MAX_THEME_FILE_BYTES) return { ok: false, error: "size" };
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data) || data.format !== THEME_FORMAT) {
      return { ok: false, error: "format" };
    }
  } catch {
    return { ok: false, error: "format" };
  }
  return { ok: true };
}

/** Nome sugerido no diálogo: só letras, números, espaço, _ e -, sempre com a extensão. */
function safeThemeFileName(name) {
  const base =
    String(typeof name === "string" ? name : "")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9 _-]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60) || "tema";
  return `${base}.${THEME_EXTENSION}`;
}

/** Caminho escolhido no diálogo de salvar, sempre terminando em `.agzostheme`. */
function withThemeExtension(filePath) {
  return path.extname(filePath).toLowerCase() === `.${THEME_EXTENSION}`
    ? filePath
    : `${filePath}.${THEME_EXTENSION}`;
}

/**
 * IPC `theme:export` e `theme:import`, só da casca de uma janela (`parentOf` devolve a
 * janela dela; páginas e a camada não têm) e com a flag ligada.
 */
function installThemeShare({ ipcMain, dialog, fs, parentOf, enabled, defaultDir }) {
  ipcMain.handle("theme:export", async (event, payload) => {
    const parent = parentOf(event);
    if (!parent || !enabled()) return { ok: false, error: "unavailable" };
    const text = payload && typeof payload === "object" ? payload.text : null;
    const checked = checkThemeText(text);
    if (!checked.ok) return checked;
    const dir = defaultDir();
    const fileName = safeThemeFileName(payload.name);
    const result = await dialog.showSaveDialog(parent, {
      title: "Exportar tema",
      defaultPath: dir ? path.join(dir, fileName) : fileName,
      filters: FILTERS,
    });
    if (result.canceled || !result.filePath) return { ok: false, error: "canceled" };
    const target = withThemeExtension(result.filePath);
    try {
      await fs.promises.writeFile(target, text, { encoding: "utf8", mode: 0o644 });
    } catch {
      return { ok: false, error: "write" };
    }
    return { ok: true, fileName: path.basename(target) };
  });

  ipcMain.handle("theme:import", async (event) => {
    const parent = parentOf(event);
    if (!parent || !enabled()) return { ok: false, error: "unavailable" };
    const result = await dialog.showOpenDialog(parent, {
      title: "Importar tema",
      properties: ["openFile"],
      filters: FILTERS,
    });
    const file = result.canceled ? null : result.filePaths?.[0];
    if (!file) return { ok: false, error: "canceled" };
    let text;
    try {
      const stat = await fs.promises.stat(file);
      if (!stat.isFile()) return { ok: false, error: "read" };
      if (stat.size > MAX_THEME_FILE_BYTES) return { ok: false, error: "size" };
      text = await fs.promises.readFile(file, "utf8");
    } catch {
      return { ok: false, error: "read" };
    }
    const checked = checkThemeText(text);
    return checked.ok ? { ok: true, text } : checked;
  });
}

module.exports = {
  MAX_THEME_FILE_BYTES,
  THEME_EXTENSION,
  checkThemeText,
  installThemeShare,
  safeThemeFileName,
  withThemeExtension,
};
