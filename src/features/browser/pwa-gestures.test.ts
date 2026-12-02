import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const chrome = require(path.join(root, "electron/pwa-chrome.cjs")) as {
  PINCH_ZOOM_STEP: number;
  pageGesture: (
    gesture: string,
    config?: Record<string, boolean> | null,
    extra?: { direction?: number },
  ) => { action: string; delta?: number } | null;
};

describe("5.4.0: gestos de trackpad nos PWAs", () => {
  it("deslizar e botões laterais andam no histórico da página do app", () => {
    expect(chrome.pageGesture("swipe-right")).toEqual({ action: "back" });
    expect(chrome.pageGesture("swipe-left")).toEqual({ action: "forward" });
    expect(chrome.pageGesture("mouse-back")).toEqual({ action: "back" });
    expect(chrome.pageGesture("mouse-forward")).toEqual({ action: "forward" });
  });

  it("pinça muda o zoom do app no passo de Ctrl +/−", () => {
    expect(chrome.PINCH_ZOOM_STEP).toBe(0.5);
    expect(chrome.pageGesture("pinch", {}, { direction: 1 })).toEqual({
      action: "zoom",
      delta: 0.5,
    });
    expect(chrome.pageGesture("pinch", {}, { direction: -1 })).toEqual({
      action: "zoom",
      delta: -0.5,
    });
    // Direção inválida vale como aproximar (o mesmo que o main faz nas guias).
    expect(chrome.pageGesture("pinch", {}, { direction: 7 })?.delta).toBe(0.5);
  });

  it("respeita o liga/desliga dos gestos e ignora os que são do navegador", () => {
    expect(chrome.pageGesture("swipe-right", { swipe: false })).toBeNull();
    // Deslizar invertido em Configurações vale também no app.
    expect(chrome.pageGesture("swipe-right", { swipeInverted: true })).toEqual({
      action: "forward",
    });
    expect(chrome.pageGesture("swipe-left", { swipeInverted: true })).toEqual({ action: "back" });
    expect(chrome.pageGesture("pinch", { pinch: false })).toBeNull();
    expect(chrome.pageGesture("mouse-back", { mouse: false })).toBeNull();
    for (const gesture of ["draw-left", "rocker-left", "wheel-up", "tab-close", ""]) {
      expect(chrome.pageGesture(gesture), gesture).toBeNull();
    }
  });

  it("a página do PWA carrega o page-preload como superfície pwa", () => {
    const main = read("electron/main.cjs");
    const open = main.slice(main.indexOf("function openPwaWindowHere("));
    const view = open.slice(open.indexOf("new WebContentsView("), open.indexOf("addChildView"));
    expect(view).toContain("preload: PAGE_PRELOAD");
    expect(view).toContain('additionalArguments: ["--agzos-surface=pwa"]');
    expect(open).toContain("pwaPageGestures.set(contents, runPageGesture)");
    // macOS: deslizar de três dedos chega na janela.
    expect(open).toMatch(/win\.on\("swipe"/);
  });

  it("modo app do macOS (pwaHost) também registra os canais dos gestos", () => {
    const main = read("electron/main.cjs");
    const host = main.slice(main.indexOf("function startPwaHost()"));
    expect(host.slice(0, host.indexOf("\n}\n"))).toContain("registerGestureIpc();");
    const ipc = main.slice(main.indexOf("function registerGestureIpc()"));
    expect(ipc.slice(0, ipc.indexOf("\n}\n"))).toContain("pwaPageGestures.get(event.sender)");
  });

  it("no PWA o preload não segura o menu de contexto nem o Agzos Key", () => {
    const preload = read("electron/page-preload.cjs");
    expect(preload).toContain('const PWA = ARGV.includes("--agzos-surface=pwa");');
    expect(preload).toContain("const PANEL = PWA ||");
    expect(preload).toMatch(/PWA_OFF = \{\s*draw: false,\s*rockerLeft: false/);
  });
});
