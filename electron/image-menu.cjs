// 5.5 (bloco I): menu de contexto de imagem e ações do visualizador, com aviso na página.
//
// Regras puras (testadas em src/features/browser/v55-image-menu.test.ts) e o serviço que o
// main monta com as dependências do Electron injetadas. Toda gravação passa por um diálogo
// "Salvar como" (caminho que o usuário escolheu) ou pelo gerenciador de downloads, e entra na
// lista de downloads. A página só recebe o texto do aviso; o caminho para "Mostrar na pasta"
// fica aqui, atrás de um id aleatório que só vale para a mesma guia.

const crypto = require("node:crypto");
const path = require("node:path");
const { fileURLToPath } = require("node:url");

const MAX_IMAGE_BYTES = 60 * 1024 * 1024;
const MAX_EXPORT_BYTES = 200 * 1024 * 1024;
const TOAST_TTL_MS = 10 * 60 * 1000;
const MAX_TOASTS = 64;
const WATCH_TTL_MS = 30 * 60 * 1000;

/** Origem da imagem sob o cursor: decide quais itens o menu mostra. */
function imageSourceKind(url) {
  const value = String(url ?? "");
  if (/^https?:\/\//i.test(value)) return "web";
  if (/^file:\/\//i.test(value) || /^agzos-file:/i.test(value)) return "file";
  if (/^data:image\/[a-z0-9.+-]+[;,]/i.test(value)) return "data";
  if (/^blob:/i.test(value)) return "blob";
  return null;
}

/**
 * Itens do menu de imagem, na ordem. `data:` e `blob:` não abrem em guia (o endereço não
 * serve fora da página) nem têm "já carregada" (é o próprio conteúdo da página).
 */
function imageMenuPlan(kind) {
  switch (kind) {
    case "web":
      return ["open", "save", "saveLoaded", "copy", "copyAddress", "edit"];
    case "file":
      return ["open", "save", "copy", "copyAddress", "edit"];
    case "data":
    case "blob":
      return ["save", "copy", "edit"];
    default:
      return [];
  }
}

const MENU_LABELS = {
  open: "Abrir imagem em nova guia",
  save: "Salvar imagem como…",
  saveLoaded: "Salvar imagem já carregada…",
  copy: "Copiar imagem",
  copyAddress: "Copiar endereço da imagem",
  edit: "Editar no Agzos Imagem",
};

/** data:image/…;base64,… (ou texto, como SVG) → bytes e tipo; null se não for imagem. */
function decodeImageDataUrl(url, max = MAX_IMAGE_BYTES) {
  const match = /^data:(image\/[a-z0-9.+-]+)((?:;[^,;]*)*?)(;base64)?,(.*)$/is.exec(
    String(url ?? ""),
  );
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const body = match[4];
  if (body.length > (max * 4) / 3 + 8) return null;
  let buffer;
  try {
    buffer = match[3]
      ? Buffer.from(body.replace(/\s+/g, ""), "base64")
      : Buffer.from(decodeURIComponent(body), "utf8");
  } catch {
    return null;
  }
  if (!buffer.length || buffer.length > max) return null;
  return { buffer, mime };
}

/** Tipo pelo conteúdo (inclui SVG, AVIF, BMP e ICO, que o editor não abre). */
function sniffAnyImage(buffer) {
  if (!buffer || buffer.length < 4) return "";
  const head = buffer.toString("latin1", 0, 16);
  if (head.startsWith("\x89PNG")) return "image/png";
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  if (head.slice(4, 12) === "ftypavif") return "image/avif";
  if (head.startsWith("BM")) return "image/bmp";
  if (buffer[0] === 0 && buffer[1] === 0 && buffer[2] === 1 && buffer[3] === 0)
    return "image/x-icon";
  const text = buffer.toString("utf8", 0, Math.min(buffer.length, 512)).trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(text))
    return "image/svg+xml";
  return "";
}

/** Pasta para o aviso: só o nome dela ("Downloads"), não o caminho inteiro. */
function folderLabel(file) {
  const dir = path.dirname(String(file ?? ""));
  return path.basename(dir) || dir || "pasta";
}

const ERROR_TEXT = {
  network: "Não foi possível baixar a imagem: o site recusou ou a conexão falhou.",
  read: "Não foi possível ler a imagem desta página.",
  write: "Não foi possível gravar o arquivo. Confira se a pasta permite gravação.",
  size: "A imagem passa do limite de 60 MB.",
  format: "O Agzos Imagem abre PNG, JPEG, WebP e GIF; esta imagem é de outro formato.",
  copy: "Não foi possível copiar a imagem.",
  interrupted: "O download da imagem falhou. Tente de novo pelo gerenciador de downloads.",
};

/** Texto do aviso de uma ação concluída ou com erro. */
function imageNoticeText(result) {
  if (!result || typeof result !== "object") return "";
  switch (result.kind) {
    case "saved":
      return `Imagem salva em ${folderLabel(result.path)}: ${path.basename(String(result.path))}`;
    case "exported":
      return `Imagem exportada em ${folderLabel(result.path)}: ${path.basename(String(result.path))}`;
    case "copied":
      return "Imagem copiada";
    case "address":
      return "Endereço da imagem copiado";
    case "editing":
      return "Abrindo no Agzos Imagem…";
    case "error":
      return ERROR_TEXT[result.error] ?? "Não foi possível concluir a ação.";
    default:
      return "";
  }
}

/**
 * Ids dos avisos com "Mostrar na pasta": id aleatório → { owner, path }. Só a mesma guia
 * (owner = id do webContents) troca o id pelo caminho, uma vez, dentro do prazo.
 */
function createToastRegistry({ random = crypto.randomBytes, now = Date.now } = {}) {
  const items = new Map();
  const prune = () => {
    const limit = now() - TOAST_TTL_MS;
    for (const [id, item] of items) if (item.at < limit) items.delete(id);
    while (items.size > MAX_TOASTS) items.delete(items.keys().next().value);
  };
  return {
    add(owner, file) {
      const id = random(12).toString("hex");
      items.set(id, { owner, path: String(file), at: now() });
      prune();
      return id;
    },
    take(owner, id) {
      prune();
      const item = typeof id === "string" ? items.get(id) : null;
      if (!item || item.owner !== owner) return null;
      return item.path;
    },
    size: () => items.size,
  };
}

/**
 * Downloads de imagem pedidos pelo menu: quando o gerenciador avisa o fim, a guia que pediu
 * recebe o aviso. Casa pela URL (ou pela cadeia de redirecionamentos).
 */
function createDownloadWatch({ now = Date.now } = {}) {
  const watching = new Map();
  return {
    add(url, owner) {
      watching.set(url, { owner, at: now() });
    },
    /** Registro do gerenciador → { owner, result } quando é o fim de um download vigiado. */
    settle(record) {
      if (!record || typeof record !== "object") return null;
      const limit = now() - WATCH_TTL_MS;
      for (const [url, item] of watching) if (item.at < limit) watching.delete(url);
      const urls = [record.url, ...(Array.isArray(record.urlChain) ? record.urlChain : [])];
      const key = urls.find((url) => watching.has(url));
      if (!key) return null;
      const { owner } = watching.get(key);
      if (record.removed) {
        // "Salvar como" cancelado: nada a avisar.
        watching.delete(key);
        return null;
      }
      if (record.state === "completed" && record.path) {
        watching.delete(key);
        return { owner, result: { kind: "saved", path: record.path } };
      }
      if (record.state === "interrupted" || record.state === "cancelled") {
        watching.delete(key);
        return record.state === "cancelled"
          ? null
          : { owner, result: { kind: "error", error: "interrupted" } };
      }
      return null;
    },
    size: () => watching.size,
  };
}

/** Bytes que vieram do visualizador (IPC): Uint8Array de PNG dentro do limite. */
function validPngBytes(bytes, max = MAX_EXPORT_BYTES) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 8 || bytes.length > max) return null;
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return sniffAnyImage(buffer) === "image/png" ? buffer : null;
}

/** Nome do arquivo exportado pelo visualizador: o da imagem + "-editada.png". */
function exportName(name) {
  const base = String(name ?? "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\.[^.]+$/, "")
    .trim()
    .slice(0, 100);
  return `${base || "imagem"}-editada.png`;
}

/**
 * Serviço do menu e do visualizador. Dependências do main:
 * - `dialog`, `clipboard`, `fs`, `shell`;
 * - `downloads` (gerenciador: `saveToNext`, `startExternal`);
 * - `parentWindow(contents)`, `imageFileName(url, mime)`, `saveDir()` / `rememberDir(dir)`;
 * - `loadedResource(contents, url)` (CDP) e `pageBlob(contents, url)` (preload);
 * - `fileOfUrl(url)` (caminho de file:// ou agzos-file://, ou null);
 * - `studio` (`editBytes(contents, buffer, name)`), `openTab(contents, url)`.
 */
function createImageActions(deps) {
  const toasts = createToastRegistry();
  const watch = createDownloadWatch();
  const { dialog, clipboard, fs, shell, downloads } = deps;

  function notify(contents, result) {
    if (!contents || contents.isDestroyed?.()) return;
    const text = imageNoticeText(result);
    if (!text) return;
    const reveal = result.kind === "saved" || result.kind === "exported";
    const payload = {
      text,
      tone: result.kind === "error" ? "error" : "ok",
      id: reveal ? toasts.add(contents.id, result.path) : "",
      action: reveal ? "Mostrar na pasta" : "",
    };
    try {
      contents.send("agzos:page-toast", payload);
    } catch {
      // Guia fechada.
    }
  }

  /** "Mostrar na pasta" do aviso: só o caminho guardado para esta guia. */
  function reveal(contents, id) {
    const file = toasts.take(contents.id, id);
    if (!file) return false;
    shell.showItemInFolder(file);
    return true;
  }

  async function bytesOf(contents, url) {
    const kind = imageSourceKind(url);
    if (kind === "data") return decodeImageDataUrl(url);
    if (kind === "blob") {
      const buffer = await deps.pageBlob(contents, url).catch(() => null);
      return buffer?.length ? { buffer, mime: sniffAnyImage(buffer) } : null;
    }
    if (kind === "file") {
      const file = deps.fileOfUrl(url);
      if (!file) return null;
      try {
        if (fs.statSync(file).size > MAX_IMAGE_BYTES) return null;
        const buffer = fs.readFileSync(file);
        return { buffer, mime: sniffAnyImage(buffer) };
      } catch {
        return null;
      }
    }
    if (kind === "web") {
      const loaded = await deps.loadedResource(contents, url).catch(() => null);
      if (loaded?.buffer?.length) return loaded;
      try {
        const response = await contents.session.fetch(url);
        if (!response.ok) return null;
        const buffer = Buffer.from(await response.arrayBuffer());
        if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) return null;
        return { buffer, mime: sniffAnyImage(buffer) || response.headers.get("content-type") };
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Nome sugerido: o do endereço; data: e blob: não têm nome útil ("imagem.png"). */
  function nameFor(url, mime) {
    const kind = imageSourceKind(url);
    return deps.imageFileName(kind === "blob" || kind === "data" ? "data:," : url, mime);
  }

  async function askPath(contents, title, name) {
    const options = { title, defaultPath: path.join(deps.saveDir(), name) };
    const parent = deps.parentWindow(contents);
    const result = parent
      ? await dialog.showSaveDialog(parent, options)
      : await dialog.showSaveDialog(options);
    return result.canceled || !result.filePath ? null : result.filePath;
  }

  /** Grava bytes no caminho escolhido e põe a linha no gerenciador de downloads. */
  function writeAndRecord(contents, file, buffer, { url, mime, kind = "saved" }) {
    try {
      fs.writeFileSync(file, buffer);
    } catch {
      notify(contents, { kind: "error", error: "write" });
      return false;
    }
    deps.rememberDir(path.dirname(file));
    try {
      const row = downloads?.startExternal({
        url: imageSourceKind(url) === "data" ? `data:${mime || "image"}` : String(url),
        filename: path.basename(file),
        mime: mime || "",
        source: "image",
        private: Boolean(deps.isPrivate?.(contents)),
      });
      if (row) {
        row.update({ totalBytes: buffer.length, receivedBytes: buffer.length });
        row.finish("completed", file);
      }
    } catch {
      // A lista é só registro; o arquivo já está gravado.
    }
    notify(contents, { kind, path: file });
    return true;
  }

  /** "Salvar imagem como…": diálogo nosso; sites baixam pelo gerenciador (progresso). */
  async function save(contents, url) {
    const kind = imageSourceKind(url);
    if (!kind) return false;
    if (kind === "web") {
      const file = await askPath(contents, "Salvar imagem", nameFor(url, ""));
      if (!file) return false;
      deps.rememberDir(path.dirname(file));
      watch.add(url, contents);
      downloads.saveToNext(contents, file);
      contents.downloadURL(url);
      return true;
    }
    const image = await bytesOf(contents, url);
    if (!image?.buffer?.length) {
      notify(contents, { kind: "error", error: "read" });
      return false;
    }
    const file = await askPath(contents, "Salvar imagem", nameFor(url, image.mime));
    if (!file) return false;
    return writeAndRecord(contents, file, image.buffer, { url, mime: image.mime });
  }

  /** "Salvar imagem já carregada…": o que a página já tem; sem isso, o "Salvar como". */
  async function saveLoaded(contents, url) {
    const loaded = await deps.loadedResource(contents, url).catch(() => null);
    if (!loaded?.buffer?.length) return save(contents, url);
    const file = await askPath(contents, "Salvar imagem já carregada", nameFor(url, loaded.mime));
    if (!file) return false;
    return writeAndRecord(contents, file, loaded.buffer, { url, mime: loaded.mime });
  }

  /**
   * "Copiar imagem": o Chromium copia a imagem do ponto (qualquer formato, inclusive SVG e
   * de outra origem); conferimos que a área de transferência recebeu uma imagem.
   */
  async function copy(contents, x, y) {
    try {
      clipboard.clear();
    } catch {
      // Sem área de transferência: a conferência abaixo diz.
    }
    contents.copyImageAt(x, y);
    for (let tries = 0; tries < 20; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (await clipboard.has("image/png").catch(() => false)) {
        notify(contents, { kind: "copied" });
        return true;
      }
    }
    notify(contents, { kind: "error", error: "copy" });
    return false;
  }

  async function copyAddress(contents, url) {
    await clipboard.writeText(String(url));
    notify(contents, { kind: "address" });
    return true;
  }

  /** "Editar no Agzos Imagem": os bytes vão por grant; formato que o editor não abre avisa. */
  async function edit(contents, url) {
    const image = await bytesOf(contents, url);
    if (!image?.buffer?.length) {
      notify(contents, {
        kind: "error",
        error: imageSourceKind(url) === "web" ? "network" : "read",
      });
      return false;
    }
    const name = nameFor(url, image.mime);
    const outcome = deps.studio.editBytes(contents, image.buffer, name);
    if (!outcome.ok) {
      notify(contents, { kind: "error", error: outcome.error });
      return false;
    }
    return true;
  }

  /** Visualizador: "Salvar" (o arquivo original da guia). */
  function viewerSave(contents) {
    return save(contents, contents.getURL());
  }

  /** Visualizador: "Exportar PNG" (com giros, ajustes e anotações). */
  async function viewerExport(contents, bytes, name) {
    const buffer = validPngBytes(bytes);
    if (!buffer) {
      notify(contents, { kind: "error", error: "size" });
      return false;
    }
    const file = await askPath(contents, "Exportar imagem", exportName(name));
    if (!file) return false;
    const target = /\.png$/i.test(file) ? file : `${file}.png`;
    return writeAndRecord(contents, target, buffer, {
      url: contents.getURL(),
      mime: "image/png",
      kind: "exported",
    });
  }

  /** Visualizador: "Copiar" (a imagem como está na tela, em PNG). */
  async function viewerCopy(contents, bytes, ClipboardItem) {
    const buffer = validPngBytes(bytes);
    if (!buffer) {
      notify(contents, { kind: "error", error: "copy" });
      return false;
    }
    try {
      await clipboard.write([
        new ClipboardItem({ "image/png": new Blob([buffer], { type: "image/png" }) }),
      ]);
      notify(contents, { kind: "copied" });
      return true;
    } catch {
      notify(contents, { kind: "error", error: "copy" });
      return false;
    }
  }

  /** Registro do gerenciador de downloads (emit): aviso no fim de um download vigiado. */
  function onDownload(record) {
    const settled = watch.settle(record);
    if (settled) notify(settled.owner, settled.result);
  }

  return {
    copy,
    copyAddress,
    edit,
    notify,
    onDownload,
    reveal,
    save,
    saveLoaded,
    viewerCopy,
    viewerExport,
    viewerSave,
  };
}

/** file:// → caminho (agzos-file:// é resolvido pelo main, que tem o token). */
function pathOfFileUrl(url) {
  try {
    return /^file:\/\//i.test(url) ? fileURLToPath(url) : null;
  } catch {
    return null;
  }
}

module.exports = {
  MAX_IMAGE_BYTES,
  MENU_LABELS,
  createDownloadWatch,
  createImageActions,
  createToastRegistry,
  decodeImageDataUrl,
  exportName,
  folderLabel,
  imageMenuPlan,
  imageNoticeText,
  imageSourceKind,
  pathOfFileUrl,
  sniffAnyImage,
  validPngBytes,
};
