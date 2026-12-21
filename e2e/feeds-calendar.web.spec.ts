import { expect, test, type Page } from "@playwright/test";

// 5.4: Feeds (OPML, pastas, painel) e Agenda (evento repetido com lembrete, visões, .ics) na
// versão web. Buscar feeds e lembretes do sistema só existem no app (feeds-calendar.desktop).

const omnibox = (page: Page) => page.getByLabel("Pesquisar ou digitar endereço");
const pageErrors = new WeakMap<Page, string[]>();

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

async function runCommand(page: Page, label: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(label);
  await page.keyboard.press("Enter");
}

// Máquina dividida com outros worktrees: o primeiro carregamento do vite dev demora.
test.describe.configure({ timeout: 90_000 });

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await hydrated(page);
  await page.evaluate(() => window.localStorage.clear());
  await reload(page);
});

test.afterEach(({ page }) => {
  expect(pageErrors.get(page)).toEqual([]);
});

test("5.4: Feeds importa OPML em pastas, move, exporta e abre o painel", async ({ page }) => {
  await page.getByRole("button", { name: "Menu do Agzos" }).click();
  await page.getByRole("menuitem", { name: "Feeds", exact: true }).click();
  await expect(omnibox(page)).toHaveValue("agzos://feeds");
  const feeds = page.locator(".feeds-page");
  await expect(feeds.getByText("Nenhum feed ainda.")).toBeVisible();

  const opml = `<?xml version="1.0"?><opml version="2.0"><body>
    <outline text="Tecnologia"><outline type="rss" text="Blog A" xmlUrl="https://a.example/rss"/></outline>
    <outline type="rss" text="Canal B" xmlUrl="https://www.youtube.com/feeds/videos.xml?channel_id=UCabcdefghijklmnopqrstuv"/>
    <outline type="rss" text="Ruim" xmlUrl="javascript:alert(1)"/>
  </body></opml>`;
  await feeds.getByLabel("Arquivo OPML").setInputFiles({
    name: "feeds.opml",
    mimeType: "text/x-opml",
    buffer: Buffer.from(opml),
  });
  await expect(page.getByText("2 feeds importados.")).toBeVisible();
  const nav = feeds.getByRole("navigation", { name: "Feeds assinados" });
  await expect(nav.getByRole("region", { name: "Pasta Tecnologia" })).toContainText("Blog A");
  await expect(nav).toContainText("Canal B");
  await expect(nav).not.toContainText("Ruim");

  await feeds.getByRole("button", { name: "Nova pasta" }).click();
  await feeds.getByLabel("Nome da pasta").fill("Vídeos");
  await feeds.getByLabel("Nome da pasta").press("Enter");
  await nav.getByRole("button", { name: "Canal B" }).click();
  await feeds.getByLabel("Mover para a pasta").selectOption({ label: "Vídeos" });
  await expect(nav.getByRole("region", { name: "Pasta Vídeos" })).toContainText("Canal B");

  // Gravado fora do snapshot da casca: sobrevive a recarregar.
  await reload(page);
  const again = page.locator(".feeds-page");
  await expect(again.getByRole("region", { name: "Pasta Vídeos" })).toContainText("Canal B");

  const download = page.waitForEvent("download");
  await again.getByRole("button", { name: "Exportar OPML" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("agzos-feeds.opml");
  const exported = Buffer.concat(await (await file.createReadStream()).toArray()).toString("utf8");
  expect(exported).toContain('xmlUrl="https://a.example/rss"');
  expect(exported).toContain('<outline text="Vídeos"');

  await runCommand(page, "Painel de feeds");
  const panel = page.getByRole("complementary", { name: "Feeds" });
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Fechar Feeds" }).click();
  await expect(panel).toHaveCount(0);
});

test("5.4: Agenda cria evento repetido com lembrete, troca de visão, exporta e importa .ics", async ({
  page,
}) => {
  await go(page, "agzos://agenda");
  const agenda = page.locator(".agenda-page");
  await agenda.getByRole("button", { name: "Novo evento" }).click();
  const editor = agenda.getByRole("complementary", { name: "Evento" });
  await editor.getByLabel("Título do evento").fill("Daily do time");
  const today = await page.evaluate(() => {
    const date = new Date();
    const pad = (value: number) => String(value).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  });
  await editor.getByLabel("Dia do evento").fill(today);
  await editor.getByLabel("Hora de início").fill("23:00");
  await editor.getByLabel("Hora de fim").fill("23:30");
  await editor.getByLabel("Repetir", { exact: true }).selectOption("daily");
  await editor.getByLabel("Lembrete").selectOption("15");
  await editor.getByRole("button", { name: "Salvar" }).click();
  await expect(editor).toHaveCount(0);
  // Todo dia: aparece em várias células do mês.
  await expect
    .poll(() => agenda.locator(".agenda-chip", { hasText: "Daily do time" }).count())
    .toBeGreaterThan(1);

  await agenda.getByRole("radio", { name: "Dia" }).click();
  await expect(agenda.locator(".agenda-day .agenda-chip")).toContainText("23:00");

  await runCommand(page, "Painel da agenda");
  const panel = page.getByRole("complementary", { name: "Agenda" });
  await expect(panel).toContainText("Hoje");
  await expect(panel).toContainText("Daily do time");

  const download = page.waitForEvent("download");
  await agenda.getByRole("button", { name: "Exportar .ics" }).click();
  const file = await download;
  const exported = Buffer.concat(await (await file.createReadStream()).toArray()).toString("utf8");
  expect(exported).toContain("SUMMARY:Daily do time");
  expect(exported).toContain("RRULE:FREQ=DAILY");
  expect(exported).toContain("TRIGGER:-PT15M");

  // Editar e excluir.
  await agenda.locator(".agenda-day .agenda-chip").click();
  await agenda
    .getByRole("complementary", { name: "Evento" })
    .getByRole("button", { name: "Excluir" })
    .click();
  await expect(agenda.locator(".agenda-chip")).toHaveCount(0);
  await expect(panel).not.toContainText("Daily do time");

  await agenda.getByLabel("Arquivo .ics").setInputFiles({
    name: "a.ics",
    mimeType: "text/calendar",
    buffer: Buffer.from(
      `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x1\r\nDTSTART;VALUE=DATE:${today.replace(/-/g, "")}\r\nSUMMARY:Feriado\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
    ),
  });
  await expect(page.getByText("1 evento importado.")).toBeVisible();
  await expect(agenda.locator(".agenda-allday .agenda-chip")).toContainText("Feriado");
});

test("5.6.0: Feeds com pastas em sanfona e subpastas", async ({ page }, info) => {
  await go(page, "agzos://feeds");
  const opml = `<?xml version="1.0"?><opml version="2.0"><body>
    <outline text="Notícias"><outline text="Esportes"><outline type="rss" text="Blog A" xmlUrl="https://a.example/rss"/></outline>
    <outline type="rss" text="Blog B" xmlUrl="https://b.example/rss"/></outline></body></opml>`;
  await page.getByLabel("Arquivo OPML").setInputFiles({
    name: "feeds.opml",
    mimeType: "text/x-opml",
    buffer: Buffer.from(opml),
  });
  const nav = page.getByRole("navigation", { name: "Feeds assinados" });
  const parent = nav.getByRole("region", { name: "Pasta Notícias" });
  await expect(parent.getByRole("region", { name: "Pasta Esportes" })).toContainText("Blog A");

  // Subpasta nova dentro da subpasta escolhida.
  await nav.getByRole("button", { name: "Esportes", exact: true }).click();
  await page.getByRole("button", { name: "Nova subpasta" }).click();
  await page.getByLabel("Nome da subpasta").fill("Futebol");
  await page.getByLabel("Nome da subpasta").press("Enter");
  await expect(
    nav.getByRole("region", { name: "Pasta Esportes" }).getByRole("region", {
      name: "Pasta Futebol",
    }),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath("feeds-subpastas.png") });

  // Fechada continua fechada depois de recarregar.
  await nav.getByRole("button", { name: "Recolher a pasta Notícias" }).click();
  await expect(nav.getByText("Blog B")).toBeHidden();
  await reload(page);
  const toggle = nav.getByRole("button", { name: "Abrir a pasta Notícias" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByText("Blog B")).toBeHidden();
  await toggle.click();
  await expect(nav.getByText("Blog B")).toBeVisible();
});
