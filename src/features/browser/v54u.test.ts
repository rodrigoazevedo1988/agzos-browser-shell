import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import { commandById, labelOf, runCommand, type CommandContext } from "./commands";
import { cleanCombo, defaultFeaturePrefs, parseFeaturePrefs } from "./feature-prefs";
import { STRIP_MENU, buildMenu } from "./menus";
import { parsePrefs } from "./persistence/snapshot";
import { initialState } from "./store/state";
import { defaultToolbarLayout, isDefaultToolbarLayout } from "./toolbar-layout";
import { ZOOM_STEPS, zoomStepIndex } from "./zoom-steps";

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const main = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");
const preload = fs.readFileSync(path.join(root, "electron/preload.cjs"), "utf8");
const zoom = require(path.join(root, "electron/zoom.cjs")) as {
  ZOOM_STEPS: number[];
  isZoomStep(value: unknown): boolean;
};

function context(ui: Partial<CommandContext["ui"]>) {
  return {
    state: initialState,
    dispatch: vi.fn(),
    desktop: null,
    ui: { stacksEnabled: () => true, sessionsEnabled: () => true, ...ui },
  } as unknown as CommandContext;
}

describe("5.4 bloco U: barra de status", () => {
  it("os degraus do slider são os mesmos do main, que só aceita degraus", () => {
    expect([...ZOOM_STEPS]).toEqual(zoom.ZOOM_STEPS);
    expect(zoom.isZoomStep(1.25)).toBe(true);
    expect(zoom.isZoomStep(1.3)).toBe(false);
    expect(zoom.isZoomStep("1")).toBe(false);
    expect(zoomStepIndex(1)).toBe(ZOOM_STEPS.indexOf(1));
    expect(zoomStepIndex(1.3)).toBe(ZOOM_STEPS.indexOf(1.25));
    expect(zoomStepIndex(Number.NaN)).toBe(ZOOM_STEPS.indexOf(1));
  });

  it("o main avisa link sob o cursor e carregamento, e o zoom por degrau passa pela flag", () => {
    expect(main).toContain('contents.on("update-target-url"');
    expect(main).toContain('type: "link-hover", url: statusLinkOf(url)');
    expect(main).toContain('emitTab(contents, { type: "loading", loading: true })');
    expect(main).toMatch(
      /ipcMain\.handle\("tab:zoom-to"[\s\S]{0,200}featureFlags\(\)\.status_bar && isZoomStep\(factor\)|ipcMain\.handle\("tab:zoom-to"[\s\S]{0,200}!featureFlags\(\)\.status_bar \|\| !isZoomStep\(factor\)/,
    );
    expect(preload).toContain('zoomTo: (id, factor) => ipcRenderer.invoke("tab:zoom-to"');
  });

  it("a barra de status nasce desligada e a preferência é validada", () => {
    expect(parsePrefs({}).statusBar).toBe(false);
    expect(parsePrefs({ statusBar: true }).statusBar).toBe(true);
    expect(parsePrefs({ statusBar: "sim" }).statusBar).toBe(false);
  });
});

describe("5.4 bloco U: ocultar a interface", () => {
  it("atalho configurável, padrão Ctrl+F11 (F11 sozinho continua a tela cheia)", () => {
    expect(defaultFeaturePrefs.shortcuts["ui.autohide"]).toBe("mod+f11");
    expect(cleanCombo("mod+f11")).toBe("mod+f11");
    expect(
      parseFeaturePrefs({ shortcuts: { "ui.autohide": "alt+shift+h" } }).shortcuts,
    ).toMatchObject({ "ui.autohide": "alt+shift+h" });
  });

  it("o main segue o ponteiro só com a flag e para ao fechar a janela", () => {
    expect(main).toContain('ipcMain.handle("ui:pointer-watch"');
    expect(main).toContain("if (on === true && featureFlags().auto_hide_ui) watchUiPointer(ctx);");
    expect(main).toMatch(/window\.on\("closed", \(\) => \{\n\s+stopUiPointer\(ctx\);/);
    expect(preload).toContain('onUiPointer: subscribe("agzos:ui-pointer")');
  });

  it("o comando alterna e o rótulo acompanha; sem a flag ele some", () => {
    const toggle = vi.fn();
    let hidden = false;
    const ctx = context({
      autoHideEnabled: () => true,
      uiHidden: () => hidden,
      toggleAutoHide: toggle,
    });
    const command = commandById("ui.autohide")!;
    expect(labelOf(command, ctx, 1)).toBe("Ocultar a interface");
    hidden = true;
    expect(labelOf(command, ctx, 1)).toBe("Mostrar a interface");
    expect(runCommand(ctx, "ui.autohide")).toBe(true);
    expect(toggle).toHaveBeenCalledOnce();
    expect(runCommand(context({}), "ui.autohide")).toBe(false);
  });
});

describe("5.4 bloco U: barras de ferramentas editáveis", () => {
  it("o layout das prefs é validado na leitura", () => {
    expect(isDefaultToolbarLayout(parsePrefs({}).toolbarLayout)).toBe(true);
    const parsed = parsePrefs({
      toolbarLayout: { start: ["ai", "futuro"], end: [], side: [], removed: ["back"] },
    }).toolbarLayout;
    expect(parsed.start[0]).toBe("ai");
    expect(parsed.removed).toContain("back");
    expect(JSON.stringify(parsed)).not.toContain("futuro");
    expect(defaultToolbarLayout().start).toEqual(["back", "forward", "reload"]);
  });

  it("menu da barra (web e nativo) oferece personalizar, status e ocultar com as flags", () => {
    const on = context({
      toolbarEditorEnabled: () => true,
      customizeToolbar: vi.fn(),
      statusBarEnabled: () => true,
      toggleStatusBar: vi.fn(),
      autoHideEnabled: () => true,
      uiHidden: () => false,
      toggleAutoHide: vi.fn(),
    });
    const ids = (ctx: CommandContext) =>
      buildMenu(STRIP_MENU, ctx, 1, false)
        .flatMap((group) => (group === "separator" ? [] : group))
        .map((item) => item.id);
    expect(ids(on)).toEqual(
      expect.arrayContaining(["ui.customize", "ui.statusbar", "ui.autohide"]),
    );
    expect(ids(context({}))).not.toContain("ui.customize");
    expect(main).toContain('item("ui.customize", "Personalizar barra de ferramentas…")');
    expect(main).toContain("...shellUiItems(action),");
  });
});
