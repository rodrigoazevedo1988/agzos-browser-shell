import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { _electron as electron, expect, test } from "@playwright/test";

// 5.4: Painel (widgets) na página inicial do app: o modo e o layout vão para o SQLite e voltam
// depois de reiniciar; com a flag dashboard desligada não há a alternância.
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

async function launch(profile: string, env: Record<string, string> = {}) {
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile, ...env },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window };
}

test("5.4: Painel na página inicial guarda modo e layout entre reinícios", async () => {
  test.setTimeout(90_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-dash-"));
  try {
    {
      const { app, window } = await launch(profile);
      try {
        await window.getByRole("radio", { name: "Painel" }).click();
        const board = window.getByRole("region", { name: "Painel" });
        const cards = board.locator(".dash-card[data-widget]");
        await expect(cards).toHaveCount(5);
        await board.getByRole("button", { name: "Remover Sites do Painel" }).click();
        await board.getByRole("button", { name: "Usar duas colunas para Relógio" }).click();
        await board.getByLabel("Nova tarefa do Foco").fill("Ligar para o cliente");
        await board.getByRole("button", { name: "Adicionar tarefa" }).click();
        await board.getByRole("checkbox", { name: "Ligar para o cliente" }).check();
        await expect(cards).toHaveCount(4);
        // Dá tempo da gravação (debounce do BrowserStore) antes de fechar.
        await window.waitForTimeout(1500);
      } finally {
        await app.close();
      }
    }
    {
      const { app, window } = await launch(profile);
      try {
        await expect(window.getByRole("radio", { name: "Painel" })).toHaveAttribute(
          "aria-checked",
          "true",
        );
        const board = window.getByRole("region", { name: "Painel" });
        await expect
          .poll(() =>
            board
              .locator(".dash-card[data-widget]")
              .evaluateAll((items) => items.map((item) => item.getAttribute("data-widget"))),
          )
          .toEqual(["clock", "tasks", "notes", "focus"]);
        await expect(board.locator('[data-widget="clock"]')).toHaveAttribute("data-size", "2");
        await expect(board.getByRole("checkbox", { name: "Ligar para o cliente" })).toBeChecked();
      } finally {
        await app.close();
      }
    }
    {
      const { app, window } = await launch(profile, { AGZOS_FLAGS: "dashboard=0" });
      try {
        await expect(window.getByText("Navegue com clareza. Decida com controle.")).toBeVisible();
        await expect(window.getByRole("radiogroup", { name: "Página inicial" })).toHaveCount(0);
        await expect(window.getByRole("region", { name: "Painel" })).toHaveCount(0);
        await expect(window.getByRole("button", { name: "Adicionar atalho" })).toBeVisible();
      } finally {
        await app.close();
      }
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
