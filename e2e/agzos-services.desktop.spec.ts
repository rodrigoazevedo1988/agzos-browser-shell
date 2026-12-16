import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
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

// Serviços Agzos (5.5.8): servidor de contas de verdade (bun, banco temporário), CMS em
// admin.test por node:http (o fetch do Node não deixa trocar o Host), painel lateral numa
// página local. Nada sai para a internet: as URLs da semente só servem de dado.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const accountsDir = path.join(root, "services", "accounts");
const ADMIN_HOST = "admin.test";
const ADMIN_ORIGIN = `https://${ADMIN_HOST}`;
const PASSWORD = "senha-forte-123";
const work = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-services-e2e-"));
const dbFile = path.join(work, "accounts.db");

let api: ChildProcess | null = null;
let apiUrl = "";
let apiPort = 0;
let panelServer: http.Server;
let panelUrl = "";

async function startApi() {
  api = spawn("bun", ["src/server.ts"], {
    cwd: accountsDir,
    env: {
      ...process.env,
      PORT: "0",
      ACCOUNTS_DB: dbFile,
      TRUST_PROXY: "0",
      ADMIN_HOST,
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  apiUrl = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("servidor de contas não subiu")), 20_000);
    let out = "";
    api!.stdout!.on("data", (chunk) => {
      out += String(chunk);
      const match = /ouvindo em (http:\/\/[^\s]+\/browser-api\/v1)/.exec(out);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]!);
      }
    });
    api!.on("exit", () => reject(new Error("servidor de contas saiu")));
  });
  apiPort = Number(new URL(apiUrl).port);
}

test.beforeAll(async () => {
  test.setTimeout(60_000);
  await startApi();
  panelServer = http.createServer((_request, response) => {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end("<!doctype html><title>Painel do serviço</title><h1>Painel do serviço</h1>");
  });
  await new Promise<void>((resolve) => panelServer.listen(0, "127.0.0.1", resolve));
  panelUrl = `http://127.0.0.1:${(panelServer.address() as AddressInfo).port}/painel`;
});

const temps: string[] = [work];
const tempProfile = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-e2e-"));
  temps.push(dir);
  return dir;
};

test.afterAll(() => {
  api?.kill();
  panelServer?.close();
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
});

/** Mata o servidor e espera o processo sair de verdade. */
async function stopApi() {
  const child = api;
  if (!child || child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  child.kill();
  await exited;
}

type CmsReply = { status: number; body: unknown };

/** Chamada ao CMS: o Host do CMS na porta do servidor local, Origin e esquema como o nginx. */
function cms(
  method: string,
  route: string,
  options: { cookie?: string; csrf?: string; body?: unknown; origin?: string } = {},
): Promise<CmsReply & { cookie: string }> {
  return new Promise((resolve, reject) => {
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    const request = http.request(
      {
        host: "127.0.0.1",
        port: apiPort,
        method,
        path: route,
        headers: {
          Host: ADMIN_HOST,
          Origin: options.origin ?? ADMIN_ORIGIN,
          "X-Forwarded-Proto": "https",
          ...(options.cookie ? { Cookie: options.cookie } : {}),
          ...(options.csrf ? { "X-Agzos-CSRF": options.csrf } : {}),
          ...(payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : {}),
        },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            body: text ? JSON.parse(text) : null,
            cookie: String(response.headers["set-cookie"]?.[0] ?? "").split(";")[0] ?? "",
          }),
        );
      },
    );
    request.on("error", reject);
    if (payload) request.write(payload);
    request.end();
  });
}

async function signupApi(email: string) {
  const response = await fetch(`${apiUrl}/signup`, {
    method: "POST",
    headers: { "X-Agzos-Client": "e2e", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Admin E2E", email, password: PASSWORD, device: "e2e" }),
  });
  expect(response.status).toBe(201);
}

/** Cria a conta admin, marca com make-admin.ts e entra no CMS: devolve cookie e CSRF. */
async function adminSession(email: string) {
  await signupApi(email);
  execFileSync("bun", ["scripts/make-admin.ts", email], {
    cwd: accountsDir,
    env: { ...process.env, ACCOUNTS_DB: dbFile },
    stdio: "pipe",
  });
  const login = await cms("POST", "/api/login", { body: { email, password: PASSWORD } });
  expect(login.status).toBe(200);
  const csrf = (login.body as { csrf: string }).csrf;
  const base = { cookie: login.cookie, csrf };
  return {
    put: async (route: string, body: unknown) => {
      const reply = await cms("PUT", `/api${route}`, { ...base, body });
      expect(reply.status, JSON.stringify(reply.body)).toBe(200);
      return reply;
    },
  };
}

function shells(app: ElectronApplication) {
  return app.windows().filter((page) => page.url().includes("/dist/index.html"));
}

async function launch(
  profile: string,
  extraEnv: Record<string, string> = {},
): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({
    args: ["--no-sandbox", root],
    cwd: root,
    env: {
      ...process.env,
      AGZOS_USER_DATA: profile,
      AGZOS_DOWNLOADS_DIR: path.join(profile, "Downloads"),
      AGZOS_FILTER_LISTS: JSON.stringify({ ads: [], privacy: [] }),
      AGZOS_ACCOUNT_URL: apiUrl,
      AGZOS_TEST_BASIC_KEYRING: "1",
      AGZOS_SIDE_PANEL_URL: panelUrl,
      ...extraEnv,
    },
  });
  const window = await app.firstWindow();
  await window.locator('.browser-stage[data-ready="true"]').waitFor();
  return { app, window };
}

async function go(window: Page, url: string) {
  const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
  await omnibox.fill(url);
  await omnibox.press("Enter");
}

async function openServices(window: Page) {
  await go(window, "agzos://conta");
  await window.getByRole("button", { name: "Serviços Agzos" }).click();
  await expect(window.getByRole("heading", { name: "Serviços Agzos" })).toBeVisible();
}

const card = (window: Page, slug: string) => window.locator(`.svc-card[data-service="${slug}"]`);

type DesktopApi = {
  featureFlags(): Promise<Record<string, boolean>>;
  setFeatureFlag(name: string, value: boolean): Promise<Record<string, boolean>>;
  pwaList(): Promise<{ id: string; startUrl: string; agzosService?: string }[]>;
};
const flagsOf = (window: Page) =>
  window.evaluate(() =>
    (globalThis as unknown as { agzosDesktop: DesktopApi }).agzosDesktop.featureFlags(),
  );

test("serviços Agzos: grade, painel, fixar, Premium, instalar, flags, omnibox e cache offline", async () => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const admin = await adminSession(`admin.${stamp}@example.com`);
  // O catálogo que o usuário vê: Raspador de Mídias vira Premium, o Agency aponta para um host
  // que não responde (instalar como app cai direto no catálogo) e a flag page_watch sai do ar.
  await admin.put("/items/raspamidias", { access: "premium" });
  await admin.put("/items/wiki", { url: "https://wiki.example.invalid/" });
  await admin.put("/items/agency", { url: "https://example.invalid/app" });
  await admin.put("/flags", { name: "page_watch", value: false });

  const profile = tempProfile();
  const env = { AGZOS_TEST_PWA_CONFIRM: "1" };
  let { app, window } = await launch(profile, env);
  try {
    // Conta nova pela ponte da casca (a tela de criação já tem seu próprio e2e).
    const signed = await window.evaluate(
      ({ email, password }) =>
        (
          globalThis as unknown as {
            agzosAccount: {
              signup(p: unknown): Promise<{ ok: boolean }>;
            };
          }
        ).agzosAccount.signup({ name: "Ana Serviços", email, password }),
      { email: `ana.${stamp}@example.com`, password: PASSWORD },
    );
    expect(signed.ok).toBe(true);

    await openServices(window);
    // Grade com os 12 itens da semente.
    await expect(window.locator(".svc-card")).toHaveCount(12, { timeout: 20_000 });
    await expect(card(window, "flix")).toContainText("Flix");

    // Item Premium: cadeado e "Disponível no Premium", sem botão Abrir.
    const locked = card(window, "raspamidias");
    await expect(locked).toHaveClass(/locked/);
    await expect(locked.getByRole("button", { name: /Disponível no Premium/ })).toBeVisible();
    await expect(locked.getByRole("button", { name: "Abrir", exact: true })).toHaveCount(0);

    // Abrir no painel lateral (id svc-flix), com a página local no lugar do site.
    await card(window, "flix").getByRole("button", { name: "Abrir no painel lateral" }).click();
    await expect(window.getByRole("complementary", { name: "Painel Flix" })).toBeVisible();
    await expect
      .poll(() =>
        app.evaluate(
          ({ webContents }, url) =>
            webContents.getAllWebContents().some((contents) => contents.getURL() === url),
          panelUrl,
        ),
      )
      .toBe(true);
    await window.getByRole("button", { name: "Fechar Flix" }).click();

    // Fixar põe o ícone na barra lateral; desafixar tira.
    await card(window, "flix").getByRole("button", { name: "Fixar", exact: true }).click();
    const sidebar = window.getByRole("navigation", { name: "Painéis laterais" });
    // Os painéis padrão empurram o fixado para "Mais N apps" numa janela baixa. O Xvfb não tem
    // gerenciador de janelas, então o main pode dar à janela uma altura maior que a tela (1280x1024).
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]!.setContentSize(1200, 1500);
    });
    await expect(sidebar.getByRole("button", { name: "Flix" })).toBeVisible();

    // Abrir em guia: a casca pede a URL do catálogo (host que não resolve; confere a guia aberta, não a rede).
    await card(window, "wiki").getByRole("button", { name: "Abrir", exact: true }).click();
    await expect(window.getByLabel("Pesquisar ou digitar endereço")).toHaveValue(
      /^https:\/\/wiki\.example\.invalid\//,
    );

    // Instalar como app um item sem manifesto (host que não responde): cria o app do serviço.
    await openServices(window);
    await card(window, "agency").getByRole("button", { name: "Instalar como app" }).click();
    await expect
      .poll(
        async () =>
          (
            await window.evaluate(() =>
              (globalThis as unknown as { agzosDesktop: DesktopApi }).agzosDesktop.pwaList(),
            )
          ).some((record) => record.startUrl.startsWith("https://example.invalid")),
        { timeout: 30_000 },
      )
      .toBe(true);
    // Flag remota: page_watch=false vale; ligar à mão em Recursos vence o CMS.
    expect((await flagsOf(window))["page_watch"]).toBe(false);
    const manual = await window.evaluate(() =>
      (globalThis as unknown as { agzosDesktop: DesktopApi }).agzosDesktop.setFeatureFlag(
        "page_watch",
        true,
      ),
    );
    expect(manual["page_watch"]).toBe(true);

    // Omnibox: "off" sugere "Abrir Agzos Office".
    const omnibox = window.getByLabel("Pesquisar ou digitar endereço");
    await omnibox.fill("off");
    await expect(
      window.getByRole("listbox", { name: "Sugestões" }).getByText("Abrir Agzos Office"),
    ).toBeVisible();
    await omnibox.fill("");
  } finally {
    await app.close();
  }

  // O registro do app guarda de qual serviço ele veio (meta pwaApps no SQLite do perfil).
  const db = new DatabaseSync(path.join(profile, "agzos.db"), { readOnly: true });
  try {
    const row = db.prepare("SELECT value FROM kv WHERE key = ?").get("meta:pwaApps") as
      { value: string } | undefined;
    const apps = JSON.parse(row?.value ?? "[]") as { startUrl: string; agzosService?: string }[];
    expect(
      apps.find((entry) => entry.startUrl.startsWith("https://example.invalid")),
    ).toMatchObject({ agzosService: "agency" });
  } finally {
    db.close();
  }

  // Reinício com a escolha manual guardada: continua ligada mesmo com o CMS dizendo desligado.
  ({ app, window } = await launch(profile, env));
  try {
    await expect.poll(async () => (await flagsOf(window))["page_watch"]).toBe(true);
  } finally {
    await app.close();
  }

  // Sem servidor: a página mostra o catálogo em cache e "Atualizado há".
  await stopApi();
  ({ app, window } = await launch(profile, env));
  try {
    await openServices(window);
    await expect(window.locator(".svc-card")).toHaveCount(12, { timeout: 20_000 });
    await expect(window.locator(".svc-foot")).toContainText(/Atualizado (agora|há)/);
    // Como o minuto já passou ou não, o texto é sempre "Atualizado …": nunca "Ainda não".
    await expect(window.locator(".svc-foot")).not.toContainText("Ainda não atualizado");
  } finally {
    await app.close();
  }
});

test('serviços Agzos: cartão mostra "App instalado" depois de instalar', async () => {
  if (api?.exitCode !== null) await startApi();
  const profile = tempProfile();
  const { app, window } = await launch(profile, { AGZOS_TEST_PWA_CONFIRM: "1" });
  try {
    await window.evaluate(
      ({ email, password }) =>
        (
          globalThis as unknown as {
            agzosAccount: { signup(p: unknown): Promise<{ ok: boolean }> };
          }
        ).agzosAccount.signup({ name: "Bia", email, password }),
      { email: `bia.${Date.now()}@example.com`, password: PASSWORD },
    );
    await openServices(window);
    await expect(window.locator(".svc-card")).toHaveCount(12, { timeout: 20_000 });
    await card(window, "agency").getByRole("button", { name: "Instalar como app" }).click();
    await expect(card(window, "agency").getByRole("button", { name: "App instalado" })).toBeVisible(
      { timeout: 30_000 },
    );
  } finally {
    await app.close();
  }
});
