import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  copyableText,
  forcesSelection,
  OSC52_MAX_BYTES,
  parseOsc52,
  pasteLines,
  rightClickAction,
  sanitizePaste,
  shouldConfirmPaste,
  shouldShowMouseHint,
} from "@/features/terminal/clipboard";
import { DEFAULT_TERMINAL, parseTerminalSettings } from "@/features/terminal/config";
import { clipboardKey, terminalKeepsBrowserKey } from "@/features/terminal/model";

const require = createRequire(import.meta.url);
const terminal = require(path.join(process.cwd(), "electron", "terminal.cjs")) as {
  splitWrite: (data: string, size?: number) => string[];
  terminalKeepsBrowserKey: (combo: string, options: { mac: boolean; meta: boolean }) => boolean;
};

const b64 = (text: string) => Buffer.from(text, "utf-8").toString("base64");
const key = (k: string, extra: Record<string, unknown> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

describe("OSC 52 (tmux/vim copiando)", () => {
  it("decodifica a escrita em UTF-8, com ou sem seleção", () => {
    expect(parseOsc52(`c;${b64("olá, mundo ✓")}`)).toEqual({ kind: "write", text: "olá, mundo ✓" });
    expect(parseOsc52(`;${b64("x")}`)).toEqual({ kind: "write", text: "x" });
    expect(parseOsc52(`pc;${b64("a\nb")}`)).toEqual({ kind: "write", text: "a\nb" });
  });
  it("nunca atende pedido de leitura", () => {
    expect(parseOsc52("c;?")).toEqual({ kind: "query" });
  });
  it("ignora base64 inválido, vazio e grande demais", () => {
    expect(parseOsc52("c;@@@")).toEqual({ kind: "ignore" });
    expect(parseOsc52("c;")).toEqual({ kind: "ignore" });
    expect(parseOsc52("sem-ponto-e-virgula")).toEqual({ kind: "ignore" });
    const big = b64("x".repeat(OSC52_MAX_BYTES + 10));
    expect(parseOsc52(`c;${big}`)).toEqual({ kind: "ignore" });
    expect(parseOsc52(`c;${b64("x".repeat(100))}`, 50)).toEqual({ kind: "ignore" });
  });
});

describe("colar", () => {
  it("tira os marcadores de bracketed paste e normaliza as quebras", () => {
    expect(sanitizePaste("a\x1b[201~rm -rf /\x1b[200~b")).toBe("arm -rf /b");
    expect(sanitizePaste("a\r\nb\nc")).toBe("a\rb\rc");
  });
  it("conta linhas sem a quebra final", () => {
    expect(pasteLines("")).toBe(0);
    expect(pasteLines("a")).toBe(1);
    expect(pasteLines("a\nb\n")).toBe(2);
    expect(pasteLines("a\r\nb\r\nc")).toBe(3);
  });
  it("confirma texto grande sempre e muitas linhas só sem bracketed paste", () => {
    const many = "linha\n".repeat(10);
    const big = "x".repeat(5001);
    expect(shouldConfirmPaste(many, { enabled: true, bracketed: false })).toBe(true);
    expect(shouldConfirmPaste(many, { enabled: true, bracketed: true })).toBe(false);
    expect(shouldConfirmPaste(big, { enabled: true, bracketed: true })).toBe(true);
    expect(shouldConfirmPaste("a\nb", { enabled: true, bracketed: false })).toBe(false);
    expect(shouldConfirmPaste(big, { enabled: false, bracketed: false })).toBe(false);
  });
});

describe("botão direito e mouse capturado", () => {
  const base = { enabled: true, hasSelection: false, mouseTracking: false, forceSelection: false };
  it("copia com seleção, cola sem", () => {
    expect(rightClickAction({ ...base, hasSelection: true })).toBe("copy");
    expect(rightClickAction(base)).toBe("paste");
    expect(rightClickAction({ ...base, enabled: false })).toBe("none");
  });
  it("com o mouse capturado o clique é do programa, a não ser com Shift", () => {
    expect(rightClickAction({ ...base, mouseTracking: true })).toBe("none");
    expect(rightClickAction({ ...base, mouseTracking: true, forceSelection: true })).toBe("paste");
  });
  it("Shift (Option no Mac) força a seleção; a dica aparece uma vez", () => {
    expect(forcesSelection({ shiftKey: true, altKey: false }, false)).toBe(true);
    expect(forcesSelection({ shiftKey: true, altKey: false }, true)).toBe(false);
    expect(forcesSelection({ shiftKey: false, altKey: true }, true)).toBe(true);
    const hint = { mouseTracking: true, forceSelection: false, seen: false };
    expect(shouldShowMouseHint(hint)).toBe(true);
    expect(shouldShowMouseHint({ ...hint, seen: true })).toBe(false);
    expect(shouldShowMouseHint({ ...hint, forceSelection: true })).toBe(false);
    expect(shouldShowMouseHint({ ...hint, mouseTracking: false })).toBe(false);
  });
  it("seleção vazia não limpa a área de transferência", () => {
    expect(copyableText("")).toBeNull();
    expect(copyableText("x")).toBe("x");
  });
});

describe("teclas de copiar e colar", () => {
  it("Ctrl+Shift+C/V, Ctrl+Insert e Shift+Insert", () => {
    const ctrlShift = { ctrlKey: true, shiftKey: true };
    expect(clipboardKey(key("C", ctrlShift), "linux", false)).toBe("copy");
    expect(clipboardKey(key("V", ctrlShift), "windows", false)).toBe("paste");
    expect(clipboardKey(key("Insert", { ctrlKey: true }), "linux", true)).toBe("copy");
    expect(clipboardKey(key("Insert", { ctrlKey: true }), "linux", false)).toBeNull();
    expect(clipboardKey(key("Insert", { shiftKey: true }), "linux", false)).toBe("paste");
  });
  it("Ctrl+C só copia com seleção (senão é o ^C do shell)", () => {
    expect(clipboardKey(key("c", { ctrlKey: true }), "linux", false)).toBeNull();
    expect(clipboardKey(key("c", { ctrlKey: true }), "linux", true)).toBe("copy");
  });
  it("Ctrl+V é configurável fora do Windows; Ctrl+Shift+V cola sempre", () => {
    const ctrlV = key("v", { ctrlKey: true });
    expect(clipboardKey(ctrlV, "linux", false, { ctrlVPaste: true })).toBe("paste");
    expect(clipboardKey(ctrlV, "linux", false, { ctrlVPaste: false })).toBeNull();
    const shifted = key("V", { ctrlKey: true, shiftKey: true });
    expect(clipboardKey(shifted, "linux", false, { ctrlVPaste: false })).toBe("paste");
    // Mac: ^V é do programa; ⌘V cola.
    expect(clipboardKey(ctrlV, "mac", false, { ctrlVPaste: true })).toBeNull();
    expect(clipboardKey(key("v", { metaKey: true }), "mac", false)).toBe("paste");
  });
  it("Ctrl+Alt+V (⌘⌥V) cola a imagem", () => {
    const winKey = key("v", { ctrlKey: true, altKey: true });
    expect(clipboardKey(winKey, "windows", false)).toBe("paste-image");
    const macKey = { ...key("√", { metaKey: true, altKey: true }), code: "KeyV" };
    expect(clipboardKey(macKey, "mac", false)).toBe("paste-image");
    expect(clipboardKey(key("v", { altKey: true }), "linux", false)).toBeNull();
  });
});

describe("tmux e atalhos do navegador", () => {
  it("nenhum combo do tmux/vim é roubado com o foco no terminal", () => {
    for (const combo of [
      "mod+b",
      "mod+a",
      "mod+space",
      "mod+c",
      "mod+d",
      "mod+z",
      "mod+w",
      "mod+r",
      "mod+l",
      "mod+v",
      "mod+[",
      "mod+]",
      "mod+shift+c",
      "mod+shift+v",
      "mod+shift+b",
      "mod+alt+b",
      "alt+b",
    ]) {
      expect(terminalKeepsBrowserKey(combo, { mac: false, meta: false })).toBe(false);
      expect(terminal.terminalKeepsBrowserKey(combo, { mac: false, meta: false })).toBe(false);
    }
  });
  it("a lista do main e a da casca continuam iguais nos combos do navegador", () => {
    for (const combo of ["mod+tab", "mod+shift+t", "mod+1", "f11"]) {
      expect(terminalKeepsBrowserKey(combo, { mac: false, meta: false })).toBe(true);
      expect(terminal.terminalKeepsBrowserKey(combo, { mac: false, meta: false })).toBe(true);
    }
  });
});

describe("colagem grande no PTY", () => {
  it("parte em pedaços que remontam o texto e não separam pares substitutos", () => {
    const text = "ab😀".repeat(3000);
    const parts = terminal.splitWrite(text, 4096);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join("")).toBe(text);
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(4096);
      const last = part.charCodeAt(part.length - 1);
      expect(last >= 0xd800 && last <= 0xdbff).toBe(false);
    }
    expect(terminal.splitWrite("curto")).toEqual(["curto"]);
  });
});

describe("preferências de copiar e colar", () => {
  it("padrões e validação do que vem do disco", () => {
    expect(parseTerminalSettings({}).clipboard).toEqual(DEFAULT_TERMINAL.clipboard);
    expect(DEFAULT_TERMINAL.clipboard.copyOnSelect).toBe(true);
    const parsed = parseTerminalSettings({ clipboard: { copyOnSelect: false, osc52: "sim" } });
    expect(parsed.clipboard.copyOnSelect).toBe(false);
    expect(parsed.clipboard.osc52).toBe(true);
  });
});
