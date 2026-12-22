import { expect, test, type Page } from "@playwright/test";

const omnibox = (page: Page) => page.getByLabel("Pesquisar ou digitar endereço");
const tabs = (page: Page) => page.locator(".tabs .browser-tab");
const pageErrors = new WeakMap<Page, string[]>();

// A rota é renderizada no servidor: só dá para interagir depois que o React hidrata
// e o estado salvo é carregado (data-ready).
async function hydrated(page: Page) {
  await page.locator('.browser-stage[data-ready="true"]').waitFor();
}

async function reload(page: Page) {
  await page.reload();
  await hydrated(page);
}

async function go(page: Page, value: string) {
  await omnibox(page).fill(value);
  await omnibox(page).press("Enter");
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await hydrated(page);
  await page.evaluate(() => window.localStorage.clear());
  await reload(page);
  await expect(tabs(page)).toHaveCount(1);
});

test.afterEach(({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

test("abre a página inicial com uma aba", async ({ page }) => {
  await expect(tabs(page).first()).toContainText("Nova aba");
  await expect(omnibox(page)).toHaveValue("agzos://inicio");
  await expect(page.getByText("Navegue com clareza. Decida com controle.")).toBeVisible();
});

test("cria e fecha abas pelo botão e pelo teclado", async ({ page }) => {
  await page.getByRole("button", { name: "Nova aba", exact: true }).first().click();
  await expect(tabs(page)).toHaveCount(2);
  await page.keyboard.press("Control+t");
  await expect(tabs(page)).toHaveCount(3);
  await page.keyboard.press("Control+w");
  await expect(tabs(page)).toHaveCount(2);
  await tabs(page)
    .last()
    .getByLabel(/^Fechar /)
    .click();
  await expect(tabs(page)).toHaveCount(1);
});

test("5.0.5: com 14 abas em 1280 px, o título de cada aba não fixada segue legível", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (let count = 2; count <= 14; count += 1) {
    await page.keyboard.press("Control+t");
    await expect(tabs(page)).toHaveCount(count);
  }
  const titles = page.locator(".tabs .browser-tab:not(.pinned) .tab-title");
  await expect(titles).toHaveCount(14);
  // A largura assenta depois das transições de flex e min-width (cerca de 0,24 s).
  await expect
    .poll(() => titles.evaluateAll((els) => Math.min(...els.map((el) => el.clientWidth))))
    .toBeGreaterThanOrEqual(40);
});

test("5.5.5: com a fileira rolando, o x da última aba aparece no hover e fecha", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (let count = 2; count <= 20; count += 1) {
    await page.keyboard.press("Control+t");
    await expect(tabs(page)).toHaveCount(count);
  }
  await tabs(page).first().click();
  const scroller = page.locator(".tabs-scroll");
  const last = tabs(page).last();
  await expect(last).not.toHaveClass(/active/);
  // Usuário rola a fileira até o fim com a roda do mouse. Mouse de verdade em tudo: o
  // hover() do Playwright rolaria a aba para a vista e esconderia o bug.
  const strip = (await scroller.boundingBox())!;
  await page.mouse.move(strip.x + strip.width / 2, strip.y + 4);
  await expect
    .poll(async () => {
      await page.mouse.wheel(0, 400);
      return scroller.evaluate((box) => box.scrollLeft + box.clientWidth >= box.scrollWidth - 1);
    })
    .toBe(true);
  await page.waitForTimeout(400);
  const tabBox = (await last.boundingBox())!;
  await page.mouse.move(tabBox.x + tabBox.width - 12, tabBox.y + tabBox.height / 2);
  const close = last.locator(".tab-close");
  // O hover alarga a aba; o x tem de ficar visível e ser o que está sob o ponto dele.
  const hit = () =>
    close.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      if (getComputedStyle(button).opacity !== "1") return null;
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const under = document.elementFromPoint(x, y);
      return under && button.contains(under) ? { x, y } : null;
    });
  await expect.poll(hit).not.toBeNull();
  const point = (await hit())!;
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(tabs(page)).toHaveCount(19);
});

test("navega pela omnibox, volta e avança", async ({ page }) => {
  await go(page, "github.com");
  await expect(tabs(page).first()).toContainText("github.com");
  await expect(page.getByText("Este site não permite exibição aqui")).toBeVisible();
  await expect(omnibox(page)).toHaveValue("https://github.com");

  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(omnibox(page)).toHaveValue("agzos://inicio");
  await expect(tabs(page).first()).toContainText("Nova aba");

  await page.getByRole("button", { name: "Avançar" }).click();
  await expect(omnibox(page)).toHaveValue("https://github.com");
});

test("texto livre vira busca no motor escolhido", async ({ page }) => {
  await go(page, "agzos browser");
  await expect(omnibox(page)).toHaveValue("https://duckduckgo.com/?q=agzos%20browser");
  await expect(tabs(page).first()).toContainText("agzos browser");
});

test("reabre a aba fechada com Ctrl+Shift+T", async ({ page }) => {
  await page.keyboard.press("Control+t");
  await go(page, "github.com");
  await page.keyboard.press("Control+w");
  await expect(tabs(page)).toHaveCount(1);
  await page.keyboard.press("Control+Shift+T");
  await expect(tabs(page)).toHaveCount(2);
  await expect(tabs(page).last()).toContainText("github.com");
});

test("menu de contexto fixa, duplica e fecha outras", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");

  await tabs(page).last().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fixar" }).click();
  await expect(tabs(page).first()).toContainText("figma.com");
  await expect(tabs(page).first()).toHaveClass(/pinned/);

  await tabs(page).nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(tabs(page)).toHaveCount(3);

  await tabs(page).nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fechar outras guias" }).click();
  // A fixada sobrevive.
  await expect(tabs(page)).toHaveCount(2);
});

test("aba fixada pede um segundo clique para fechar", async ({ page }) => {
  await page.keyboard.press("Control+t");
  // Sem o mouse na aba, o fixar fica transparente e não recebe clique (como no uso real).
  await tabs(page).last().hover();
  await tabs(page)
    .last()
    .getByLabel(/^Fixar /)
    .click();
  const pinned = tabs(page).first();
  await pinned.getByLabel(/^Fechar /).click();
  await expect(tabs(page)).toHaveCount(2);
  await pinned.getByLabel(/^Fechar /).click();
  await expect(tabs(page)).toHaveCount(1);
});

test("abas verticais persistem após recarregar", async ({ page }) => {
  await page.locator(".tabs").click({ button: "right", position: { x: 600, y: 10 } });
  await page.getByRole("menuitem", { name: "Mostrar guias verticalmente" }).click();
  await expect(page.locator(".tabs-rail")).toBeVisible();
  await page.getByLabel("Alternar barra de guias").click();
  await expect(page.locator(".tabs-rail")).toHaveClass(/collapsed/);
  await reload(page);
  await expect(page.locator(".tabs-rail")).toBeVisible();
  await expect(page.locator(".tabs-rail")).toHaveClass(/collapsed/);
});

test("sessão, tema e motor persistem; aba anônima não", async ({ page }) => {
  await go(page, "github.com");
  await page.getByRole("button", { name: "Nova aba anônima" }).first().click();
  await go(page, "notion.so");
  await expect(tabs(page)).toHaveCount(2);
  // 4.5: escuro é o padrão; o claro também persiste.
  await page.getByRole("button", { name: "Usar tema claro" }).click();
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await page.getByRole("menuitem", { name: "Configurações" }).click();
  // 4.9.7: o motor de busca fica em Geral > Pesquisa.
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Geral" })
    .click();
  await page.getByRole("button", { name: /Yandex/ }).click();
  // A página de configurações abriu numa guia nova: fecha para a sessão ficar como antes.
  await page.keyboard.press("Control+w");

  await reload(page);
  await expect(tabs(page)).toHaveCount(1);
  await expect(tabs(page).first()).toContainText("github.com");
  await expect(page.locator(".browser-stage")).not.toHaveClass(/dark/);
  await page.keyboard.press("Control+t");
  await go(page, "agzos");
  await expect(omnibox(page)).toHaveValue("https://yandex.com/search/?text=agzos");
});

test("aba anônima nunca entra em 'reabrir guia fechada'", async ({ page }) => {
  await go(page, "github.com");
  await page.getByRole("button", { name: "Nova aba anônima" }).first().click();
  await go(page, "segredo-anonimo.example");
  await tabs(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Fechar outras guias" }).click();
  await expect(tabs(page)).toHaveCount(1);
  await page.keyboard.press("Control+Shift+T");
  await expect(tabs(page)).toHaveCount(1);
  const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(stored).not.toContain("segredo-anonimo");
});

test("1.6: a estrela salva na barra de favoritos, com nome e pasta editáveis", async ({ page }) => {
  await go(page, "linear.app/team");
  await page.getByLabel("Favoritar página").click();
  await expect(page.getByLabel("Favoritar página")).toHaveAttribute("aria-pressed", "true");
  const editor = page.getByRole("complementary", { name: "Favorito adicionado" });
  await expect(editor).toBeVisible();
  await editor.getByLabel("Nome do favorito").fill("Linear do time");
  await editor.getByRole("button", { name: "Concluído" }).click();
  const bar = page.getByRole("navigation", { name: "Barra de favoritos" });
  await expect(bar.getByRole("button", { name: "Linear do time" })).toBeVisible();
  // Persistido e a página inicial continua só com os atalhos.
  await reload(page);
  await expect(bar.getByRole("button", { name: "Linear do time" })).toBeVisible();
  await page.keyboard.press("Control+t");
  await expect(page.locator(".quick-links").getByText("Linear do time")).toHaveCount(0);
  // Clicar no favorito abre na aba atual.
  await bar.getByRole("button", { name: "Linear do time" }).click();
  await expect(omnibox(page)).toHaveValue("https://linear.app/team");
});

test("1.6: pastas na barra, menu da pasta e gerenciador de favoritos", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");
  // Ctrl+Shift+D: as guias abertas viram uma pasta nova na barra.
  await page.keyboard.press("Control+Shift+D");
  const editor = page.getByRole("complementary", { name: "Editar pasta" });
  await editor.getByLabel("Nome do favorito").fill("Design");
  await editor.getByRole("button", { name: "Concluído" }).click();
  const bar = page.getByRole("navigation", { name: "Barra de favoritos" });
  await bar.getByRole("button", { name: "Design" }).click();
  await expect(page.getByRole("menuitem", { name: "github.com" })).toBeVisible();
  await page.getByRole("menuitem", { name: "figma.com" }).click();
  await expect(omnibox(page)).toHaveValue("https://figma.com");

  // Gerenciador: nova pasta, mover favorito para ela e excluir.
  await page.keyboard.press("Control+Shift+O");
  await expect(page.getByRole("heading", { name: "Favoritos", level: 1 })).toBeVisible();
  await expect(omnibox(page)).toHaveValue("agzos://favoritos");
  const manager = page.locator(".bookmarks-manager");
  await manager.getByRole("button", { name: "Design" }).first().click();
  await expect(manager.locator(".library-folder-view .library-row")).toHaveCount(2);
  await expect(manager.locator(".library-link").getByText("github.com").first()).toBeVisible();
  await manager.getByLabel("Pesquisar favoritos").fill("figma");
  await expect(manager.locator(".library-folder-view .library-row")).toHaveCount(1);
  await manager.getByLabel("Excluir figma.com").click();
  await expect(manager.locator(".library-folder-view .library-row")).toHaveCount(0);

  // Ctrl+Shift+B esconde e mostra a barra.
  await page.keyboard.press("Control+Shift+B");
  await expect(bar).toHaveCount(0);
  await page.keyboard.press("Control+Shift+B");
  await expect(bar).toBeVisible();
});

test("1.6: importa favoritos exportados pelo Chrome e exporta de volta", async ({ page }) => {
  await page.keyboard.press("Control+Shift+O");
  const manager = page.locator(".bookmarks-manager");
  await manager.getByLabel("Arquivo de favoritos").setInputFiles({
    name: "bookmarks.html",
    mimeType: "text/html",
    buffer: Buffer.from(`<!DOCTYPE NETSCAPE-Bookmark-file-1>
<DL><p>
  <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
  <DL><p>
    <DT><A HREF="https://news.ycombinator.com/">Hacker News</A>
    <DT><H3>Leituras</H3>
    <DL><p><DT><A HREF="https://lwn.net/">LWN</A></DL><p>
  </DL><p>
</DL><p>`),
  });
  await expect(page.getByRole("status")).toContainText("2 favoritos importados");
  await expect(manager.locator(".library-link").getByText("Hacker News")).toBeVisible();
  await expect(manager.getByRole("button", { name: /Leituras/ }).first()).toBeVisible();
  const download = page.waitForEvent("download");
  await manager.getByRole("button", { name: "Exportar" }).click();
  const file = await download;
  const html = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(html).toString()).toContain('HREF="https://lwn.net/"');
});

test("1.6: histórico registra as visitas, pesquisa e apaga (aba anônima fica de fora)", async ({
  page,
}) => {
  await go(page, "github.com");
  await go(page, "linear.app/team");
  await page.getByRole("button", { name: "Nova aba anônima" }).first().click();
  await go(page, "segredo-anonimo.example");
  await page.keyboard.press("Control+h");
  await expect(page.getByRole("heading", { name: "Histórico", level: 1 })).toBeVisible();
  const history = page.locator(".library-page");
  await expect(history.locator(".library-row")).toHaveCount(2);
  await expect(history.getByText(/^Hoje/)).toBeVisible();
  await expect(history.getByText("segredo-anonimo")).toHaveCount(0);
  // 5.4.0: estatísticas (visitas por dia/hora e sites do topo), só com as visitas normais.
  const stats = history.getByRole("region", { name: "Estatísticas do histórico" });
  await expect(
    stats.getByRole("img", { name: "Visitas por dia nos últimos 30 dias" }),
  ).toBeVisible();
  await expect(stats.getByRole("img", { name: "Visitas por hora do dia" })).toBeVisible();
  await expect(stats.locator(".history-stats-summary dd").first()).toHaveText("2");
  await expect(stats.locator(".history-stats-domain")).toHaveText(["github.com", "linear.app"]);
  await history.getByLabel("Pesquisar no histórico").fill("linear");
  await expect(history.locator(".library-row")).toHaveCount(1);
  await history.getByLabel(/^Remover .* do histórico$/).click();
  await expect(history.getByText('Nada no histórico com "linear".')).toBeVisible();
  await history.getByLabel("Pesquisar no histórico").fill("");
  await history.getByLabel("Período para limpar").selectOption("all");
  await history.getByRole("button", { name: "Limpar histórico" }).click();
  await expect(history.getByText("Seu histórico está vazio.")).toBeVisible();
  await expect(stats.getByText("Nenhuma visita nos últimos 30 dias.")).toBeVisible();
});

test("1.6: omnibox sugere histórico, favoritos e abas; autocompleta o domínio", async ({
  page,
}) => {
  await go(page, "github.com/agzos");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app/team");
  await page.keyboard.press("Control+t");

  // Autocompletar: "git" vira "github.com" com o resto selecionado.
  await omnibox(page).fill("");
  await omnibox(page).pressSequentially("git");
  await expect(omnibox(page)).toHaveValue("github.com");
  const list = page.getByRole("listbox", { name: "Sugestões" });
  await expect(list.getByRole("option").first()).toContainText("Pesquisar no DuckDuckGo");
  // github.com/agzos está aberta em outra aba: vira "Mudar para esta guia".
  await expect(
    list.getByRole("option", { name: /github\.com.*Mudar para esta guia/ }),
  ).toBeVisible();
  // Digitar por cima da parte selecionada continua normal.
  await omnibox(page).press("Backspace");
  await expect(omnibox(page)).toHaveValue("git");

  // Aba aberta: "Mudar para esta guia" ativa a aba em vez de abrir outra.
  await omnibox(page).fill("");
  await omnibox(page).pressSequentially("linear");
  const option = list.getByRole("option", { name: /Mudar para esta guia/ });
  await expect(option).toBeVisible();
  await option.click();
  await expect(tabs(page)).toHaveCount(3);
  await expect(page.locator(".tabs .browser-tab.active")).toContainText("linear.app");

  // Setas + Enter escolhem; Esc fecha a lista.
  await omnibox(page).click();
  await omnibox(page).fill("");
  await omnibox(page).pressSequentially("agzos");
  await expect(list).toBeVisible();
  await omnibox(page).press("Escape");
  await expect(list).toHaveCount(0);
});

test("painéis abrem e fecham", async ({ page }) => {
  await page.getByRole("button", { name: "Abrir Agzos Key" }).click();
  await expect(page.getByText("github.com").first()).toBeVisible();
  await page.locator(".privacy-pill").click();
  await expect(page.locator(".key-panel")).toHaveCount(1);
  await page.getByRole("button", { name: "Alternar Agzos AI" }).click();
  await expect(page.getByText("Agzos AI", { exact: true })).toHaveCount(0);
});

test("Ctrl+W fecha aba fixada direto, como na 1.3", async ({ page }) => {
  await page.keyboard.press("Control+t");
  await tabs(page).last().hover();
  await tabs(page)
    .last()
    .getByLabel(/^Fixar /)
    .click();
  await tabs(page).first().click();
  await page.keyboard.press("Control+w");
  await expect(tabs(page)).toHaveCount(1);
});

test("migra as chaves da 1.3 no primeiro load", async ({ page }) => {
  await page.evaluate(() => {
    window.localStorage.clear();
    window.localStorage.setItem(
      "agzos-tabs",
      JSON.stringify([
        {
          id: 5,
          history: [{ title: "github.com", url: "https://github.com", kind: "page" }],
          index: 0,
        },
      ]),
    );
    window.localStorage.setItem("agzos-engine", "yandex");
    window.localStorage.setItem("agzos-tab-orientation", "vertical");
  });
  await page.reload();
  await page.locator('.browser-stage[data-ready="true"]').waitFor();
  await expect(page.locator(".tabs-rail")).toBeVisible();
  await expect(page.locator(".tabs-rail .browser-tab").first()).toContainText("github.com");
  const keys = await page.evaluate(() => Object.keys(window.localStorage).sort());
  expect(keys).toEqual(["agzos-credentials", "agzos-state", "agzos-vault-entries"]);
});

test("1.5: Ctrl+Tab alterna pela ordem de uso; Ctrl+PgDn/1/9 pela barra", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app");
  await page.keyboard.press("Control+t");
  const active = page.locator(".tabs .browser-tab.active");
  await expect(active).toContainText("Nova aba");
  // Toque rápido: volta para a última usada (linear), e de novo para a nova aba.
  await page.keyboard.press("Control+Tab");
  await expect(active).toContainText("linear.app");
  await page.keyboard.press("Control+Tab");
  await expect(active).toContainText("Nova aba");
  await page.keyboard.press("Control+PageDown");
  await expect(active).toContainText("github.com");
  await page.keyboard.press("Control+2");
  await expect(active).toContainText("linear.app");
  await page.keyboard.press("Control+9");
  await expect(active).toContainText("Nova aba");
  await page.keyboard.press("Control+1");
  await expect(active).toContainText("github.com");
});

test("1.5: segurando o Ctrl, o seletor mostra as abas e soltar confirma", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");
  await page.keyboard.down("Control");
  await page.keyboard.press("Tab");
  const switcher = page.getByRole("listbox", { name: "Alternar guias" });
  await expect(switcher).toBeVisible();
  await expect(switcher.getByRole("option")).toHaveCount(3);
  await expect(switcher.getByRole("option", { selected: true })).toContainText("linear.app");
  await page.keyboard.press("Tab");
  await expect(switcher.getByRole("option", { selected: true })).toContainText("github.com");
  await page.keyboard.up("Control");
  await expect(switcher).toHaveCount(0);
  await expect(page.locator(".tabs .browser-tab.active")).toContainText("github.com");

  // Esc cancela e fica na aba atual.
  await page.keyboard.down("Control");
  await page.keyboard.press("Tab");
  await expect(switcher).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.up("Control");
  await expect(switcher).toHaveCount(0);
  await expect(page.locator(".tabs .browser-tab.active")).toContainText("github.com");
});

test("1.5: Ctrl+D favorita, Alt+← volta", async ({ page }) => {
  await go(page, "linear.app/team");
  await page.keyboard.press("Control+d");
  await expect(page.getByLabel("Favoritar página")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Concluído" }).click();
  await go(page, "figma.com/files");
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(omnibox(page)).toHaveValue("https://linear.app/team");
});

test("1.5: na web, privacidade e downloads explicam que o recurso é do app", async ({ page }) => {
  await expect(page.getByText(/anúncios e rastreadores bloqueados hoje/)).toBeVisible();
  await page.locator(".privacy-pill").click();
  await expect(
    page.getByText("O bloqueio real funciona no app Agzos para computador"),
  ).toBeVisible();
  await page.keyboard.press("Control+j");
  await expect(page.getByText("Downloads funcionam no app Agzos para computador.")).toBeVisible();
  // Sem downloads, o botão da barra não aparece (a barra fica igual à 1.4).
  await expect(page.getByRole("button", { name: "Downloads", exact: true })).toHaveCount(0);
});

test("UX: abas pelo teclado (setas, Home/End, Delete) e nome acessível da fixada", async ({
  page,
}) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");
  await tabs(page).first().focus();
  await page.keyboard.press("ArrowRight");
  await expect(tabs(page).nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs(page).nth(2)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs(page).first()).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs(page).nth(2)).toBeFocused();
  await page.keyboard.press("Delete");
  await expect(tabs(page)).toHaveCount(2);
  await expect(tabs(page).nth(1)).toBeFocused();

  await tabs(page)
    .first()
    .getByLabel(/^Fixar /)
    .click({ force: true });
  await expect(page.getByRole("tab", { name: "github.com, fixada" })).toBeVisible();
});

test("UX: Esc fecha o painel aberto; clique do meio fecha a aba", async ({ page }) => {
  await page.getByRole("button", { name: "Abrir Agzos Key" }).click();
  await expect(page.locator(".key-panel")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".key-panel")).toHaveCount(0);

  await page.keyboard.press("Control+t");
  await expect(tabs(page)).toHaveCount(2);
  await tabs(page).last().click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(1);
});

test("guias verticais: sem a faixa de cima; o ⋯ vai para a toolbar", async ({ page }) => {
  await expect(page.locator(".titlebar")).toHaveCount(1);
  await page.locator(".tabs").click({ button: "right", position: { x: 700, y: 20 } });
  await page.getByText("Mostrar guias verticalmente").click();
  await expect(page.locator(".tabs-rail")).toBeVisible();
  await expect(page.locator(".titlebar")).toHaveCount(0);
  await page.locator(".toolbar").getByRole("button", { name: "Menu do Agzos" }).click();
  await expect(page.getByRole("menu", { name: "Menu do Agzos" })).toBeVisible();
});

test("1.5.1: arrastar reordena as guias (horizontal e vertical) e Ctrl+Shift+PgUp/PgDn move", async ({
  page,
}) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app");
  const titles = async (selector = ".tabs .browser-tab") =>
    (await page.locator(selector).allTextContents()).map((text) => text.trim());
  await expect.poll(() => titles()).toEqual(["github.com", "figma.com", "linear.app"]);

  // Arrasta a última para o começo.
  const last = tabs(page).last();
  const first = await tabs(page).first().boundingBox();
  const box = await last.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x - 20, box!.y + box!.height / 2, { steps: 6 });
  await page.mouse.move(first!.x + 4, first!.y + first!.height / 2, { steps: 6 });
  // Linha de onde a guia vai cair.
  await expect(tabs(page).first()).toHaveClass(/drop-before/);
  await page.mouse.up();
  await expect.poll(() => titles()).toEqual(["linear.app", "github.com", "figma.com"]);
  // O arraste não troca a guia ativa (a ativa já era a arrastada).
  await expect(page.locator(".tabs .browser-tab.active")).toContainText("linear.app");

  // Esc cancela o arraste.
  const second = await tabs(page).nth(1).boundingBox();
  await page.mouse.move(second!.x + second!.width / 2, second!.y + second!.height / 2);
  await page.mouse.down();
  await page.mouse.move(second!.x + second!.width * 3, second!.y + second!.height / 2, {
    steps: 6,
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect.poll(() => titles()).toEqual(["linear.app", "github.com", "figma.com"]);

  // Teclado: a guia ativa anda uma posição.
  await page.keyboard.press("Control+Shift+PageDown");
  await expect.poll(() => titles()).toEqual(["github.com", "linear.app", "figma.com"]);
  await page.keyboard.press("Control+Shift+PageUp");
  await expect.poll(() => titles()).toEqual(["linear.app", "github.com", "figma.com"]);

  // Guias verticais: arrastar para baixo.
  await tabs(page).first().click({ button: "right" });
  await page.getByText("Mostrar guias verticalmente").click();
  const rail = ".rail-tabs .browser-tab";
  await expect.poll(() => titles(rail)).toEqual(["linear.app", "github.com", "figma.com"]);
  const top = await page.locator(rail).first().boundingBox();
  const bottom = await page.locator(rail).last().boundingBox();
  await page.mouse.move(top!.x + top!.width / 2, top!.y + top!.height / 2);
  await page.mouse.down();
  await page.mouse.move(top!.x + top!.width / 2, bottom!.y + bottom!.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => titles(rail)).toEqual(["github.com", "figma.com", "linear.app"]);
});

test("1.5.2: menu do ⋯ com o essencial e página de configurações com seções e busca", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  const menu = page.getByRole("menu", { name: "Menu do Agzos" });
  await expect(menu.getByRole("menuitem", { name: /Nova guia/ }).first()).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Histórico/ })).toBeVisible();
  // Tema pelo menu.
  await menu.getByRole("switch", { name: "Tema escuro" }).click();
  await expect(page.locator(".browser-stage")).not.toHaveClass(/dark/);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  // Ctrl+, abre a página completa.
  await page.keyboard.press("Control+,");
  await expect(omnibox(page)).toHaveValue("agzos://configuracoes");
  const nav = page.getByRole("navigation", { name: "Seções das configurações" });
  await expect(nav.getByRole("button", { name: "Geral" })).toHaveAttribute("aria-current", "page");
  // 4.5: na página, o tema é Escuro/Claro (4.9.7: em Aparência > Tema e layout).
  await nav.getByRole("button", { name: "Aparência" }).click();
  await expect(page.getByRole("heading", { name: "Temas e cores" })).toBeVisible();
  await page.getByRole("radio", { name: "Escuro" }).click();
  await expect(page.locator(".browser-stage")).toHaveClass(/dark/);
  await nav.getByRole("button", { name: "Atalhos e gestos" }).click();
  await expect(page.getByText("Ctrl+Shift+P", { exact: true })).toBeVisible();
  // Busca em todas as seções, palavra por palavra.
  await page.getByLabel("Pesquise nas configurações").fill("atalho fav");
  await expect(page.getByText("Adicionar aos favoritos")).toBeVisible();
  await page.getByLabel("Pesquise nas configurações").fill("escudo");
  await expect(
    page.getByRole("switch", { name: "Bloquear anúncios e rastreadores" }),
  ).toBeVisible();
  await page.getByLabel("Pesquise nas configurações").fill("xyzzy");
  await expect(page.getByText(/Nenhuma configuração/)).toBeVisible();
  // Pela barra de endereço, com o nome em inglês também.
  await page.keyboard.press("Control+t");
  await go(page, "agzos://settings");
  await expect(omnibox(page)).toHaveValue("agzos://configuracoes");
});

test("1.5.2: pausar o mouse numa guia mostra a prévia", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await tabs(page).first().hover();
  const card = page.getByRole("tooltip", { name: "Prévia: github.com" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("github.com");
  await page.mouse.move(700, 600);
  await expect(card).toHaveCount(0);
});

test("2.0: Ctrl+K, grupo de guias pelo menu, workspace novo e tela dividida (versão web)", async ({
  page,
}) => {
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  // Busca de comandos: acha "Nova guia anônima" sem acento e executa com Enter.
  await page.keyboard.press(`${mod}+k`);
  const search = page.getByRole("combobox", { name: "Buscar comandos" });
  await search.fill("guia anonima");
  await search.press("Enter");
  await expect(tabs(page)).toHaveCount(2);
  await expect(search).toHaveCount(0);

  // Clique direito na guia → novo grupo; o balão pede o nome.
  await tabs(page).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Adicionar guia a novo grupo" }).click();
  const name = page.getByRole("textbox", { name: "Nome do grupo" });
  await name.fill("Leituras");
  await name.press("Enter");
  await expect(page.locator(".tab-group-chip")).toHaveText("Leituras");

  // Tela dividida: nova guia ao lado; as duas aparecem.
  await page.keyboard.press(`${mod}+Alt+Shift+s`);
  await expect(page.locator("section.viewport.split")).toBeVisible();
  await expect(page.locator(".split-pane")).toHaveCount(2);
  await page.getByRole("separator", { name: /Divisória/ }).dblclick();
  await expect(page.locator(".split-pane")).toHaveCount(0);

  // Workspace novo: a barra só mostra as guias dele; voltar mostra as outras.
  const before = await tabs(page).count();
  await page.getByRole("button", { name: /^Workspace / }).click();
  await page.getByRole("button", { name: "Novo workspace" }).click();
  await page.getByRole("textbox", { name: "Nome do workspace" }).fill("Viagem");
  await page.getByRole("button", { name: "Criar workspace" }).click();
  await expect(page.getByRole("button", { name: "Workspace Viagem" })).toBeVisible();
  await expect(tabs(page)).toHaveCount(1);
  await page.getByRole("button", { name: "Workspace Viagem" }).click();
  await page
    .getByRole("button", { name: /Pessoal/ })
    .first()
    .click();
  await expect(tabs(page)).toHaveCount(before);

  // Painel lateral na web: explica que é do app.
  await page
    .getByRole("navigation", { name: "Painéis laterais" })
    .getByRole("button", { name: "Telegram" })
    .click();
  await expect(page.getByRole("complementary", { name: "Painel Telegram" })).toContainText(
    "app Agzos para computador",
  );
});

test("3.0: Discador ao lado do Início, com busca, cards salvos e reordenáveis", async ({
  page,
}) => {
  await page.getByRole("navigation", { name: "Páginas iniciais" }).getByText("Discador").click();
  await expect(omnibox(page)).toHaveValue("agzos://discador");
  const grid = page.getByRole("list", { name: "Sites do Discador" });
  await expect(grid.getByRole("button", { name: /^YouTube/ })).toBeVisible();

  // "+": card novo, salvo depois de recarregar.
  await page.getByRole("button", { name: "Adicionar site ao Discador" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo site no Discador" });
  await dialog.getByLabel("Nome").fill("Exemplo");
  await dialog.getByLabel("URL").fill("example.com");
  await dialog.getByLabel("Categoria").fill("");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(grid.getByRole("button", { name: /^Exemplo/ })).toBeVisible();

  // Ctrl+Shift+← muda o card de lugar.
  const names = () => grid.locator(".dial-open strong").allTextContents();
  const before = await names();
  await grid.getByRole("button", { name: /^Exemplo/ }).focus();
  await page.keyboard.press("Control+Shift+ArrowLeft");
  // before termina em [..., "Reddit", "Exemplo", "Adicionar"].
  await expect.poll(names).toEqual([...before.slice(0, -3), "Exemplo", before.at(-3), "Adicionar"]);

  await reload(page);
  await expect(page.getByRole("button", { name: /^Exemplo/ })).toBeVisible();

  // Busca "Geral" filtra os cards; Enter abre o primeiro na própria guia.
  await page.getByLabel("Pesquisar no Discador").fill("exem");
  await expect(grid.locator(".dial-card")).toHaveCount(1);
  await page.getByLabel("Pesquisar no Discador").press("Enter");
  await expect(omnibox(page)).toHaveValue("https://example.com");
  await expect(tabs(page)).toHaveCount(1);

  // Volta ao Discador e pesquisa na web pelo seletor.
  await go(page, "agzos://discador");
  await page.getByRole("radio", { name: "Web" }).click();
  await page.getByLabel("Pesquisar na web").last().fill("agzos browser");
  await page.getByLabel("Pesquisar na web").last().press("Enter");
  await expect(omnibox(page)).toHaveValue(/duckduckgo\.com\/\?q=agzos/);

  // Início pelo atalho do topo.
  await go(page, "agzos://discador");
  await page.getByRole("navigation", { name: "Páginas iniciais" }).getByText("Início").click();
  await expect(omnibox(page)).toHaveValue("agzos://inicio");
});

test("3.0: barra lateral com os apps novos e GX Control com Hot Tabs Killer", async ({ page }) => {
  const bar = page.getByRole("navigation", { name: "Painéis laterais" });
  for (const name of ["WhatsApp", "ChatGPT", "Claude", "Gemini"]) {
    await expect(bar.getByRole("button", { name, exact: true })).toBeAttached();
  }
  // Os que não cabem na altura ficam na caixinha do "Mais" (3.1.1).
  await bar.getByRole("button", { name: /^Mais \d+ apps?$/ }).click();
  const more = page.getByRole("menu", { name: "Mais apps da barra lateral" });
  for (const name of ["YouTube", "Pinterest"]) {
    await expect(more.getByRole("menuitem", { name, exact: true })).toBeVisible();
  }
  await page.keyboard.press("Escape");
  await expect(more).toHaveCount(0);
  await go(page, "example.com");
  await page.getByRole("button", { name: "Nova aba", exact: true }).first().click();
  await expect(tabs(page)).toHaveCount(2);

  await bar.getByRole("button", { name: "GX Control" }).click();
  const panel = page.getByRole("complementary", { name: "GX Control" });
  await expect(panel).toContainText("Demonstração");
  await expect(panel.getByRole("figure", { name: /CPU/ })).toBeVisible();
  await panel.getByRole("switch", { name: "Ligar limitador de RAM" }).click();
  await expect(panel.getByRole("slider", { name: "Teto de memória" })).toBeEnabled();

  const list = panel.getByRole("list", { name: "Guias por uso" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: /Encerrar example\.com/ }).click();
  await expect(tabs(page)).toHaveCount(1);

  // O limitador fica salvo.
  await reload(page);
  await bar.getByRole("button", { name: "GX Control" }).click();
  await expect(page.getByRole("switch", { name: "Ligar limitador de RAM" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Ocultar a barra pelas configurações (4.9.7: Aparência > Tema e layout).
  await go(page, "agzos://configuracoes");
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
  await page.getByRole("switch", { name: "Barra lateral" }).first().click();
  await expect(bar).toHaveCount(0);
});

test("3.1.1: barra lateral recolhe o excedente na caixinha, que fecha ao escolher ou clicar fora", async ({
  page,
}) => {
  const bar = page.getByRole("navigation", { name: "Painéis laterais" });
  const more = bar.getByRole("button", { name: /^Mais \d+ apps?$/ });
  await expect(more).toBeVisible();
  // Nada da barra fica cortado ou com rolagem: o último item visível é o "Mais".
  const overflow = await bar.evaluate((nav) => nav.scrollHeight - nav.clientHeight);
  expect(overflow).toBeLessThanOrEqual(0);

  await more.click();
  const box = page.getByRole("menu", { name: "Mais apps da barra lateral" });
  await expect(box.getByRole("menuitem", { name: "Spotify" })).toBeVisible();
  // Clicar fora fecha.
  await page.locator(".start-page").click({ position: { x: 500, y: 300 } });
  await expect(box).toHaveCount(0);

  // Escolher um app abre o painel dele e fecha a caixinha; o "Mais" fica marcado.
  await more.click();
  await box.getByRole("menuitem", { name: "Spotify" }).click();
  await expect(box).toHaveCount(0);
  await expect(page.getByRole("complementary", { name: "Painel Spotify" })).toBeVisible();
  await expect(more).toHaveClass(/\bon\b/);

  // Janela mais alta: cabem mais apps (o "Mais" esconde menos).
  const hiddenBefore = Number((await more.getAttribute("aria-label"))?.match(/\d+/)?.[0]);
  await page.setViewportSize({ width: 1440, height: 1300 });
  await expect
    .poll(async () => {
      if (!(await more.count())) return 0;
      return Number((await more.getAttribute("aria-label"))?.match(/\d+/)?.[0]);
    })
    .toBeLessThan(hiddenBefore);
});

test("3.1.1: Adicionar da home usa o modal do Discador; Início marcado; categoria no Discador", async ({
  page,
}) => {
  const nav = page.getByRole("navigation", { name: "Páginas iniciais" });
  await expect(nav.getByRole("button", { name: "Início" })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("button", { name: "Discador" })).not.toHaveAttribute(
    "aria-current",
    "page",
  );

  await page.getByRole("button", { name: "Adicionar atalho" }).click();
  const dialog = page.getByRole("dialog", { name: "Novo atalho na página inicial" });
  await expect(dialog.getByLabel("Prévia do card")).toBeVisible();
  // Endereço inválido não salva.
  await dialog.getByLabel("URL").fill("não é site");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog.getByRole("alert")).toContainText("site.com");
  await dialog.getByLabel("Nome").fill("Wiki");
  await dialog.getByLabel("URL").fill("https://pt.wikipedia.org/");
  await dialog.getByLabel("Categoria").fill("Estudos");
  await expect(dialog.getByLabel("Prévia do card")).toContainText("pt.wikipedia.org");
  await expect(dialog.getByLabel("Prévia do card")).toContainText("Estudos");
  await dialog.getByRole("button", { name: "Salvar" }).click();
  await expect(dialog).toHaveCount(0);
  const shortcut = page.locator(".quick-link").filter({ hasText: "Wiki" });
  await expect(shortcut).toBeVisible();
  // O ícone é o do site (pelo domínio), com a inicial só até carregar.
  await expect(shortcut.locator("img")).toHaveAttribute("src", /pt\.wikipedia\.org/);

  // Cancelar não grava nada.
  await page.getByRole("button", { name: "Adicionar atalho" }).click();
  await page.getByRole("dialog").getByLabel("URL").fill("cancelado.com");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(page.locator(".quick-link").filter({ hasText: "cancelado" })).toHaveCount(0);

  await reload(page);
  await expect(page.locator(".quick-link").filter({ hasText: "Wiki" })).toBeVisible();

  // No Discador: card com categoria e o filtro por categoria.
  await nav.getByRole("button", { name: "Discador" }).click();
  await expect(nav.getByRole("button", { name: "Discador" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("button", { name: "Adicionar site ao Discador" }).click();
  const dialDialog = page.getByRole("dialog", { name: "Novo site no Discador" });
  await dialDialog.getByLabel("URL").fill("news.ycombinator.com");
  await dialDialog.getByLabel("Categoria").fill("Notícias");
  await dialDialog.getByRole("button", { name: "Salvar" }).click();
  const grid = page.getByRole("list", { name: "Sites do Discador" });
  await page
    .getByRole("radiogroup", { name: "Categoria" })
    .getByRole("radio", { name: "Notícias" })
    .click();
  await expect(grid.locator(".dial-card:not(.add)")).toHaveCount(1);
  await expect(grid.locator(".dial-card:not(.add)")).toContainText("news.ycombinator.com");
  // Cards do Discador e ícones da barra tocam o tick no hover (marcados para o som).
  await expect(grid.locator(".dial-card").first()).toHaveAttribute("data-sound", "hover");
});

test("3.1.1: Configurações → Sons controla hover, teclado, tick e volume", async ({ page }) => {
  // Conta os sons tocados (o AudioContext real fica no lugar, só observado).
  await page.evaluate(() => {
    const original = AudioBufferSourceNode.prototype.start;
    (window as unknown as { played: number }).played = 0;
    AudioBufferSourceNode.prototype.start = function (...args) {
      (window as unknown as { played: number }).played += 1;
      return original.apply(this, args);
    };
  });
  const played = () => page.evaluate(() => (window as unknown as { played: number }).played);
  const search = page.getByLabel("Pesquisar na web");
  await search.click();
  await search.pressSequentially("abc", { delay: 60 });
  await expect.poll(played).toBeGreaterThanOrEqual(3);

  await go(page, "agzos://configuracoes");
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
  await expect(page.getByRole("switch", { name: "Sons da interface" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.getByRole("switch", { name: "Som do teclado" }).click();
  await expect(page.getByRole("switch", { name: "Som do teclado" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
  await page.getByRole("combobox").filter({ hasText: "Mecânico" }).selectOption("maquina");
  await page.getByLabel("Volume dos sons").fill("80");
  await expect(page.getByText("Volume: 80%")).toBeVisible();

  // Teclado desligado: digitar não toca mais.
  await go(page, "agzos://discador");
  const before = await played();
  await page.getByLabel("Pesquisar no Discador").pressSequentially("xyz", { delay: 60 });
  await page.waitForTimeout(200);
  expect(await played()).toBe(before);

  // Tudo desligado: nem o hover da barra toca.
  await go(page, "agzos://configuracoes");
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
  await page.getByRole("switch", { name: "Sons da interface" }).click();
  await expect(page.getByRole("switch", { name: "Som ao passar o mouse" })).toBeDisabled();
  await reload(page);
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Aparência" })
    .click();
  await expect(page.getByRole("switch", { name: "Sons da interface" })).toHaveAttribute(
    "aria-checked",
    "false",
  );
});

test("4.0: Agzos AI na web avisa que a Groq é só no app; Ctrl+Shift+A alterna", async ({
  page,
}) => {
  const panel = page.getByRole("complementary", { name: "Agzos AI" });
  await expect(panel).toContainText("só no app desktop");
  // Sem campo de chave na web (ela nunca fica no localStorage).
  await expect(panel.getByLabel("Chave da API Groq")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+A");
  await expect(panel).toHaveCount(0);
  await page.keyboard.press("Control+Shift+A");
  await expect(panel).toBeVisible();
});

test("4.0: Configurações → Gestos liga/desliga e troca a ação; botão lateral volta", async ({
  page,
}) => {
  await go(page, "agzos://configuracoes");
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Atalhos e gestos" })
    .click();
  const swipe = page.getByRole("switch", { name: "Deslizar dois dedos para a direita" });
  await expect(swipe).toHaveAttribute("aria-checked", "true");
  await page
    .getByLabel("Ação de Botão direito + arrastar ↓", { exact: true })
    .selectOption({ label: "Recarregar" });
  await swipe.click();
  await reload(page);
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Atalhos e gestos" })
    .click();
  await expect(swipe).toHaveAttribute("aria-checked", "false");
  await expect(page.getByLabel("Ação de Botão direito + arrastar ↓", { exact: true })).toHaveValue(
    "reload",
  );
  // A pinça só liga e desliga (a ação é sempre o zoom).
  await expect(page.getByLabel("Ação de Pinça")).toHaveCount(0);

  // Botão lateral do mouse (XButton1) numa página interna volta para a anterior.
  await expect(omnibox(page)).toHaveValue("agzos://configuracoes");
  await page.locator(".settings-page").dispatchEvent("mouseup", { button: 3, bubbles: true });
  await expect(omnibox(page)).toHaveValue("agzos://inicio");
  await page
    .locator(".start-page, .viewport")
    .first()
    .dispatchEvent("mouseup", { button: 4, bubbles: true });
  await expect(omnibox(page)).toHaveValue("agzos://configuracoes");
});

test("4.0: terminal fica fora da web (sem node-pty) e sem entrada no menu", async ({ page }) => {
  await page.keyboard.press("Control+Alt+t");
  await expect(page.getByRole("region", { name: "Terminal" })).toHaveCount(0);
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await expect(page.getByRole("menuitem", { name: /Agzos AI/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Terminal/ })).toHaveCount(0);
});

test("5.3.0: ⋯ › Histórico e Senhas abrem submenus ao pausar o mouse e pelo teclado", async ({
  page,
}) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "linear.app/team");
  await page.keyboard.press("Control+t");
  await go(page, "figma.com");
  await page.keyboard.press("Control+w");
  await page.keyboard.press("Control+w");
  await expect(tabs(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  const menu = page.getByRole("menu", { name: "Menu do Agzos" });
  // Pausar o mouse em "Histórico" abre o submenu; o menu pai segue aberto.
  await menu.getByRole("menuitem", { name: "Histórico" }).hover();
  const history = page.getByRole("menu", { name: "Histórico", exact: true });
  await expect(history).toBeVisible();
  await expect(menu).toBeVisible();
  await expect(history.getByRole("menuitem", { name: /Abrir página de histórico/ })).toBeVisible();
  const closed = history.getByRole("group", { name: "Guias fechadas recentemente" });
  // Cada guia com o próprio título (nada de "1 guia" repetido), a mais nova primeiro.
  await expect(closed.getByRole("menuitem")).toHaveCount(2);
  // Fechou figma.com e depois linear.app: a mais nova (linear.app) vem primeiro.
  await expect(closed.getByRole("menuitem").first()).toContainText("linear.app");
  await expect(closed.getByRole("menuitem").nth(1)).toContainText("figma.com");
  await expect(closed.getByText("1 guia")).toHaveCount(0);
  await expect(
    history.getByRole("group", { name: "Hoje" }).getByRole("menuitem", { name: /github\.com/ }),
  ).toBeVisible();
  // Reabrir a guia escolhida (não só a última).
  await closed.getByRole("menuitem").nth(1).click();
  await expect(menu).toHaveCount(0);
  await expect(tabs(page)).toHaveCount(2);
  await expect(omnibox(page)).toHaveValue(/figma\.com/);

  // Teclado: → abre o submenu de Senhas, ← volta, Esc no submenu não fecha o menu.
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  const parent = menu.getByRole("menuitem", { name: "Senhas e preenchimento automático" });
  await parent.focus();
  await page.keyboard.press("ArrowRight");
  const keyMenu = page.getByRole("menu", { name: "Senhas e preenchimento automático" });
  await expect(keyMenu.getByRole("menuitem", { name: "Agzos Key" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(keyMenu).toHaveCount(0);
  await expect(parent).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(keyMenu).toHaveCount(0);
  await expect(menu).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(keyMenu.getByRole("menuitem", { name: "Métodos de pagamento" })).toBeFocused();
  await page.keyboard.press("Enter");

  // Agzos Key em Métodos de pagamento: cartão salvo mascarado, sem campo de CVV.
  const panel = page.locator(".key-panel");
  await expect(panel.getByRole("tab", { name: "Cartões" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await panel.getByRole("button", { name: "Novo cartão" }).click();
  await expect(panel.getByLabel(/CVV|Código de segurança/)).toHaveCount(0);
  await panel.getByLabel("Nome no cartão").fill("Maria Silva");
  await panel.getByLabel("Número do cartão").fill("4111 1111 1111 1111");
  await panel.getByLabel("Validade (MM/AA)").fill("1/29");
  await panel.getByRole("button", { name: "Salvar" }).click();
  await expect(panel.getByText("•••• 1111 · 01/29 · Maria Silva")).toBeVisible();
  await expect(panel.getByText("4111111111111111")).toHaveCount(0);
  // Nunca em texto puro no armazenamento da prévia.
  const stored = await page.evaluate(() => JSON.stringify({ ...window.localStorage }));
  expect(stored).not.toContain("4111111111111111");
});

test("5.3.0: cadeia de comandos no editor, testar, atalho, barra, Ctrl+K e exportar", async ({
  page,
}) => {
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const openShortcuts = async () => {
    await go(page, "agzos://configuracoes");
    await page
      .getByRole("navigation", { name: "Seções das configurações" })
      .getByRole("button", { name: "Atalhos e gestos" })
      .click();
  };
  await openShortcuts();
  await expect(page.getByRole("heading", { name: "Cadeias de comandos" })).toBeVisible();
  await page.getByRole("button", { name: "Nova cadeia" }).click();
  const form = page.getByRole("form", { name: "Nova cadeia" });
  // Sem nome nem comando o editor avisa.
  await form.getByRole("button", { name: "Salvar" }).click();
  await expect(form.getByRole("alert")).toHaveText("Dê um nome à cadeia.");
  await form.getByLabel("Nome da cadeia").fill("Duas guias");
  await form.getByRole("button", { name: "📌" }).click();
  await form.getByLabel("Comando para adicionar").selectOption({ label: "Nova guia à direita" });
  await form.getByRole("button", { name: "Adicionar espera" }).click();
  await form.getByLabel("Espera do passo 2 (ms)").fill("150");
  await form.getByLabel("Comando para adicionar").selectOption({ label: "Duplicar" });
  // Reordenar: Duplicar sobe para o primeiro passo.
  await form.getByRole("button", { name: "Subir o passo 3" }).click();
  await form.getByRole("button", { name: "Subir o passo 2" }).click();
  await expect(form.getByLabel("Comando do passo 1")).toHaveValue("tab.duplicate");
  await expect(form.getByLabel("Espera do passo 3 (ms)")).toHaveValue("150");
  // Atalho: Ctrl+T é do navegador; Ctrl+Alt+1 fica.
  const recorder = form.getByRole("button", { name: "Atalho da cadeia" });
  await recorder.click();
  await page.keyboard.press(`${mod}+t`);
  await expect(form.getByRole("alert")).toContainText("já é um atalho do navegador");
  await recorder.click();
  await page.keyboard.press(`${mod}+Alt+1`);
  await expect(recorder).toContainText(/Alt\+1|⌥1/);
  await form.getByRole("checkbox", { name: "Botão na barra de ferramentas" }).check();
  await form.getByRole("button", { name: "Salvar" }).click();
  const list = page.getByRole("list", { name: "Cadeias de comandos" });
  await expect(list).toContainText("Duas guias");
  await expect(list).toContainText("3 passos");

  // Testar pelo editor: a cadeia roda na guia de agora (Configurações).
  await expect(tabs(page)).toHaveCount(1);
  await list.getByRole("button", { name: "Testar Duas guias" }).click();
  await expect(tabs(page)).toHaveCount(3);

  // Atalho, botão na barra e busca de comandos.
  await page.keyboard.press(`${mod}+Alt+1`);
  await expect(tabs(page)).toHaveCount(5);
  await page.getByRole("button", { name: "Cadeia: Duas guias" }).click();
  await expect(tabs(page)).toHaveCount(7);
  await page.keyboard.press(`${mod}+k`);
  const search = page.getByRole("combobox", { name: "Buscar comandos" });
  await search.fill("duas guias");
  await search.press("Enter");
  await expect(tabs(page)).toHaveCount(9);

  // Exportar e importar (a importada entra sem atalho repetido); gesto com a cadeia.
  await openShortcuts();
  await page.getByRole("button", { name: "Exportar" }).click();
  const json = await page.getByLabel("JSON das cadeias").inputValue();
  expect(JSON.parse(json)).toMatchObject({
    format: "agzos-command-chains",
    chains: [{ name: "Duas guias", steps: [{ id: "tab.duplicate" }, {}, { ms: 150 }] }],
  });
  await page.getByRole("button", { name: "Importar", exact: true }).first().click();
  await page.getByLabel("Colar JSON das cadeias").fill(json);
  await page
    .locator(".chains-transfer")
    .getByRole("button", { name: "Importar", exact: true })
    .click();
  await expect(list.locator("li")).toHaveCount(2);
  const gesture = page.getByLabel("Ação de Segurar o direito + clicar o esquerdo", { exact: true });
  await expect(gesture.locator("option", { hasText: "📌 Duas guias" })).toHaveCount(2);
  await expect(gesture.locator("option", { hasText: /^Duplicar$/ })).toHaveCount(1);
  await reload(page);
  await page
    .getByRole("navigation", { name: "Seções das configurações" })
    .getByRole("button", { name: "Atalhos e gestos" })
    .click();
  await expect(list.locator("li")).toHaveCount(2);
});

test("5.3: salva as guias como sessão, renomeia e substitui a janela por ela", async ({ page }) => {
  await go(page, "github.com");
  await page.keyboard.press("Control+t");
  await go(page, "example.com");
  await expect(tabs(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await page.getByRole("menuitem", { name: "Sessões salvas" }).click();
  await expect(omnibox(page)).toHaveValue("agzos://sessoes");
  const sessions = page.locator(".sessions-page");
  await expect(sessions.getByText("Nenhuma sessão salva ainda.")).toBeVisible();
  await sessions.getByLabel("Nome da sessão").fill("Pesquisa");
  await sessions.getByRole("button", { name: "Salvar sessão" }).click();
  const item = sessions.locator(".sessions-item");
  await expect(item).toHaveCount(1);
  await expect(item).toContainText("Pesquisa");
  await expect(item).toContainText("3 guias");

  await item.getByRole("button", { name: "Renomear Pesquisa" }).click();
  await item.getByLabel("Novo nome da sessão").fill("Trabalho");
  await item.getByLabel("Novo nome da sessão").press("Enter");
  await expect(item.locator("strong")).toHaveText("Trabalho");

  // Gravada fora do snapshot da casca: sobrevive a recarregar.
  await reload(page);
  await expect(page.locator(".sessions-item strong")).toHaveText("Trabalho");

  // Fecha as guias de site e substitui a janela pela sessão.
  for (const host of ["github.com", "example.com"]) {
    await tabs(page).filter({ hasText: host }).click();
    await page.keyboard.press("Control+w");
  }
  await expect(tabs(page)).toHaveCount(1);
  await expect(omnibox(page)).toHaveValue("agzos://sessoes");
  await page.getByRole("button", { name: "Substituir esta janela" }).click();
  await expect(tabs(page)).toHaveCount(3);
  await expect(tabs(page).filter({ hasText: "github.com" })).toHaveCount(1);
  await expect(tabs(page).filter({ hasText: "example.com" })).toHaveCount(1);
});

test("5.3: Foco roda um ciclo curto do Pomodoro, guarda tarefas e o modo pausa cobre a tela", async ({
  page,
}) => {
  // Tempos curtos gravados direto na seção "focus" (a tela só edita minutos).
  await page.evaluate(() =>
    window.localStorage.setItem(
      "agzos-state",
      JSON.stringify({
        focus: { settings: { focusSec: 2, shortSec: 2, longSec: 3, sound: false } },
      }),
    ),
  );
  await reload(page);
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await page.getByRole("menuitem", { name: /^Foco/ }).click();
  const panel = page.getByRole("complementary", { name: "Foco" });
  await expect(panel.getByLabel("Tempo restante")).toHaveText("00:02");
  await panel.getByRole("button", { name: "Iniciar", exact: true }).click();
  // Indicador discreto na barra enquanto roda.
  await expect(page.locator(".focus-indicator")).toBeVisible();
  // Virada de ciclo: o foco acaba e a pausa curta fica esperando (sem início automático).
  await expect(panel.locator(".focus-phase")).toContainText("Pausa curta", { timeout: 6_000 });
  await expect(panel.locator(".focus-phase")).toContainText("1 foco concluído");
  await expect(panel.getByRole("button", { name: "Iniciar", exact: true })).toBeVisible();
  await expect(page.locator(".focus-indicator")).toHaveCount(0);

  await panel.getByLabel("Nova tarefa").fill("Revisar relatório");
  await panel.getByRole("button", { name: "Adicionar" }).click();
  await panel.getByLabel("Concluir Revisar relatório").check();

  // O relógio e as tarefas ficam fora do React e gravados: recarregar mantém.
  await reload(page);
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await page.getByRole("menuitem", { name: /^Foco/ }).click();
  const again = page.getByRole("complementary", { name: "Foco" });
  await expect(again.locator(".focus-phase")).toContainText("Pausa curta");
  await expect(again.getByLabel("Concluir Revisar relatório")).toBeChecked();

  await again.getByRole("button", { name: "Modo pausa" }).click();
  const pause = page.getByRole("dialog", { name: "Modo pausa" });
  await expect(pause).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pause).toHaveCount(0);
  // O atalho entra e sai.
  await page.keyboard.press("Control+Alt+Shift+P");
  await expect(pause).toBeVisible();
  await pause.getByRole("button", { name: "Voltar ao navegador" }).click();
  await expect(pause).toHaveCount(0);
});

// 5.4 bloco U: barra de status, personalizar a barra e ocultar a interface.
async function barMenu(page: Page, item: RegExp) {
  await page.locator(".toolbar .nav-actions").click({ button: "right", position: { x: 2, y: 2 } });
  await page.getByRole("menuitem", { name: item }).click();
}

test("5.4: barra de status pelo menu da barra, com guias e relógio", async ({ page }) => {
  await expect(page.locator(".status-bar")).toHaveCount(0);
  await barMenu(page, /^Mostrar a barra de status/);
  const bar = page.locator(".status-bar");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("1 guia");
  await expect(bar.locator(".status-clock")).toHaveText(/^\d{2}:\d{2}$/);
  // Na web não há zoom por guia: o slider fica desligado.
  await expect(bar.getByLabel("Zoom da guia")).toBeDisabled();
  await page.keyboard.press("Control+t");
  await expect(bar).toContainText("2 guias");
  // A barra fica embaixo da página, sem cobrir nada.
  const viewport = await page.locator(".browser-body").boundingBox();
  const status = await bar.boundingBox();
  expect(viewport!.y + viewport!.height).toBeLessThanOrEqual(status!.y + 1);
  await reload(page);
  await expect(page.locator(".status-bar")).toBeVisible();
  await barMenu(page, /^Ocultar a barra de status/);
  await expect(page.locator(".status-bar")).toHaveCount(0);
});

test("5.4: personalizar a barra: remover, mover, devolver e restaurar o padrão", async ({
  page,
}) => {
  await barMenu(page, /^Personalizar barra de ferramentas/);
  const editor = page.getByRole("region", { name: "Personalizar barra de ferramentas" });
  await expect(editor).toBeVisible();
  const end = page.getByRole("list", { name: "Botões depois do endereço" });
  const start = page.getByRole("list", { name: "Botões antes do endereço" });
  // Remove o Agzos AI pela ficha e devolve pela faixa do editor.
  await end.locator('[data-tb-item="ai"]').hover();
  await page.getByRole("button", { name: "Remover Agzos AI" }).click();
  await expect(end.locator('[data-tb-item="ai"]')).toHaveCount(0);
  await editor.getByRole("listitem", { name: "Adicionar Agzos AI" }).click();
  await expect(end.locator('[data-tb-item="ai"]')).toHaveCount(1);
  // Teclado: Voltar anda para a direita; arrastar põe o Início antes do endereço.
  await start.locator('[data-tb-item="back"] .tb-chip-main').focus();
  await page.keyboard.press("ArrowRight");
  await expect(start.locator("[data-tb-item]").first()).toHaveAttribute("data-tb-item", "forward");
  await editor
    .locator('[data-tb-removed="home"]')
    .dragTo(start.locator('[data-tb-item="forward"]'), { targetPosition: { x: 2, y: 10 } });
  await expect(start.locator("[data-tb-item]").first()).toHaveAttribute("data-tb-item", "home");
  await editor.getByRole("button", { name: "Concluir" }).click();
  await expect(editor).toHaveCount(0);
  // Fora do editor, a barra segue a ordem nova (e ela fica salva).
  const nav = page.locator(".toolbar .nav-actions button");
  await expect(nav.first()).toHaveAccessibleName("Página inicial");
  await reload(page);
  await expect(nav.first()).toHaveAccessibleName("Página inicial");
  await expect(nav.nth(1)).toHaveAccessibleName("Avançar");
  await barMenu(page, /^Personalizar barra de ferramentas/);
  await page.getByRole("button", { name: "Restaurar padrão" }).click();
  await page.getByRole("button", { name: "Concluir" }).click();
  await expect(nav.first()).toHaveAccessibleName("Voltar");
});

test("5.4: ocultar a interface: Ctrl+F11, borda de cima mostra, Ctrl+L foca a barra", async ({
  page,
}) => {
  const toolbar = page.locator(".toolbar");
  await page.mouse.move(700, 450);
  await page.keyboard.press("Control+F11");
  await expect(toolbar).toBeHidden();
  await expect(page.locator(".side-bar")).toBeHidden();
  // Encostar na borda de cima mostra; sair da faixa esconde de novo.
  await page.mouse.move(700, 1);
  await expect(toolbar).toBeVisible();
  await page.mouse.move(700, 60);
  await expect(toolbar).toBeVisible();
  await page.mouse.move(700, 500);
  await expect(toolbar).toBeHidden();
  // Borda esquerda: a barra lateral.
  await page.mouse.move(0, 450);
  await expect(page.locator(".side-bar")).toBeVisible();
  await page.mouse.move(700, 450);
  await expect(page.locator(".side-bar")).toBeHidden();
  // Ctrl+L mostra a barra com o foco no endereço; ao sair do campo ela some.
  await page.keyboard.press("Control+l");
  await expect(toolbar).toBeVisible();
  await expect(omnibox(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await page.locator(".browser-body").click({ position: { x: 600, y: 300 } });
  await expect(toolbar).toBeHidden();
  await page.keyboard.press("Control+F11");
  await expect(toolbar).toBeVisible();
  await expect(page.locator(".side-bar")).toBeVisible();
});

test("5.4: Painel na página inicial com widgets que se adicionam, removem, movem e alargam", async ({
  page,
}) => {
  await page.evaluate(() =>
    window.localStorage.setItem(
      "agzos-state",
      JSON.stringify({
        focus: {
          tasks: [{ id: "t1", text: "Enviar proposta", done: false, createdAt: 1 }],
        },
      }),
    ),
  );
  await reload(page);
  const modes = page.getByRole("radiogroup", { name: "Página inicial" });
  await expect(modes.getByRole("radio", { name: "Discagem" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await modes.getByRole("radio", { name: "Painel" }).click();
  const board = page.getByRole("region", { name: "Painel" });
  const cards = board.locator(".dash-card[data-widget]");
  await expect(cards).toHaveCount(5);
  const order = () =>
    cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-widget")));
  expect(await order()).toEqual(["clock", "tasks", "notes", "sites", "focus"]);
  await expect(board.locator(".dash-clock-time")).toHaveText(/^\d{2}:\d{2}$/);

  // Tarefa do Foco marcada no Painel fica gravada.
  await board.getByRole("checkbox", { name: "Enviar proposta" }).check();

  // Remover e adicionar de volta (vai para o fim).
  await board.getByRole("button", { name: "Remover Relógio do Painel" }).click();
  await expect(cards).toHaveCount(4);
  await board.getByRole("button", { name: "Adicionar widget" }).click();
  await board
    .getByRole("group", { name: "Widgets para adicionar" })
    .getByRole("button", { name: "Relógio" })
    .click();
  expect(await order()).toEqual(["tasks", "notes", "sites", "focus", "clock"]);

  // Largura: uma ou duas colunas.
  await board.getByRole("button", { name: "Usar duas colunas para Notas" }).click();
  await expect(board.locator('[data-widget="notes"]')).toHaveAttribute("data-size", "2");

  // Teclado: Ctrl+Shift+← na alça troca com o vizinho.
  await board.getByRole("button", { name: /^Mover Relógio/ }).focus();
  await page.keyboard.press("Control+Shift+ArrowLeft");
  expect(await order()).toEqual(["tasks", "notes", "sites", "clock", "focus"]);

  // Arrastar: soltar sobre o primeiro card ocupa o lugar dele.
  await board.locator('[data-widget="sites"]').dragTo(board.locator('[data-widget="tasks"]'));
  await expect.poll(order).toEqual(["sites", "tasks", "notes", "clock", "focus"]);

  // Modo, layout e tarefa ficam gravados.
  await reload(page);
  await expect(page.getByRole("radio", { name: "Painel" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(order).toEqual(["sites", "tasks", "notes", "clock", "focus"]);
  await expect(board.locator('[data-widget="notes"]')).toHaveAttribute("data-size", "2");
  await expect(board.getByRole("checkbox", { name: "Enviar proposta" })).toBeChecked();

  await page.getByRole("radio", { name: "Discagem" }).click();
  await expect(board).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Adicionar atalho" })).toBeVisible();
});
