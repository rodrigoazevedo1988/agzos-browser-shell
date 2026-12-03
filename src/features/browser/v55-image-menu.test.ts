import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

// 5.5 (bloco I): menu de imagem e visualizador. O módulo do main é CJS.
const require = createRequire(import.meta.url);
type Result = { kind: string; path?: string; error?: string };
type Toast = { text: string; tone: string; id: string; action: string };
const menu = require(path.join(process.cwd(), "electron", "image-menu.cjs")) as {
  MENU_LABELS: Record<string, string> & { edit: string };
  imageSourceKind: (url: string) => string | null;
  imageMenuPlan: (kind: string | null) => string[];
  decodeImageDataUrl: (url: string, max?: number) => { buffer: Buffer; mime: string } | null;
  sniffAnyImage: (buffer: Buffer) => string;
  folderLabel: (file: string) => string;
  imageNoticeText: (result: Result) => string;
  exportName: (name: string) => string;
  validPngBytes: (bytes: unknown, max?: number) => Buffer | null;
  createToastRegistry: (io?: { random?: (n: number) => Buffer; now?: () => number }) => {
    add: (owner: number, file: string) => string;
    take: (owner: number, id: string) => string | null;
    size: () => number;
  };
  createDownloadWatch: (io?: { now?: () => number }) => {
    add: (url: string, owner: unknown) => void;
    settle: (record: object) => { owner: unknown; result: Result } | null;
    size: () => number;
  };
  createImageActions: (
    deps: Record<string, unknown>,
  ) => Record<string, (...args: never[]) => unknown>;
};

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24),
]);

describe("menu de imagem: origem e itens", () => {
  it("classifica site, arquivo, data: e blob:", () => {
    expect(menu.imageSourceKind("https://site.com/a.png")).toBe("web");
    expect(menu.imageSourceKind("http://site.com/a.png")).toBe("web");
    expect(menu.imageSourceKind("file:///home/u/a.png")).toBe("file");
    expect(menu.imageSourceKind("agzos-file://token/a.png")).toBe("file");
    expect(menu.imageSourceKind("data:image/png;base64,AAAA")).toBe("data");
    expect(menu.imageSourceKind("data:image/svg+xml,%3Csvg%3E")).toBe("data");
    expect(menu.imageSourceKind("blob:https://site.com/1234")).toBe("blob");
    expect(menu.imageSourceKind("blob:null/1234")).toBe("blob");
    expect(menu.imageSourceKind("data:text/html,<b>")).toBeNull();
    expect(menu.imageSourceKind("javascript:alert(1)")).toBeNull();
    expect(menu.imageSourceKind("")).toBeNull();
  });

  it("data: e blob: não abrem em guia nem têm 'já carregada'; todos copiam, salvam e editam", () => {
    expect(menu.imageMenuPlan("web")).toEqual([
      "open",
      "save",
      "saveLoaded",
      "copy",
      "copyAddress",
      "edit",
    ]);
    for (const kind of ["data", "blob"]) {
      expect(menu.imageMenuPlan(kind)).toEqual(["save", "copy", "edit"]);
    }
    expect(menu.imageMenuPlan("file")).not.toContain("saveLoaded");
    expect(menu.imageMenuPlan(null)).toEqual([]);
    for (const id of menu.imageMenuPlan("web")) expect(menu.MENU_LABELS[id]).toBeTruthy();
    expect(menu.MENU_LABELS.edit).toBe("Editar no Agzos Imagem");
  });
});

describe("bytes de data: URL e tipo pelo conteúdo", () => {
  it("decodifica base64 e texto (SVG)", () => {
    const png = menu.decodeImageDataUrl(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(png?.mime).toBe("image/png");
    expect(png?.buffer.equals(PNG)).toBe(true);
    const svg = menu.decodeImageDataUrl(
      "data:image/svg+xml;charset=utf-8,%3Csvg%20xmlns%3D%22x%22%3E%3C%2Fsvg%3E",
    );
    expect(svg?.mime).toBe("image/svg+xml");
    expect(svg?.buffer.toString()).toBe('<svg xmlns="x"></svg>');
  });

  it("recusa o que não é imagem, vazio ou acima do limite", () => {
    expect(menu.decodeImageDataUrl("data:text/plain;base64,AAAA")).toBeNull();
    expect(menu.decodeImageDataUrl("data:image/png;base64,")).toBeNull();
    expect(menu.decodeImageDataUrl(`data:image/png;base64,${"A".repeat(400)}`, 100)).toBeNull();
    expect(menu.decodeImageDataUrl("data:image/svg+xml,%E0%A4%A")).toBeNull();
  });

  it("reconhece os formatos comuns", () => {
    expect(menu.sniffAnyImage(PNG)).toBe("image/png");
    expect(menu.sniffAnyImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).toBe("image/jpeg");
    expect(menu.sniffAnyImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(menu.sniffAnyImage(Buffer.from("GIF89a......"))).toBe("image/gif");
    expect(menu.sniffAnyImage(Buffer.from('<?xml version="1.0"?>\n<svg width="1"/>'))).toBe(
      "image/svg+xml",
    );
    expect(menu.sniffAnyImage(Buffer.from("<html><body>"))).toBe("");
  });
});

describe("avisos", () => {
  it("texto curto com a pasta (não o caminho inteiro)", () => {
    const file = path.join("/home", "ana", "Downloads", "foto.png");
    expect(menu.folderLabel(file)).toBe("Downloads");
    expect(menu.imageNoticeText({ kind: "saved", path: file })).toBe(
      "Imagem salva em Downloads: foto.png",
    );
    expect(menu.imageNoticeText({ kind: "exported", path: file })).toBe(
      "Imagem exportada em Downloads: foto.png",
    );
    expect(menu.imageNoticeText({ kind: "copied" })).toBe("Imagem copiada");
    expect(menu.imageNoticeText({ kind: "address" })).toBe("Endereço da imagem copiado");
  });

  it("erros com mensagem clara", () => {
    expect(menu.imageNoticeText({ kind: "error", error: "format" })).toMatch(/PNG, JPEG, WebP/);
    expect(menu.imageNoticeText({ kind: "error", error: "network" })).toMatch(/site recusou/);
    expect(menu.imageNoticeText({ kind: "error", error: "write" })).toMatch(/gravar o arquivo/);
    expect(menu.imageNoticeText({ kind: "error", error: "x" })).toBe(
      "Não foi possível concluir a ação.",
    );
  });

  it("'Mostrar na pasta' só troca o id pelo caminho na mesma guia e no prazo", () => {
    let now = 1000;
    let seq = 0;
    const toasts = menu.createToastRegistry({
      random: (n) => Buffer.alloc(n, ++seq),
      now: () => now,
    });
    const id = toasts.add(7, "/tmp/a.png");
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    expect(toasts.take(8, id)).toBeNull();
    expect(toasts.take(7, "outro")).toBeNull();
    expect(toasts.take(7, id)).toBe("/tmp/a.png");
    now += 11 * 60 * 1000;
    expect(toasts.take(7, id)).toBeNull();
    for (let i = 0; i < 80; i++) toasts.add(1, `/tmp/${i}`);
    expect(toasts.size()).toBeLessThanOrEqual(64);
  });
});

describe("downloads de imagem vigiados", () => {
  it("avisa no fim, com o caminho; cancelado não avisa; falha avisa erro", () => {
    const watch = menu.createDownloadWatch();
    const tab = { id: 3 };
    watch.add("https://s.com/a.png", tab);
    expect(watch.settle({ url: "https://s.com/a.png", state: "progressing" })).toBeNull();
    expect(
      watch.settle({ url: "https://s.com/a.png", state: "completed", path: "/d/a.png" }),
    ).toEqual({ owner: tab, result: { kind: "saved", path: "/d/a.png" } });
    expect(watch.size()).toBe(0);

    watch.add("https://s.com/b.png", tab);
    expect(watch.settle({ url: "https://s.com/b.png", removed: true })).toBeNull();
    expect(watch.size()).toBe(0);

    watch.add("https://s.com/c.png", tab);
    expect(
      watch.settle({
        url: "https://cdn.s.com/c.png",
        urlChain: ["https://s.com/c.png"],
        state: "interrupted",
      }),
    ).toEqual({ owner: tab, result: { kind: "error", error: "interrupted" } });
    expect(watch.settle({ url: "https://outro/x.png", state: "completed", path: "/x" })).toBeNull();
  });
});

describe("visualizador: bytes e nome da exportação", () => {
  it("só PNG dentro do limite", () => {
    expect(menu.validPngBytes(new Uint8Array(PNG))?.equals(PNG)).toBe(true);
    expect(menu.validPngBytes(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]))).toBeNull();
    expect(menu.validPngBytes("não")).toBeNull();
    expect(menu.validPngBytes(new Uint8Array(PNG), 10)).toBeNull();
  });

  it("nome da imagem + -editada.png, sem caracteres proibidos", () => {
    expect(menu.exportName("foto.jpg")).toBe("foto-editada.png");
    expect(menu.exportName("a/b:c.webp")).toBe("a_b_c-editada.png");
    expect(menu.exportName("")).toBe("imagem-editada.png");
  });
});

describe("ações (com dependências falsas)", () => {
  function setup(overrides: Record<string, unknown> = {}) {
    const sent: { channel: string; payload: Toast }[] = [];
    const contents = {
      id: 5,
      isDestroyed: () => false,
      send: (channel: string, payload: Toast) => sent.push({ channel, payload }),
      getURL: () => "https://s.com/foto.png",
      downloadURL: vi.fn(),
      copyImageAt: vi.fn(),
      session: { fetch: vi.fn() },
    };
    const written: [string, Buffer][] = [];
    const rows: { finished?: [string, string] }[] = [];
    const deps = {
      dialog: {
        showSaveDialog: vi.fn(async (options: { defaultPath: string }) => ({
          canceled: false,
          filePath: options.defaultPath,
        })),
      },
      clipboard: { clear: vi.fn(), has: vi.fn(async () => true), writeText: vi.fn(async () => {}) },
      fs: {
        writeFileSync: (file: string, data: Buffer) => written.push([file, data]),
        statSync: fs.statSync,
        readFileSync: fs.readFileSync,
      },
      shell: { showItemInFolder: vi.fn() },
      downloads: {
        saveToNext: vi.fn(),
        startExternal: () => {
          const row: { finished?: [string, string] } = {};
          rows.push(row);
          return {
            update() {},
            finish: (state: string, file: string) => (row.finished = [state, file]),
          };
        },
      },
      parentWindow: () => null,
      imageFileName: (_url: string, mime: string) =>
        mime === "image/png" ? "imagem.png" : "foto.png",
      saveDir: () => "/home/ana/Imagens",
      rememberDir: vi.fn(),
      loadedResource: async () => null,
      pageBlob: async () => PNG,
      fileOfUrl: () => null,
      studio: { editBytes: vi.fn(() => ({ ok: true })) },
      ...overrides,
    };
    const actions = menu.createImageActions(deps) as unknown as {
      save: (c: unknown, url: string) => Promise<boolean>;
      copy: (c: unknown, x: number, y: number) => Promise<boolean>;
      edit: (c: unknown, url: string) => Promise<boolean>;
      reveal: (c: unknown, id: string) => boolean;
      onDownload: (record: object) => void;
      viewerExport: (c: unknown, bytes: unknown, name: string) => Promise<boolean>;
    };
    return { actions, contents, deps, sent, written, rows };
  }

  it("site: diálogo nosso, download pelo gerenciador e aviso com 'Mostrar na pasta'", async () => {
    const { actions, contents, deps, sent } = setup();
    expect(await actions.save(contents, "https://s.com/foto.png")).toBe(true);
    expect(deps.downloads.saveToNext).toHaveBeenCalledWith(contents, "/home/ana/Imagens/foto.png");
    expect(contents.downloadURL).toHaveBeenCalledWith("https://s.com/foto.png");
    actions.onDownload({
      url: "https://s.com/foto.png",
      state: "completed",
      path: "/home/ana/Imagens/foto.png",
    });
    expect(sent.at(-1)).toMatchObject({
      channel: "agzos:page-toast",
      payload: { text: "Imagem salva em Imagens: foto.png", action: "Mostrar na pasta" },
    });
    expect(actions.reveal(contents, sent.at(-1)!.payload.id!)).toBe(true);
    expect(deps.shell.showItemInFolder).toHaveBeenCalledWith("/home/ana/Imagens/foto.png");
  });

  it("blob:: grava os bytes no caminho escolhido e põe na lista de downloads", async () => {
    const { actions, contents, written, rows, sent } = setup();
    expect(await actions.save(contents, "blob:https://s.com/1")).toBe(true);
    expect(written[0]![0]).toBe("/home/ana/Imagens/imagem.png");
    expect(rows[0]!.finished).toEqual(["completed", "/home/ana/Imagens/imagem.png"]);
    expect(sent.at(-1)!.payload.text).toBe("Imagem salva em Imagens: imagem.png");
  });

  it("diálogo cancelado não grava nem avisa", async () => {
    const { actions, contents, written, sent } = setup({
      dialog: { showSaveDialog: async () => ({ canceled: true }) },
    });
    expect(await actions.save(contents, "blob:https://s.com/1")).toBe(false);
    expect(written).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("copiar confere a área de transferência e avisa (ou dá erro)", async () => {
    const ok = setup();
    expect(await ok.actions.copy(ok.contents, 10, 20)).toBe(true);
    expect(ok.contents.copyImageAt).toHaveBeenCalledWith(10, 20);
    expect(ok.sent.at(-1)!.payload.text).toBe("Imagem copiada");
  });

  it("editar formato que o editor não abre avisa o motivo", async () => {
    const { actions, contents, sent } = setup({
      studio: { editBytes: () => ({ ok: false, error: "format" }) },
    });
    expect(await actions.edit(contents, "blob:https://s.com/1")).toBe(false);
    expect(sent.at(-1)!.payload).toMatchObject({ tone: "error" });
    expect(sent.at(-1)!.payload.text).toMatch(/PNG, JPEG, WebP e GIF/);
  });

  it("exportar do visualizador recusa bytes que não são PNG", async () => {
    const { actions, contents, written, sent } = setup();
    expect(await actions.viewerExport(contents, new Uint8Array([1, 2, 3]), "a.png")).toBe(false);
    expect(written).toHaveLength(0);
    expect(sent.at(-1)!.payload.tone).toBe("error");
    expect(await actions.viewerExport(contents, new Uint8Array(PNG), "foto.jpg")).toBe(true);
    expect(written[0]![0]).toBe("/home/ana/Imagens/foto-editada.png");
    expect(sent.at(-1)!.payload.text).toBe("Imagem exportada em Imagens: foto-editada.png");
  });
});

describe("regras do build e do preload", () => {
  it("image-menu.cjs está em ELECTRON_FILES", () => {
    const build = fs.readFileSync(path.join(process.cwd(), "scripts", "build-all.sh"), "utf8");
    expect(build).toMatch(/ELECTRON_FILES=\([^)]*\bimage-menu\.cjs\b/);
  });

  it("o visualizador não usa title nativo nem window.prompt", () => {
    const preload = fs.readFileSync(
      path.join(process.cwd(), "electron", "page-preload.cjs"),
      "utf8",
    );
    const viewer = preload.slice(preload.indexOf("function buildImageViewer"));
    expect(viewer).not.toMatch(/\stitle="/);
    expect(viewer).not.toMatch(/window\.prompt/);
    expect(viewer).toMatch(/data-tip=/);
  });
});
