import { expect, test, type Page } from "@playwright/test";

// 5.4 (flag theme_share): temas compartilháveis na web (BrowserStore em localStorage;
// exportar baixa o arquivo, importar usa o seletor de arquivo).

const omnibox = (page: Page) => page.getByLabel("Pesquisar ou digitar endereço");

async function hydrated(page: Page) {
  await page.locator('.browser-stage[data-ready="true"]').waitFor();
}

async function go(page: Page, value: string) {
  await omnibox(page).fill(value);
  await omnibox(page).press("Enter");
}

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.setTimeout(60_000);

test("5.4: temas — cria, edita, exporta, importa, papel de parede e persistência", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await hydrated(page);
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await hydrated(page);

  const stage = page.locator("main.browser-stage").first();
  const cssVar = (name: string) =>
    page.evaluate((variable) => document.documentElement.style.getPropertyValue(variable), name);
  const openAppearance = async () => {
    await go(page, "agzos://configuracoes");
    await page
      .getByRole("navigation", { name: "Seções das configurações" })
      .getByRole("button", { name: "Aparência" })
      .click();
  };
  await openAppearance();
  const editor = page.getByTestId("themes-editor");
  await editor.getByRole("button", { name: "Novo tema" }).click();
  await expect(stage).toHaveClass(/agz-themed/);
  await expect(editor.getByRole("button", { name: "Tema Tema 1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Editar: nome, cor de fundo, cantos e modo claro.
  await editor.getByLabel("Nome do tema").fill("Oceano");
  await editor.getByLabel("Cor: Fundo").fill("#203040");
  await editor.getByLabel("Cantos das guias").fill("12");
  await editor.getByLabel("Modo do tema").selectOption("light");
  await expect.poll(() => cssVar("--background")).toBe("#203040");
  await expect.poll(() => cssVar("--agz-tab-radius")).toBe("12px");
  await expect(stage).not.toHaveClass(/(^|\s)dark(\s|$)/);
  await expect(editor.getByRole("button", { name: "Tema Oceano", exact: true })).toBeVisible();

  // Papel de parede: GIF recusado pela assinatura (mesmo dizendo ser PNG); PNG aceito.
  const image = editor.getByLabel("Imagem do papel de parede");
  await image.setInputFiles({
    name: "x.png",
    mimeType: "image/png",
    buffer: Buffer.from("GIF89a...."),
  });
  await expect(editor.getByRole("alert")).toContainText("PNG, JPEG ou WebP");
  await image.setInputFiles({ name: "x.png", mimeType: "image/png", buffer: PNG });
  await expect(editor.getByRole("alert")).toHaveCount(0);
  await page.waitForTimeout(500);

  // Exportar → .agzostheme com a imagem em base64.
  const downloading = page.waitForEvent("download");
  await editor.getByRole("button", { name: "Exportar tema…" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Oceano.agzostheme");
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream()) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  const exported = JSON.parse(text) as { theme: Record<string, unknown> };
  expect(exported).toMatchObject({
    format: "agzos-theme",
    version: 1,
    theme: {
      name: "Oceano",
      mode: "light",
      colors: { background: "#203040" },
      radius: { tabs: 12 },
      wallpaper: { kind: "image", mime: "image/png", data: PNG.toString("base64") },
    },
  });

  // Página inicial com o papel de parede do tema.
  await page.getByRole("button", { name: "Nova aba", exact: true }).first().click();
  await expect(page.locator(".start-page")).toHaveAttribute("style", /data:image\/png;base64/);

  // Excluir e importar de volta; arquivo com campo estranho é recusado.
  await openAppearance();
  await editor.getByRole("button", { name: "Excluir tema" }).click();
  await expect(stage).not.toHaveClass(/agz-themed/);
  const input = editor.getByLabel("Arquivo de tema");
  const bad = JSON.stringify({ ...exported, theme: { ...exported.theme, script: "alert(1)" } });
  await input.setInputFiles({
    name: "ruim.agzostheme",
    mimeType: "application/json",
    buffer: Buffer.from(bad),
  });
  await expect(editor.getByRole("alert")).toContainText("Campo desconhecido");
  await input.setInputFiles({
    name: "Oceano.agzostheme",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  await expect(editor.getByRole("status")).toContainText("Oceano");
  await expect(editor.getByRole("button", { name: "Tema Oceano", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => cssVar("--background")).toBe("#203040");

  // Persistência (BrowserStore) e "Padrão" desliga o tema.
  await page.reload();
  await hydrated(page);
  await expect(stage).toHaveClass(/agz-themed/);
  await openAppearance();
  await editor.getByRole("button", { name: "Padrão" }).click();
  await expect(stage).not.toHaveClass(/agz-themed/);
  await expect.poll(() => cssVar("--background")).toBe("");
  expect(errors).toEqual([]);
});

test("temas prontos: busca, aplica, troca de versão no Escuro/Claro e personaliza", async ({
  page,
}) => {
  await page.goto("/");
  await hydrated(page);
  await go(page, "agzos://configuracoes");
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
  const editor = page.getByTestId("themes-editor");
  const stage = page.locator("main.browser-stage").first();
  await editor.getByLabel("Buscar tema").fill("claude");
  await expect(editor.getByText("2 temas", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Tema Claude Code Escuro" }).click();
  await expect(stage).toHaveClass(/agz-themed/);
  await page.getByRole("radio", { name: "Claro" }).click();
  await expect(editor.getByRole("button", { name: "Tema Claude Code Claro" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(stage).not.toHaveClass(/(^|\s)dark(\s|$)/);
  await editor.getByRole("button", { name: "Personalizar este tema" }).click();
  await expect(editor.getByLabel("Nome do tema")).toHaveValue("Claude Code Claro (meu)");
  await page.reload();
  await hydrated(page);
  await expect(stage).toHaveClass(/agz-themed/);
});
