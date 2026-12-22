import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test, type Page } from "@playwright/test";

// 5.4 (flag theme_share): temas no app. Exportar e importar passam pelos diálogos do main
// (theme:export/theme:import), o tema vai para o SQLite (seção themes) e a camada dos
// painéis recebe as mesmas variáveis. Pré-requisito: `bun run desktop:build`.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");

async function openAppearance(window: Page) {
  await omnibox(window).fill("agzos://configuracoes");
  await omnibox(window).press("Enter");
  await window
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
}

test("5.4 temas: exporta e importa pelo main, aplica na camada e persiste", async () => {
  test.setTimeout(90_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-themes-"));
  const files = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-themes-files-"));
  const exportedPath = path.join(files, "saida");
  const launch = () =>
    electron.launch({
      args: ["--no-sandbox", root],
      cwd: root,
      env: { ...process.env, AGZOS_USER_DATA: profile },
    });
  let app = await launch();
  try {
    let window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await openAppearance(window);
    const editor = window.getByTestId("themes-editor");
    await expect(editor.getByRole("switch", { name: "Temas compartilháveis" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await editor.getByRole("button", { name: "Novo tema" }).click();
    await editor.getByLabel("Nome do tema").fill("Floresta");
    await editor.getByLabel("Cor: Destaque").fill("#22aa55");
    await editor.getByLabel("Cantos dos painéis").fill("4");
    const stage = window.locator("main.browser-stage").first();
    await expect(stage).toHaveClass(/agz-themed/);
    await expect
      .poll(() =>
        window.evaluate(() => document.documentElement.style.getPropertyValue("--primary")),
      )
      .toBe("#22aa55");
    await window.waitForTimeout(500);

    // Exportar: o main abre o diálogo e grava (a extensão entra sozinha).
    await app.evaluate(({ dialog }, target) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath: target,
      })) as unknown as typeof dialog.showSaveDialog;
    }, exportedPath);
    await editor.getByRole("button", { name: "Exportar tema…" }).click();
    await expect(editor.getByRole("status")).toContainText("saida.agzostheme");
    const written = JSON.parse(fs.readFileSync(`${exportedPath}.agzostheme`, "utf8"));
    expect(written).toMatchObject({
      format: "agzos-theme",
      version: 1,
      theme: { name: "Floresta", colors: { accent: "#22aa55" }, radius: { panels: 4 } },
    });

    // A camada dos painéis (menu ⋯) recebe as variáveis do tema.
    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    let layer: Page | undefined;
    await expect
      .poll(() => {
        layer = app.windows().find((page) => page.url().endsWith("/overlay.html"));
        return Boolean(layer);
      })
      .toBe(true);
    await expect
      .poll(() =>
        layer!.evaluate(() => ({
          themed: document.documentElement.classList.contains("agz-themed"),
          primary: document.documentElement.style.getPropertyValue("--primary"),
          radius: document.documentElement.style.getPropertyValue("--agz-panel-radius"),
        })),
      )
      .toEqual({ themed: true, primary: "#22aa55", radius: "4px" });
    await window.keyboard.press("Escape");
    await layer!.keyboard.press("Escape").catch(() => {});

    // Excluir e importar: arquivo grande demais é recusado pelo main; o certo volta ativo.
    await editor.getByRole("button", { name: "Excluir tema" }).click();
    await expect(stage).not.toHaveClass(/agz-themed/);
    const big = path.join(files, "grande.agzostheme");
    fs.writeFileSync(big, " ".repeat(2_000_001));
    const pick = (file: string) =>
      app.evaluate(({ dialog }, target) => {
        dialog.showOpenDialog = (async () => ({
          canceled: false,
          filePaths: [target],
        })) as unknown as typeof dialog.showOpenDialog;
      }, file);
    await pick(big);
    await editor.getByRole("button", { name: "Importar tema…" }).click();
    await expect(editor.getByRole("alert")).toContainText("2 MB");
    await pick(`${exportedPath}.agzostheme`);
    await editor.getByRole("button", { name: "Importar tema…" }).click();
    await expect(editor.getByRole("status")).toContainText("Floresta");
    await expect(
      editor.getByRole("button", { name: "Tema Floresta", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");

    // Reabrir o app: o tema ativo vem do SQLite.
    await app.close();
    app = await launch();
    window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await expect(window.locator("main.browser-stage").first()).toHaveClass(/agz-themed/);
    await expect
      .poll(() =>
        window.evaluate(() => document.documentElement.style.getPropertyValue("--primary")),
      )
      .toBe("#22aa55");
  } finally {
    await app.close().catch(() => {});
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(files, { recursive: true, force: true });
  }
});
