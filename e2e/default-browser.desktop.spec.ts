import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";

// 5.3 (bloco A): "Navegador padrão" em Configurações → Geral, no Linux, com um xdg-settings
// de mentira no PATH (guarda o padrão num arquivo). Também confere que "Sobre o Agzos" fica
// visível no rodapé da navegação sem rolar. Pré-requisito: `bun run desktop:build`; no Linux
// sem tela, sob xvfb-run.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test.skip(process.platform !== "linux", "o fluxo com xdg-settings falso só roda no Linux");

test("Tornar padrão chama o xdg-settings e Sobre o Agzos fica fixo", async () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-padrao-"));
  const bin = path.join(work, "bin");
  const dataHome = path.join(work, "data");
  const stateFile = path.join(work, "padrao.txt");
  fs.mkdirSync(bin);
  fs.writeFileSync(stateFile, "firefox.desktop\n");
  const fake = path.join(bin, "xdg-settings");
  fs.writeFileSync(
    fake,
    [
      "#!/bin/sh",
      `STATE='${stateFile}'`,
      'if [ "$1" = get ] && [ "$2" = default-web-browser ]; then cat "$STATE"; exit 0; fi',
      'if [ "$1" = set ] && [ "$2" = default-web-browser ]; then echo "$3" > "$STATE"; exit 0; fi',
      "exit 1",
      "",
    ].join("\n"),
  );
  fs.chmodSync(fake, 0o755);

  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      XDG_DATA_HOME: dataHome,
      AGZOS_USER_DATA: path.join(work, "perfil"),
      AGZOS_TEST_DEFAULT_BROWSER: "1",
    },
  });
  try {
    const window = await app.firstWindow();
    await window.locator('.browser-stage[data-ready="true"]').waitFor();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1200, 640));
    // Logo depois do início o atalho às vezes chega antes do foco: repete até abrir.
    await expect(async () => {
      await window.keyboard.press("Control+,");
      await expect(window.locator(".settings-page")).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });

    // "Sobre o Agzos" visível sem rolar a página das Configurações.
    const about = window
      .getByRole("navigation", { name: "Seções das configurações" })
      .getByRole("button", { name: "Sobre o Agzos" });
    await expect(about).toBeInViewport({ ratio: 1 });

    const row = window.getByTestId("default-browser");
    await expect(row.getByText("O Agzos Browser não é o navegador padrão.")).toBeVisible();
    await row.getByRole("button", { name: "Tornar padrão" }).click();
    await expect(row.getByText("O Agzos Browser é o seu navegador padrão.")).toBeVisible();
    await expect(row.getByRole("button", { name: "Tornar padrão" })).toHaveCount(0);

    expect(fs.readFileSync(stateFile, "utf8").trim()).toBe("agzos-browser.desktop");
    const entry = fs.readFileSync(
      path.join(dataHome, "applications", "agzos-browser.desktop"),
      "utf8",
    );
    expect(entry).toContain("x-scheme-handler/https");
  } finally {
    await app.close();
    fs.rmSync(work, { recursive: true, force: true });
  }
});
