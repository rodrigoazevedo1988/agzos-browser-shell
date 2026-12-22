import { expect, test, type Page } from "@playwright/test";

// Música (agzos://musica) no navegador, com uma ponte de arquivos falsa: pastas de mentira e
// áudio gerado (WAV mudo de 60 s). Os <audio> criados ficam em window.decks para o teste medir.

const tabs = (page: Page) => page.locator(".tabs .browser-tab");

async function open(page: Page, url: string) {
  await page.addInitScript(() => {
    const rate = 8000;
    const samples = rate * 60;
    const view = new DataView(new ArrayBuffer(44 + samples));
    const text = (at: number, value: string) =>
      [...value].forEach((char, i) => view.setUint8(at + i, char.charCodeAt(0)));
    text(0, "RIFF");
    view.setUint32(4, 36 + samples, true);
    text(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    text(36, "data");
    view.setUint32(40, samples, true);
    for (let i = 44; i < view.byteLength; i++) view.setUint8(i, 128);
    const src = URL.createObjectURL(new Blob([view.buffer], { type: "audio/wav" }));
    const songs = ["Maré alta", "Rua sem saída", "Café às seis", "Trem noturno", "Ladeira"];
    const item = (dir: string) => (name: string) => ({
      name: `${name}.wav`,
      path: `${dir}/${name}.wav`,
      size: 1,
      mtime: 1,
      ext: "wav",
    });
    const decks: HTMLAudioElement[] = [];
    const NativeAudio = window.Audio;
    Object.assign(window, {
      decks,
      Audio: function () {
        const deck = new NativeAudio();
        decks.push(deck);
        return deck;
      },
      agzosMedia: {
        roots: async () => [
          { id: "music", label: "Músicas do computador", path: "/m" },
          { id: "dl", label: "Downloads", path: "/d" },
        ],
        list: async (dir: string) => ({
          dir,
          parent: null,
          folders:
            dir === "/m"
              ? ["Ao vivo no quintal", "Fita B", "Domingo"].map((name) => ({
                  name,
                  path: `/m/${name}`,
                }))
              : [],
          items: songs.map(item(dir)),
        }),
        url: () => src,
        subtitle: async () => null,
        pickFolder: async () => null,
        onOpen: () => () => undefined,
      },
    });
  });
  await page.goto("/");
  await page.locator('.browser-stage[data-ready="true"]').waitFor();
  await go(page, url);
}

async function go(page: Page, value: string) {
  const omnibox = page.getByLabel("Pesquisar ou digitar endereço");
  await omnibox.fill(value);
  await omnibox.press("Enter");
}

/** No app, o sistema abre o arquivo; aqui, a guia salva passa a apontar para ele. */
async function openFromSystem(page: Page, file: string) {
  const saved = () => page.evaluate(() => window.localStorage.getItem("agzos-state") ?? "");
  await expect.poll(saved).toContain('"agzos://musica"');
  await page.evaluate(
    (url) => {
      const state = window.localStorage.getItem("agzos-state")!;
      window.localStorage.setItem(
        "agzos-state",
        state.replaceAll('"agzos://musica"', JSON.stringify(url)),
      );
    },
    `agzos://musica?file=${encodeURIComponent(file)}`,
  );
  await page.reload();
  await page.locator('.browser-stage[data-ready="true"]').waitFor();
}

const sounding = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { decks: HTMLAudioElement[] }).decks
      .filter((deck) => !deck.paused)
      .map((deck) => deck.currentTime),
  );

test("voltar à guia não recomeça a música; fechar a guia para o som", async ({ page }) => {
  await open(page, "agzos://musica");
  await openFromSystem(page, "/m/Maré alta.wav");
  await expect(page.getByRole("button", { name: "Pausar" }).first()).toBeVisible();
  await page.getByLabel("Posição da música").fill("30");
  await expect.poll(async () => (await sounding(page))[0] ?? 0).toBeGreaterThan(30);

  await page.keyboard.press("Control+t");
  await expect(tabs(page)).toHaveCount(2);
  await expect(page.locator(".mx-root")).toHaveCount(0);
  expect(await sounding(page)).toHaveLength(1);

  await tabs(page).first().click();
  await expect(page.locator(".mx-root")).toBeVisible();
  await page.waitForTimeout(500);
  const [position] = await sounding(page);
  expect(position).toBeGreaterThan(30);

  // Fecha a guia do Música com outra guia na frente.
  await tabs(page).last().click();
  await tabs(page)
    .first()
    .getByLabel(/^Fechar /)
    .click({ force: true });
  await expect(tabs(page)).toHaveCount(1);
  await expect.poll(() => sounding(page)).toEqual([]);

  // Reabrir começa vazio, sem tocar sozinho.
  await go(page, "agzos://musica");
  await expect(page.locator(".mx-bar")).toContainText("Nada tocando");
  expect(await sounding(page)).toEqual([]);
});

test("favoritas, tela cheia e volta à mesma pasta", async ({ page }) => {
  await open(page, "agzos://musica");
  const main = page.getByRole("main", { name: "Conteúdo" });
  await main.getByRole("button", { name: /Músicas do computador/ }).click();
  await main.getByRole("button", { name: "Tocar tudo" }).click();
  const row = main.getByRole("row", { name: /Rua sem saída/ });
  await row.hover();
  await row.getByRole("button", { name: "Favoritar Rua sem saída" }).click();
  await row.dblclick({ position: { x: 300, y: 10 } });
  const bar = page.locator(".mx-bar");
  await expect(bar).toContainText("Rua sem saída");

  await page.keyboard.press("Control+t");
  await tabs(page).first().click();
  await expect(main.getByRole("heading", { name: "Músicas do computador" })).toBeVisible();

  await page.getByRole("button", { name: "Favoritas", exact: true }).click();
  await expect(main.getByRole("row", { name: /Rua sem saída/ })).toBeVisible();

  await bar.getByRole("button", { name: "Abrir Tocando agora" }).click();
  const full = page.getByRole("region", { name: "Tocando agora" });
  await expect(full).toContainText("A seguir");
  await page.keyboard.press("Space");
  await expect.poll(() => sounding(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(full).toHaveCount(0);
});
