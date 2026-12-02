import { execSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Módulos puros do processo principal (electron/*.cjs).
const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const electronDir = path.join(root, "electron");

const zoom = require(path.join(electronDir, "zoom.cjs")) as {
  ZOOM_STEPS: number[];
  nextZoom: (current: number, direction: number) => number;
  zoomHostOf: (url: string) => string | null;
  createWheelZoomGate: (now?: () => number) => (direction: string) => boolean;
};
const adblockModule = require(path.join(electronDir, "adblock.cjs")) as {
  createAdblock: (options: Record<string, unknown>) => Adblock;
  requestTypeOf: (type: string) => string;
  siteHostOf: (url: string) => string | null;
  listsFromEnv: (value: string | undefined) => {
    ads: string[];
    privacy: string[];
    cookies: string[];
  };
  domainOf: (hostname: string) => string;
  isAuthFlow: (pageUrl: string, requestUrl: string) => boolean;
  isAuthUrl: (url: string) => boolean;
  isUnbreakRequest: (url: string) => boolean;
  cookieConfigOf: (
    prefs: Record<string, unknown> | null,
    flagOn: boolean,
  ) => { enabled: boolean; allowedHosts: string[] };
};
const { uniquePath } = require(path.join(electronDir, "downloads.cjs")) as {
  uniquePath: (dir: string, filename: string, taken?: Set<string>) => string;
};

type Adblock = {
  start(): void;
  update(): Promise<boolean>;
  shouldBlock(request: {
    url: string;
    resourceType: string;
    pageUrl?: string;
    sourceUrl?: string;
    tabId?: number;
  }): boolean;
  decide(request: {
    url: string;
    resourceType: string;
    pageUrl?: string;
    sourceUrl?: string;
    tabId?: number;
  }): { cancel?: boolean; redirectURL?: string } | null;
  scriptletsFor(url: string): { main: string[]; isolated: string[] };
  cosmeticCss(
    url: string,
    dom?: { classes?: string[]; ids?: string[] } | null,
    options?: { base?: boolean },
  ): string;
  statsInfo(): { today: number; ready: boolean; updatedAt: number | null };
  pageInfo(tabId: number): { count: number; trackers: { host: string; category: string }[] };
  setConfig(config: {
    enabled?: boolean;
    pausedHosts?: string[];
    cookies?: { enabled?: boolean; allowedHosts?: string[] };
  }): void;
  appliesTo(url: string): boolean;
  resetPage(tabId: number): void;
  close(): void;
};

const dirs: string[] = [];
function vendorReady() {
  const vendor = path.join(electronDir, "adblocker.vendor.cjs");
  if (!fs.existsSync(vendor)) execSync("bun run desktop:vendor", { cwd: root, stdio: "ignore" });
}

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-main-"));
  dirs.push(dir);
  return dir;
}
afterAll(() => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

describe("zoom.cjs", () => {
  it("segue os degraus do Chrome e para nos limites", () => {
    expect(zoom.nextZoom(1, 1)).toBe(1.1);
    expect(zoom.nextZoom(1.1, 1)).toBe(1.25);
    expect(zoom.nextZoom(1, -1)).toBe(0.9);
    expect(zoom.nextZoom(0.25, -1)).toBe(0.25);
    expect(zoom.nextZoom(5, 1)).toBe(5);
    expect(zoom.nextZoom(1.75, 0)).toBe(1);
    // Fator fora da lista (ex.: pinça no trackpad) vai para o degrau seguinte.
    expect(zoom.nextZoom(1.17, 1)).toBe(1.25);
    expect(zoom.nextZoom(1.17, -1)).toBe(1.1);
  });

  it("zoom é por host, só em http(s)", () => {
    expect(zoom.zoomHostOf("https://www.exemplo.com:8443/a?b")).toBe("www.exemplo.com:8443");
    expect(zoom.zoomHostOf("agzos://inicio")).toBeNull();
    expect(zoom.zoomHostOf("file:///tmp/a.html")).toBeNull();
  });

  it("Ctrl+roda: o aviso duplicado do mesmo passo conta uma vez só", () => {
    let time = 1000;
    const gate = zoom.createWheelZoomGate(() => time);
    // Electron manda "in" duas vezes no mesmo instante: vale um passo.
    expect([gate("in"), gate("in")]).toEqual([true, false]);
    // Roda seguinte, depois do intervalo: outro passo.
    time += 60;
    expect([gate("in"), gate("in")]).toEqual([true, false]);
    // Sentido contrário não é repetição.
    expect(gate("out")).toBe(true);
    // Filtro por página: outra página (outro gate) não herda o aviso.
    expect(zoom.createWheelZoomGate(() => time)("out")).toBe(true);
  });
});

describe("downloads.cjs", () => {
  it("gera nome único na pasta e respeita os já reservados", () => {
    const dir = tempDir();
    expect(uniquePath(dir, "relatorio.pdf")).toBe(path.join(dir, "relatorio.pdf"));
    fs.writeFileSync(path.join(dir, "relatorio.pdf"), "");
    expect(uniquePath(dir, "relatorio.pdf")).toBe(path.join(dir, "relatorio (1).pdf"));
    const taken = new Set([path.join(dir, "relatorio (1).pdf")]);
    expect(uniquePath(dir, "relatorio.pdf", taken)).toBe(path.join(dir, "relatorio (2).pdf"));
  });

  it("não deixa o nome escapar da pasta", () => {
    const dir = tempDir();
    expect(uniquePath(dir, "../../etc/passwd")).toBe(path.join(dir, "passwd"));
    expect(uniquePath(dir, "")).toBe(path.join(dir, "download"));
    expect(uniquePath(dir, "a:b*c?.txt")).toBe(path.join(dir, "a_b_c_.txt"));
  });
});

describe("adblock.cjs (funções puras)", () => {
  it("mapeia o resourceType do Electron", () => {
    expect(adblockModule.requestTypeOf("xhr")).toBe("xmlhttprequest");
    expect(adblockModule.requestTypeOf("subFrame")).toBe("sub_frame");
    expect(adblockModule.requestTypeOf("desconhecido")).toBe("other");
  });

  it("host do site igual ao do renderer (sem www)", () => {
    expect(adblockModule.siteHostOf("https://www.g1.globo.com/x")).toBe("g1.globo.com");
    expect(adblockModule.siteHostOf("agzos://inicio")).toBeNull();
  });

  it("libera só as configurações da Player API da Globo (Globoplay, g1)", () => {
    const settings =
      "https://s3.glbimg.com/v1/AUTH_e1b09a2d222b4900a437a46914be81e5/web/settings/stable/settings.min.js";
    expect(adblockModule.isUnbreakRequest(settings)).toBe(true);
    expect(adblockModule.isUnbreakRequest(`${settings}?v=2`)).toBe(true);
    expect(adblockModule.isUnbreakRequest(settings.replace("stable", "beta-1.2"))).toBe(true);
    // Outros scripts da Globo continuam no filtro (rastreio, comScore, horizon…).
    expect(
      adblockModule.isUnbreakRequest(
        "https://s3.glbimg.com/v1/AUTH_e1b09a2d222b4900a437a46914be81e5/static/vendor/libs/comScore-JS-6.3.1.181004.min.js",
      ),
    ).toBe(false);
    expect(
      adblockModule.isUnbreakRequest("https://s3.glbimg.com/cdn/libs/tv4/1.3.0/tv4.min.js"),
    ).toBe(false);
    expect(adblockModule.isUnbreakRequest("https://s.glbimg.com/x/settings.min.js")).toBe(false);
    // O mesmo caminho em outro host não vale.
    expect(
      adblockModule.isUnbreakRequest(
        "https://glbimg.com.evil.test/v1/AUTH_e1/web/settings/stable/settings.min.js",
      ),
    ).toBe(false);
    expect(adblockModule.isUnbreakRequest("nada")).toBe(false);
  });

  it("login (Google, Apple, Microsoft) nunca passa pelo filtro", () => {
    // O antifraude do login do Google usa play.google.com/log e gen_204; sem eles recusa.
    const signin = "https://accounts.google.com/v3/signin/identifier?continue=x";
    expect(adblockModule.isAuthFlow(signin, "https://play.google.com/log?format=json")).toBe(true);
    expect(
      adblockModule.isAuthFlow("https://site.test/", "https://accounts.google.com/gsi/client"),
    ).toBe(true);
    expect(
      adblockModule.isAuthFlow("https://login.microsoftonline.com/x", "https://a.test/t.js"),
    ).toBe(true);
    expect(
      adblockModule.isAuthFlow("https://site.test/", "https://play.google.com/log?format=json"),
    ).toBe(false);
    expect(
      adblockModule.isAuthFlow("https://evilaccounts.google.com.test/", "https://x.test/"),
    ).toBe(false);
  });

  it.each([
    ["https://accounts.google.com/v3/signin/identifier", true],
    ["https://www.facebook.com/login/", true],
    ["https://github.com/login/oauth/authorize?client_id=x", true],
    ["https://login.empresa.com.br/", true],
    ["https://auth.openai.com/log-in", true],
    ["https://app.site.com/auth/callback?code=1", true],
    ["https://empresa.okta.com/app/x", true],
    ["https://sso.acesso.gov.br/login", true],
    ["https://www.youtube.com/watch?v=1", false],
    ["https://www.google.com/search?q=login", false],
    ["https://www.uol.com.br/esporte/", false],
    ["https://loginhistory.com.br/", false],
  ])("login/SSO em qualquer site: %s → %s", (url, expected) => {
    expect(adblockModule.isAuthUrl(url)).toBe(expected);
  });

  it("domínio registrável aproximado", () => {
    expect(adblockModule.domainOf("www.uol.com.br")).toBe("uol.com.br");
    expect(adblockModule.domainOf("news.bbc.co.uk")).toBe("bbc.co.uk");
    expect(adblockModule.domainOf("a.b.example.org")).toBe("example.org");
  });

  it("listas por variável de ambiente, com padrão quando inválida", () => {
    expect(adblockModule.listsFromEnv('{"ads":["http://x/a.txt"]}')).toEqual({
      ads: ["http://x/a.txt"],
      privacy: [],
      cookies: [],
      resources: null,
    });
    expect(adblockModule.listsFromEnv("{quebrado").ads.length).toBeGreaterThan(0);
  });
});

describe("adblock.cjs (motor real)", () => {
  const vendor = path.join(electronDir, "adblocker.vendor.cjs");
  beforeAll(() => {
    if (!fs.existsSync(vendor)) execSync("bun run desktop:vendor", { cwd: root, stdio: "ignore" });
  }, 60_000);

  const lists: Record<string, string> = {
    "ads.txt":
      "||ads.exemplo.test^\n/banner-anuncio.\n##.caixa-anuncio\n" +
      "site.test##+js(agzos-teste)\nsite.test##+js(agzos-isolado)\n" +
      "/substituto.js$script,redirect=noopjs\n" +
      // EasyList Brasil: pega também a Player API da Globo (o player nunca abria).
      "||glbimg.com^*/settings.min.js\n||glbimg.com^*/comScore*.js\n",
    "privacy.txt": "||rastreio.exemplo.test^\n||play.google.com/log^\n",
    "resources.json": JSON.stringify({
      scriptlets: [
        {
          name: "agzos-teste.js",
          aliases: [],
          body: "function agzosTeste(){window.__agzos = 1;}",
          dependencies: [],
        },
        {
          name: "agzos-isolado.js",
          aliases: [],
          body: "function agzosIsolado(){document.documentElement.dataset.iso = '1';}",
          dependencies: [],
          executionWorld: "ISOLATED",
        },
      ],
      redirects: [
        {
          name: "noop.js",
          aliases: ["noopjs"],
          body: "(function(){})();",
          contentType: "application/javascript",
        },
      ],
    }),
  };

  function create(userDataDir: string) {
    const pages: [number, number][] = [];
    const meta = new Map<string, unknown>();
    const adblock = adblockModule.createAdblock({
      userDataDir,
      database: {
        getMeta: (key: string) => meta.get(key) ?? null,
        setMeta: (key: string, value: unknown) => meta.set(key, value),
      },
      fetchText: async (url: string) => lists[url]!,
      lists: { ads: ["ads.txt"], privacy: ["privacy.txt"], resources: "resources.json" },
      emitPage: (id: number, info: { count: number }) => pages.push([id, info.count]),
      emitStats: () => {},
    });
    return { adblock, pages, meta };
  }

  it("compila as listas na worker, bloqueia por categoria e respeita escudo/pausa", async () => {
    const dir = tempDir();
    const { adblock } = create(dir);
    expect(await adblock.update()).toBe(true);
    expect(fs.existsSync(path.join(dir, "adblock", "ads.bin"))).toBe(true);

    const page = "https://www.site.test/";
    const request = (url: string, resourceType = "script") => ({
      url,
      resourceType,
      pageUrl: page,
      sourceUrl: page,
      tabId: 7,
    });
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/x.js"))).toBe(true);
    expect(adblock.shouldBlock(request("https://rastreio.exemplo.test/p.gif", "image"))).toBe(true);
    expect(adblock.shouldBlock(request("https://site.test/app.js"))).toBe(false);
    // Documento principal nunca é bloqueado (a aba abriria em branco).
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/", "mainFrame"))).toBe(false);

    const info = adblock.pageInfo(7);
    expect(info.count).toBe(2);
    expect(info.trackers).toEqual([
      { host: "ads.exemplo.test", category: "Anúncios" },
      { host: "rastreio.exemplo.test", category: "Rastreadores" },
    ]);
    expect(adblock.statsInfo().today).toBe(2);
    // Filtro genérico por classe: casa pelas classes coletadas no DOM.
    expect(adblock.cosmeticCss(page)).not.toContain(".caixa-anuncio");
    expect(adblock.cosmeticCss(page, { classes: ["caixa-anuncio", "outra"] })).toContain(
      ".caixa-anuncio",
    );

    adblock.setConfig({ pausedHosts: ["site.test"] });
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/x.js"))).toBe(false);
    expect(adblock.cosmeticCss(page, { classes: ["caixa-anuncio"] })).toBe("");
    adblock.setConfig({ enabled: false, pausedHosts: [] });
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/x.js"))).toBe(false);
    adblock.setConfig({ enabled: true });
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/x.js"))).toBe(true);

    adblock.resetPage(7);
    expect(adblock.pageInfo(7).count).toBe(0);

    // Scriptlets do site, $redirect com substituto e login do Google liberado.
    const scriptlets = adblock.scriptletsFor(page);
    expect(scriptlets.main.join("")).toContain("window.__agzos = 1");
    // Mundo isolado, como no uBO (replace-node-text etc. esbarram nos Trusted Types).
    expect(scriptlets.isolated.join("")).toContain("agzosIsolado");
    expect(scriptlets.main.join("")).not.toContain("agzosIsolado");
    expect(adblock.scriptletsFor("https://outro.test/")).toEqual({ main: [], isolated: [] });
    expect(adblock.decide(request("https://cdn.test/substituto.js"))).toEqual({ cancel: true });
    expect(
      adblock.decide({
        url: "https://play.google.com/log?format=json",
        resourceType: "xhr",
        pageUrl: "https://accounts.google.com/v3/signin/identifier",
        sourceUrl: "https://accounts.google.com/v3/signin/identifier",
      }),
    ).toBeNull();
    expect(
      adblock.decide({
        url: "https://play.google.com/log?format=json",
        resourceType: "xhr",
        pageUrl: page,
        sourceUrl: page,
      }),
    ).toEqual({ cancel: true });
    // Globoplay: a Player API passa; o resto do que a regra da Globo pega segue bloqueado.
    const globoplay = "https://globoplay.globo.com/v/123/";
    const fromGlobo = (url: string) => ({
      url,
      resourceType: "script",
      pageUrl: globoplay,
      sourceUrl: globoplay,
    });
    const glb = "https://s3.glbimg.com/v1/AUTH_e1b09a2d222b4900a437a46914be81e5";
    expect(adblock.decide(fromGlobo(`${glb}/web/settings/stable/settings.min.js`))).toBeNull();
    expect(adblock.decide(fromGlobo(`${glb}/static/vendor/libs/comScore-JS-6.3.1.min.js`))).toEqual(
      { cancel: true },
    );
    expect(adblock.decide(fromGlobo("https://s.glbimg.com/x/settings.min.js"))).toEqual({
      cancel: true,
    });
    adblock.close();
  });

  it("boot seguinte carrega o motor do cache, sem baixar as listas", async () => {
    const dir = tempDir();
    const first = create(dir);
    await first.adblock.update();
    first.adblock.close();

    let fetched = 0;
    const second = adblockModule.createAdblock({
      userDataDir: dir,
      database: null,
      fetchText: async () => {
        fetched += 1;
        return "";
      },
      lists: { ads: ["ads.txt"], privacy: ["privacy.txt"], resources: "resources.json" },
      emitPage: () => {},
      emitStats: () => {},
    });
    second.start();
    expect(fetched).toBe(0);
    expect(second.statsInfo().ready).toBe(true);
    expect(
      second.shouldBlock({
        url: "https://ads.exemplo.test/x.js",
        resourceType: "script",
        pageUrl: "https://a.test/",
      }),
    ).toBe(true);
    second.close();
  });
});

describe("adblock.cjs (avisos de cookies, 5.4.0)", () => {
  const cookieLists: Record<string, string> = {
    "ads.txt": "||ads.exemplo.test^\n",
    "privacy.txt": "||rastreio.exemplo.test^\n",
    "cookies.txt":
      "||cmp.consentimento.test^\n##.aviso-cookies\nsite.test###banner-lgpd\n" +
      "||glbimg.com^*/settings.min.js\n||gstatic.com/consent^\n",
  };

  function create(userDataDir: string, fetched: string[] = []) {
    return adblockModule.createAdblock({
      userDataDir,
      database: null,
      fetchText: async (url: string) => {
        fetched.push(url);
        return cookieLists[url]!;
      },
      lists: { ads: ["ads.txt"], privacy: ["privacy.txt"], cookies: ["cookies.txt"] },
      emitPage: () => {},
      emitStats: () => {},
    });
  }

  const page = "https://www.site.test/";
  const request = (url: string, pageUrl = page) => ({
    url,
    resourceType: "script",
    pageUrl,
    sourceUrl: pageUrl,
  });

  it("prefs → config: nasce desligado e a flag desligada vence a opção", () => {
    expect(adblockModule.cookieConfigOf({}, true)).toEqual({ enabled: false, allowedHosts: [] });
    expect(
      adblockModule.cookieConfigOf(
        { cookieNotices: true, cookieNoticeHosts: ["a.test", "a.test", 3, ""] },
        true,
      ),
    ).toEqual({ enabled: true, allowedHosts: ["a.test"] });
    expect(adblockModule.cookieConfigOf({ cookieNotices: true }, false).enabled).toBe(false);
    expect(adblockModule.cookieConfigOf(null, true).enabled).toBe(false);
  });

  it("sem a opção não baixa a lista; ligada vale até com o escudo desligado", async () => {
    vendorReady();
    const fetched: string[] = [];
    const adblock = create(tempDir(), fetched);
    expect(await adblock.update()).toBe(true);
    expect(fetched).not.toContain("cookies.txt");
    expect(adblock.shouldBlock(request("https://cmp.consentimento.test/cmp.js"))).toBe(false);
    expect(adblock.cosmeticCss(page, { classes: ["aviso-cookies"] })).not.toContain(
      "aviso-cookies",
    );

    adblock.setConfig({ enabled: false, cookies: { enabled: true, allowedHosts: [] } });
    expect(await adblock.update()).toBe(true);
    expect(fetched).toContain("cookies.txt");
    // Escudo desligado: anúncio passa, aviso de cookie não.
    expect(adblock.shouldBlock(request("https://ads.exemplo.test/x.js"))).toBe(false);
    expect(adblock.shouldBlock(request("https://cmp.consentimento.test/cmp.js"))).toBe(true);
    expect(adblock.appliesTo(page)).toBe(true);
    const css = adblock.cosmeticCss(page, { classes: ["aviso-cookies"] });
    expect(css).toContain(".aviso-cookies");
    expect(css).toContain("#banner-lgpd");

    // Exceção por site.
    adblock.setConfig({ cookies: { allowedHosts: ["site.test"] } });
    expect(adblock.shouldBlock(request("https://cmp.consentimento.test/cmp.js"))).toBe(false);
    expect(adblock.cosmeticCss(page, { classes: ["aviso-cookies"] })).toBe("");
    expect(adblock.appliesTo(page)).toBe(false);
    adblock.setConfig({ cookies: { allowedHosts: [] } });

    // Login do Google e Player API da Globo nunca passam pelo motor de cookies.
    const signin = "https://accounts.google.com/v3/signin/identifier";
    expect(adblock.shouldBlock(request("https://cmp.consentimento.test/cmp.js", signin))).toBe(
      false,
    );
    expect(adblock.cosmeticCss(signin, { classes: ["aviso-cookies"] })).toBe("");
    expect(
      adblock.shouldBlock(request("https://www.gstatic.com/consent/x.js", "https://a.test/")),
    ).toBe(true);
    expect(adblock.shouldBlock(request("https://www.gstatic.com/consent/x.js", signin))).toBe(
      false,
    );
    const glb = "https://s3.glbimg.com/v1/AUTH_e1b09a2d222b4900a437a46914be81e5";
    expect(
      adblock.shouldBlock(
        request(`${glb}/web/settings/stable/settings.min.js`, "https://globoplay.globo.com/v/1/"),
      ),
    ).toBe(false);

    // Desligou: nada do motor de cookies vale.
    adblock.setConfig({ cookies: { enabled: false } });
    expect(adblock.shouldBlock(request("https://cmp.consentimento.test/cmp.js"))).toBe(false);
    adblock.close();
  });

  it("ligar depois do início compila só a lista de cookies", async () => {
    vendorReady();
    const dir = tempDir();
    const first = create(dir);
    await first.update();
    first.close();

    const fetched: string[] = [];
    const adblock = create(dir, fetched);
    adblock.start();
    expect(fetched).toEqual([]);
    adblock.setConfig({ cookies: { enabled: true } });
    await vi.waitFor(
      () => expect(adblock.shouldBlock(request("https://cmp.consentimento.test/a.js"))).toBe(true),
      { timeout: 20_000, interval: 50 },
    );
    expect(fetched).toEqual(["cookies.txt"]);
    expect(fs.existsSync(path.join(dir, "adblock", "cookies.bin"))).toBe(true);
    adblock.close();
  }, 30_000);
});

describe("empacotamento", () => {
  it("todo require local do main está em ELECTRON_FILES do build-all.sh", () => {
    const script = fs.readFileSync(path.join(root, "scripts/build-all.sh"), "utf8");
    const listed = new Set(
      script
        .match(/ELECTRON_FILES=\(([^)]*)\)/)![1]!
        .trim()
        .split(/\s+/),
    );
    const pending = ["main.cjs"];
    const seen = new Set<string>();
    while (pending.length) {
      const file = pending.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = fs.readFileSync(path.join(electronDir, file), "utf8");
      const locals = [
        ...source.matchAll(/require\(\s*"\.\/([\w.-]+)"\s*\)/g),
        ...source.matchAll(/path\.join\(__dirname,\s*"([\w.-]+\.cjs)"\)/g),
      ].map((match) => match[1]!);
      pending.push(...locals);
    }
    seen.add("preload.cjs");
    expect([...seen].filter((file) => !listed.has(file))).toEqual([]);
  });
});
