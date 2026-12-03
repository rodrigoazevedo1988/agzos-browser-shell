import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

// 5.5 bloco G: grupos de abas no estilo do Comet (seleção múltipla → novo grupo, moldura,
// menu do chip, recolher com contagem, Alt+Shift+C/W, menu ⋯ › Grupos de abas, mover para
// nova janela, barra vertical recolhida) e renomear guia (persiste depois de reiniciar).
// Pré-requisito: `bun run desktop:build`. No Linux sem tela, rodar sob xvfb-run.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

let server: http.Server;
let origin = "";

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const name = (req.url ?? "/").replace(/[^a-z]/gi, "").toUpperCase() || "INICIO";
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><title>Página ${name}</title><h1>${name}</h1>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const omnibox = (window: Page) => window.getByLabel("Pesquisar ou digitar endereço");
const tabs = (window: Page) => window.locator(".browser-tab");
const tab = (window: Page, text: string) => tabs(window).filter({ hasText: text });

async function go(window: Page, url: string) {
  await omnibox(window).fill(url);
  await omnibox(window).press("Enter");
}

async function launch(profile: string) {
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: { ...process.env, AGZOS_USER_DATA: profile },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window };
}

function shells(app: ElectronApplication) {
  return app.windows().filter((page) => page.url().includes("/dist/index.html"));
}

async function overlay(app: ElectronApplication) {
  let layer: Page | undefined;
  await expect
    .poll(() => {
      layer = app.windows().find((page) => page.url().endsWith("/overlay.html"));
      return Boolean(layer);
    })
    .toBe(true);
  return layer!;
}

/** Ação do menu nativo da guia (o menu do sistema não é clicável pelo Playwright). */
async function tabMenu(app: ElectronApplication, action: string, tabId: number) {
  await app.evaluate(
    ({ BrowserWindow }, [name, id]) => {
      BrowserWindow.getAllWindows()
        .filter((win) => win.webContents.getURL().includes("/dist/index.html"))
        .sort((a, b) => a.id - b.id)[0]
        ?.webContents.send("agzos:tabmenu-action", { action: name, tabId: id });
    },
    [action, tabId] as const,
  );
}

const idOf = async (window: Page, text: string) =>
  Number(await tab(window, text).first().getAttribute("data-tab-id"));

test("5.5: grupos de abas como no Comet e renomear guia", async () => {
  test.setTimeout(180_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-g-"));
  let { app, window } = await launch(profile);
  try {
    await go(window, `${origin}/a`);
    await expect(tab(window, "Página A")).toHaveCount(1);
    for (const name of ["b", "c", "d"]) {
      await window.keyboard.press("Control+t");
      await go(window, `${origin}/${name}`);
      await expect(tabs(window).last()).toContainText(`Página ${name.toUpperCase()}`);
    }

    // Seleção múltipla: D está ativa; Ctrl+clique em A e B marca as três.
    await tab(window, "Página A").click({ modifiers: ["Control"] });
    await tab(window, "Página B").click({ modifiers: ["Control"] });
    await expect(window.locator('.browser-tab[data-selected="true"]')).toHaveCount(3);
    // Menu da guia › Adicionar 3 guias ao grupo › Novo grupo.
    await tabMenu(app, "group.new", await idOf(window, "Página A"));
    let layer = await overlay(app);
    const name = layer.getByRole("textbox", { name: "Nome do grupo" });
    await expect(name).toBeVisible();
    await expect(name).toHaveAttribute("placeholder", "Dê um nome para este grupo");
    await name.fill("teste");
    await layer.getByRole("radio", { name: "Rosa" }).click();
    await name.press("Enter");

    const frame = window.locator(".tabs .tab-group-frame");
    const chip = frame.locator(".tab-group-chip");
    await expect(frame).toHaveCount(1);
    await expect(chip).toHaveText("teste");
    await expect(frame.locator(".browser-tab")).toHaveCount(3);
    await expect(frame).toHaveAttribute("style", /#ec4899/);
    await expect(window.locator('.browser-tab[data-selected="true"]')).toHaveCount(0);

    // C fica fora: recolher mostra só o chip com a contagem.
    await tab(window, "Página C").click();
    await tabMenu(app, "group.leave", await idOf(window, "Página D"));
    await expect(frame.locator(".browser-tab")).toHaveCount(2);
    await tabMenu(app, "group.add:1", await idOf(window, "Página D"));
    await expect(frame.locator(".browser-tab")).toHaveCount(3);
    await chip.click();
    await expect(chip).toHaveAttribute("aria-expanded", "false");
    await expect(frame.locator(".browser-tab")).toHaveCount(0);
    await expect(chip.locator(".group-count")).toHaveText("3");
    await chip.click();
    await expect(frame.locator(".browser-tab")).toHaveCount(3);

    // Menu do chip (botão direito): itens do Comet, com os atalhos.
    await chip.click({ button: "right" });
    layer = await overlay(app);
    const menu = layer.getByRole("menu", { name: "Ações do grupo" });
    await expect(menu.getByRole("menuitem", { name: /Nova guia no grupo/ })).toContainText(
      "Alt+Shift+C",
    );
    await expect(menu.getByRole("menuitem", { name: /Fechar grupo/ })).toContainText("Alt+Shift+W");
    for (const item of ["Mover grupo para nova janela", "Fixar grupo", "Desagrupar"]) {
      await expect(menu.getByRole("menuitem", { name: item })).toBeVisible();
    }
    await expect(menu.getByRole("menuitem", { name: "Excluir grupo" })).toBeVisible();
    const showName = menu.getByRole("menuitemcheckbox", { name: "Sempre mostrar nome do grupo" });
    await expect(showName).toHaveAttribute("aria-checked", "true");
    await showName.click();
    await expect(chip).toHaveClass(/no-name/);
    await expect(chip).toHaveText("");
    await chip.click({ button: "right" });
    await (
      await overlay(app)
    )
      .getByRole("menuitemcheckbox", { name: "Sempre mostrar nome do grupo" })
      .click();
    await expect(chip).toHaveText("teste");

    // Alt+Shift+C: nova guia dentro do grupo da guia ativa.
    await tab(window, "Página A").click();
    await window.keyboard.press("Alt+Shift+C");
    await expect(frame.locator(".browser-tab")).toHaveCount(4);
    await expect(frame.locator(".browser-tab.active")).toHaveCount(1);
    await window.keyboard.press("Control+w");
    await expect(frame.locator(".browser-tab")).toHaveCount(3);

    // Renomear guia: edição na própria guia; Esc cancela, Enter grava.
    const aId = await idOf(window, "Página A");
    await tabMenu(app, "tab.rename", aId);
    const field = window.getByRole("textbox", { name: "Nome da guia" });
    await expect(field).toBeFocused();
    await field.fill("Minha guia");
    await field.press("Escape");
    await expect(tab(window, "Página A")).toHaveCount(1);
    await tabMenu(app, "tab.rename", aId);
    await field.fill("Minha guia");
    await field.press("Enter");
    await expect(tab(window, "Minha guia")).toHaveCount(1);
    await expect(tab(window, "Página A")).toHaveCount(0);

    // Barra vertical recolhida: o chip vira ícone com contagem, sem texto vazando.
    await tabMenu(app, "tabs.vertical", aId);
    const rail = window.locator(".tabs-rail");
    await expect(rail.locator(".tab-group-frame")).toHaveCount(1);
    await window.getByRole("button", { name: "Alternar barra de guias" }).click();
    await expect(rail).toHaveClass(/collapsed/);
    // Sai do trilho (a espiada abre ao parar o mouse em cima).
    await window.mouse.move(700, 400);
    const railChip = rail.locator(".tab-group-chip");
    await expect(railChip.locator(".group-name")).toBeHidden();
    await expect(railChip).toHaveAttribute("title", /teste \(3 guias\)/);
    const railBox = (await rail.boundingBox())!;
    const chipBox = (await railChip.boundingBox())!;
    expect(chipBox.x).toBeGreaterThanOrEqual(railBox.x);
    expect(chipBox.x + chipBox.width).toBeLessThanOrEqual(railBox.x + railBox.width);
    await window.getByRole("button", { name: "Alternar barra de guias" }).click();
    await tabMenu(app, "tabs.horizontal", aId);
    await expect(frame).toHaveCount(1);

    // Reiniciar: o nome da guia e o grupo voltam.
    await window.waitForTimeout(1200);
    await app.close();
    ({ app, window } = await launch(profile));
    await expect(tab(window, "Minha guia")).toHaveCount(1);
    await expect(window.locator(".tabs .tab-group-chip")).toHaveText("teste");
    await tabMenu(app, "tab.restore-title", await idOf(window, "Minha guia"));
    await expect(tab(window, "Página A")).toHaveCount(1);

    // Alt+Shift+W fecha o grupo e o guarda; o menu ⋯ › Grupos de abas reabre.
    await tab(window, "Página B").click();
    await window.keyboard.press("Alt+Shift+W");
    await expect(window.locator(".tab-group-frame")).toHaveCount(0);
    await expect(tabs(window)).toHaveCount(1);
    await window.getByRole("button", { name: "Menu do Agzos" }).click();
    layer = await overlay(app);
    await layer.getByRole("menuitem", { name: "Grupos de abas" }).click();
    const submenu = layer.getByRole("menu", { name: "Grupos de abas" });
    await expect(submenu.getByRole("menuitem", { name: /Criar novo grupo de abas/ })).toContainText(
      "Alt+Shift+P",
    );
    await submenu.getByRole("menuitem", { name: /teste/ }).click();
    await submenu.getByRole("menuitem", { name: "Abrir grupo" }).click();
    await expect(window.locator(".tabs .tab-group-chip")).toHaveText("teste");
    await expect(window.locator(".tabs .tab-group-frame .browser-tab")).toHaveCount(3);
    await expect(window.locator(".tabs .tab-group-frame .browser-tab.active")).toContainText(
      "Página A",
    );

    // Mover grupo para nova janela: vai junto (como pilha no main) e chega como grupo.
    await window.locator(".tabs .tab-group-chip").click({ button: "right" });
    await (
      await overlay(app)
    )
      .getByRole("menuitem", { name: "Mover grupo para nova janela" })
      .click();
    await expect.poll(() => shells(app).length, { timeout: 15_000 }).toBe(2);
    const moved = shells(app).find((page) => page !== window)!;
    await moved.locator('.browser-stage[data-ready="true"]').waitFor();
    await expect(moved.locator(".tabs .tab-group-chip")).toHaveText("teste");
    await expect(moved.locator(".tab-stack")).toHaveCount(0);
    await expect(moved.locator(".tabs .tab-group-frame .browser-tab")).toHaveCount(3);
    await expect(window.locator(".tab-group-frame")).toHaveCount(0);
  } finally {
    await app.close();
  }
});

test("5.5: barra horizontal cheia: a moldura do grupo envolve as guias, sem invadir as vizinhas", async () => {
  test.setTimeout(180_000);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-g-"));
  const { app, window } = await launch(profile);
  try {
    const names = "abcdefghijklmn".split("");
    await go(window, `${origin}/${names[0]}`);
    for (const name of names.slice(1)) {
      await window.keyboard.press("Control+t");
      await go(window, `${origin}/${name}`);
      await expect(tabs(window).last()).toContainText(`Página ${name.toUpperCase()}`);
    }
    // Grupo no meio da barra (F, G e H), como no print do usuário.
    await tab(window, "Página G").click();
    await tabMenu(app, "group.new", await idOf(window, "Página G"));
    const layer = await overlay(app);
    const name = layer.getByRole("textbox", { name: "Nome do grupo" });
    await name.fill("Jogos");
    await name.press("Enter");
    for (const other of ["Página F", "Página H"]) {
      await tabMenu(app, "group.add:1", await idOf(window, other));
    }

    const frame = window.locator(".tabs .tab-group-frame");
    await expect(frame.locator(".browser-tab")).toHaveCount(3);
    const geometry = await window.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const frameEl = document.querySelector(".tabs .tab-group-frame")!;
      const strip = [
        ...document.querySelectorAll(".tabs > .browser-tab, .tabs > .tab-group-frame"),
      ];
      const index = strip.indexOf(frameEl);
      return {
        frame: { left: box(frameEl).left, right: box(frameEl).right },
        inner: [...frameEl.querySelectorAll(".browser-tab")].map((el) => ({
          left: box(el).left,
          right: box(el).right,
          width: box(el).width,
        })),
        chipRight: box(frameEl.querySelector(".tab-group-chip")!).right,
        next: strip[index + 1] ? box(strip[index + 1]!).left : null,
      };
    });
    // As guias ficam dentro da moldura, depois do chip, com largura útil e sem se sobrepor.
    let previous = geometry.chipRight - 1;
    for (const inner of geometry.inner) {
      expect(inner.width).toBeGreaterThanOrEqual(60);
      expect(inner.left).toBeGreaterThanOrEqual(previous - 1);
      expect(inner.right).toBeLessThanOrEqual(geometry.frame.right + 1);
      previous = inner.right;
    }
    // A guia seguinte começa depois da moldura.
    if (geometry.next !== null)
      expect(geometry.next).toBeGreaterThanOrEqual(geometry.frame.right - 1);

    // Passar o mouse numa guia do grupo não muda o tamanho da moldura nem empurra as
    // vizinhas; o clique cai na guia que estava sob o mouse.
    const xs = async () =>
      window.evaluate(() =>
        [...document.querySelectorAll(".tabs .browser-tab")].map((el) =>
          Math.round(el.getBoundingClientRect().left),
        ),
      );
    await window.mouse.move(700, 400);
    const before = await xs();
    const target = frame.locator(".browser-tab").nth(2);
    const box = (await target.boundingBox())!;
    await window.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window.waitForTimeout(400);
    // Fora da moldura nada se mexe; dentro dela as guias se acomodam em até 4 px.
    const after = await xs();
    expect(after).toHaveLength(before.length);
    after.forEach((x, i) => expect(Math.abs(x - before[i]!)).toBeLessThanOrEqual(4));
    const expected = await target.getAttribute("data-tab-id");
    await window.mouse.down();
    await window.mouse.up();
    await expect(window.locator(".tabs .browser-tab.active")).toHaveAttribute(
      "data-tab-id",
      expected!,
    );
  } finally {
    await app.close();
  }
});
