const {
  app,
  BrowserWindow,
  WebContentsView,
  Menu,
  session,
  clipboard,
  ClipboardItem,
  ipcMain,
  screen,
  shell,
  safeStorage,
  net,
  webContents,
  systemPreferences,
  dialog,
  desktopCapturer,
  nativeImage,
  nativeTheme,
  Notification,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { openDatabase } = require("./db.cjs");
const {
  createAdblock,
  listsFromEnv,
  COLLECT_DOM_SOURCE,
  AUTH_PATH_SOURCE,
  cookieConfigOf,
} = require("./adblock.cjs");
const { createDownloadManager, uniquePath } = require("./downloads.cjs");
const pageTheme = require("./page-theme.cjs");
const colorTools = require("./color-tools.cjs");
const pageCapture = require("./page-capture.cjs");
const { createPdfTools, safeFileName: safePdfName } = require("./pdf-tools.cjs");
// 5.0.3: Agzos Imagem (electron/image-studio.cjs): grants de imagem e o menu da página.
const imageStudio = require("./image-studio.cjs");
let imageStudioService = null;
// 5.4: exportar/importar temas (.agzostheme) pelos diálogos do main.
const themeShare = require("./theme-share.cjs");
const cookieEditor = require("./cookie-editor.cjs");
const {
  defaultTypeFolders,
  exportDownloads,
  parseDownloadsConfig,
  routeDownload,
} = require("./download-rules.cjs");
const { createWheelZoomGate, isZoomStep, nextZoom, zoomHostOf } = require("./zoom.cjs");
const {
  createPanelLog,
  isPanelLoginPage,
  loginReason,
  panelZoomKey,
  panelZoomStep,
  parsePanelZooms,
  unloadPanelPages,
} = require("./panel-session.cjs");
const {
  createPermissions,
  permissionTypesOf,
  checkTypesOf,
  requestOrigin,
  AUTO_ALLOWED,
} = require("./permissions.cjs");
const { fetchSuggestions } = require("./suggest.cjs");
const { createAgzosKey } = require("./agzos-key.cjs");
const passkeyGuard = require("./passkey-guard.cjs");
const { createKeyBiometrics, powershellArgs } = require("./key-biometrics.cjs");
const defaultBrowserRules = require("./default-browser.cjs");
const formIntel = require("./form-intel.cjs");
const closedWindows = require("./closed-windows.cjs");
const { createAutofillStore } = require("./autofill-store.cjs");
const { createUpdater, compareVersions, DEFAULT_FEED, MAC_CERT_SHA1 } = require("./updater.cjs");
const {
  createWindowStore,
  fitBounds,
  cascadeBounds,
  safeSession,
  validSession,
  STABLE_AFTER_MS,
} = require("./windows.cjs");
const { HOVER_CARD_HTML, cardBounds, metricRows } = require("./hover-card.cjs");
const { SWITCHER_HTML, switcherChoice, switcherBounds } = require("./switcher-layer.cjs");
const {
  createLayerView,
  sanitizeOverlay,
  pagePoint,
  wheelEvent,
  clickEvents,
  overlayDebugger,
} = require("./chrome-overlay.cjs");
const {
  CHECK_INTERVAL_MS,
  hibernateConfigOf,
  canHibernate,
  manualHibernateBlock,
  restorableHistory,
  EDITED_FORM_SOURCE,
} = require("./hibernate.cjs");
const { createGxControl, runSpeedTest } = require("./gx-control.cjs");
const tabMoves = require("./tab-moves.cjs");
const tabMenuGroups = require("./tab-menu-groups.cjs");
const { createAi, AGENT_PLAN_SYSTEM, parseAgentPlan } = require("./ai.cjs");
const { createAgzosSync } = require("./agzos-sync.cjs");
const { createTerminals, cwdReader, terminalKeepsBrowserKey } = require("./terminal.cjs");
const {
  cleanAliases,
  detectCommands,
  onPath,
  prepareAliases,
  sshArgs,
  sshBinary,
} = require("./terminal-launch.cjs");
const { createSecrets } = require("./terminal-secrets.cjs");
const { generateKey, keygenBinary, listKeys } = require("./ssh-keys.cjs");
const { applyGpuFlags, watchGpuCrashes, setGpuEnabled, gpuStatus } = require("./gpu-flags.cjs");
const { SESSION_ID_RE, orphanPartitionDirs, sessionIdsOf } = require("./session-tabs.cjs");
const focusTools = require("./focus.cjs");
const feedsLib = require("./feeds.cjs");
const pageWatchLib = require("./page-watch.cjs");
const pageWatchPage = require("./page-watch-page.cjs");
const { createPortsService } = require("./ports-service.cjs");
const { createTunnels, findCloudflared, looksLikeCloudflared } = require("./tunnel.cjs");
const ytdlp = require("./ytdlp.cjs");
const ytdlpQueueModule = require("./ytdlp-queue.cjs");
const flixLib = require("./flix.cjs");
// 5.0.3: respostas de vídeo/áudio por guia (plano B do yt-dlp), alimentadas pelo onHeadersReceived.
const ytdlpMedia = ytdlp.createMediaLog();
const { INSPECTOR_WORLD, inspectorSource } = require("./inspector.cjs");
const { READER_WORLD, cleanArticle, readerProbeSource, readerSource } = require("./reader.cjs");
const readerClean = require("./reader-clean.cjs");
// 5.6 (bloco Paywall, flag `paywall_bypass`): o Burlesco dentro do Agzos.
const paywall = require("./paywall.cjs");
const { createTranslateService, registerTranslateIpc } = require("./translate-service.cjs");
const { createNetCapture, sendRequest } = require("./scratchpad.cjs");
const { POPUP_MEASURE, createExtensions, popupPlacement } = require("./extensions.cjs");
const { isSafeHttps, readBodyLimited } = require("./crx.cjs");
const { createTooltip } = require("./tooltip.cjs");
const { captureFileName, imageFileName, isPngDataUrl } = require("./capture.cjs");
// 5.5 (bloco I): menu de imagem e visualizador com aviso na página.
const imageMenu = require("./image-menu.cjs");
const { probeCapabilities, versionKey } = require("./capabilities.cjs");
const {
  FLAG_NAMES,
  buildFlagsOf,
  parseFlagList,
  resolveFlags,
  withUserFlag,
} = require("./feature-flags.cjs");
const {
  cleanDockMap,
  createDevtoolsDocks,
  validRect: validDockRect,
  withDock,
} = require("./devtools-dock.cjs");
const {
  CLI_TOOLS,
  agentProgram,
  cleanToolIds,
  installProgram,
  unixInstallScript,
  windowsInstallLines,
  withCliPath,
} = require("./cli-install.cjs");
const {
  FILE_SCHEME,
  createSkill,
  findSkills,
  handleFileRequest,
  listDirectory,
  pathOfFileUrl,
  filesOfArgv,
  linuxBrowserDesktopEntry,
  urlForPath,
  urlsOfArgv,
  viewableUrl,
} = require("./files.cjs");
// 5.0.3: editor de texto e código (agzos://editor): leitura, gravação com allowlist por janela.
const editorFiles = require("./editor-files.cjs");
const editor = editorFiles.createEditorService();
// 5.1: biblioteca de vídeo/áudio (agzos-media://). O esquema precisa ser declarado antes do ready.
const media = require("./media-library.cjs");
media.registerMediaScheme(require("electron").protocol);
const {
  createPwaStore,
  icnsFromPngs,
  icoFromPngs,
  iconCandidates,
  hasManifestLink,
  installability,
  linuxDesktopEntry,
  macBundleFiles,
  parseManifest,
  pwaArgOf,
  recordFromCatalog,
  scopeContains,
  pwaIconFile,
  shortcutPaths,
  writeMacBundle,
} = require("./pwa.cjs");
const {
  appBundleOf,
  buildMacPwaApp,
  hostUserData,
  markerPathOf,
  needsRebuild,
  openArgOf,
  pwaMarker,
  readMarker,
} = require("./pwa-mac.cjs");
const winInstall = require("./win-install.cjs");
const pwaChrome = require("./pwa-chrome.cjs");
const { installSpatialNav } = require("./spatial-nav.cjs");
const displayPicker = require("./display-picker.cjs");
const httpAuth = require("./http-auth.cjs");
const videoWin = require("./video-window.cjs");
const clipboardImage = require("./clipboard-image.cjs");
const splash = require("./splash.cjs");
const {
  createAgzosAccount,
  DEFAULT_BASE_URL: ACCOUNT_BASE_URL,
  AVATAR_INPUT_MAX_BYTES,
} = require("./agzos-account.cjs");
const googleProfiles = require("./google-profiles.cjs");
const { createAgzosServices } = require("./agzos-services.cjs");
const { createRefreshThrottle, serviceForApp } = require("./agzos-services-rules.cjs");

const DUCK_AI_URL = "https://duck.ai/chat";
const PRIVATE_PARTITION = "agzos-anonima";
// Session Tabs (4.5): uma partição persistente por sessão ("persist:agzos-session-<id>").
const SESSION_PARTITION_PREFIX = "persist:agzos-session-";
const sessionTabSessions = new Set();
const HIDDEN_RECT = { x: 0, y: 0, width: 0, height: 0 };
// 5.3: panes no tiling de guias (o mesmo TILE_LIMIT de src/features/browser/tiling.ts).
const TILE_LIMIT = 9;

// Exceção não tratada no main vira log: o diálogo padrão do Electron é modal e, na
// saída do app, seguraria o processo aberto.
process.on("uncaughtException", (error) => {
  console.error("Agzos: erro inesperado no processo principal.", error);
});

// Identidade do app no Windows (agrupamento na barra de tarefas, notificações). O nome
// vem do productName do package.json do pacote; mudar o nome mudaria a pasta do perfil.
if (process.platform === "win32") app.setAppUserModelId("br.agzos.browser");

// Testes e2e isolam o perfil numa pasta temporária.
if (process.env.AGZOS_USER_DATA) app.setPath("userData", process.env.AGZOS_USER_DATA);

// 4.8.3: este processo é o .app de um PWA (clone do Agzos com o marcador agzos-pwa.json,
// ver pwa-mac.cjs)? Então roda em "modo app": perfil próprio dentro do perfil do
// navegador, só a janela do app, sai quando ela fecha. Fora do pacote, os testes apontam
// o marcador por AGZOS_TEST_PWA_HOST.
const pwaHost = (() => {
  const bundle =
    process.platform === "darwin" && app.isPackaged ? appBundleOf(process.execPath) : null;
  const file = bundle
    ? markerPathOf(bundle)
    : !app.isPackaged && process.env.AGZOS_TEST_PWA_HOST
      ? process.env.AGZOS_TEST_PWA_HOST
      : null;
  return file ? readMarker(file, fs) : null;
})();
if (pwaHost) {
  const dir = hostUserData(pwaHost.userData, pwaHost.id);
  // Login de antes (o app rodava dentro do navegador): a partição vem junto uma vez.
  const before = path.join(pwaHost.userData, "Partitions", `pwa-${pwaHost.id}`);
  const after = path.join(dir, "Partitions", `pwa-${pwaHost.id}`);
  try {
    if (!fs.existsSync(after) && fs.existsSync(before))
      fs.cpSync(before, after, { recursive: true });
  } catch (error) {
    console.error("Agzos: login anterior do app não copiado.", error?.message);
  }
  app.setPath("userData", dir);
}

// Aceleração de hardware (4.0): flags da GPU e do decode de vídeo antes do ready (depois
// dele o processo da GPU já subiu). Precisa do userData definido (estado em disco).
const gpuRunMode = applyGpuFlags(app);
watchGpuCrashes(app, gpuRunMode);

// Uma instância por perfil (4.1.1): o atalho de um PWA instalado ou um segundo clique no
// ícone chegam à instância aberta (second-instance) em vez de abrir outra com o mesmo
// banco. O lock é por userData (os e2e usam perfis próprios).
const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) app.exit(0);

// macOS: o Finder entrega arquivos por evento (inclusive antes do app ficar pronto).
const pendingSystemFiles = [];
app.on("open-file", (event, file) => {
  event.preventDefault();
  if (app.isReady()) openSystemFiles([file]);
  else pendingSystemFiles.push(file);
});
// 5.0.1: link http(s) entregue pelo macOS (Mail, Mensagens, "Abrir com" de um link); mesmo
// esquema do open-file: guardado até o app ficar pronto.
const pendingSystemUrls = [];
app.on("open-url", (event, url) => {
  event.preventDefault();
  if (app.isReady()) openSystemLinks([url]);
  else pendingSystemUrls.push(url);
});

// O mesmo vale para o atalho de um PWA instalado: o lock é adquirido aqui, no
// carregamento do módulo, mas o app só fica pronto bem depois (banco, janelas
// restauradas, extensões, Widevine). Um clique no ícone nesse meio-tempo chegava como
// "second-instance" sem nenhum ouvinte e se perdia em silêncio — o usuário clicava no app
// e acabava no navegador, que era o único sintoma visível. Registramos aqui e guardamos
// o argv até dar para abrir a janela do PWA (mesmo esquema do open-file acima).
const pendingSecondInstances = [];
let handleSecondInstance = null;
app.on("second-instance", (_event, argv, workingDirectory) => {
  if (handleSecondInstance) handleSecondInstance(argv, workingDirectory);
  else pendingSecondInstances.push([argv, workingDirectory]);
});

const isDevelopment = process.argv.some((argument) => argument.startsWith("--dev-url="));
const developmentUrl = process.argv
  .find((argument) => argument.startsWith("--dev-url="))
  ?.slice("--dev-url=".length);

/**
 * Estado de cada janela (1.7): a casca (renderer) e as guias dela. As guias têm id por
 * janela (o renderer de cada janela numera as suas); o main acha a janela pelo
 * event.sender de cada IPC e nunca guarda uma "janela principal".
 *
 * ctx = { window, key, session, views: Map<id, { view, hiddenSince }>, activeTabId,
 *         lastRect, panelOpen, fullscreenActive, crashed: Set, rejected: Set,
 *         failed: Map<id, falha>, hibernated: Map<id, histórico>, unresponsive: Set }
 */
const contexts = new Map();
// webContents.id de cada guia → { ctx, id }. Mover a guia de janela só troca esta entrada.
const tabOfContents = new Map();
// 4.8 (Fase 1): DevTools encaixado por guia (devtools-dock.cjs). A casca reserva a área e
// manda o retângulo (ctx.devtoolsRect); abrir, fechar e o lado sempre vêm dela, que sabe
// o lado gravado do workspace.
const devtoolsDocks = createDevtoolsDocks({
  WebContentsView,
  hiddenRect: HIDDEN_RECT,
  onChange: (contents, { open, side }) => {
    const where = tabOfContents.get(contents.id);
    if (!where) return;
    send(where.ctx, "agzos:devtools", { id: where.id, open, side });
    applyLayout(where.ctx);
  },
  // Modo dispositivo (modelo do Chrome): a guia vai para os bounds que o frontend pede,
  // por cima dele.
  onLayout: (contents) => {
    const where = tabOfContents.get(contents.id);
    if (!where || where.ctx.window.isDestroyed()) return;
    const entry = where.ctx.views.get(where.id);
    if (entry && devtoolsDocks.isDevice(contents) && videoWindow?.view !== entry.view) {
      where.ctx.window.contentView.addChildView(entry.view);
      raisePanelLayer(where.ctx);
    }
    applyLayout(where.ctx);
  },
  // F12 / Ctrl+Shift+I / Ctrl+Shift+J com o foco no próprio DevTools.
  onKey: (contents, action) => {
    // 5.0.3: F5 / Ctrl+F5 / Ctrl+Shift+R com o foco no DevTools recarregam a guia inspecionada.
    if (action === "reload" || action === "reload-hard") {
      void reloadTabContents(contents, { ignoreCache: action === "reload-hard" });
      return;
    }
    const where = tabOfContents.get(contents.id);
    if (where) send(where.ctx, "agzos:devtools-request", { id: where.id, action });
  },
});
// Popups (OAuth) → janela de onde saíram (atalhos, permissões).
const popupOwner = new WeakMap();
const pendingPermissions = new Map();
let lastFocused = null;
let permissionSeq = 0;
let database = null;
let adblock = null;
let downloads = null;
let permissions = null;
let updater = null;
let windowStore = null;
let quitting = false;
// Como a execução anterior terminou (aviso de restauração e modo seguro).
let startup = { unclean: false, early: false, restoredWindows: 0 };
let startupNoticeShown = false;
// Primeiro início depois de uma atualização: { from, to } (aviso "Atualizado com sucesso").
let updatedFrom = null;
// Testes encurtam o tempo da hibernação e o intervalo de verificação.
const HIBERNATE_OVERRIDE = { afterMs: Number(process.env.AGZOS_HIBERNATE_AFTER_MS) || undefined };
let hibernateConfig = hibernateConfigOf(null, HIBERNATE_OVERRIDE);
// Zoom das abas anônimas: vale na sessão, nunca vai para o disco.
const privateZoom = new Map();

// Identidade de Chrome estável: o Google rejeita login quando o user-agent ou os
// Client Hints denunciam Electron/app embutido, ou quando os dois não batem entre si.
const CHROME_VERSION = process.versions.chrome;
const CHROME_MAJOR = CHROME_VERSION.split(".")[0];

function chromePlatform() {
  if (process.platform === "darwin") {
    return {
      token: "Macintosh; Intel Mac OS X 10_15_7",
      name: "macOS",
      // O Chrome manda sempre três partes ("15.6.0").
      version: `${process.getSystemVersion()}.0.0`.split(".").slice(0, 3).join("."),
    };
  }
  if (process.platform === "win32") {
    const build = Number(process.getSystemVersion().split(".")[2] ?? 0);
    return {
      token: "Windows NT 10.0; Win64; x64",
      name: "Windows",
      version: build >= 22000 ? "15.0.0" : "10.0.0",
    };
  }
  return { token: "X11; Linux x86_64", name: "Linux", version: "" };
}

// Mesmo algoritmo de GREASE do Chromium, para as marcas saírem idênticas às do Chrome real.
function chromeBrands(version) {
  const seed = Number(CHROME_MAJOR);
  const chars = [" ", "(", ":", "-", ".", "/", ")", ";", "=", "?", "_"];
  const greaseVersion = ["8", "99", "24"][seed % 3];
  const orders = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];
  const order = orders[seed % 6];
  const list = [];
  list[order[0]] = {
    brand: `Not${chars[seed % 11]}A${chars[(seed + 1) % 11]}Brand`,
    version: version === CHROME_MAJOR ? greaseVersion : `${greaseVersion}.0.0.0`,
  };
  list[order[1]] = { brand: "Chromium", version };
  list[order[2]] = { brand: "Google Chrome", version };
  return list;
}

const PLATFORM = chromePlatform();
// Chrome real usa o UA reduzido (MAJOR.0.0.0); a versão completa só vai nos Client Hints.
const CLEAN_USER_AGENT = `Mozilla/5.0 (${PLATFORM.token}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_MAJOR}.0.0.0 Safari/537.36`;
const BRANDS = chromeBrands(CHROME_MAJOR);
const FULL_VERSION_LIST = chromeBrands(CHROME_VERSION);
const brandHeader = (list) =>
  list.map(({ brand, version }) => `"${brand}";v="${version}"`).join(", ");
const ARCHITECTURE = process.arch === "arm64" ? "arm" : "x86";
// O Electron não envia Client Hints; o Chrome manda estes em toda requisição HTTPS.
const LOW_ENTROPY_HINTS = {
  "sec-ch-ua": brandHeader(BRANDS),
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": `"${PLATFORM.name}"`,
};
// E estes só quando o site pede via Accept-CH (o accounts.google.com pede).
const HIGH_ENTROPY_HINTS = {
  "sec-ch-ua-arch": `"${ARCHITECTURE}"`,
  "sec-ch-ua-bitness": '"64"',
  "sec-ch-ua-full-version": `"${CHROME_VERSION}"`,
  "sec-ch-ua-full-version-list": brandHeader(FULL_VERSION_LIST),
  "sec-ch-ua-model": '""',
  "sec-ch-ua-platform-version": `"${PLATFORM.version}"`,
  "sec-ch-ua-wow64": "?0",
  "sec-ch-ua-form-factors": '"Desktop"',
};
const acceptedHints = new Map();

function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

function rememberAcceptedHints(details) {
  if (details.resourceType !== "mainFrame" || !details.url.startsWith("https://")) return;
  const header = Object.entries(details.responseHeaders ?? {}).find(
    ([key]) => key.toLowerCase() === "accept-ch",
  );
  if (!header) return;
  const names = header[1]
    .join(",")
    .split(",")
    .map((name) => name.trim().toLowerCase())
    .filter((name) => name in HIGH_ENTROPY_HINTS);
  const origin = originOf(details.url);
  if (origin) acceptedHints.set(origin, new Set(names));
}

function withClientHints(details) {
  const headers = details.requestHeaders;
  if (!details.url.startsWith("https://")) return headers;
  const keys = new Map(Object.keys(headers).map((key) => [key.toLowerCase(), key]));
  const set = (name, value) => {
    headers[keys.get(name) ?? name] = value;
  };
  for (const [name, value] of Object.entries(LOW_ENTROPY_HINTS)) set(name, value);
  for (const name of acceptedHints.get(originOf(details.url)) ?? []) {
    set(name, HIGH_ENTROPY_HINTS[name]);
  }
  // 5.6: cabeçalhos que o Burlesco troca nesta página (UOL serve a matéria completa para
  // o UA do iPhone). Vem por último para vencer o UA limpo do Agzos.
  const overrides = paywallHeaders(details);
  for (const override of overrides) set(override.name.toLowerCase(), override.value);
  return headers;
}

/** Cabeçalhos do `setRequestHeader` do Burlesco para este pedido (vazio quando não há). */
function paywallHeaders(details) {
  try {
    if (!featureFlags().paywall_bypass) return [];
    const contents = details.webContents;
    if (contents && contexts.has(contents.id)) return [];
    const alive = contents && !contents.isDestroyed();
    const pageUrl = (alive ? contents.getURL() : "") || details.frame?.url || details.referrer;
    if (!pageUrl) return [];
    return paywall.headerOverrides({ url: details.url, pageUrl }) ?? [];
  } catch {
    return [];
  }
}
const USER_AGENT_METADATA = {
  brands: BRANDS,
  fullVersionList: FULL_VERSION_LIST,
  platform: PLATFORM.name,
  platformVersion: PLATFORM.version,
  architecture: ARCHITECTURE,
  bitness: "64",
  model: "",
  mobile: false,
  wow64: false,
};

app.userAgentFallback = CLEAN_USER_AGENT;

// 5.6: o Burlesco (regras do github.com/burlesco/burlesco) dentro do pipeline. A ordem é
// a mesma do Burlesco: o bloqueio do paywall vem antes do adblock, porque o pedido que
// ele barra é o que carrega o script que fecharia o texto — e, barrado, nem chega a ser
// avaliado pelo adblock. A flag é lida a cada pedido (o build e a escolha do usuário
// mudam sem reiniciar o pipeline).
function paywallBlock(details) {
  try {
    if (!featureFlags().paywall_bypass) return null;
    const contents = details.webContents;
    if (contents && contexts.has(contents.id)) return null;
    const alive = contents && !contents.isDestroyed();
    let pageUrl = alive ? contents.getURL() : "";
    if (!pageUrl) pageUrl = details.frame?.url || details.referrer || "";
    if (!pageUrl) return null;
    return paywall.blockDecision({
      url: details.url,
      type: details.resourceType,
      pageUrl,
    });
  } catch {
    return null;
  }
}

// Adblock: decide cada requisição de página. A janela da casca (file://) nunca é filtrada.
function requestDecision(details) {
  const wall = paywallBlock(details);
  if (wall) return wall;
  if (!adblock) return null;
  try {
    const contents = details.webContents;
    if (contents && contexts.has(contents.id)) return null;
    const alive = contents && !contents.isDestroyed();
    let sourceUrl = details.referrer || "";
    try {
      if (details.frame?.url) sourceUrl = details.frame.url;
    } catch {
      // Frame já descartado: fica o referrer.
    }
    return adblock.decide({
      url: details.url,
      resourceType: details.resourceType,
      pageUrl: alive ? contents.getURL() : sourceUrl,
      sourceUrl,
      // O adblock conta por webContents (único entre janelas).
      tabId: alive && tabOfContents.has(contents.id) ? contents.id : undefined,
    });
  } catch {
    return null;
  }
}

// Navegar até um arquivo não troca a página (como no Chrome): avisa a casca para tirar a
// URL do download do histórico da aba; senão ela baixaria de novo ao restaurar a sessão.
function notifyDownloadNavigation(item, contents) {
  if (!contents || contents.isDestroyed() || !tabOfContents.has(contents.id)) return;
  const urls = item.getURLChain();
  // Ctrl+S na própria página: a página continua sendo essa URL.
  if (urls.includes(contents.getURL())) return;
  emitTab(contents, { type: "download-navigation", urls });
}

// 4.7: navegação principal que devolveu um PDF (a casca mostra o ícone do PDF Tools).
function rememberPdfFrame(details) {
  if (details.resourceType !== "mainFrame" || !details.webContentsId) return;
  const headers = details.responseHeaders ?? {};
  const type = Object.entries(headers).find(([name]) => name.toLowerCase() === "content-type");
  const value = String(type?.[1]?.[0] ?? "").toLowerCase();
  if (value.startsWith("application/pdf")) pdfFrames.set(details.webContentsId, details.url);
  else pdfFrames.delete(details.webContentsId);
}

// Pipeline de rede único por session. O Electron aceita UM listener por evento de
// webRequest: um segundo onBeforeSendHeaders/onHeadersReceived substituiria os Client
// Hints e quebraria o login do Google. Todo recurso novo entra nestas funções.
// Cobre toda session, inclusive a partição em memória das abas anônimas e
// requisições que não passam pela emulação da aba (service workers).
app.on("session-created", (ses) => {
  ses.setUserAgent(CLEAN_USER_AGENT);
  ses.webRequest.onBeforeRequest((details, callback) => {
    callback(requestDecision(details) ?? {});
  });
  ses.webRequest.onHeadersReceived((details, callback) => {
    rememberAcceptedHints(details);
    rememberPdfFrame(details);
    // 5.0.3: só registra o que é mídia (extensão ou content-type); não altera a resposta.
    ytdlpMedia.noteResponse(details);
    callback({});
  });
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    callback({ requestHeaders: withClientHints(details) });
  });
  ses.on("will-download", (event, item, contents) => {
    // 5.5.6: a view escondida do monitor de páginas nunca baixa arquivo.
    if (isWatchContents(contents)) {
      item.cancel();
      return;
    }
    downloads?.track(event, item, contents);
    notifyDownloadNavigation(item, contents);
  });
});

// Roda no mundo principal de cada página, antes dos scripts dela. O detector de
// "navegador não seguro" do Google recusa o login quando window.chrome vem sem
// app/csi/loadTimes (como no Electron) e quando Notification.permission nasce
// "granted"; aqui ficam iguais ao Chromium/Chrome. As funções se apresentam como nativas.
function chromePageShim(passkeyMode, passkeyDecision) {
  const native = new WeakSet();
  const originalToString = Function.prototype.toString;
  const toString = function toString() {
    return native.has(this)
      ? `function ${this.name}() { [native code] }`
      : originalToString.call(this);
  };
  native.add(toString);
  Function.prototype.toString = toString;
  const nativeFn = (name, impl) => {
    Object.defineProperty(impl, "name", { value: name });
    native.add(impl);
    return impl;
  };

  if (window.chrome && !("app" in window.chrome)) {
    const start = performance.timeOrigin / 1000;
    const navigation = () => performance.getEntriesByType("navigation")[0];
    window.chrome.app = {
      isInstalled: false,
      InstallState: {
        DISABLED: "disabled",
        INSTALLED: "installed",
        NOT_INSTALLED: "not_installed",
      },
      RunningState: { CANNOT_RUN: "cannot_run", READY_TO_RUN: "ready_to_run", RUNNING: "running" },
      getDetails: nativeFn("getDetails", () => null),
      getIsInstalled: nativeFn("getIsInstalled", () => false),
      installState: nativeFn("installState", (callback) => callback?.("not_installed")),
      runningState: nativeFn("runningState", () => "cannot_run"),
    };
    window.chrome.csi = nativeFn("csi", () => ({
      startE: Math.round(performance.timeOrigin),
      onloadT: Math.round(performance.timeOrigin + (navigation()?.domContentLoadedEventEnd ?? 0)),
      pageT: performance.now(),
      tran: 15,
    }));
    window.chrome.loadTimes = nativeFn("loadTimes", () => {
      const entry = navigation();
      const protocol = entry?.nextHopProtocol || "http/1.1";
      const multiplexed = protocol === "h2" || protocol === "h3";
      return {
        requestTime: start,
        startLoadTime: start,
        commitLoadTime: start + (entry?.responseStart ?? 0) / 1000,
        finishDocumentLoadTime: start + (entry?.domContentLoadedEventEnd ?? 0) / 1000,
        finishLoadTime: start + (entry?.loadEventEnd ?? 0) / 1000,
        firstPaintTime:
          start + (performance.getEntriesByName("first-paint")[0]?.startTime ?? 0) / 1000,
        firstPaintAfterLoadTime: 0,
        navigationType: "Other",
        wasFetchedViaSpdy: multiplexed,
        wasNpnNegotiated: multiplexed,
        npnNegotiatedProtocol: multiplexed ? protocol : "unknown",
        wasAlternateProtocolAvailable: false,
        connectionInfo: protocol,
      };
    });
  }

  if (typeof Notification !== "undefined" && Notification.permission === "granted") {
    Object.defineProperty(Notification, "permission", {
      get: nativeFn("get permission", () => "default"),
      configurable: true,
    });
  }

  // 5.1: guarda de passkeys. O Windows abre o Windows Hello / "chave de segurança" quando
  // a página chama WebAuthn, até sem clique (preenchimento condicional). A decisão vem de
  // passkeyDecision (electron/passkey-guard.cjs); credenciais que não são publicKey
  // (senha, federado) passam intactas, então o login com senha do Google segue igual.
  if (passkeyMode !== "allow" && typeof passkeyDecision === "function") {
    const denied = () =>
      new DOMException("The operation either timed out or was not allowed.", "NotAllowedError");
    const guardMethod = (target, method, kind) => {
      const original = target?.[method];
      if (typeof original !== "function") return;
      Object.defineProperty(target, method, {
        value: nativeFn(method, function () {
          const options = arguments[0];
          if (!options || typeof options !== "object" || !options.publicKey) {
            return original.apply(this, arguments);
          }
          const verdict = passkeyDecision(passkeyMode, {
            kind,
            conditional: options.mediation === "conditional",
            userActive: !!navigator.userActivation?.isActive,
          });
          return verdict === "pass" ? original.apply(this, arguments) : Promise.reject(denied());
        }),
        configurable: true,
        writable: true,
        enumerable: true,
      });
    };
    if (typeof CredentialsContainer !== "undefined") {
      guardMethod(CredentialsContainer.prototype, "get", "get");
      guardMethod(CredentialsContainer.prototype, "create", "create");
    }
    if (typeof PublicKeyCredential !== "undefined") {
      const guardProbe = (method, kind) => {
        const original = PublicKeyCredential[method];
        if (typeof original !== "function") return;
        Object.defineProperty(PublicKeyCredential, method, {
          value: nativeFn(method, function () {
            return passkeyDecision(passkeyMode, { kind }) === "false"
              ? Promise.resolve(false)
              : original.apply(this, arguments);
          }),
          configurable: true,
          writable: true,
          enumerable: true,
        });
      };
      guardProbe("isConditionalMediationAvailable", "conditional-probe");
      guardProbe("isUserVerifyingPlatformAuthenticatorAvailable", "uvpaa");
    }
  }
}

/** Fonte do shim para o modo de passkeys atual (a decisão vai junto, autocontida). */
function pageShimSource() {
  return `(${chromePageShim.toString()})(${JSON.stringify(passkeyMode)}, ${passkeyGuard.passkeyDecision.toString()});`;
}

// 5.6: código de página do Burlesco (siteStart/siteIdle do Site desta URL). Roda no mundo
// da página antes dos scripts dela, como o content script em document_start; `siteIdle`
// espera o DOMContentLoaded. Uma guia navega de um Site com regra para outro sem regra,
// então o script é trocado a cada documento — e o registro é por guia, não global.
const PAGE_CODE_WORLD_NAME = "agzos-paywall";
const paywallScripts = new WeakMap();

/** Fonte do código de página desta URL ("" quando a URL não tem Site com regra). */
function paywallPageSource(url) {
  try {
    if (!featureFlags().paywall_bypass) return "";
    return paywall.pageCode(url);
  } catch {
    return "";
  }
}

/** Registra o código de página do Site da URL antes do próximo documento desta guia. */
async function registerPaywallScript(contents, url) {
  if (contents.isDestroyed() || !contents.debugger.isAttached()) return;
  const previous = paywallScripts.get(contents) ?? { source: "", identifier: null };
  const source = paywallPageSource(url);
  if (source === previous.source) return;
  const remove = async () => {
    if (!previous.identifier) return;
    await contents.debugger
      .sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: previous.identifier })
      .catch(() => {});
  };
  if (!source) {
    paywallScripts.delete(contents);
    await remove();
    return;
  }
  const { identifier } = await contents.debugger
    .sendCommand("Page.addScriptToEvaluateOnNewDocument", {
      source: `(function () {\n${source}\n})();`,
      worldName: PAGE_CODE_WORLD_NAME,
      runImmediately: false,
    })
    .catch(() => ({ identifier: null }));
  if (!identifier) return;
  paywallScripts.set(contents, { source, identifier });
  // O documento já aberto não recebeu este script (só o próximo recebe).
  await remove();
}

// Passkeys (5.1): modo atual e id do script registrado em cada webContents, para
// trocá-lo quando a preferência muda.
let passkeyMode = "click";
const pageShimIds = new WeakMap();

function registerPageShim(contents) {
  contents.debugger
    .sendCommand("Page.addScriptToEvaluateOnNewDocument", {
      source: pageShimSource(),
      runImmediately: true,
    })
    .then(({ identifier }) => pageShimIds.set(contents, identifier))
    .catch(() => {});
}

/** Preferência `passkeys` mudou: o shim das guias abertas é trocado (vale nas próximas cargas). */
function setPasskeyMode(value) {
  const next = passkeyGuard.cleanPasskeyMode(value);
  if (next === passkeyMode) return;
  passkeyMode = next;
  for (const contents of webContents.getAllWebContents()) {
    const id = pageShimIds.get(contents);
    if (id === undefined || contents.isDestroyed() || !contents.debugger.isAttached()) continue;
    pageShimIds.delete(contents);
    contents.debugger
      .sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: id })
      .catch(() => {})
      .finally(() => {
        if (!contents.isDestroyed() && contents.debugger.isAttached()) registerPageShim(contents);
      });
  }
}

// Emulation.setUserAgentOverride alinha navigator.userAgent e navigator.userAgentData
// (inclusive getHighEntropyValues) antes de qualquer script da página rodar.
// Não aguardar os comandos: numa webContents que ainda não navegou eles só respondem
// depois da primeira navegação, e já valem para ela.
function applyChromeIdentity(contents) {
  contents.setUserAgent(CLEAN_USER_AGENT);
  try {
    if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
    // Sem o domínio Page habilitado, o Chromium aplica os scripts de
    // addScriptToEvaluateOnNewDocument só ao primeiro documento: numa recarga ou
    // navegação na mesma guia (google.com → accounts.google.com) window.chrome voltava
    // vazio e o Google recusava o login.
    contents.debugger.sendCommand("Page.enable").catch(() => {});
    contents.debugger
      .sendCommand("Emulation.setUserAgentOverride", {
        userAgent: CLEAN_USER_AGENT,
        userAgentMetadata: USER_AGENT_METADATA,
      })
      .catch(() => {});
    registerPageShim(contents);
  } catch {
    // Sem CDP ainda valem o UA limpo e os Client Hints injetados pela session.
  }
}

function isGoogleRejectedUrl(url) {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === "accounts.google.com" && /\/signin\/rejected\/?$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

function rejectedContinueUrl(url) {
  try {
    const target = new URL(url).searchParams.get("continue");
    if (target && /^https?:\/\//.test(target)) return target;
  } catch {
    // Cai no endereço padrão abaixo.
  }
  return "https://accounts.google.com/";
}

function send(ctx, channel, payload) {
  const window = ctx?.window;
  if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
}

/** Para todas as janelas (downloads, estatística do escudo, atualização). */
function broadcast(channel, payload, except = null) {
  for (const ctx of contexts.values()) if (ctx !== except) send(ctx, channel, payload);
}

/**
 * 5.3.0: a janela que fecha entre várias entra nas fechadas recentemente (seção
 * compartilhada `closedTabs`) e as outras janelas passam a vê-la. Perfis Google e janelas
 * sem site ficam de fora.
 */
function rememberClosedWindow(ctx) {
  if (!database || ctx.profile || ctx.closedRemembered) return;
  ctx.closedRemembered = true;
  const entry = closedWindows.closedWindowEntry(ctx.session);
  if (!entry) return;
  try {
    const closedTabs = closedWindows.withClosedEntry(database.loadState().closedTabs, entry);
    if (database.saveState({ closedTabs })) broadcast("agzos:state-sync", { closedTabs }, ctx);
  } catch {
    // Sem gravar: a janela só não aparece em "fechadas recentemente".
  }
}

function ctxOfEvent(event) {
  return contexts.get(event.sender.id) ?? null;
}

/** Janela dona de um webContents: a casca, uma guia ou um popup aberto por uma guia. */
function ownerCtx(contents) {
  if (!contents || contents.isDestroyed()) return lastFocused;
  return (
    contexts.get(contents.id) ??
    tabOfContents.get(contents.id)?.ctx ??
    popupOwner.get(contents) ??
    sidePanelOwner.get(contents.id) ??
    lastFocused
  );
}

/** Evento de uma guia para a casca da janela dela, com o id que a casca conhece. */
function emitTab(contents, payload) {
  const where = tabOfContents.get(contents.id);
  if (where) send(where.ctx, "agzos:tab-event", { ...payload, id: where.id });
}

/** 5.4: endereço do link sob o cursor para a barra de status (só texto, tamanho limitado). */
function statusLinkOf(url) {
  if (typeof url !== "string" || !url) return "";
  if (!/^(?:https?|file|mailto|ftp):/i.test(url)) return "";
  return url.slice(0, 2048);
}

function isWebUrl(url) {
  if (url.startsWith("view-source:")) return isWebUrl(url.slice("view-source:".length));
  return (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("file://") ||
    url.startsWith(`${FILE_SCHEME}:`) ||
    // 4.5: popup e opções de uma extensão carregada abrem numa guia.
    Boolean(extensions?.isExtensionUrl(url))
  );
}

function fullRect(ctx) {
  const [width, height] = ctx.window.getContentSize();
  return { x: 0, y: 0, width, height };
}

/**
 * Guias à vista na janela: a ativa, ou as de todos os panes da tela dividida (2.0) /
 * tiling (5.3). A hibernação e o GX Control contam essas como visíveis.
 */
function paneIds(ctx) {
  if (ctx.split && ctx.split.includes(ctx.activeTabId)) return ctx.split;
  return ctx.activeTabId === null ? [] : [ctx.activeTabId];
}

/** Área da guia na janela: a do pane dela na tela dividida, senão a da guia ativa. */
function rectOf(ctx, id) {
  if (ctx.split && ctx.split.includes(ctx.activeTabId)) return ctx.paneRects.get(id) ?? null;
  return ctx.lastRect;
}

/** A guia aparece por cima da casca (sem painel, tela de erro, crash ou login recusado). */
function isShown(ctx, id) {
  return (
    paneIds(ctx).includes(id) &&
    !ctx.panelOpen &&
    // 5.3: guia sendo arrastada para o tiling; a casca mostra onde ela vai cair.
    !ctx.tileDragging &&
    !(ctx.sidePanelExpanded && ctx.sidePanel) &&
    !ctx.covered.has(id) &&
    !ctx.crashed.has(id) &&
    !ctx.rejected.has(id) &&
    !ctx.failed.has(id)
  );
}

/**
 * Sai do modo tela cheia da página: a casca volta a mostrar barra lateral e toolbar e a
 * guia volta ao retângulo dela. Chamado pelo leave-html-full-screen e também pelos
 * caminhos em que ele não chega (no macOS, o vídeo indo para o PiP tira o elemento da
 * tela cheia sem esse evento): a janela saindo da tela cheia e a própria página avisando
 * que não tem mais elemento em tela cheia (agzos:page-fullscreen). Sem isso o
 * fullscreenActive ficava preso: a barra lateral sumia e a página cobria a janela toda.
 */
function leaveHtmlFullscreen(ctx) {
  if (!ctx.fullscreenActive || ctx.window.isDestroyed()) return;
  ctx.fullscreenActive = false;
  setTimeout(() => applyLayout(ctx), 50);
  send(ctx, "agzos:fullscreen", { active: false });
}

function applyLayout(ctx) {
  layoutSidePanels(ctx);
  layoutDevtools(ctx);
  if (ctx.fullscreenActive || ctx.window.isDestroyed()) return;
  const now = Date.now();
  const panes = paneIds(ctx);
  for (const [id, entry] of ctx.views) {
    // 4.9: a guia está na janela de vídeo; o tamanho dela é o daquela janela.
    if (videoWindow?.view === entry.view) continue;
    let rect = isShown(ctx, id) ? rectOf(ctx, id) : null;
    // 4.8: modo dispositivo do DevTools encaixado (fora da tela dividida).
    if (
      rect &&
      id === ctx.activeTabId &&
      paneIds(ctx).length <= 1 &&
      !entry.view.webContents.isDestroyed()
    ) {
      rect = devtoolsDocks.pageRect(entry.view.webContents, ctx.devtoolsRect, rect) ?? rect;
    }
    entry.view.setBounds(rect ?? HIDDEN_RECT);
    // Hibernação conta o tempo desde que a guia deixou de estar à vista.
    if (panes.includes(id)) {
      entry.hiddenSince = null;
      // GX Control: guia à vista sai da desaceleração de CPU.
      if (!entry.view.webContents.isDestroyed()) gxControl.visible(entry.view.webContents.id);
    } else entry.hiddenSince ??= now;
  }
}

// 4.8: "Abrir no DevTools" do cartão da mira. O mundo isolado não tem IPC: o pedido sai
// pelo console com um token por guia, que a página não vê (outro mundo) nem adivinha.
const inspectorTokens = new WeakMap();
const INSPECTOR_DEVTOOLS_PREFIX = "agzos-devtools:";

function inspectorDevtoolsToken(contents) {
  if (!featureFlags().devtools) return null;
  let token = inspectorTokens.get(contents);
  if (token) return token;
  token = require("node:crypto").randomBytes(16).toString("hex");
  inspectorTokens.set(contents, token);
  contents.on("console-message", (event) => {
    const message = String(event?.message ?? "");
    const prefix = `${INSPECTOR_DEVTOOLS_PREFIX}${token}:`;
    if (!message.startsWith(prefix)) return;
    const where = tabOfContents.get(contents.id);
    if (!where || !featureFlags().devtools) return;
    let point = null;
    try {
      point = JSON.parse(message.slice(prefix.length));
    } catch {
      return;
    }
    // Coordenadas CSS da página → pontos da view (zoom da guia).
    const zoom = contents.getZoomFactor();
    const x = Number.isFinite(point?.x) ? Math.round(point.x * zoom) : 0;
    const y = Number.isFinite(point?.y) ? Math.round(point.y * zoom) : 0;
    send(where.ctx, "agzos:devtools-request", { id: where.id, action: "inspect-at", x, y });
  });
  return token;
}

/** DevTools da guia ativa na área que a casca reservou; os das outras guias somem. */
function layoutDevtools(ctx) {
  if (ctx.window.isDestroyed()) return;
  const id = ctx.activeTabId;
  const visible =
    id !== null && !ctx.fullscreenActive && isShown(ctx, id) ? tabContents(ctx, id) : null;
  devtoolsDocks.layout(ctx.window, {
    visible,
    rect: ctx.devtoolsRect ?? null,
    // Modo dispositivo: o frontend cobre também a área da página (fora da tela dividida).
    pageRect: visible && paneIds(ctx).length <= 1 ? ctx.lastRect : null,
  });
}

/** Guia à vista cujo pane contém o ponto (coordenadas da janela). */
function paneAt(ctx, point) {
  for (const id of paneIds(ctx)) {
    if (!isShown(ctx, id)) continue;
    const contents = tabContents(ctx, id);
    const inside = contents && pagePoint(rectOf(ctx, id), point);
    if (inside) return { id, contents, point: inside };
  }
  return null;
}

function notifyTabState(contents) {
  const where = tabOfContents.get(contents.id);
  if (!where || contents.isDestroyed()) return;
  const { ctx, id } = where;
  // Preparação com about:blank (loadWithScriptlets): a casca continua mostrando o site.
  if (primingContents.has(contents)) return;
  ctx.crashed.delete(id);
  const url = contents.getURL();
  const rejected = isGoogleRejectedUrl(url);
  if (rejected !== ctx.rejected.has(id)) {
    if (rejected) ctx.rejected.add(id);
    else ctx.rejected.delete(id);
    applyLayout(ctx);
    send(ctx, "agzos:tab-event", {
      type: "login-rejected",
      id,
      rejected,
      continueUrl: rejected ? rejectedContinueUrl(url) : null,
    });
  }
  send(ctx, "agzos:tab-event", {
    type: "tab-updated",
    id,
    url,
    title: contents.getTitle(),
    canBack: contents.navigationHistory.canGoBack(),
    canForward: contents.navigationHistory.canGoForward(),
  });
}

/** Link aberto em nova guia na janela de onde ele saiu. */
function openInNewTab(contents, url) {
  // 4.5: a guia nova herda a sessão (anônima ou Session Tab) da guia de onde saiu.
  const from = tabOfContents.get(contents.id)?.id;
  send(
    ownerCtx(contents),
    "agzos:open-request",
    Number.isSafeInteger(from) ? { url, from } : { url },
  );
}

/** 5.3: "Abrir link em tile": a casca põe a guia nova como pane ao lado da de origem. */
function openInTile(contents, url) {
  const where = tabOfContents.get(contents.id);
  if (!where || !isWebUrl(url)) return;
  send(where.ctx, "agzos:open-request", { url, from: where.id, tile: true });
}

/** Download que abre o diálogo nativo "Salvar como" (Ctrl+S e menus "Salvar … como"). */
function saveAs(contents, url) {
  if (!isWebUrl(url) || url.startsWith("view-source:")) return;
  downloads?.askNext(contents);
  contents.downloadURL(url);
}

/**
 * "Salvar imagem já carregada" (4.5): os bytes do recurso que a página já tem (CDP
 * Page.getResourceContent). null quando o recurso não está mais na memória da página.
 */
async function loadedImageResource(contents, url) {
  if (contents.isDestroyed() || !/^https?:/.test(url)) return null;
  try {
    if (!contents.debugger.isAttached()) contents.debugger.attach("1.3");
    const tree = await contents.debugger.sendCommand("Page.getResourceTree");
    const frames = [];
    const walk = (node) => {
      if (!node) return;
      frames.push(node);
      for (const child of node.childFrames ?? []) walk(child);
    };
    walk(tree?.frameTree);
    const owner = frames.find((node) => node.resources?.some((item) => item.url === url));
    if (!owner) return null;
    const result = await contents.debugger.sendCommand("Page.getResourceContent", {
      frameId: owner.frame.id,
      url,
    });
    const resource = owner.resources?.find((item) => item.url === url);
    const buffer = Buffer.from(result.content, result.base64Encoded ? "base64" : "utf8");
    return buffer.length ? { buffer, mime: resource?.mimeType ?? "" } : null;
  } catch {
    return null;
  }
}

/**
 * 5.5: bytes de uma imagem blob: da página, lidos pelo preload do quadro de cima (o blob só
 * existe na origem da página). Resposta só do mesmo webContents, com limite e prazo.
 */
const pendingImageBlobs = new Map();
let imageBlobSeq = 0;
function pageImageBlob(contents, url) {
  return new Promise((resolve) => {
    if (contents.isDestroyed() || !/^blob:/i.test(url)) return resolve(null);
    const id = ++imageBlobSeq;
    const timer = setTimeout(() => {
      pendingImageBlobs.delete(id);
      resolve(null);
    }, 15000);
    pendingImageBlobs.set(id, { contentsId: contents.id, resolve, timer });
    contents.send("agzos:image-blob", { id, url });
  });
}

let imageActionsService = null;
/** Ações do menu de imagem e do visualizador (electron/image-menu.cjs). */
function imageActions() {
  if (imageActionsService) return imageActionsService;
  if (!downloads) return null;
  imageActionsService = imageMenu.createImageActions({
    dialog,
    clipboard,
    fs,
    shell,
    downloads,
    parentWindow: (contents) => {
      const ctx = ownerCtx(contents);
      return ctx && !ctx.window.isDestroyed() ? ctx.window : null;
    },
    imageFileName,
    saveDir: () => {
      const remembered = database?.getMeta("imageSaveDir");
      return typeof remembered === "string" && fs.existsSync(remembered)
        ? remembered
        : downloadsDir();
    },
    rememberDir: (dir) => database?.setMeta("imageSaveDir", dir),
    loadedResource: loadedImageResource,
    pageBlob: pageImageBlob,
    fileOfUrl: (url) =>
      url.startsWith(`${FILE_SCHEME}:`)
        ? pathOfFileUrl(url, fileToken())
        : imageMenu.pathOfFileUrl(url),
    isPrivate: (contents) => contents.session === privateSession(),
    studio: {
      editBytes: (contents, buffer, name) =>
        imageStudioService?.editBytes(contents, buffer, name) ?? { ok: false, error: "read" },
    },
  });
  return imageActionsService;
}

/** Itens do menu de contexto para a imagem sob o cursor (5.5: data: e blob: também). */
function imageMenuItems(contents, params) {
  const url = String(params.srcURL ?? "");
  const plan = imageMenu.imageMenuPlan(imageMenu.imageSourceKind(url));
  const run = (action) => () => void action().catch(() => {});
  const click = {
    open: () => openInNewTab(contents, url),
    save: run(() => imageActions().save(contents, url)),
    saveLoaded: run(() => imageActions().saveLoaded(contents, url)),
    copy: run(() => imageActions().copy(contents, params.x, params.y)),
    copyAddress: run(() => imageActions().copyAddress(contents, url)),
    edit: run(() => imageActions().edit(contents, url)),
  };
  return plan.map((id) => ({ label: imageMenu.MENU_LABELS[id], click: click[id] }));
}

/** "Copiar cor do pixel": 1×1 do compositor no ponto do clique; a casca copia no formato. */
async function copyPixelColor(contents, ctx, x, y) {
  try {
    const image = await contents.capturePage({
      x: Math.max(0, Math.round(x)),
      y: Math.max(0, Math.round(y)),
      width: 1,
      height: 1,
    });
    const bitmap = image.toBitmap();
    if (bitmap.length < 4) return;
    const hex = colorTools.hexOf(colorTools.rgbOfBitmap(bitmap));
    send(ctx, "agzos:color-action", { action: "copied", hex });
  } catch {
    // Página fechada.
  }
}

/**
 * 5.0.3: o que a página toca (plano B do yt-dlp): <video>/<audio> lidos no mundo isolado 4136
 * e as respostas de mídia da sessão. Só leitura; a página não é alterada.
 */
function ytdlpPageMedia(contents) {
  if (!contents || contents.isDestroyed()) return Promise.resolve([]);
  return Promise.resolve(
    contents.executeJavaScriptInIsolatedWorld(
      ytdlp.MEDIA_WORLD_ID,
      [{ code: ytdlp.MEDIA_PROBE_SOURCE }],
      false,
    ),
  )
    .catch(() => [])
    .then((dom) => {
      const fromDom = Array.isArray(dom)
        ? dom.map((item) => ({ url: item?.url, playing: item?.playing, source: "dom" }))
        : [];
      const fromNet = ytdlpMedia
        .list(contents.id)
        .map((item) => ({ url: item.url, kind: item.kind, at: item.at, source: "net" }));
      return [...fromDom, ...fromNet];
    });
}

/** 5.0: o que baixar no clique direito: o vídeo (endereço direto ou a própria página) ou o link. */
function ytdlpTargetOf(contents, params) {
  if (params.mediaType === "video") {
    return /^https?:\/\//i.test(params.srcURL ?? "") ? params.srcURL : contents.getURL();
  }
  return params.linkURL || "";
}

function buildPageContextMenu(contents, params) {
  const template = [];
  const canBack = contents.navigationHistory.canGoBack();
  const canForward = contents.navigationHistory.canGoForward();

  template.push(
    { label: "Voltar", enabled: canBack, click: () => contents.navigationHistory.goBack() },
    { label: "Avançar", enabled: canForward, click: () => contents.navigationHistory.goForward() },
    { label: "Recarregar", click: () => contents.reload() },
    { label: "Recarregar ignorando o cache", click: () => contents.reloadIgnoringCache() },
    { type: "separator" },
    {
      label: "Perguntar ao DuckDuckGo",
      click: () => {
        if (params.selectionText) clipboard.writeText(params.selectionText);
        openInNewTab(contents, DUCK_AI_URL);
      },
    },
    { type: "separator" },
    {
      label: "Salvar como…",
      accelerator: "CmdOrCtrl+S",
      click: () => saveAs(contents, contents.getURL()),
    },
    { label: "Imprimir…", accelerator: "CmdOrCtrl+P", click: () => contents.print() },
  );

  const editItems = [];
  if (params.selectionText) editItems.push({ label: "Copiar", click: () => contents.copy() });
  if (params.isEditable) {
    editItems.push({ label: "Colar", click: () => contents.paste() });
    editItems.push({
      label: "Selecionar tudo",
      accelerator: "CmdOrCtrl+A",
      click: () => contents.selectAll(),
    });
  }
  if (editItems.length) {
    template.push({ type: "separator" }, ...editItems);
  }

  if (params.linkURL) {
    template.push(
      { type: "separator" },
      { label: "Abrir link em nova guia", click: () => openInNewTab(contents, params.linkURL) },
      // 5.3: a guia nova entra como pane ao lado desta (tiling).
      ...(featureFlags().tab_tiling && tabOfContents.has(contents.id)
        ? [
            {
              label: "Abrir link em tile",
              enabled: isWebUrl(params.linkURL),
              click: () => openInTile(contents, params.linkURL),
            },
          ]
        : []),
      {
        label: "Abrir link em nova janela",
        enabled: isWebUrl(params.linkURL),
        click: () =>
          createWindow({
            near: ownerCtx(contents),
            session: tabSession({
              history: [{ title: params.linkURL, url: params.linkURL, kind: "page" }],
              index: 0,
            }),
          }),
      },
      { label: "Salvar link como…", click: () => saveAs(contents, params.linkURL) },
      { label: "Copiar endereço do link", click: () => clipboard.writeText(params.linkURL) },
    );
  }

  // 5.5: imagem logo depois do link (site, arquivo, data: e blob:), cada ação com aviso.
  if (params.mediaType === "image") {
    const imageItems = imageMenuItems(contents, params);
    if (imageItems.length) template.push({ type: "separator" }, ...imageItems);
  }

  if (params.mediaType === "video") {
    template.push(
      { type: "separator" },
      {
        label: "Picture-in-picture",
        accelerator: "CmdOrCtrl+Shift+P",
        click: () => void togglePictureInPicture(contents),
      },
    );
  }

  // 5.0: baixar o vídeo (ou o link) com o yt-dlp; a casca abre as opções de qualidade.
  const ytdlpTab = tabOfContents.get(contents.id);
  const ytdlpTarget = ytdlpTab && featureFlags().ytdlp ? ytdlpTargetOf(contents, params) : "";
  if (ytdlpTab && isWebUrl(ytdlpTarget)) {
    template.push(
      { type: "separator" },
      {
        label: "Baixar vídeo com yt-dlp",
        click: () =>
          send(ytdlpTab.ctx, "agzos:ytdlp-open", {
            tabId: ytdlpTab.id,
            url: ytdlpTarget,
            private: contents.session === privateSession(),
          }),
      },
      // 5.1: sem perguntar a qualidade (a da configuração): já, ou na fila.
      {
        label: "Baixar agora (yt-dlp)",
        click: () =>
          send(ytdlpTab.ctx, "agzos:ytdlp-quick", {
            tabId: ytdlpTab.id,
            url: ytdlpTarget,
            private: contents.session === privateSession(),
            mode: "now",
          }),
      },
      {
        label: "Adicionar à fila de downloads",
        click: () =>
          send(ytdlpTab.ctx, "agzos:ytdlp-quick", {
            tabId: ytdlpTab.id,
            url: ytdlpTarget,
            private: contents.session === privateSession(),
            mode: "queue",
          }),
      },
    );
  }

  // Enviar ao Flix: página, link ou vídeo sob o cursor, com os cookies do site.
  const flixTab = tabOfContents.get(contents.id);
  if (flixTab) {
    flixTargets.set(contents.id, { linkURL: params.linkURL, srcURL: params.srcURL });
    const flixReady = flixService().status().configured;
    const flixSend = (mode, linkUrl, srcUrl) => () =>
      void flixService().send({ mode, contents, linkUrl, srcUrl });
    const flixItem = (label, mode, linkUrl, srcUrl) =>
      flixReady
        ? { label, click: flixSend(mode, linkUrl, srcUrl) }
        : { label: `${label} (configure em Configurações > Ferramentas)`, enabled: false };
    const flixItems = [];
    if (isWebUrl(params.linkURL)) {
      flixItems.push(flixItem("Enviar link ao Flix", "link", params.linkURL, ""));
    }
    if (params.mediaType === "video") {
      flixItems.push(flixItem("Enviar vídeo ao Flix", "media", "", params.srcURL ?? ""));
    }
    if (!flixItems.length && isWebUrl(contents.getURL())) {
      flixItems.push(flixItem("Enviar página ao Flix", "page", "", ""));
    }
    if (flixItems.length) template.push({ type: "separator" }, ...flixItems);
  }

  // Tradução: trecho selecionado (bolha), o que foi escrito no campo e a página inteira.
  const translateTab = tabOfContents.get(contents.id);
  if (translateTab && isWebUrl(contents.getURL())) {
    const target = translateService().menuTarget().label;
    const translateAction = (payload) => {
      const rect = rectOf(translateTab.ctx, translateTab.id);
      send(translateTab.ctx, "agzos:translate-action", {
        tabId: translateTab.id,
        x: Math.round((rect?.x ?? 0) + params.x),
        y: Math.round((rect?.y ?? 0) + params.y),
        ...payload,
      });
    };
    const selection = String(params.selectionText ?? "").trim();
    const items = [];
    if (selection) {
      const snippet = selection.length > 24 ? `${selection.slice(0, 24).trimEnd()}…` : selection;
      items.push({
        label: `Traduzir “${snippet.replace(/\s+/g, " ")}” para ${target}`,
        click: () =>
          translateAction({
            action: "selection",
            text: selection.slice(0, 5000),
            editable: Boolean(params.isEditable),
          }),
      });
    }
    if (params.isEditable) {
      items.push({
        label: `Traduzir o que escrevi para ${target}`,
        click: () => translateAction({ action: "field" }),
      });
    } else if (!selection) {
      items.push({
        label: `Traduzir página para ${target}`,
        click: () => translateAction({ action: "page" }),
      });
    }
    if (items.length) template.push({ type: "separator" }, ...items);
  }

  // 4.5: ferramentas da página (mira, leitura, Scratchpad), pelos comandos da casca.
  const pageTab = tabOfContents.get(contents.id);
  if (pageTab && isWebUrl(contents.getURL())) {
    const shellAction = (action, label, accelerator) => ({
      label,
      ...(accelerator ? { accelerator } : {}),
      click: () => send(pageTab.ctx, "agzos:tabmenu-action", { action, tabId: pageTab.id }),
    });
    template.push(
      { type: "separator" },
      shellAction("page.inspect", "Mira de elemento (cores e Tailwind)", "CmdOrCtrl+Shift+C"),
      shellAction("page.reader", "Modo leitura", "CmdOrCtrl+Alt+R"),
      ...(featureFlags().reader_clean ? [shellAction("page.clean", "Página limpa")] : []),
      shellAction("scratchpad.capture", "Capturar requisições no Scratchpad"),
      // 4.7: ColorTools.
      {
        label: "Copiar cor do pixel",
        click: () => void copyPixelColor(contents, pageTab.ctx, params.x, params.y),
      },
      {
        label: "Analisar cores da página",
        click: () => send(pageTab.ctx, "agzos:color-action", { action: "analyze" }),
      },
      {
        label: "Abrir gerador de gradiente",
        click: () => send(pageTab.ctx, "agzos:color-action", { action: "gradient" }),
      },
    );
  }
  // 4.7: PDF Tools pelo link .pdf ou pela própria página em PDF.
  const pdfTarget =
    params.linkURL && /\.pdf(?:$|[?#])/i.test(params.linkURL) && isWebUrl(params.linkURL)
      ? params.linkURL
      : pageTab && pdfFrames.get(contents.id) === contents.getURL()
        ? contents.getURL()
        : null;
  if (pageTab && pdfTarget) {
    template.push(
      { type: "separator" },
      {
        label: "Abrir com PDF Tools",
        click: () => send(pageTab.ctx, "agzos:pdf-open", { url: pdfTarget, tabId: pageTab.id }),
      },
    );
  }

  template.push(
    { type: "separator" },
    {
      label: "Exibir código-fonte da página",
      accelerator: "CmdOrCtrl+U",
      click: () => openInNewTab(contents, `view-source:${contents.getURL()}`),
    },
  );

  // 4.8: "Inspecionar" abre o DevTools encaixado no elemento clicado (a casca escolhe o
  // lado gravado do workspace). Fora de uma guia, só em desenvolvimento.
  const inspectTab = tabOfContents.get(contents.id);
  if (inspectTab && featureFlags().devtools) {
    template.push({
      label: "Inspecionar",
      accelerator: "CmdOrCtrl+Shift+I",
      click: () =>
        send(inspectTab.ctx, "agzos:devtools-request", {
          id: inspectTab.id,
          action: "inspect-at",
          x: params.x,
          y: params.y,
        }),
    });
  } else if (isDevelopment) {
    template.push({ label: "Inspecionar", click: () => contents.openDevTools({ mode: "detach" }) });
  }

  return Menu.buildFromTemplate(template);
}

/** 5.4: personalizar a barra, barra de status e ocultar a interface (cada um com a flag). */
function shellUiItems(item) {
  const flags = featureFlags();
  const items = [];
  if (flags.toolbar_editor) items.push(item("ui.customize", "Personalizar barra de ferramentas…"));
  if (flags.status_bar) items.push(item("ui.statusbar", "Mostrar/ocultar barra de status"));
  // Sem accelerator: o atalho é configurável (Configurações → Atalhos, padrão Ctrl+F11).
  if (flags.auto_hide_ui) items.push(item("ui.autohide", "Ocultar/mostrar a interface"));
  return items.length ? [{ type: "separator" }, ...items] : [];
}

/** Texto vindo da casca para um item de menu (nome de grupo/workspace). */
function menuText(value, fallback) {
  const text = typeof value === "string" ? value.trim().slice(0, 40) : "";
  return text || fallback;
}

function buildTabContextMenu(ctx, context) {
  const { kind, tabId, pinned, muted, audio, hasClosed, orientation, url, tabCount, active } =
    context;
  const groups = Array.isArray(context.groups) ? context.groups.slice(0, 30) : [];
  const workspaces = Array.isArray(context.workspaces) ? context.workspaces.slice(0, 30) : [];
  const action = (id, label, options = {}) => ({
    label,
    ...options,
    click: () => send(ctx, "agzos:tabmenu-action", { action: id, tabId }),
  });
  const loaded = ctx.views.has(tabId);

  if (kind === "strip") {
    return Menu.buildFromTemplate([
      action("tab.new", "Nova guia", { accelerator: "CmdOrCtrl+T" }),
      action("window.new", "Nova janela", { accelerator: "CmdOrCtrl+N" }),
      action("tab.reopen-closed", "Reabrir guia fechada", {
        accelerator: "CmdOrCtrl+Shift+T",
        enabled: Boolean(hasClosed),
      }),
      { type: "separator" },
      action("palette.open", "Buscar comandos", { accelerator: "CmdOrCtrl+K" }),
      action("split.new", "Dividir tela (nova guia ao lado)", {
        accelerator: "CmdOrCtrl+Alt+Shift+S",
      }),
      action("workspaces.open", "Workspaces…"),
      action("workspace.new", "Novo workspace…"),
      action("sidepanels.toggle", "Mostrar/ocultar painéis laterais"),
      ...shellUiItems(action),
      { type: "separator" },
      orientation === "vertical"
        ? action("tabs.horizontal", "Mostrar guias horizontalmente")
        : action("tabs.vertical", "Mostrar guias verticalmente"),
    ]);
  }

  const items = [
    action("window.new", "Nova janela", { accelerator: "CmdOrCtrl+N" }),
    action("tab.new-right", "Nova guia à direita"),
    action("tab.reopen-closed", "Reabrir guia fechada", {
      accelerator: "CmdOrCtrl+Shift+T",
      enabled: Boolean(hasClosed),
    }),
    action("tab.duplicate", "Duplicar"),
    action("tab.move-to-window", "Mover para nova janela", { enabled: (tabCount ?? 1) > 1 }),
    { type: "separator" },
  ];
  const flags = featureFlags();
  // 5.5: grupos 2.0 (como no Comet) e renomear guia; regras em tab-menu-groups.cjs.
  const fromDescriptor = (item) =>
    item.type === "separator"
      ? item
      : item.submenu
        ? { label: item.label, submenu: item.submenu.map(fromDescriptor) }
        : action(item.id, item.label, {
            ...(item.accelerator ? { accelerator: item.accelerator } : {}),
            ...(item.enabled === false ? { enabled: false } : {}),
          });
  const v2Items = tabMenuGroups
    .groupMenuItems(
      {
        ...context,
        groups: groups.map((group) => ({
          id: Number(group?.id),
          title: menuText(group?.title, ""),
        })),
      },
      flags,
    )
    .map(fromDescriptor);
  if (flags.tab_groups_v2) {
    items.push(...v2Items);
  } else {
    // 2.0: grupos, tela dividida e workspaces.
    items.push(
      action("group.new", "Adicionar guia a novo grupo", { accelerator: "CmdOrCtrl+Shift+G" }),
    );
  }
  const otherGroups = flags.tab_groups_v2
    ? []
    : groups.filter((group) => group?.id !== context.groupId);
  if (otherGroups.length) {
    items.push({
      label: "Adicionar ao grupo",
      submenu: otherGroups.map((group) =>
        action(`group.add:${Number(group.id)}`, menuText(group.title, "Grupo sem nome")),
      ),
    });
  }
  const stack =
    context.stacks && context.stack && Number.isSafeInteger(context.stack.id)
      ? context.stack
      : null;
  if (Number.isSafeInteger(context.groupId) && !flags.tab_groups_v2) {
    items.push(action("group.leave", stack ? "Tirar da pilha" : "Remover do grupo"));
  }
  // Grupos antigos (flag desligada): só "Renomear guia", depois dos itens de grupo.
  if (!flags.tab_groups_v2 && v2Items.length) items.push({ type: "separator" }, ...v2Items);
  // 5.3: pilhas de guias (com os grupos 2.0 ligados, a casca manda stacks: false).
  if (context.stacks) {
    items.push(
      { type: "separator" },
      action("stack.create", "Empilhar guias selecionadas", {
        enabled: Number(context.stackCount) > 1,
      }),
    );
  }
  if (stack) {
    const stackWorkspaces = workspaces.filter((item) => item?.id !== context.workspaceId);
    items.push({
      label: `Pilha "${menuText(stack.title, "Pilha")}"`,
      submenu: [
        action("stack.rename", "Renomear pilha…"),
        action("stack.hibernate", "Hibernar pilha"),
        action("stack.move-to-window", "Mover pilha para nova janela"),
        ...(stackWorkspaces.length
          ? [
              {
                label: "Mover pilha para workspace",
                submenu: stackWorkspaces.map((item) =>
                  action(
                    `stack.workspace:${Number(item.id)}`,
                    `${menuText(item.icon, "").slice(0, 4)} ${menuText(item.name, "Workspace")}`.trim(),
                  ),
                ),
              },
            ]
          : []),
        { type: "separator" },
        action("stack.ungroup", "Desfazer pilha"),
        action("stack.close", "Fechar pilha"),
      ],
    });
  }
  items.push({ type: "separator" });
  if (context.inSplit) {
    items.push(action("split.swap", "Trocar os lados da tela dividida"));
    // 5.3: tira só este pane do tiling (a guia continua aberta).
    if (featureFlags().tab_tiling) items.push(action("tile.close-pane", "Fechar pane"));
    items.push(action("split.close", "Desfazer tela dividida"));
  } else if (!active) {
    items.push(action("split.with-tab", "Abrir em tela dividida com a guia atual"));
  } else {
    items.push(action("split.new", "Dividir tela (nova guia ao lado)"));
  }
  const otherWorkspaces = workspaces.filter((item) => item?.id !== context.workspaceId);
  items.push({
    label: "Mover para workspace",
    submenu: [
      ...otherWorkspaces.map((item) =>
        action(
          `workspace.move:${Number(item.id)}`,
          `${menuText(item.icon, "").slice(0, 4)} ${menuText(item.name, "Workspace")}`.trim(),
        ),
      ),
      ...(otherWorkspaces.length ? [{ type: "separator" }] : []),
      action("workspace.new", "Novo workspace…"),
    ],
  });
  items.push(
    { type: "separator" },
    action("tab.toggle-pin", tabMenuGroups.pinLabel(context, flags)),
    action("tab.hibernate", "Hibernar guia", { enabled: Boolean(loaded && !active) }),
    action("tabs.hibernate-others", "Hibernar outras guias", {
      enabled: [...ctx.views.keys()].some((id) => id !== tabId && id !== ctx.activeTabId),
    }),
  );
  if (audio || muted) {
    items.push(action("tab.toggle-mute", muted ? "Ativar som do site" : "Desativar som do site"));
  }
  // 5.5: volume da guia (0 % a 600 %), no painel da camada.
  if (featureFlags().volume_boost && loaded) items.push(action("tab.volume", "Volume da guia…"));
  items.push(
    { type: "separator" },
    action("tab.reload", "Recarregar", { accelerator: "CmdOrCtrl+R" }),
    action("tab.reload-hard", "Recarregar ignorando o cache"),
    {
      label: "Copiar endereço",
      enabled: Boolean(url),
      click: () => {
        if (url) clipboard.writeText(url);
      },
    },
    { type: "separator" },
    action("tab.close", "Fechar", { accelerator: "CmdOrCtrl+W" }),
    action("tab.close-others", "Fechar outras guias"),
    action("tab.close-right", "Fechar guias à direita"),
    action("tab.close-left", "Fechar guias à esquerda"),
    { type: "separator" },
    action("tabs.bookmark-all", "Adicionar todas as guias aos favoritos…", {
      accelerator: "CmdOrCtrl+Shift+D",
    }),
    { type: "separator" },
    orientation === "vertical"
      ? action("tabs.horizontal", "Mostrar guias horizontalmente")
      : action("tabs.vertical", "Mostrar guias verticalmente"),
  );
  return Menu.buildFromTemplate(items);
}

const wiredPermissionSessions = new WeakSet();
// Guias que receberam câmera/microfone: não hibernam (a chamada cairia).
const capturingContents = new WeakSet();

function noteMediaGrant(contents, types, allowed) {
  if (allowed && contents && types.some((type) => type === "camera" || type === "microphone")) {
    capturingContents.add(contents);
  }
}

const AV_TYPES = ["camera", "microphone"];
const osMediaDeniedShown = new Set();

/**
 * 4.8.5: no macOS o site liberado ainda precisa da câmera/microfone do sistema (TCC). Sem
 * pedir aqui, o Meet e afins ficavam sem vídeo. Negado no sistema: explica uma vez e
 * oferece abrir os Ajustes (o app não pode perguntar de novo).
 */
async function osMediaAccess(types, parent = null) {
  if (process.platform !== "darwin") return true;
  for (const type of AV_TYPES) {
    if (!types.includes(type)) continue;
    let status = "unknown";
    try {
      status = systemPreferences.getMediaAccessStatus(type);
      if (status === "granted") continue;
      if (status === "not-determined" && (await systemPreferences.askForMediaAccess(type))) {
        continue;
      }
    } catch {
      return false;
    }
    if (!osMediaDeniedShown.has(type)) {
      osMediaDeniedShown.add(type);
      const label = type === "camera" ? "câmera" : "microfone";
      const pane = type === "camera" ? "Privacy_Camera" : "Privacy_Microphone";
      const options = {
        type: "warning",
        buttons: ["Abrir Ajustes", "Agora não"],
        defaultId: 0,
        cancelId: 1,
        message: `O macOS bloqueou a ${label} para o Agzos.`,
        detail: `Libere em Ajustes do Sistema → Privacidade e Segurança → ${label === "câmera" ? "Câmera" : "Microfone"} e abra o app de novo.`,
      };
      const usable = parent && !parent.isDestroyed() ? parent : null;
      void (usable ? dialog.showMessageBox(usable, options) : dialog.showMessageBox(options)).then(
        ({ response }) => {
          if (response === 0) {
            void shell.openExternal(
              `x-apple.systempreferences:com.apple.preference.security?${pane}`,
            );
          }
        },
      );
    }
    return false;
  }
  return true;
}

/** Responde um pedido de permissão; câmera/microfone liberados passam pelo sistema antes. */
function answerPermission(contents, types, allow, callback, parent = null) {
  if (!allow || !types.some((type) => AV_TYPES.includes(type))) {
    noteMediaGrant(contents, types, Boolean(allow));
    callback(Boolean(allow));
    return;
  }
  void osMediaAccess(types, parent).then(
    (ok) => {
      noteMediaGrant(contents, types, ok);
      callback(ok);
    },
    () => callback(false),
  );
}

// --- 4.8.5: compartilhar tela (getDisplayMedia; ver display-picker.cjs) ---

const wiredDisplaySessions = new WeakSet();

/** Janela dona de um conteúdo: a do PWA, a da guia ou a que está em foco. */
function windowOfContents(contents) {
  if (contents && !contents.isDestroyed()) {
    const pwa = pwaWindowOfPage.get(contents);
    if (pwa && !pwa.isDestroyed()) return pwa;
    const ctx = tabOfContents.get(contents.id)?.ctx ?? null;
    if (ctx?.window && !ctx.window.isDestroyed()) return ctx.window;
    const owner = BrowserWindow.fromWebContents(contents);
    if (owner && !owner.isDestroyed()) return owner;
  }
  return BrowserWindow.getFocusedWindow();
}

/**
 * capturePage com nova tentativa: o compositor às vezes recusa a foto de uma guia que
 * acabou de pintar ("UnknownVizError") e aceita alguns quadros depois.
 */
async function capturePageRetry(contents, rect) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await (rect ? contents.capturePage(rect) : contents.capturePage());
    } catch (error) {
      if (attempt >= 3 || contents.isDestroyed()) throw error;
      await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
    }
  }
}

/** Foto do monitor `display` (pixels físicos) ou null. */
async function captureDisplay(display) {
  const sources = await desktopCapturer.getSources({
    types: ["screen"],
    thumbnailSize: colorTools.screenThumbnailSize(display),
    fetchWindowIcons: false,
  });
  const image = colorTools.screenSourceOf(sources, display)?.thumbnail;
  return image && !image.isEmpty() ? image : null;
}

let screenPicking = false;

/**
 * Conta-gotas da tela (ColorTools). Resolve com { r, g, b }, null (cancelou) ou
 * { error: "permission" | "capture" }. As janelas escondidas voltam em qualquer saída.
 */
async function pickScreenColor({ light }) {
  if (screenPicking) return null;
  // macOS: sem "Gravação de Tela" a foto viria só com o papel de parede.
  if (
    process.platform === "darwin" &&
    systemPreferences.getMediaAccessStatus("screen") === "denied"
  )
    return { error: "permission" };
  screenPicking = true;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const hidden = BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed() && win.isVisible() && !win.isMinimized(),
  );
  let picker = null;
  try {
    for (const win of hidden) win.hide();
    // O compositor do sistema leva uns quadros para tirar as janelas da tela.
    await new Promise((resolve) => setTimeout(resolve, 300));
    let image = null;
    try {
      image = await captureDisplay(display);
    } catch {
      image = null;
    }
    if (
      process.platform === "darwin" &&
      systemPreferences.getMediaAccessStatus("screen") !== "granted"
    )
      return { error: "permission" };
    if (!image) return { error: "capture" };
    const { x, y, width, height } = display.bounds;
    picker = new BrowserWindow({
      x,
      y,
      width,
      height,
      show: false,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      enableLargerThanScreen: true,
      backgroundColor: "#000000",
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    // Acima da barra de menus do macOS e da barra de tarefas do Windows.
    picker.setAlwaysOnTop(true, "screen-saver");
    const win = picker;
    return await colorTools.openColorPicker({
      window: win,
      bounds: { x: 0, y: 0, width, height },
      capture: async () => image,
      createView: () => createLayerView(WebContentsView),
      scaleFactor: display.scaleFactor,
      light,
      onReady: () => {
        win.setBounds({ x, y, width, height });
        win.show();
        if (process.platform === "darwin") app.focus({ steal: true });
        win.focus();
      },
    });
  } finally {
    if (picker && !picker.isDestroyed()) picker.destroy();
    for (const win of hidden) if (!win.isDestroyed()) win.show();
    screenPicking = false;
  }
}

/** Abre o seletor de telas e janelas; resolve com a fonte escolhida ou null. */
async function pickDisplaySource(parent) {
  const sources = await desktopCapturer.getSources({
    types: ["screen", "window"],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: false,
  });
  const ordered = displayPicker.orderSources(sources, "Compartilhar tela");
  if (!ordered.length) return null;
  const audio = process.platform === "win32";
  const payload = displayPicker.pickerPayload(
    ordered.map((source) => ({
      id: source.id,
      name: source.name,
      thumb: source.thumbnail?.isEmpty() ? "" : (source.thumbnail?.toDataURL() ?? ""),
    })),
    { audio },
  );
  const usable = parent && !parent.isDestroyed() ? parent : null;
  const picker = new BrowserWindow({
    width: 760,
    height: 540,
    minWidth: 420,
    minHeight: 320,
    title: "Compartilhar tela",
    ...(usable ? { parent: usable, modal: process.platform !== "darwin" } : {}),
    show: false,
    autoHideMenuBar: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      partition: "agzos-display-picker",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  picker.setMenuBarVisibility(false);
  const contents = picker.webContents;
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-navigate", (event) => event.preventDefault());
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
      if (!picker.isDestroyed()) picker.destroy();
    };
    contents.on("page-title-updated", (event, title) => {
      event.preventDefault();
      const answer = displayPicker.parsePick(title, ordered.length);
      if (answer === "cancel") finish(null);
      else if (answer) finish({ source: ordered[answer.index], audio: audio && answer.audio });
    });
    picker.on("closed", () => finish(null));
    contents.once("did-finish-load", () => {
      void contents
        .executeJavaScript(`window.render(${JSON.stringify(payload)})`)
        .then(() => !picker.isDestroyed() && picker.show())
        .catch(() => finish(null));
    });
    void contents
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(displayPicker.pickerHtml())}`)
      .catch(() => finish(null));
  });
}

/** Diálogo do login HTTP (http-auth.cjs); resolve com a resposta crua ou null. */
function askHttpLogin(contents, payload) {
  const parent = windowOfContents(contents);
  const usable = parent && !parent.isDestroyed() ? parent : null;
  const dialogWindow = new BrowserWindow({
    width: 420,
    height: 350,
    useContentSize: true,
    title: "Fazer login",
    ...(usable ? { parent: usable, modal: process.platform !== "darwin" } : {}),
    show: false,
    autoHideMenuBar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      partition: "agzos-http-auth",
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  dialogWindow.setMenuBarVisibility(false);
  const page = dialogWindow.webContents;
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("will-navigate", (event) => event.preventDefault());
  return new Promise((resolve) => {
    let done = false;
    const cancel = () => finish(null);
    // Outra navegação ou guia fechada: o pedido não vale mais.
    const onNavigation = (details) => {
      if (details.isMainFrame && !details.isSameDocument) cancel();
    };
    const finish = (value) => {
      if (done) return;
      done = true;
      if (!contents.isDestroyed()) {
        contents.off("destroyed", cancel);
        contents.off("did-start-navigation", onNavigation);
      }
      resolve(value);
      if (!dialogWindow.isDestroyed()) dialogWindow.destroy();
    };
    contents.once("destroyed", cancel);
    contents.on("did-start-navigation", onNavigation);
    dialogWindow.on("closed", cancel);
    page.once("did-finish-load", () => {
      dialogWindow.show();
      page.focus();
      void page
        .executeJavaScript(`window.ask(${JSON.stringify(payload)})`)
        .then(finish)
        .catch(cancel);
    });
    void page
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(httpAuth.dialogHtml())}`)
      .catch(cancel);
  });
}

/**
 * getDisplayMedia nas guias e nos PWAs. No macOS 15+ vale o seletor do sistema (que também
 * dá o áudio); nos outros, o seletor do Agzos. No Windows o áudio do sistema vai junto
 * (loopback) quando o site pede e o usuário deixa marcado.
 */
function wireDisplayCapture(ses) {
  if (wiredDisplaySessions.has(ses)) return;
  wiredDisplaySessions.add(ses);
  ses.setDisplayMediaRequestHandler(
    (request, callback) => {
      let contents = null;
      try {
        contents = request.frame ? webContents.fromFrame(request.frame) : null;
      } catch {
        contents = null;
      }
      if (!request.videoRequested) {
        callback({});
        return;
      }
      void pickDisplaySource(windowOfContents(contents)).then(
        (chosen) => {
          if (!chosen) {
            callback({});
            return;
          }
          callback({
            video: chosen.source,
            ...(chosen.audio && request.audioRequested ? { audio: "loopback" } : {}),
          });
        },
        (error) => {
          console.error("Agzos: compartilhar tela falhou.", error);
          callback({});
        },
      );
    },
    { useSystemPicker: process.platform === "darwin" },
  );
}

// Permissões por site (electron/permissions.cjs): decisão salva responde sozinha; sem
// decisão, a casca pergunta (barra de permissão) e "Lembrar" grava no SQLite.
function wirePermissions(ses) {
  if (wiredPermissionSessions.has(ses)) return;
  wiredPermissionSessions.add(ses);
  wireDisplayCapture(ses);
  const isPrivate = () => ses === privateSession();
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (isWatchContents(contents)) {
      callback(false);
      return;
    }
    // Modo voz do terminal (4.1): o microfone para a própria interface do Agzos (casca ou
    // terminal flutuante), nunca para páginas.
    if (isAppInterface(contents) && permission === "media") {
      // Prévia de artifact (4.1.3) é um iframe na casca: microfone só para o quadro principal.
      if (details?.isMainFrame === false) {
        callback(false);
        return;
      }
      const media = details?.mediaTypes ?? [];
      callback(media.length > 0 && media.every((type) => type === "audio"));
      return;
    }
    const types = permissionTypesOf(permission, details);
    if (!types) {
      callback(AUTO_ALLOWED.includes(permission));
      return;
    }
    const origin = requestOrigin(details);
    const decision = permissions ? permissions.decide(origin, types, isPrivate()) : null;
    if (decision !== null || !origin) {
      answerPermission(contents, types, Boolean(decision), callback, windowOfContents(contents));
      return;
    }
    const id = `perm-${++permissionSeq}`;
    pendingPermissions.set(id, { callback, origin, types, isPrivate: isPrivate(), contents });
    // A pergunta aparece na janela da guia (ou do popup) que pediu.
    send(ownerCtx(contents), "agzos:permission-request", {
      id,
      origin,
      types,
      mediaTypes: details.mediaTypes ?? [],
    });
  });
  // Só o bloqueio explícito muda o check (ver o comentário em permissions.cjs).
  ses.setPermissionCheckHandler((checkContents, permission, requestingOrigin, details) => {
    if (isWatchContents(checkContents)) return false;
    const types = checkTypesOf(permission, details);
    if (!types || !permissions) return true;
    const origin = requestOrigin({ ...details, requestingOrigin });
    return !permissions.blocked(origin, types, isPrivate());
  });
}

// --- Histórico (nunca da aba anônima; ver db.cjs). ---

function recordVisit(contents, url, { sameDocument = false } = {}) {
  // O about:blank da preparação dos scriptlets fica de fora pelo filtro de http(s).
  if (!database || isPrivateContents(contents) || !/^https?:\/\//i.test(url)) return;
  try {
    const title = contents.getTitle();
    // No pushState o título ainda é o da página anterior: o page-title-updated corrige.
    const usable = !sameDocument && title && title !== url && !url.endsWith(title) ? title : "";
    database.addVisit({ url, title: usable });
  } catch (error) {
    console.error("Agzos: não foi possível registrar a visita.", error);
  }
}

function historyCall(work, fallback) {
  if (!database) return fallback;
  try {
    return work(database);
  } catch (error) {
    console.error("Agzos: erro no histórico.", error);
    return fallback;
  }
}

/** Menu nativo genérico (pastas da barra de favoritos, menu de um favorito). */
function menuTemplateOf(items, depth = 0) {
  if (!Array.isArray(items) || depth > 8) return [];
  return items.slice(0, 500).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    if (item.separator) return [{ type: "separator" }];
    const label = String(item.label ?? "").slice(0, 120) || "—";
    if (Array.isArray(item.children)) {
      const submenu = menuTemplateOf(item.children, depth + 1);
      return [
        { label, submenu: submenu.length ? submenu : [{ label: "(vazia)", enabled: false }] },
      ];
    }
    return [{ label, id: String(item.id ?? ""), enabled: item.enabled !== false }];
  });
}

function activeViewEntry(ctx) {
  return ctx?.activeTabId != null ? (ctx.views.get(ctx.activeTabId) ?? null) : null;
}

function handlePageShortcut(ctx, input, event) {
  const meta = input.control || input.meta;
  if (!meta || input.shift || input.alt) return false;
  const key = input.key.toLowerCase();
  const entry = activeViewEntry(ctx);
  if (!entry) return false;
  const contents = entry.view.webContents;
  if (key === "s") {
    event.preventDefault();
    saveAs(contents, contents.getURL());
    return true;
  }
  if (key === "p") {
    event.preventDefault();
    contents.print();
    return true;
  }
  if (key === "u") {
    event.preventDefault();
    const url = contents.getURL();
    if (isWebUrl(url)) openInNewTab(contents, `view-source:${url}`);
    return true;
  }
  return false;
}

// Atalhos que saem da página (ou da casca) para o registro de comandos do renderer.
// Espelha src/features/browser/commands.ts; commands.test.ts confere que não falta nenhum.
const FORWARDED_SHORTCUTS = new Set([
  "mod+t",
  "mod+o",
  "mod+n",
  "mod+w",
  "mod+r",
  "mod+l",
  "mod+k",
  "mod+d",
  "mod+f",
  "mod+j",
  "mod+h",
  "mod+y",
  "mod+shift+o",
  "mod+shift+b",
  "mod+shift+t",
  "mod+shift+p",
  "mod+,",
  "mod+shift+pageup",
  "mod+shift+pagedown",
  "mod+shift+d",
  "mod+shift+n",
  "mod+shift+r",
  // 4.5: Session Tab, mira de elemento, captura, modo leitura e notas.
  "mod+alt+n",
  "mod+shift+c",
  "mod+shift+s",
  // 4.9.7: captura da página inteira.
  "mod+alt+shift+f",
  "mod+alt+r",
  // 5.0.3: Agzos Imagem.
  "mod+alt+i",
  // 5.3: Modo pausa (Foco).
  "mod+alt+shift+p",
  "mod+shift+m",
  "mod+tab",
  "mod+shift+tab",
  "mod+pagedown",
  "mod+pageup",
  "mod+1",
  "mod+2",
  "mod+3",
  "mod+4",
  "mod+5",
  "mod+6",
  "mod+7",
  "mod+8",
  "mod+9",
  "mod+[",
  "mod+]",
  "mod+shift+g",
  "mod+shift+a",
  "mod+alt+t",
  "mod+alt+shift+s",
  "mod+alt+arrowup",
  "mod+alt+arrowdown",
  // 5.3: foco entre os panes do tiling.
  "mod+alt+shift+arrowleft",
  "mod+alt+shift+arrowright",
  "mod+alt+shift+arrowup",
  "mod+alt+shift+arrowdown",
  "alt+arrowleft",
  "alt+arrowright",
  "mod+=",
  "mod++",
  "mod+shift+=",
  "mod+shift++",
  "mod+-",
  "mod+0",
  "f5",
  "shift+f5",
  "mod+f5",
  "f11",
  // 4.8: DevTools (F12, Ctrl+Shift+I) e Console (Ctrl+Shift+J).
  "f12",
  "mod+shift+i",
  "mod+shift+j",
]);

// Com Ctrl, alguns teclados/layouts do Windows entregam um caractere de controle (ou
// nada) em `key`; aí vale a tecla física (`code`: KeyO → "o", Digit1 → "1").
function shortcutKey(input) {
  const key = String(input.key ?? "");
  if (key.length > 1 || /^[\x21-\x7e]$/.test(key)) return key.toLowerCase();
  const code = /^(?:Key([A-Z])|Digit(\d))$/.exec(String(input.code ?? ""));
  return code ? (code[1] ?? code[2]).toLowerCase() : key.toLowerCase();
}

function shortcutCombo(input) {
  const parts = [];
  if (input.control || input.meta) parts.push("mod");
  if (input.alt) parts.push("alt");
  if (input.shift) parts.push("shift");
  parts.push(shortcutKey(input));
  return parts.join("+");
}

// Ctrl+Tab: o seletor confirma ao soltar o Ctrl, então o keyup do Ctrl precisa chegar.
// Duas regras do Chromium atrapalhavam:
// 1. Tecla consumida pelo navegador (preventDefault no before-input-event) faz o
//    Chromium descartar os eventos seguintes daquela superfície até o próximo keydown
//    (RenderWidgetHostImpl::suppress_events_until_keydown_). O keyup do Tab e o do Ctrl
//    sumiam. Só funcionava quando o Windows repetia o keydown do Ctrl segurado (~0,5 s),
//    por isso "às vezes funciona, às vezes não". Depois do Ctrl+Tab consumido, a mesma
//    superfície recebe um keydown do Ctrl (que está apertado): a supressão acaba e o
//    soltar chega.
// 2. Com o foco na página, o foco fica nela e o seletor aparece numa camada por cima
//    (switcher-layer.cjs): apertar e soltar acontecem na mesma superfície.
const SWITCHER_COMBOS = new Set(["mod+tab", "mod+shift+tab"]);
// Com o seletor aberto e o foco na página, estas teclas vão para o seletor, não para ela.
const SWITCHER_KEYS = new Set([
  "Enter",
  "Escape",
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
]);

/** Tira a supressão de teclas do Chromium depois de um Ctrl+Tab consumido (ver acima). */
function releaseKeySuppression(contents, input) {
  // Depois do handler: a supressão é ligada quando ele devolve "consumido".
  setImmediate(() => {
    if (contents.isDestroyed()) return;
    const modifiers = [input.control && "control", input.meta && "meta"].filter(Boolean);
    contents.sendInputEvent({
      type: "keyDown",
      keyCode: input.meta ? "Meta" : "Control",
      modifiers,
    });
  });
}

// 4.7: atalhos configuráveis dos recursos (ColorTools, PDF Tools, tema da página), que a
// casca manda pelas preferências. Só combos com modificador.
let extraShortcuts = new Set();
const EXTRA_COMBO =
  /^(?:(?:mod|alt|shift)\+){1,3}[a-z0-9[\];',./`=-]$|^(?:(?:mod|alt|shift)\+){1,3}f(?:[1-9]|1[0-2])$/;

function forwardAppShortcut(ctx, input, event, { page = false, contents = null } = {}) {
  if (input.type !== "keyDown" || !ctx) return false;
  const combo = shortcutCombo(input);
  if (!FORWARDED_SHORTCUTS.has(combo) && !extraShortcuts.has(combo)) return false;
  // No Mac o ⌘H é "Ocultar Agzos Browser" (a barra de menus trata; histórico é ⌘Y).
  if (process.platform === "darwin" && combo === "mod+h" && input.meta) return false;
  event.preventDefault();
  if (SWITCHER_COMBOS.has(combo) && contents) releaseKeySuppression(contents, input);
  const layer = page && SWITCHER_COMBOS.has(combo);
  if (!layer && !ctx.window.isDestroyed()) ctx.window.webContents.focus();
  send(ctx, "agzos:hotkey", {
    // A casca desenha o seletor na camada (a página continua à vista e com o foco).
    layer,
    // 5.3: tecla vinda da página. A casca só troca Ctrl+N por "conversa nova" quando o
    // foco está mesmo no Agzos AI; com o foco na página, o foco da casca que volta não conta.
    fromPage: Boolean(page),
    key: shortcutKey(input),
    shift: Boolean(input.shift),
    alt: Boolean(input.alt),
    meta: Boolean(input.meta),
    ctrl: Boolean(input.control),
  });
  return true;
}

function wireShortcuts(contents, { page = false, zoom = null } = {}) {
  contents.on("before-input-event", (event, input) => {
    // Painel lateral (3.1.1): Ctrl +/−/0 mudam o zoom dele, não o da guia ativa.
    const zoomDirection = zoom ? panelZoomKey(input) : null;
    if (zoomDirection !== null) {
      event.preventDefault();
      zoom(zoomDirection);
      return;
    }
    // A janela é resolvida a cada tecla: a guia pode ter mudado de janela.
    const ctx = ownerCtx(contents);
    // Soltar o Ctrl/⌘ confirma o seletor do Ctrl+Tab, onde quer que esteja o foco.
    if (input.type === "keyUp" && (input.key === "Control" || input.key === "Meta")) {
      send(ctx, "agzos:modifier-up", { key: input.key });
      return;
    }
    if (input.type !== "keyDown") return;
    // Terminal (4.0) com o foco: Ctrl+W, Ctrl+R, Ctrl+L… são do shell, não do navegador.
    if (
      ctx?.terminalFocused &&
      contents === ctx.window.webContents &&
      !terminalKeepsBrowserKey(shortcutCombo(input), {
        mac: process.platform === "darwin",
        meta: Boolean(input.meta),
      })
    ) {
      return;
    }
    if (page && ctx?.switcherOpen && SWITCHER_KEYS.has(input.key)) {
      event.preventDefault();
      send(ctx, "agzos:switcher-key", { key: input.key });
      return;
    }
    // Esc com foco na página para o carregamento (e segue para a página, como no Chrome).
    if (page && input.key === "Escape" && contents.isLoading()) contents.stop();
    if (handlePageShortcut(ctx, input, event)) return;
    forwardAppShortcut(ctx, input, event, { page, contents });
  });
}

// Como no Chrome: window.open com features (width/height…) vira popup de verdade,
// mantendo window.opener e a mesma session — é o que os fluxos OAuth ("Fazer login
// com Google", Apple, Microsoft…) precisam para devolver o resultado à página de origem.
// O resto abre como nova guia.
function wirePopups(contents) {
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (disposition === "new-window") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: { autoHideMenuBar: true, backgroundColor: "#FFFFFF" },
      };
    }
    if (isWebUrl(url)) openInNewTab(contents, url);
    return { action: "deny" };
  });
  contents.on("did-create-window", (child) => {
    const popup = child.webContents;
    const owner = ownerCtx(contents);
    if (owner) popupOwner.set(popup, owner);
    wirePopups(popup);
    wireShortcuts(popup);
  });
}

const COSMETIC_WORLD_ID = 1717;

/** CSS de ocultação do adblock. `base` na 1ª passada (dom-ready); depois só regras do DOM. */
async function applyCosmetics(contents, base) {
  if (!adblock || contents.isDestroyed()) return;
  const url = contents.getURL();
  // Login, site pausado ou escudo desligado: a página fica intocada (nem leitura do DOM).
  if (!/^https?:\/\//.test(url) || !adblock.appliesTo(url)) return;
  let dom = null;
  try {
    dom = await contents.executeJavaScriptInIsolatedWorld(COSMETIC_WORLD_ID, [
      { code: COLLECT_DOM_SOURCE },
    ]);
  } catch {
    // Página navegou ou foi fechada no meio: segue sem as regras do DOM.
  }
  if (contents.isDestroyed() || contents.getURL() !== url) return;
  const css = adblock.cosmeticCss(url, dom, { base });
  if (css) void contents.insertCSS(css, { cssOrigin: "user" }).catch(() => {});
}

// Miniaturas para o seletor do Ctrl+Tab: tiradas da aba visível (depois de carregar, logo
// depois de ativar e quando o seletor abre), nunca no meio da troca de aba.
const THUMBNAIL_WIDTH = 360;
const thumbnailTimers = new Map();

function isVisible(contents) {
  const where = tabOfContents.get(contents.id);
  if (!where || contents.isDestroyed()) return false;
  const { ctx, id } = where;
  return isShown(ctx, id) && !ctx.fullscreenActive && rectOf(ctx, id) !== null;
}

/** `leaving`: a aba está saindo de cena; o pedido sai antes de ela ser escondida. */
async function captureThumbnail(contents, { leaving = false } = {}) {
  if (!contents || contents.isDestroyed() || !isVisible(contents)) return;
  if (!/^https?:\/\//.test(contents.getURL())) return;
  try {
    const image = await contents.capturePage();
    if (image.isEmpty() || (!leaving && !isVisible(contents))) return;
    const small = image.resize({ width: THUMBNAIL_WIDTH, quality: "good" });
    const dataUrl = `data:image/jpeg;base64,${small.toJPEG(72).toString("base64")}`;
    emitTab(contents, { type: "thumbnail", dataUrl });
  } catch {
    // Aba fechada ou processo reiniciado no meio: fica a miniatura anterior.
  }
}

// 4.6: a página tem artigo legível? A casca mostra o caderno do modo leitura na barra de
// URL só nesse caso. Mede depois de carregar (e de novo um pouco depois, para SPAs).
const readableTimers = new Map();
const readableWired = new WeakSet();

function scheduleReadableProbe(contents) {
  const key = contents.id;
  clearTimeout(readableTimers.get(key));
  const probe = (retry) => {
    if (contents.isDestroyed() || !tabOfContents.has(contents.id)) return;
    const url = contents.getURL();
    if (!/^https?:/.test(url)) {
      emitTab(contents, { type: "readable", url, readable: false });
      return;
    }
    const clean = Boolean(featureFlags().reader_clean);
    contents
      .executeJavaScriptInIsolatedWorld(
        READER_WORLD,
        [{ code: readerProbeSource({ clean }) }],
        false,
      )
      .then((readable) => {
        if (contents.isDestroyed() || contents.getURL() !== url) return;
        // 5.5: `auto` = "sempre abrir em leitura neste site" (a casca abre sozinha).
        const auto = Boolean(readable) && clean && cleanSiteInfo(contents).reader;
        emitTab(contents, { type: "readable", url, readable: Boolean(readable), auto });
        if (!readable && retry)
          readableTimers.set(
            key,
            setTimeout(() => probe(false), 2500),
          );
      })
      .catch(() => {});
  };
  readableTimers.set(
    key,
    setTimeout(() => probe(true), 400),
  );
  if (!readableWired.has(contents)) {
    readableWired.add(contents);
    contents.once("destroyed", () => {
      clearTimeout(readableTimers.get(key));
      readableTimers.delete(key);
    });
  }
}

function scheduleThumbnail(contents, delay) {
  const key = contents.id;
  clearTimeout(thumbnailTimers.get(key));
  thumbnailTimers.set(
    key,
    setTimeout(() => {
      thumbnailTimers.delete(key);
      if (!contents.isDestroyed()) void captureThumbnail(contents);
    }, delay),
  );
}

// Scriptlets do adblock (+js, ex.: YouTube). Entram pelo mesmo canal da identidade de
// Chrome (CDP), só nas páginas com regras: nada de preload em todas as páginas, que
// mudava o ambiente das páginas de login e fazia o Google recusar o navegador.
// Scriptlets por aba: hostname → { id, pid, settled }. O Chromium descarta os scripts
// registrados enquanto uma navegação troca de processo; então há duas fases:
// - "early" (antes do loadURL / início da navegação): runImmediately, pega esta carga;
// - "settled" (did-finish-load): registro definitivo para as próximas cargas do site,
//   refeito se o processo da aba mudou.
// Cada script roda só no documento principal do site, e nunca numa página de login.
const scriptletRegistry = new WeakMap();
const MAX_SCRIPTLET_SITES = 30;

const SCRIPTLET_WORLD = "agzos-adblock";

// Guarda: só no documento principal do site, nunca numa página de login.
// Cada scriptlet no seu próprio escopo e try/catch: vários trazem a mesma dependência
// declarada como classe (ex.: `class JSONPath`), e juntos no mesmo escopo viravam um
// SyntaxError que impedia TODOS de rodar (era por isso que o YouTube seguia com anúncios).
// O escopo próprio também evita variáveis globais (scriptletGlobals) visíveis à página.
function scriptletSource(host, scripts) {
  const isolated = scripts.map((script) => `try { (function () {\n${script}\n})(); } catch (_) {}`);
  return `if (window.top === window && location.hostname === ${JSON.stringify(host)} &&
    !new RegExp(${JSON.stringify(AUTH_PATH_SOURCE)}, "i").test(location.pathname)) {
${isolated.join("\n")}
}`;
}

function removeScripts(contents, ids) {
  if (contents.isDestroyed() || !contents.debugger.isAttached()) return;
  for (const identifier of ids) {
    void contents.debugger
      .sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier })
      .catch(() => {});
  }
}

/** Devolve uma promessa que resolve quando o registro (se houver) foi confirmado. */
function ensureScriptlets(contents, url, phase) {
  if (!adblock || contents.isDestroyed() || !contents.debugger.isAttached()) return null;
  let host;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    host = parsed.hostname;
  } catch {
    return null;
  }
  const registry = scriptletRegistry.get(contents) ?? new Map();
  scriptletRegistry.set(contents, registry);
  const pid = contents.getOSProcessId();
  const current = registry.get(host);
  if (current?.settled && current.pid === pid) return null;
  if (phase === "early" && current && !current.settled) return null;
  if (!current && registry.size >= MAX_SCRIPTLET_SITES) return null;
  const { main, isolated } = adblock.scriptletsFor(url);
  if (!main.length && !isolated.length) {
    registry.set(host, { ids: [], pid, settled: true });
    return null;
  }
  const entry = { ids: [], pid, settled: phase === "settled" };
  registry.set(host, entry);
  const runImmediately = phase === "early";
  // Mundo da página e mundo isolado (como no uBO), cada um com seu registro.
  const requests = [];
  if (main.length) {
    requests.push({ source: scriptletSource(host, main), runImmediately });
  }
  if (isolated.length) {
    requests.push({
      source: scriptletSource(host, isolated),
      worldName: SCRIPTLET_WORLD,
      runImmediately,
    });
  }
  // Os comandos saem já (sem esperar: numa guia nova só respondem depois da primeira
  // navegação). O registro anterior, se houver, sai quando o novo for confirmado.
  return Promise.all(
    requests.map((params) =>
      contents.debugger
        .sendCommand("Page.addScriptToEvaluateOnNewDocument", params)
        .then(({ identifier }) => entry.ids.push(identifier))
        .catch(() => {
          // Sem CDP a página só fica sem os scriptlets.
        }),
    ),
  ).then(() => {
    if (current?.ids?.length) removeScripts(contents, current.ids);
  });
}

let lastShieldConfig = "";
// 5.4.0: últimas prefs do escudo vistas. Quem manda só uma parte (ex.: `adblock:config` sem
// os avisos de cookies) não desfaz o resto; a flag `cookie_notices` reaplica daqui.
let shieldPrefs = {};

/** Aplica escudo/sites pausados; só mexe nos scriptlets quando algo mudou de fato. */
function applyShieldConfig(prefs) {
  shieldPrefs = { ...shieldPrefs, ...(prefs && typeof prefs === "object" ? prefs : {}) };
  const config = shieldConfigOf(shieldPrefs);
  const key = JSON.stringify([
    config.enabled,
    [...config.pausedHosts].sort(),
    config.cookies.enabled,
    [...config.cookies.allowedHosts].sort(),
  ]);
  adblock?.setConfig(config);
  if (key === lastShieldConfig) return;
  const first = lastShieldConfig === "";
  lastShieldConfig = key;
  if (!first) resetScriptlets();
}

/**
 * Carrega a URL depois de registrar os scriptlets do site (se houver), para eles rodarem
 * antes dos scripts da página já na primeira carga. Numa guia que ainda não navegou o
 * CDP só confirma depois da navegação: aí o prazo (500 ms) é o tempo de o comando ser
 * processado. Numa guia existente a confirmação chega em milissegundos.
 */
// Guias sendo preparadas com about:blank (a casca não vê essa carga).
const primingContents = new WeakSet();

async function loadWithScriptlets(contents, target) {
  // 4.1.1: arquivo que o Chromium não mostra (código, binário) vai pelo agzos-file.
  // 5.1: mediaPages false: a guia carrega o file:// (vídeo nativo); a biblioteca é da casca.
  const url = viewableUrl(target, fileToken(), { mediaPages: false });
  // Guia nova de um site com scriptlets (ex.: YouTube, inclusive ao restaurar a sessão):
  // o CDP de uma guia que nunca navegou não garante o registro a tempo da primeira carga,
  // e numa SPA isso deixaria a sessão inteira sem os scriptlets. Então a guia passa antes
  // por about:blank (local, instantâneo), o registro é confirmado e só depois vem o site.
  const fresh = contents.getURL() === "";
  const { main, isolated } =
    fresh && adblock ? adblock.scriptletsFor(url) : { main: [], isolated: [] };
  if (fresh && (main.length || isolated.length)) {
    primingContents.add(contents);
    await contents.loadURL("about:blank").catch(() => {});
  }
  const registering = ensureScriptlets(contents, url, "early");
  if (registering) {
    await Promise.race([registering, new Promise((resolve) => setTimeout(resolve, 1000))]);
  }
  if (contents.isDestroyed()) return;
  const loading = contents.loadURL(url).catch(() => {});
  if (primingContents.has(contents)) {
    // Assim que o site entra no histórico, o about:blank sai (o "Voltar" não para nele).
    contents.once("did-navigate", () => {
      primingContents.delete(contents);
      try {
        const history = contents.navigationHistory;
        if (history.length() > 1 && history.getEntryAtIndex(0)?.url === "about:blank") {
          history.removeEntryAtIndex(0);
        }
      } catch {
        // Sem a API: o about:blank fica no histórico, sem outro efeito.
      }
      notifyTabState(contents);
    });
  }
  await loading;
}

/** webContents de todas as guias abertas, em todas as janelas. */
function* allTabContents() {
  for (const ctx of contexts.values()) {
    for (const { view } of ctx.views.values()) yield view.webContents;
  }
}

/** Páginas dos PWAs abertos (janela no navegador ou app host). */
function* allPwaPages() {
  for (const win of pwaWindows.values()) {
    const page = pwaPageOf(win);
    if (page) yield page;
  }
}

/** Escudo, sites pausados ou listas mudaram: os scriptlets registrados saem. */
function resetScriptlets() {
  for (const contents of [...allTabContents(), ...allPwaPages()]) {
    const registry = scriptletRegistry.get(contents);
    if (!registry || contents.isDestroyed()) continue;
    scriptletRegistry.delete(contents);
    for (const { ids } of registry.values()) removeScripts(contents, ids);
  }
}

/**
 * Partição da guia: anônima, Session Tab (4.5, persistente e só dela), a do perfil da
 * conta Google da janela (`ctx.profile`) ou a padrão.
 */
function tabPartition(options, ctx = null) {
  if (options?.private) return PRIVATE_PARTITION;
  const id = options?.session;
  if (typeof id === "string" && SESSION_ID_RE.test(id)) return `${SESSION_PARTITION_PREFIX}${id}`;
  return (ctx?.profile && googleProfiles.partitionOf(ctx.profile)) || undefined;
}

/** Pastas de Session Tabs fechadas (nenhuma janela salva usa): somem na abertura. */
function removeOrphanSessionPartitions(records) {
  const dir = path.join(app.getPath("userData"), "Partitions");
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of orphanPartitionDirs(names, sessionIdsOf(records))) {
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch {
      // Em uso ou sem permissão: fica para a próxima abertura.
    }
  }
}

/** Sessões das páginas: a padrão, a anônima e as das Session Tabs já abertas. */
function pageSessions() {
  return [session.defaultSession, privateSession(), ...sessionTabSessions];
}

function privateSession() {
  return session.fromPartition(PRIVATE_PARTITION);
}

function isPrivateContents(contents) {
  return contents.session === privateSession();
}

// --- 4.7: tema da página por domínio (electron/page-theme.cjs) ---
// contents.id → chaves do CSS inserido no documento atual.
const themedContents = new Map();
// Guias anônimas: a escolha vale só até fechar o app.
const privateThemes = {};
let savedThemes = null;

function themeMap(contents) {
  if (!savedThemes) {
    try {
      savedThemes = pageTheme.parseThemeMap(database?.getMeta("pageThemes"));
    } catch {
      savedThemes = {};
    }
  }
  return contents && isPrivateContents(contents)
    ? { ...savedThemes, ...privateThemes }
    : savedThemes;
}

function pageThemeInfo(contents) {
  const url = contents.getURL();
  // O visualizador de PDF do Chromium fica como está (o PDF Tools tem tema próprio).
  const domain = pdfFrames.get(contents.id) === url ? null : pageTheme.themeDomainOf(url);
  const mode = pageTheme.modeOf(themeMap(contents), domain);
  return {
    domain,
    mode,
    dark: Boolean(domain) && pageTheme.isDarkMode(mode, nativeTheme.shouldUseDarkColors),
  };
}

async function applyPageTheme(contents, { adjust = false } = {}) {
  if (contents.isDestroyed()) return null;
  const info = pageThemeInfo(contents);
  const applied = themedContents.get(contents.id);
  try {
    if (info.dark && !applied) {
      const marker = { keys: [] };
      themedContents.set(contents.id, marker);
      marker.keys.push(await contents.insertCSS(pageTheme.BASE_CSS, { cssOrigin: "user" }));
      marker.keys.push(await contents.insertCSS(pageTheme.DARK_CSS));
    } else if (!info.dark && applied) {
      themedContents.delete(contents.id);
      for (const key of applied.keys) await contents.removeInsertedCSS(key);
      await contents.executeJavaScriptInIsolatedWorld(
        pageTheme.PAGE_THEME_WORLD,
        [{ code: pageTheme.pageThemeResetSource() }],
        false,
      );
    }
  } catch {
    // Página fechada ou navegando: a próxima navegação aplica de novo.
  }
  emitTab(contents, { type: "page-theme", theme: info });
  if (info.dark && adjust && !contents.isDestroyed()) {
    try {
      const reverted = await contents.executeJavaScriptInIsolatedWorld(
        pageTheme.PAGE_THEME_WORLD,
        [{ code: pageTheme.pageThemeAdjustSource() }],
        false,
      );
      if (Number(reverted) > 0) {
        emitTab(contents, { type: "page-theme-reverted", count: Number(reverted) });
      }
    } catch {
      // Ver acima.
    }
  }
  return info;
}

/** Reaplica nas guias de um domínio (ou em todas), em todas as janelas. */
function reapplyPageTheme(domain = null) {
  for (const id of tabOfContents.keys()) {
    const contents = webContents.fromId(id);
    if (!contents || contents.isDestroyed()) continue;
    if (domain && pageTheme.themeDomainOf(contents.getURL()) !== domain) continue;
    void applyPageTheme(contents, { adjust: true });
  }
}

function setPageThemeMode(contents, mode) {
  const info = pageThemeInfo(contents);
  const clean = pageTheme.cleanMode(mode);
  if (!info.domain || !clean) return info;
  if (isPrivateContents(contents)) {
    privateThemes[info.domain] = clean;
  } else {
    const next = { ...themeMap(null) };
    if (clean === "lightning") delete next[info.domain];
    else next[info.domain] = clean;
    savedThemes = next;
    database?.setMeta("pageThemes", next);
  }
  reapplyPageTheme(info.domain);
  return pageThemeInfo(contents);
}

// --- 5.5 (flag reader_clean): leitura limpa automática e página limpa por site ---
// Escolha por domínio registrável em meta `readerClean`; guias anônimas só em memória.
// A página limpa é CSS (insertCSS) + marcas do mundo isolado 4140; nada no mundo da página.
const cleanedContents = new Map();
const privateCleanSites = {};
let savedCleanSites = null;

function cleanSitesMap(contents) {
  if (!savedCleanSites) {
    try {
      savedCleanSites = readerClean.parseCleanSites(database?.getMeta("readerClean"));
    } catch {
      savedCleanSites = {};
    }
  }
  return contents && isPrivateContents(contents)
    ? { ...savedCleanSites, ...privateCleanSites }
    : savedCleanSites;
}

function cleanSiteInfo(contents) {
  const url = contents.getURL();
  const enabled = Boolean(featureFlags().reader_clean);
  const domain = pdfFrames.get(contents.id) === url ? null : readerClean.cleanDomainOf(url);
  const choice = readerClean.siteChoice(cleanSitesMap(contents), domain);
  return {
    enabled,
    domain,
    reader: enabled && Boolean(domain) && choice.reader,
    page: enabled && Boolean(domain) && choice.page,
  };
}

async function applyCleanPage(contents, { scan = false } = {}) {
  if (contents.isDestroyed()) return null;
  const info = cleanSiteInfo(contents);
  const applied = cleanedContents.get(contents.id);
  let hidden = applied?.hidden ?? 0;
  try {
    if (info.page && !applied) {
      const marker = { keys: [], hidden: 0 };
      cleanedContents.set(contents.id, marker);
      marker.keys.push(await contents.insertCSS(readerClean.CLEAN_PAGE_CSS));
    } else if (!info.page && applied) {
      cleanedContents.delete(contents.id);
      hidden = 0;
      for (const key of applied.keys) await contents.removeInsertedCSS(key);
      await contents.executeJavaScriptInIsolatedWorld(
        readerClean.READER_CLEAN_WORLD,
        [{ code: readerClean.cleanPageResetSource() }],
        false,
      );
    }
    if (info.page && scan && !contents.isDestroyed()) {
      const count = await contents.executeJavaScriptInIsolatedWorld(
        readerClean.READER_CLEAN_WORLD,
        [{ code: readerClean.cleanPageSource() }],
        false,
      );
      hidden = Math.max(0, Number(count) || 0);
      const marker = cleanedContents.get(contents.id);
      if (marker) marker.hidden = hidden;
    }
  } catch {
    // Página fechada ou navegando: a próxima navegação aplica de novo.
  }
  if (!contents.isDestroyed()) {
    emitTab(contents, {
      type: "reader-clean",
      url: contents.getURL(),
      info: { ...info, hidden: info.page ? hidden : 0 },
    });
  }
  return info;
}

/** Reaplica nas guias de um domínio, em todas as janelas. */
function reapplyCleanPage(domain) {
  for (const id of tabOfContents.keys()) {
    const contents = webContents.fromId(id);
    if (!contents || contents.isDestroyed()) continue;
    if (domain && readerClean.cleanDomainOf(contents.getURL()) !== domain) continue;
    void applyCleanPage(contents, { scan: true });
  }
}

function setCleanSiteChoice(contents, patch) {
  const info = cleanSiteInfo(contents);
  if (!info.enabled || !info.domain) return info;
  if (isPrivateContents(contents)) {
    const merged = readerClean.withSiteChoice(
      { ...cleanSitesMap(null), ...privateCleanSites },
      info.domain,
      patch,
    );
    privateCleanSites[info.domain] = merged[info.domain] ?? {};
  } else {
    const next = readerClean.withSiteChoice(cleanSitesMap(null), info.domain, patch);
    savedCleanSites = next;
    database?.setMeta("readerClean", next);
  }
  reapplyCleanPage(info.domain);
  return cleanSiteInfo(contents);
}

// PDF na guia (ícone "PDF" na barra de URL): pelo Content-Type da navegação principal.
const pdfFrames = new Map();
function notifyPdf(contents, url) {
  const pdf = pdfFrames.get(contents.id) === url || /\.pdf(?:$|[?#])/i.test(url);
  emitTab(contents, { type: "pdf", url, pdf });
}

function storedZoom(contents, host) {
  if (isPrivateContents(contents) && privateZoom.has(host)) return privateZoom.get(host);
  const value = database?.getSiteSetting(host, "zoom");
  return typeof value === "number" && value > 0 ? value : 1;
}

/** Aplica o zoom lembrado do host (depois de cada navegação). */
function applyStoredZoom(contents) {
  const host = zoomHostOf(contents.getURL());
  const factor = host ? storedZoom(contents, host) : 1;
  if (Math.abs(contents.getZoomFactor() - factor) > 0.001) contents.setZoomFactor(factor);
  emitTab(contents, { type: "zoom", factor });
}

/** direction: 1 aumenta, -1 diminui, 0 volta a 100 %. Vale para todas as abas do host. */
function changeZoom(contents, direction) {
  if (!contents || contents.isDestroyed()) return;
  setHostZoom(contents, nextZoom(contents.getZoomFactor(), direction));
}

/** 5.4: zoom num degrau escolhido (slider da barra de status), para o host inteiro. */
function setHostZoom(contents, factor) {
  if (!contents || contents.isDestroyed()) return;
  const host = zoomHostOf(contents.getURL());
  const isPrivate = isPrivateContents(contents);
  if (host) {
    if (isPrivate) privateZoom.set(host, factor);
    else database?.setSiteSetting(host, "zoom", factor === 1 ? null : factor);
  }
  for (const other of allTabContents()) {
    if (other.isDestroyed()) continue;
    const sameHost = other === contents || (host && zoomHostOf(other.getURL()) === host);
    if (!sameHost || isPrivateContents(other) !== isPrivate) continue;
    other.setZoomFactor(factor);
    emitTab(other, { type: "zoom", factor });
  }
}

// ERR_ABORTED: navegação interrompida (Esc, outro link, download) não é erro de página.
const IGNORED_LOAD_ERRORS = new Set([-3]);

/** A página não carregou: a casca mostra a tela de erro no lugar dela. */
function markLoadFailed(contents, code, description, url) {
  const where = tabOfContents.get(contents.id);
  if (!where || IGNORED_LOAD_ERRORS.has(code)) return;
  const { ctx, id } = where;
  const failure = { code, description: String(description ?? ""), url: String(url ?? "") };
  ctx.failed.set(id, failure);
  applyLayout(ctx);
  send(ctx, "agzos:tab-event", { type: "load-failed", id, failure });
  notifyTabState(contents);
}

function clearLoadFailed(contents) {
  const where = tabOfContents.get(contents.id);
  if (!where || !where.ctx.failed.has(where.id)) return;
  where.ctx.failed.delete(where.id);
  applyLayout(where.ctx);
  send(where.ctx, "agzos:tab-event", { type: "load-failed", id: where.id, failure: null });
}

// --- Gestos (4.0) ---
// A detecção roda nas páginas (page-preload) e na casca; aqui só se descobre a superfície
// (guia, painel ou a guia ativa) e a casca decide a ação pelas preferências.
const GESTURE_NAMES = new Set([
  "swipe-right",
  "swipe-left",
  "pinch",
  "mouse-back",
  "mouse-forward",
  "draw-left",
  "draw-right",
  "draw-up-down",
  "draw-down",
  "draw-down-right",
  // 5.3.0: rocker e roda com o botão direito segurado.
  "rocker-left",
  "rocker-right",
  "wheel-up",
  "wheel-down",
]);
let gestureConfig = {
  swipe: true,
  pinch: true,
  draw: true,
  mouse: true,
  rockerLeft: false,
  rockerRight: false,
  wheel: false,
  altDraw: false,
  swipeInverted: false,
  // Som de digitação: as páginas só avisam cada tecla com ele ligado (keySoundConfig).
  keySound: false,
};

function emitGesture(ctx, gesture, surface, extra = {}) {
  if (!ctx || !GESTURE_NAMES.has(gesture)) return;
  if (gesture.startsWith("mouse-")) ctx.lastMouseGesture = { gesture, at: Date.now() };
  send(ctx, "agzos:gesture", { gesture, surface, ...extra });
}

/**
 * Botão lateral visto pelo sistema (app-command). A página (ou a casca) também manda o
 * mesmo clique com a superfície certa; espera um pouco e só vale se ela não mandou.
 */
function windowGesture(ctx, gesture) {
  setTimeout(() => {
    const last = ctx.lastMouseGesture;
    if (last && last.gesture === gesture && Date.now() - last.at < 400) return;
    emitGesture(ctx, gesture, { kind: "active" });
  }, 120);
}

/** Superfície de quem mandou o gesto: guia, painel lateral ou a casca (guia ativa). */
function gestureSurface(contents) {
  const where = tabOfContents.get(contents.id);
  if (where) return { ctx: where.ctx, surface: { kind: "tab", id: where.id } };
  const shell = contexts.get(contents.id);
  if (shell) return { ctx: shell, surface: { kind: "active" } };
  const owner = sidePanelOwner.get(contents.id);
  if (owner) {
    for (const [app, entry] of owner.sidePanels) {
      if (entry.view.webContents === contents)
        return { ctx: owner, surface: { kind: "panel", app } };
    }
  }
  return null;
}

function gestureTargets() {
  const list = [];
  for (const ctx of contexts.values()) {
    for (const entry of ctx.views.values()) list.push(entry.view.webContents);
    for (const entry of ctx.sidePanels.values()) list.push(entry.view.webContents);
  }
  for (const win of pwaWindows.values()) list.push(pwaPageOf(win));
  return list.filter((contents) => contents && !contents.isDestroyed());
}

/** Manda a configuração a todos os quadros: os iframes também detectam gestos e teclas. */
function pushGestureConfig() {
  for (const contents of gestureTargets()) {
    for (const frame of contents.mainFrame.framesInSubtree) {
      try {
        frame.send("agzos:gestures-config", gestureConfig);
      } catch {
        // Quadro saindo: o próximo documento pede a configuração ao carregar.
      }
    }
  }
}

/** Uma tecla de digitação desceu fora da casca: a casca da janela toca o som. */
function emitKeyTick(ctx) {
  if (gestureConfig.keySound && ctx) send(ctx, "agzos:key-tick");
}

// 5.4.0: páginas de PWA → quem aplica o gesto nelas (preenchido em openPwaWindowHere).
// O app não tem casca: deslizar/pinça agem só na página do app (pwaChrome.pageGesture).
const pwaPageGestures = new WeakMap();
/** 5.4.0: navegação espacial (electron/spatial-nav.cjs); criada no registerIpc. */
let spatialNav = null;

/**
 * Canais dos gestos. Ficam fora do registerIpc porque o modo app do macOS (pwaHost) não
 * registra o resto do IPC do navegador, e o PWA dele também recebe deslizar e pinça.
 */
let gestureIpcReady = false;
function registerGestureIpc() {
  if (gestureIpcReady) return;
  gestureIpcReady = true;
  ipcMain.handle("gestures:get", () => gestureConfig);
  ipcMain.on("agzos:gesture", (event, payload) => {
    if (!payload || typeof payload.gesture !== "string") return;
    const extra =
      payload.gesture === "pinch" ? { direction: payload.direction === -1 ? -1 : 1 } : {};
    const pwaGesture = pwaPageGestures.get(event.sender);
    if (pwaGesture) {
      pwaGesture(pwaChrome.pageGesture(payload.gesture, gestureConfig, extra));
      return;
    }
    const found = gestureSurface(event.sender);
    if (!found) return;
    emitGesture(found.ctx, payload.gesture, found.surface, extra);
  });
}

// Adblock da página além da rede (que a session já filtra): scriptlets e CSS cosmético.
// Guias e páginas de PWA passam por aqui; sem isso o YouTube segue com anúncios.
function wireAdblockPage(contents) {
  contents.on("did-start-navigation", (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    adblock?.resetPage(contents.id);
    ensureScriptlets(contents, details.url, "early");
    // 5.6: código de página do Site (Burlesco) para a navegação que está começando.
    void registerPaywallScript(contents, details.url);
  });
  contents.on("did-redirect-navigation", (details) => {
    if (details.isMainFrame) ensureScriptlets(contents, details.url, "early");
  });
  contents.on("did-finish-load", () => ensureScriptlets(contents, contents.getURL(), "settled"));
  contents.on("dom-ready", () => void applyCosmetics(contents, true));
  contents.on("did-finish-load", () => void applyCosmetics(contents, false));
}

function wireView(view) {
  const contents = view.webContents;
  const ctxNow = () => tabOfContents.get(contents.id)?.ctx ?? null;

  // Link para um arquivo local (listagem de pasta do file://): o mesmo desvio da carga.
  contents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file:")) return;
    // 5.0.3: link para um texto abre no editor, numa guia nova (a atual segue).
    const file = editorFileOfUrl(url);
    const editorUrl = file && ctxNow() ? editorRouteOf(ctxNow(), file) : null;
    if (editorUrl) {
      event.preventDefault();
      send(ctxNow(), "agzos:open-request", { url: editorUrl });
      return;
    }
    const target = viewableUrl(url, fileToken());
    if (target === url) return;
    event.preventDefault();
    // 5.1: vídeo/áudio vira página da biblioteca (agzos://videos|musica), na casca.
    if (target.startsWith("agzos://")) {
      if (ctxNow()) send(ctxNow(), "agzos:open-request", { url: target });
      return;
    }
    void contents.loadURL(target).catch(() => {});
  });
  contents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      forgetPwa(contents);
      forgetFeeds(contents);
    }
  });
  wireAdblockPage(contents);
  // 5.5: volume por guia (reaplica a cada documento, também depois da hibernação).
  wireVolume(contents);
  // Tela dividida (2.0): clicar na página do outro pane faz dela a guia ativa.
  contents.on("focus", () => {
    const where = tabOfContents.get(contents.id);
    if (!where || where.id === where.ctx.activeTabId) return;
    if (where.ctx.split?.includes(where.id)) emitTab(contents, { type: "focused" });
  });
  contents.on("found-in-page", (_event, result) => {
    emitTab(contents, {
      type: "find",
      active: result.activeMatchOrdinal ?? 0,
      total: result.matches ?? 0,
    });
  });
  // Ctrl+roda (Chromium) e pinça (preload → gesto) caem no mesmo changeZoom: um passo cada.
  const wheelZoom = createWheelZoomGate();
  contents.on("zoom-changed", (_event, direction) => {
    if (wheelZoom(direction)) changeZoom(contents, direction === "in" ? 1 : -1);
  });
  // Falha na carga: o Chromium não dispara did-navigate (a página de erro dele fica em
  // branco); a tela de erro da casca fica até uma navegação dar certo.
  contents.on("did-fail-load", (_event, code, description, url, isMainFrame) => {
    if (isMainFrame) markLoadFailed(contents, code, description, url);
  });
  contents.on("did-navigate", () => clearLoadFailed(contents));
  contents.on("did-navigate", () => applyStoredZoom(contents));
  // 4.7: tema da página (o CSS inserido some a cada documento novo) e ícone do PDF.
  contents.on("did-navigate", (_event, url) => {
    themedContents.delete(contents.id);
    void applyPageTheme(contents);
    notifyPdf(contents, url);
  });
  contents.on("did-finish-load", () => void applyPageTheme(contents, { adjust: true }));
  // 5.5: página limpa (o CSS entra cedo; as marcas do mundo 4140, depois de carregar).
  contents.on("did-navigate", () => {
    cleanedContents.delete(contents.id);
    void applyCleanPage(contents);
  });
  contents.on("did-finish-load", () => void applyCleanPage(contents, { scan: true }));
  contents.once("destroyed", () => cleanedContents.delete(contents.id));
  contents.on("did-stop-loading", () => {
    scheduleThumbnail(contents, 600);
    scheduleReadableProbe(contents);
    // Tradução: idioma da página (ícone na barra de URL e "sempre traduzir").
    if (tabOfContents.has(contents.id)) void translateService().probe(contents);
  });
  contents.on("did-navigate", () => translator?.reset(contents));
  contents.on("did-navigate", (_event, url) => recordVisit(contents, url));
  contents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    if (isMainFrame) recordVisit(contents, url, { sameDocument: true });
  });
  contents.on("page-title-updated", (_event, title) => {
    if (!isPrivateContents(contents)) {
      historyCall((db) => db.updateHistoryTitle(contents.getURL(), title));
    }
  });
  contents.on("did-navigate", () => notifyTabState(contents));
  contents.on("did-navigate-in-page", () => notifyTabState(contents));
  contents.on("page-title-updated", () => notifyTabState(contents));
  contents.on("page-favicon-updated", (_event, icons) => {
    const icon = icons.at(-1) ?? null;
    if (icon && /^https?:/.test(icon) && !isPrivateContents(contents)) {
      historyCall((db) => db.updateHistoryIcon(contents.getURL(), icon));
    }
    emitTab(contents, { type: "favicon", icon });
  });
  // 5.4: barra de status. Link sob o cursor (só o texto do endereço) e carregamento.
  contents.on("update-target-url", (_event, url) => {
    emitTab(contents, { type: "link-hover", url: statusLinkOf(url) });
  });
  contents.on("did-start-loading", () => emitTab(contents, { type: "loading", loading: true }));
  contents.on("did-stop-loading", () => emitTab(contents, { type: "loading", loading: false }));
  contents.on("media-started-playing", () => emitTab(contents, { type: "audio", playing: true }));
  contents.on("media-paused", () => emitTab(contents, { type: "audio", playing: false }));
  contents.on("audio-state-changed", (_event, muted) => {
    emitTab(contents, { type: "muted", muted });
  });
  contents.on("enter-html-full-screen", () => {
    const ctx = ctxNow();
    if (!ctx || videoWindow?.contents === contents) return;
    ctx.fullscreenActive = true;
    closePanelLayer(ctx, { notify: true, refocus: false });
    layoutSidePanels(ctx);
    view.setBounds(fullRect(ctx));
    send(ctx, "agzos:fullscreen", { active: true });
  });
  contents.on("leave-html-full-screen", () => {
    const ctx = ctxNow();
    if (ctx) leaveHtmlFullscreen(ctx);
  });
  contents.on("context-menu", (event, params) => {
    event.preventDefault();
    const ctx = ctxNow();
    buildPageContextMenu(contents, params).popup(ctx ? { window: ctx.window } : {});
  });
  wirePopups(contents);
  // Página sem resposta (loop infinito): a casca oferece esperar ou encerrar.
  contents.on("unresponsive", () => {
    const where = tabOfContents.get(contents.id);
    where?.ctx.unresponsive.add(where.id);
    emitTab(contents, { type: "unresponsive", value: true });
  });
  contents.on("responsive", () => {
    const where = tabOfContents.get(contents.id);
    where?.ctx.unresponsive.delete(where.id);
    emitTab(contents, { type: "unresponsive", value: false });
  });
  contents.on("render-process-gone", (_event, details) => {
    const where = tabOfContents.get(contents.id);
    if (!where) return;
    const { ctx, id } = where;
    ctx.crashed.add(id);
    ctx.unresponsive.delete(id);
    if (!ctx.fullscreenActive) view.setBounds(HIDDEN_RECT);
    send(ctx, "agzos:tab-event", { type: "crashed", id, reason: details?.reason ?? "crashed" });
  });

  wireShortcuts(contents, { page: true });
}

let localWindowSeq = 0;

function workAreas() {
  try {
    return screen.getAllDisplays().map((display) => display.workArea);
  } catch {
    return [];
  }
}

/** Posição e maximizado da janela vão para o registro (gravado com debounce). */
function rememberBounds(ctx) {
  const { window } = ctx;
  if (window.isDestroyed() || window.isMinimized() || window.isFullScreen()) return;
  windowStore?.update(ctx.key, {
    bounds: window.getNormalBounds(),
    maximized: window.isMaximized(),
  });
}

/**
 * 5.3: tira as páginas das guias `ids` desta janela (sem fechar) para outra adotar. A
 * janela de vídeo e o DevTools encaixado voltam/fecham antes (são da janela antiga).
 * Devolve, na mesma ordem, { id (1…n na janela nova), view, history }.
 */
function detachTabViews(ctx, ids) {
  closePanelLayer(ctx, { notify: true });
  const moved = ids.map((id, index) => {
    // A janela de vídeo devolve a página para esta janela antes (4.9).
    if (videoWindow && videoWindow.view === ctx.views.get(id)?.view) closeVideoWindow();
    const entry = ctx.views.get(id);
    // 4.8: o dock do DevTools é filho da janela antiga; fecha antes de mudar.
    if (entry) devtoolsDocks.close(entry.view.webContents);
    if (entry) {
      ctx.window.contentView.removeChildView(entry.view);
      ctx.views.delete(id);
      tabOfContents.delete(entry.view.webContents.id);
    }
    ctx.crashed.delete(id);
    ctx.rejected.delete(id);
    ctx.failed.delete(id);
    ctx.unresponsive.delete(id);
    ctx.covered.delete(id);
    const history = ctx.hibernated.get(id) ?? null;
    ctx.hibernated.delete(id);
    if (ctx.activeTabId === id) ctx.activeTabId = null;
    // 5.5: o volume da guia vai junto para a outra janela.
    const volume = volumeService.take(`${volumeCtxKey(ctx)}${id}`);
    return { id: index + 1, view: entry?.view ?? null, history, volume };
  });
  applyLayout(ctx);
  return moved;
}

/** Outra janela do navegador (mesmo perfil, visível) sob o ponto da tela, a mais recente primeiro. */
function windowAtPoint(point, source) {
  const candidates = [lastFocused, ...contexts.values()].filter(
    (ctx, index, list) =>
      ctx &&
      list.indexOf(ctx) === index &&
      ctx !== source &&
      !ctx.window.isDestroyed() &&
      ctx.window.isVisible() &&
      !ctx.window.isMinimized() &&
      // A partição das guias é a do perfil: guia não muda de perfil.
      (ctx.profile ?? null) === (source.profile ?? null),
  );
  return candidates.find((ctx) => tabMoves.pointInBounds(point, ctx.window.getBounds())) ?? null;
}

// Guias soltas numa janela, esperando a casca dela dar os ids (token → pedido).
const pendingAdoptions = new Map();
const ADOPTION_TIMEOUT_MS = 10_000;

function offerAdoption(target, request, moved) {
  const token = require("node:crypto").randomBytes(12).toString("hex");
  const content = target.window.getContentBounds();
  const timer = setTimeout(() => {
    // A casca não respondeu: as guias abrem numa janela nova (nada se perde).
    if (!pendingAdoptions.delete(token)) return;
    createWindow({ near: target, session: tabMoves.movedSession(request), adopt: moved });
  }, ADOPTION_TIMEOUT_MS);
  pendingAdoptions.set(token, { target, moved, timer });
  send(target, "agzos:adopt-tabs", {
    token,
    tabs: request.tabs,
    live: moved.map((item) => Boolean(item.view)),
    stack: request.stack,
    point: request.point
      ? { x: request.point.x - content.x, y: request.point.y - content.y }
      : null,
  });
  if (!target.window.isDestroyed()) target.window.focus();
}

/** A janela ficou sem guias (todas foram para outra): fecha, como no Chrome. */
function closeEmptiedWindow(ctx) {
  if (!ctx.window.isDestroyed() && contexts.size > 1) ctx.window.close();
}

/** Guia que já existe (movida de outra janela) entra nesta janela com o id `id`. */
function adoptView(ctx, id, moved) {
  if (moved.history) ctx.hibernated.set(id, moved.history);
  if (moved.volume) volumeService.put(`${volumeCtxKey(ctx)}${id}`, moved.volume);
  if (!moved.view) return;
  ctx.views.set(id, { view: moved.view, hiddenSince: null });
  ctx.window.contentView.addChildView(moved.view);
  raisePanelLayer(ctx);
  moved.view.setBounds(HIDDEN_RECT);
  tabOfContents.set(moved.view.webContents.id, { ctx, id });
}

/**
 * Abre uma janela. `record`: janela restaurada (chave, posição, sessão); `near`: janela
 * de onde ela saiu (abre em cascata); `session`: guias iniciais; `adopt`: guia movida.
 */
function createWindow({
  record = null,
  near = null,
  session: initial = null,
  adopt = null,
  profile: chosenProfile,
  bounds: forcedBounds = null,
} = {}) {
  // Perfil da conta Google (guias na partição dele): o escolhido ou o da janela de origem
  // (nova janela, link em nova janela, guia movida).
  const profile = chosenProfile !== undefined ? chosenProfile : (near?.profile ?? null);
  // 5.3: guia destacada abre a janela onde foi solta.
  let bounds = fitBounds(forcedBounds ?? record?.bounds, workAreas());
  if (!bounds && near && !near.window.isDestroyed()) {
    let area = null;
    try {
      area = screen.getDisplayMatching(near.window.getBounds()).workArea;
    } catch {
      area = null;
    }
    bounds = cascadeBounds(near.window.getNormalBounds(), area);
  }
  const window = new BrowserWindow({
    title: profile
      ? googleProfiles.profileWindowTitle(profileStore?.get(profile)?.label)
      : "Agzos Browser",
    width: 1440,
    height: 960,
    ...(bounds ?? {}),
    minWidth: 720,
    minHeight: 480,
    backgroundColor: "#0E0E0E",
    // Windows e Linux (no Mac vale o .icns do bundle).
    ...(process.platform === "darwin" ? {} : { icon: path.join(__dirname, "icons", "icon.png") }),
    show: false,
    autoHideMenuBar: true,
    // Mac: sem a barra de título nativa; a faixa de abas vira a área de arrastar e os
    // botões reais (semáforo) ficam por cima dela.
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 18 } }
      : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // Janela de perfil: o título é "<nome> — Agzos Browser"; a página da casca não o troca.
  if (profile) window.webContents.on("page-title-updated", (event) => event.preventDefault());

  const session = record ? record.session : initial;
  // Janela de perfil não fica salva: volta pelo modal "Escolha uma conta" (e só com login).
  const key = profile
    ? `profile-${profile}-${++localWindowSeq}`
    : (record?.key ?? windowStore?.add({ session, bounds }) ?? `local-${++localWindowSeq}`);
  const ctx = {
    window,
    key,
    profile,
    session,
    views: new Map(),
    activeTabId: null,
    lastRect: null,
    // Tela dividida (2.0) / tiling (5.3): as guias dos panes e a área de cada pane.
    split: null,
    paneRects: new Map(),
    // 5.3: guia sendo arrastada para o tiling (as páginas saem de cena até soltar).
    tileDragging: false,
    tileDragTimer: null,
    // Painéis laterais (2.0): app → { view }, o aberto e a área dele.
    sidePanels: new Map(),
    sidePanel: null,
    sidePanelRect: null,
    // 4.5: painel promovido para a área principal (as guias saem de cena enquanto isso).
    sidePanelExpanded: false,
    panelsReleased: false,
    panelDrag: null,
    panelOpen: false,
    fullscreenActive: false,
    crashed: new Set(),
    // 4.5: guias cobertas pela casca (modo leitura): a view sai de cena, a página fica viva.
    covered: new Set(),
    rejected: new Set(),
    failed: new Map(),
    hibernated: new Map(),
    unresponsive: new Set(),
    switcherOpen: false,
    switcherView: null,
    preview: null,
    overlay: null,
    // 4.6.1: dica da barra (view própria; o tooltip nativo cortava no Windows).
    tooltip: null,
    // 5.4: ponteiro acompanhado com a interface oculta (watchUiPointer).
    uiPointerTimer: null,
  };
  const shellId = window.webContents.id;
  contexts.set(shellId, ctx);
  lastFocused = ctx;
  // Guias movidas de outra janela (uma ou a pilha inteira).
  for (const moved of Array.isArray(adopt) ? adopt : adopt ? [adopt] : []) {
    adoptView(ctx, moved.id, moved);
  }

  window.once("ready-to-show", () => {
    if (record?.maximized) window.maximize();
    window.show();
  });
  window.on("focus", () => {
    lastFocused = ctx;
    if (!profile && !pwaHost) void agzosSyncService().onAppOpen();
  });
  let boundsTimer = null;
  const saveBoundsSoon = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => rememberBounds(ctx), 300);
  };
  window.on("resize", () => {
    saveBoundsSoon();
    const active = ctx.activeTabId != null ? ctx.views.get(ctx.activeTabId) : null;
    if (ctx.fullscreenActive && active?.view) {
      active.view.setBounds(fullRect(ctx));
      return;
    }
    applyLayout(ctx);
    placePanelLayer(ctx);
  });
  // Arrastar, minimizar ou esconder a janela fecha o painel aberto. Só vale movimento de
  // verdade: o gerenciador de janelas manda "move" (e "blur") soltos ao mostrar a janela.
  const dismissPanel = () => closePanelLayer(ctx, { notify: true, refocus: false });
  window.on("move", () => {
    saveBoundsSoon();
    const from = ctx.overlay?.model ? ctx.overlay.position : null;
    const [x, y] = window.getPosition();
    if (from && (from[0] !== x || from[1] !== y)) dismissPanel();
  });
  window.on("minimize", dismissPanel);
  window.on("hide", dismissPanel);
  window.on("maximize", saveBoundsSoon);
  window.on("unmaximize", saveBoundsSoon);
  window.on("leave-full-screen", () => {
    leaveHtmlFullscreen(ctx);
    setTimeout(() => applyLayout(ctx), 50);
  });
  // Gestos (4.0): botões laterais do mouse no Windows/Linux (WM_APPCOMMAND) e o deslizar
  // de três dedos do macOS. O page-preload também vê os botões; ver windowGesture.
  window.on("app-command", (_event, command) => {
    if (command === "browser-backward") windowGesture(ctx, "mouse-back");
    else if (command === "browser-forward") windowGesture(ctx, "mouse-forward");
  });
  window.on("swipe", (_event, direction) => {
    if (direction === "right") emitGesture(ctx, "swipe-right", { kind: "active" });
    else if (direction === "left") emitGesture(ctx, "swipe-left", { kind: "active" });
  });
  // Windows desligando: as janelas fecham uma a uma, mas todas voltam no próximo início.
  window.on("session-end", () => {
    quitting = true;
  });
  window.on("close", (event) => {
    // Painéis abertos: a página descarrega e o storage grava antes (sessão do Discord).
    if (!ctx.panelsReleased && ctx.sidePanels.size > 0) {
      event.preventDefault();
      void releaseSidePanels([ctx]).finally(() => {
        if (!window.isDestroyed()) window.close();
      });
      return;
    }
    clearTimeout(boundsTimer);
    rememberBounds(ctx);
    // Fechar uma janela entre várias descarta as guias dela (como no Chrome). A última
    // janela, ou todas ao sair do app, ficam salvas para o próximo início.
    if (!quitting && contexts.size > 1) {
      windowStore?.remove(ctx.key);
      // 5.3.0: e ela entra em "Guias fechadas recentemente" ("N guias") das outras.
      rememberClosedWindow(ctx);
    }
  });
  window.on("blur", () => {
    hidePreview(ctx);
    // Alt+Tab do sistema com o seletor aberto: confirma (como soltar o Ctrl).
    if (ctx.switcherOpen) send(ctx, "agzos:modifier-up", { key: "Control" });
  });
  window.on("closed", () => {
    stopUiPointer(ctx);
    terminals?.killAll(ctx);
    tunnels.stopOwner(ctx.key);
    closeTerminalPip(ctx);
    if (ctx.preview && !ctx.preview.webContents.isDestroyed()) ctx.preview.webContents.close();
    if (ctx.switcherView && !ctx.switcherView.webContents.isDestroyed()) {
      ctx.switcherView.webContents.close();
    }
    if (ctx.overlay && !ctx.overlay.view.webContents.isDestroyed()) {
      ctx.overlay.view.webContents.close();
    }
    ctx.tooltip?.destroy();
    stopPanelDrag(ctx);
    for (const app of [...ctx.sidePanels.keys()]) unloadSidePanel(ctx, app);
    for (const [id, pending] of pendingOverlayCalls) {
      if (pending.ctx !== ctx) continue;
      pendingOverlayCalls.delete(id);
      clearTimeout(pending.timer);
      pending.resolve(undefined);
    }
    for (const [id, entry] of ctx.views) dropView(ctx, id, entry);
    volumeService.forgetPrefix(volumeCtxKey(ctx));
    contexts.delete(shellId);
    // Janela de perfil fechou: o cartão deixa de mostrar "Conectando…".
    if (ctx.profile) queueMicrotask(broadcastAccount);
    if (lastFocused === ctx) lastFocused = contexts.values().next().value ?? null;
    for (const [id, pending] of pendingPermissions) {
      if (ownerCtx(pending.contents) === ctx || pending.contents?.isDestroyed()) {
        pendingPermissions.delete(id);
        pending.callback(false);
      }
    }
  });

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  window.webContents.on("will-navigate", (event, url) => {
    const allowed = isDevelopment
      ? developmentUrl && url.startsWith(developmentUrl)
      : url.startsWith("file://");
    if (!allowed) event.preventDefault();
  });

  // A casca caiu (renderer da janela): recarrega. As guias continuam vivas no main e a
  // casca volta com a sessão salva (state:load devolve a desta janela).
  let shellCrashes = 0;
  window.webContents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || window.isDestroyed()) return;
    console.error(`Agzos: a casca da janela caiu (${details.reason}); recarregando.`);
    if (++shellCrashes > 3) return;
    setTimeout(() => {
      if (!window.isDestroyed()) window.webContents.reload();
    }, 250);
  });

  wireShortcuts(window.webContents);

  if (isDevelopment && developmentUrl) {
    void window.loadURL(developmentUrl);
  } else {
    void window.loadFile(path.join(__dirname, "..", "dist", "index.html"));
  }
  return ctx;
}

/** Fecha o WebContentsView da guia e esquece tudo dela no main. */
function dropView(ctx, id, entry = ctx.views.get(id)) {
  if (entry?.view && videoWindow?.view === entry.view) closeVideoWindow({ restore: false });
  ctx.crashed.delete(id);
  ctx.rejected.delete(id);
  ctx.failed.delete(id);
  ctx.unresponsive.delete(id);
  ctx.views.delete(id);
  if (!entry?.view) return;
  const contents = entry.view.webContents;
  if (!ctx.window.isDestroyed()) ctx.window.contentView.removeChildView(entry.view);
  tabOfContents.delete(contents.id);
  flixTargets.delete(contents.id);
  lastFormFrame.delete(contents.id);
  clearTimeout(thumbnailTimers.get(contents.id));
  thumbnailTimers.delete(contents.id);
  adblock?.forgetTab(contents.id);
  if (!contents.isDestroyed()) contents.close();
}

function keyStorePath() {
  return path.join(app.getPath("userData"), "agzos-key.bin");
}

/**
 * 5.0.3: recarrega a guia. `emptyCache` esvazia o cache HTTP da sessão da guia antes (o
 * "Esvaziar o cache e recarregar" do DevTools); `ignoreCache` pula o cache na carga.
 */
async function reloadTabContents(contents, { ignoreCache = false, emptyCache = false } = {}) {
  if (contents.isDestroyed()) return;
  if (emptyCache) {
    await contents.session.clearCache().catch(() => {});
    if (contents.isDestroyed()) return;
    contents.reloadIgnoringCache();
    return;
  }
  if (ignoreCache) contents.reloadIgnoringCache();
  else contents.reload();
}

function tabContents(ctx, id) {
  const contents = ctx?.views.get(id)?.view.webContents;
  return contents && !contents.isDestroyed() ? contents : null;
}

function hasPendingPermission(contents) {
  for (const pending of pendingPermissions.values()) {
    if (pending.contents === contents) return true;
  }
  return false;
}

const FORM_WORLD_ID = 1718;

/** Formulário preenchido na página (a hibernação perderia o texto). */
async function hasEditedForm(contents) {
  try {
    return Boolean(
      await Promise.race([
        contents.executeJavaScriptInIsolatedWorld(FORM_WORLD_ID, [{ code: EDITED_FORM_SOURCE }]),
        new Promise((resolve) => setTimeout(() => resolve(true), 1500)),
      ]),
    );
  } catch {
    // Sem resposta da página: melhor não hibernar.
    return true;
  }
}

/**
 * Hiberna a guia: guarda o histórico de navegação e fecha o WebContentsView. `force` (menu
 * "Hibernar guia") pula as regras, menos a da guia visível.
 */
async function hibernateTab(ctx, id, { force = false } = {}) {
  const entry = ctx.views.get(id);
  if (!entry || paneIds(ctx).includes(id)) return false;
  const contents = entry.view.webContents;
  if (contents.isDestroyed()) return false;
  if (!force && (await hasEditedForm(contents))) return false;
  // A guia pode ter sido ativada, fechada ou movida enquanto a página respondia.
  if (ctx.views.get(id) !== entry || paneIds(ctx).includes(id) || contents.isDestroyed()) {
    return false;
  }
  let history = null;
  try {
    const navigation = contents.navigationHistory;
    history = restorableHistory(navigation.getAllEntries(), navigation.getActiveIndex());
  } catch {
    history = null;
  }
  dropView(ctx, id, entry);
  if (history) ctx.hibernated.set(id, history);
  send(ctx, "agzos:tab-event", { type: "hibernated", id });
  return true;
}

/** O que as regras de hibernação (hibernate.cjs) precisam saber da guia. */
function hibernationCandidate(ctx, id, entry) {
  const contents = entry.view.webContents;
  return {
    visible: paneIds(ctx).includes(id),
    hiddenSince: entry.hiddenSince,
    audible: contents.isCurrentlyAudible(),
    loading: contents.isLoading(),
    // O estado de PiP chega por evento (pipContents), sem sondar a página: um
    // round-trip por frame a cada minuto segurava o processo principal. A janela de
    // vídeo (4.9) conta como PiP.
    capturing:
      capturingContents.has(contents) ||
      pipContents.has(contents) ||
      Boolean(videoWindow && videoWindow.view === entry.view),
    pendingPermission: hasPendingPermission(contents),
    fullscreen: ctx.fullscreenActive && id === ctx.activeTabId,
    devtools: contents.isDevToolsOpened() || devtoolsDocks.isOpen(contents),
  };
}

/**
 * 5.3: hibernação pedida pelo usuário. Sem esperar o tempo sem uso, mas com as mesmas
 * regras da automática; devolve o motivo quando não pode (a casca avisa).
 */
async function hibernateOnRequest(ctx, id) {
  const entry = ctx.views.get(id);
  if (!entry || entry.view.webContents.isDestroyed()) return { ok: false, reason: "unloaded" };
  const blocked = manualHibernateBlock(hibernationCandidate(ctx, id, entry));
  if (blocked) return { ok: false, reason: blocked };
  if (await hasEditedForm(entry.view.webContents)) return { ok: false, reason: "edited" };
  // Já conferiu o formulário: não pergunta de novo à página.
  const ok = await hibernateTab(ctx, id, { force: true });
  return ok ? { ok: true } : { ok: false, reason: ctx.views.has(id) ? "visible" : "unloaded" };
}

let hibernationRunning = false;

async function checkHibernation() {
  if (!hibernateConfig.enabled || hibernationRunning) return;
  hibernationRunning = true;
  try {
    const now = Date.now();
    for (const ctx of [...contexts.values()]) {
      for (const [id, entry] of [...ctx.views]) {
        const contents = entry.view.webContents;
        if (contents.isDestroyed()) continue;
        const candidate = hibernationCandidate(ctx, id, entry);
        if (canHibernate(candidate, { now, afterMs: hibernateConfig.afterMs })) {
          await hibernateTab(ctx, id);
        }
      }
    }
  } finally {
    hibernationRunning = false;
  }
}

// --- GX Control (3.0): uso por guia, limites de RAM/CPU/rede (ver gx-control.cjs). ---

/** Guias abertas de todas as janelas, com o que o GX Control precisa de cada uma. */
function gxTabs() {
  const now = Date.now();
  const list = [];
  for (const ctx of contexts.values()) {
    const panes = paneIds(ctx);
    for (const [id, entry] of ctx.views) {
      const contents = entry.view.webContents;
      if (contents.isDestroyed()) continue;
      const visible = panes.includes(id);
      const devtools = contents.isDevToolsOpened() || devtoolsDocks.isOpen(contents);
      const candidate = {
        visible,
        hiddenSince: entry.hiddenSince,
        audible: contents.isCurrentlyAudible(),
        loading: contents.isLoading(),
        capturing: capturingContents.has(contents) || pipContents.has(contents),
        pendingPermission: hasPendingPermission(contents),
        fullscreen: ctx.fullscreenActive && id === ctx.activeTabId,
        devtools,
      };
      list.push({
        key: contents.id,
        ctx,
        id,
        contents,
        visible,
        devtools,
        title: contents.getTitle(),
        eligible: canHibernate(candidate, { now, afterMs: 0 }),
      });
    }
  }
  return list;
}

// 4.5: painel de portas (o próprio app nunca aparece como "matável") e túneis HTTPS.
const portsService = createPortsService({
  execFile: require("node:child_process").execFile,
  fs,
  platform: process.platform,
  home: os.homedir(),
  protectedPids: () => [
    process.pid,
    process.ppid,
    ...app.getAppMetrics().map((metric) => metric.pid),
  ],
});

const tunnels = createTunnels({
  spawn: require("node:child_process").spawn,
  onEvent: ({ owner, port, state, url }) => {
    const ctx = [...contexts.values()].find((item) => item.key === owner);
    if (ctx) send(ctx, "agzos:tunnel", { port, state, url: url ?? null });
  },
});

// 6.0: Chromecast / Android TV (electron/cast.cjs, cast-proto.cjs). A página só vê
// window.agzosCast (page-preload.cjs); tudo é conferido aqui a cada chamada.
const cast = require("./cast.cjs");
const volumeLib = require("./volume.cjs");
const castProto = require("./cast-proto.cjs");
let castOrigins = castProto.cleanOrigins(undefined);
const castService = cast.createCastService({
  dgram: require("node:dgram"),
  os,
  tls: require("node:tls"),
  log: (...args) => console.log(...args),
});
const castAsking = new Map(); // "guia|origem" → Promise<boolean> (uma pergunta por vez)
const castBridge = cast.createCastBridge({
  service: castService,
  flagOn: () => featureFlags().cast,
  origins: () => castOrigins,
  limiter: castProto.createRateLimiter({ max: 40, windowMs: 5000 }),
  // Permissão "cast" por site (site_settings). A aba anônima só guarda em memória.
  ensurePermission: (contents, origin) => {
    const priv = isPrivateContents(contents);
    const decision = permissions ? permissions.decide(origin, ["cast"], priv) : null;
    if (decision !== null) return Promise.resolve(decision);
    const key = `${contents.id}|${origin}`;
    if (castAsking.has(key)) return castAsking.get(key);
    const asking = new Promise((resolve) => {
      const id = `perm-${++permissionSeq}`;
      const timer = setTimeout(() => {
        if (pendingPermissions.delete(id)) resolve(false);
      }, 60_000);
      pendingPermissions.set(id, {
        callback: (allow) => {
          clearTimeout(timer);
          resolve(Boolean(allow));
        },
        origin,
        types: ["cast"],
        isPrivate: priv,
        contents,
      });
      send(ownerCtx(contents), "agzos:permission-request", {
        id,
        origin,
        types: ["cast"],
        mediaTypes: [],
      });
    }).finally(() => castAsking.delete(key));
    castAsking.set(key, asking);
    return asking;
  },
  // A casca mostra o botão de transmissão da guia que está transmitindo.
  onSessions: (contents) => {
    const where = tabOfContents.get(contents.id);
    if (where) send(where.ctx, "agzos:cast-sessions", castSessionsOfTab(contents.id, where.id));
  },
});
function castSessionsOfTab(contentsId, tabId) {
  return {
    tabId,
    sessions: castService
      .sessionsOf(contentsId)
      .map(({ ownerKey: _ownerKey, ...session }) => session),
  };
}

// --- 5.5 (bloco V, flag volume_boost): volume por guia de 0 % a 600 % ---
// Estado por guia em electron/volume.cjs (chave: janela + id da guia, ou a página do PWA);
// o script roda no mundo isolado 4141. A casca recebe um resumo por webContents
// (`agzos:volume`) e manda os comandos por `volume:*`.
const volumeCtxIds = new WeakMap();
let volumeCtxSeq = 0;
function volumeCtxKey(ctx) {
  let id = volumeCtxIds.get(ctx);
  if (!id) {
    id = ++volumeCtxSeq;
    volumeCtxIds.set(ctx, id);
  }
  return `t${id}:`;
}
function volumeKeyOf(contents) {
  const where = tabOfContents.get(contents.id);
  if (where) return `${volumeCtxKey(where.ctx)}${where.id}`;
  if (pwaWindowOfPage.get(contents)) return `pwa:${contents.id}`;
  return null;
}
const volumeDirty = new Map();
let volumeTimer = null;
const volumeService = volumeLib.createVolumeService({
  enabled: () => featureFlags().volume_boost === true,
  keyOf: volumeKeyOf,
  isPrivate: (contents) => isPrivateContents(contents),
  getMeta: (key) => database?.getMeta(key) ?? null,
  setMeta: (key, value) => database?.setMeta(key, value),
  notify: (contents) => {
    volumeDirty.set(contents.id, contents);
    if (volumeTimer) return;
    volumeTimer = setTimeout(flushVolumeNotices, 60);
  },
});
/** Resumo de um webContents para a casca da janela `ctx` (`tabId` só nas guias dela). */
function volumeItem(contents, ctx) {
  const info = volumeService.info(contents);
  if (!info) return null;
  const where = tabOfContents.get(contents.id);
  return {
    ...info,
    kind: where ? "tab" : "pwa",
    tabId: where && where.ctx === ctx ? where.id : null,
    title: (contents.getTitle() || info.host || "Página").slice(0, 120),
  };
}
function flushVolumeNotices() {
  volumeTimer = null;
  const dirty = [...volumeDirty.values()];
  volumeDirty.clear();
  for (const ctx of contexts.values()) {
    for (const contents of dirty) {
      const item = contents.isDestroyed() ? null : volumeItem(contents, ctx);
      if (item) send(ctx, "agzos:volume", item);
    }
  }
}
function wireVolume(contents) {
  const id = contents.id;
  volumeService.attach(contents);
  contents.once("destroyed", () => broadcast("agzos:volume", { contentsId: id, gone: true }));
}
/** webContents de guia ou de PWA que a casca pode controlar (outros: null). */
function volumeTarget(target) {
  if (!Number.isSafeInteger(target)) return null;
  const contents = webContents.fromId(target);
  if (!contents || contents.isDestroyed() || volumeKeyOf(contents) === null) return null;
  return contents;
}

// Enviar ao Flix (electron/flix.cjs): token cifrado no safeStorage, cookies só do site enviado.
let flixInstance = null;
// Último clique direito por guia (webContents.id): os comandos flix.sendLink/sendMedia leem daqui.
const flixTargets = new Map();
function flixService() {
  allowTestKeyring();
  flixInstance ??= flixLib.createFlix({
    userDataDir: app.getPath("userData"),
    safeStorage,
    fetch: async (url, init) => {
      try {
        return await net.fetch(url, init);
      } catch (error) {
        if (init?.signal?.aborted) throw error;
        return fetch(url, init);
      }
    },
    getMeta: (key) => database?.getMeta(key) ?? null,
    setMeta: (key, value) => database?.setMeta(key, value),
    emit: (channel, payload) => broadcast(channel, payload),
    cookiesOf: (contents) => contents.session.cookies.get({}),
    mediaOf: (contents) => ytdlpPageMedia(contents),
  });
  return flixInstance;
}

// 5.0: yt-dlp (downloads de vídeo). O gerenciador de downloads nasce em startServices; aqui
// só se chama quando um download começa.
// 5.1: configuração (meta ytdlpConfig) e fila persistente do yt-dlp.
let ytdlpConfigCache = null;
const ytdlpConfig = {
  get() {
    if (!ytdlpConfigCache) {
      let saved = null;
      try {
        saved = database?.getMeta("ytdlpConfig") ?? null;
      } catch {
        saved = null;
      }
      ytdlpConfigCache = ytdlp.tools.parseYtdlpConfig(saved);
    }
    return ytdlpConfigCache;
  },
  set(patch) {
    const next = ytdlp.tools.mergeYtdlpConfig(ytdlpConfig.get(), patch);
    ytdlpConfigCache = next;
    database?.setMeta("ytdlpConfig", next);
    broadcast("agzos:ytdlp-config", next);
    return next;
  },
};

const ytdlpService = ytdlp.createYtdlpService({
  spawn: require("node:child_process").spawn,
  execFile: require("node:child_process").execFile,
  userDataDir: () => app.getPath("userData"),
  getMeta: (key) => database?.getMeta(key) ?? null,
  setMeta: (key, value) => database?.setMeta(key, value),
  downloads: { startExternal: (fields) => downloads.startExternal(fields) },
  routeFor: ({ url, filename, mime }) => {
    const route = routeDownload(downloadsConfig(), { filename, mime, url }, downloadsDir());
    return { dir: route.dir, tags: route.tags };
  },
  fetchImpl: async (url, init) => {
    try {
      return await net.fetch(url, init);
    } catch {
      return fetch(url, init);
    }
  },
  emit: (channel, payload) => broadcast(channel, payload),
  enabled: () => featureFlags().ytdlp,
  // 5.0.2: o próprio Electron é o runtime de JS que o YouTube exige (ELECTRON_RUN_AS_NODE).
  jsRuntime: process.execPath,
  // Cookies só da guia da janela que pediu (a sessão dela: perfil, Session Tab ou anônima).
  cookiesFor: async (ctx, tabId, url) => {
    let entry = tabId != null ? ctx?.views?.get(tabId) : null;
    // 5.1: links colados no gerenciador (sem guia de origem): vale uma guia aberta DESTA janela
    // que esteja no mesmo site do link, nunca a de outra janela nem a de outro site.
    if (!entry && url && ctx?.views) {
      const wanted = new Set(ytdlp.cookieDomainsOf(url));
      for (const candidate of ctx.views.values()) {
        const view = candidate?.view?.webContents;
        if (!view || view.isDestroyed()) continue;
        if (ytdlp.cookieDomainsOf(view.getURL()).some((domain) => wanted.has(domain))) {
          entry = candidate;
          break;
        }
      }
    }
    const contents = entry?.view?.webContents;
    if (!contents || contents.isDestroyed()) return null;
    return contents.session.cookies.get({});
  },
  // 5.0.3: prova do Electron como node (uma vez por versão), reprodução do plano B de mídia e a
  // atualização do binário gerenciado (no máximo uma checagem por dia).
  probeKey: process.versions.electron,
  capture: ytdlp.execCapture(require("node:child_process").execFile),
  latestTag: async () => {
    const url = "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest";
    const init = {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "Agzos-Browser" },
      cache: "no-store",
    };
    const response = await net.fetch(url, init).catch(() => fetch(url, init));
    if (!response.ok) return null;
    return ytdlp.tagOf(await response.text());
  },
  tabAgentFor: (ctx, tabId) => {
    const contents = ctx?.views?.get(tabId)?.view?.webContents;
    if (!contents || contents.isDestroyed()) return null;
    return { userAgent: contents.getUserAgent(), pageUrl: contents.getURL() };
  },
  mediaFor: (ctx, tabId) => ytdlpPageMedia(ctx?.views?.get(tabId)?.view?.webContents),
});

const ytdlpQueue = ytdlpQueueModule.createQueue({
  service: ytdlpService,
  helpers: {
    cleanUrl: ytdlp.cleanUrl,
    cleanText: ytdlp.tools.textOf,
    qualities: ytdlp.QUALITY_KEYS,
    friendlyError: ytdlp.friendlyError,
  },
  config: () => ytdlpConfig.get(),
  getMeta: (key) => database?.getMeta(key) ?? null,
  setMeta: (key, value) => database?.setMeta(key, value),
  emit: (channel, payload) => broadcast(channel, payload),
});

// 4.5: requisições capturadas para o API Scratchpad, avisadas à janela da guia.
const netCapture = createNetCapture({
  emit: (owner, payload) => send(owner, "agzos:net-capture", payload),
});

// 4.5: extensões (criadas no ready, quando a sessão padrão existe).
let extensions = null;

function startExtensions() {
  try {
    extensions = createExtensions({
      ses: session.defaultSession,
      fs,
      store: {
        get: () => database?.getMeta("extensions") ?? [],
        set: (list) => database?.setMeta("extensions", list),
      },
      download: async (url) => {
        const response = await net.fetch(url, { redirect: "follow" });
        // 204/404: a loja não tem esse id (ou não serve para esta versão do Chromium).
        if (!response.ok || response.status === 204) {
          throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
        }
        return Buffer.from(await response.arrayBuffer());
      },
      // 5.5.8: .crx de endereço próprio: https em cada salto, sem cookies, 20 MB, 30 s.
      downloadUrl: async (url) => {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 30_000);
        try {
          let target = url;
          for (let hop = 0; hop < 4; hop += 1) {
            if (!isSafeHttps(target)) throw new Error("https");
            const response = await net.fetch(target, {
              redirect: "manual",
              credentials: "omit",
              signal: ac.signal,
            });
            const location = response.headers.get("location");
            if (response.status >= 300 && response.status < 400 && location) {
              target = new URL(location, target).href;
              continue;
            }
            if (!response.ok) {
              throw Object.assign(new Error(`HTTP ${response.status}`), {
                status: response.status,
              });
            }
            if (response.url && !isSafeHttps(response.url)) throw new Error("https");
            return await readBodyLimited(response, 20 * 1024 * 1024);
          }
          throw new Error("redirects");
        } finally {
          clearTimeout(timer);
        }
      },
      fetchText: async (url) => {
        const response = await net.fetch(url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.text()).slice(0, 256 * 1024);
      },
      extensionsDir: path.join(app.getPath("userData"), "Extensions"),
      chromeVersion: process.versions.chrome,
    });
    void extensions
      .loadAll()
      .catch(() => {})
      .then(() => {
        // 4.6.1: procura versão nova depois da abertura e a cada 6 h; só avisa (badge).
        const check = () =>
          void extensions
            ?.checkUpdates()
            .then((count) => count && broadcast("agzos:extensions-changed", {}))
            .catch(() => {});
        setTimeout(check, 20_000).unref?.();
        setInterval(check, 6 * 60 * 60 * 1000).unref?.();
      });
  } catch (error) {
    extensions = null;
    console.error("Agzos: extensões indisponíveis.", error);
  }
}

// 4.5: Widevine. Só o Electron da castLabs (ECS, "+wvcus") tem `components`: ele baixa e
// registra o CDM oficial do Google. Só reprodução: o app nunca lê chave nem grava mídia.
const electronComponents = require("electron").components ?? null;
let widevineState = electronComponents
  ? { state: "loading", detail: "" }
  : { state: "unavailable", detail: "" };

function startWidevine() {
  if (!electronComponents) return;
  electronComponents.whenReady().then(
    () => {
      widevineState = { state: "ready", detail: "" };
    },
    (error) => {
      widevineState = { state: "error", detail: String(error?.message ?? error).slice(0, 200) };
    },
  );
}

function widevineStatus() {
  let version = null;
  try {
    const status = electronComponents?.status?.() ?? {};
    const cdm = Object.values(status).find((item) => /widevine/i.test(String(item?.title ?? "")));
    version = cdm?.version ?? null;
  } catch {
    version = null;
  }
  return { ...widevineState, version };
}

/** Toda janela atualiza a barra e o menu de extensões depois da mudança. */
async function extensionsChanged(pending) {
  const result = await pending;
  broadcast("agzos:extensions-changed", {});
  return result;
}

/** Área do ícone vinda da casca, ou o canto direito da barra se não vier. */
function validAnchor(anchor) {
  const ok = anchor && ["x", "y", "width", "height"].every((key) => Number.isFinite(anchor[key]));
  return ok
    ? {
        x: anchor.x,
        y: anchor.y,
        width: Math.max(1, anchor.width),
        height: Math.max(1, anchor.height),
      }
    : null;
}

// 4.6: pop-up de extensão. Uma janela sem moldura na sessão das guias (as APIs chrome.*
// da extensão funcionam), do tamanho que a página pede, alinhada à direita do ícone e
// abaixo dele; fecha ao perder o foco (menos com o DevTools aberto).
// 4.6.1: cada abertura é uma janela nova medida depois do load e remedida enquanto a
// página monta (pop-ups que buscam dados crescem depois); fechar destrói a janela.
let extensionPopup = null;
// Clique no ícone da extensão aberta: o blur fecha antes do clique chegar; não reabre.
let lastPopupClose = { dir: null, at: 0 };

function closeExtensionPopup() {
  const popup = extensionPopup;
  extensionPopup = null;
  if (popup && !popup.window.isDestroyed()) popup.window.destroy();
}

function openExtensionPopup(ctx, info, anchor, { inspect = false } = {}) {
  closeExtensionPopup();
  if (ctx.window.isDestroyed()) return;
  const content = ctx.window.getContentBounds();
  const area = anchor ?? { x: content.width - 48, y: 64, width: 32, height: 32 };
  const window = new BrowserWindow({
    parent: ctx.window,
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    // Tamanho de partida razoável (se a medida atrasar, nada de faixa de 64 px).
    width: 360,
    height: 240,
    backgroundColor: "#ffffff",
    webPreferences: {
      session: session.defaultSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  const popup = { window, dir: info.dir };
  extensionPopup = popup;
  let size = { width: 360, height: 240 };
  const place = () => {
    if (window.isDestroyed() || ctx.window.isDestroyed()) return;
    const bounds = ctx.window.getContentBounds();
    const workArea = screen.getDisplayMatching(bounds).workArea;
    window.setBounds(popupPlacement({ anchor: area, content: bounds, workArea, ...size }));
  };
  place();
  const reveal = () => {
    if (!window.isDestroyed() && !window.isVisible()) window.show();
  };
  const measure = async () => {
    if (window.isDestroyed()) return;
    let result;
    try {
      result = await window.webContents.executeJavaScript(POPUP_MEASURE);
    } catch {
      return; // Página fechou ou navegou no meio.
    }
    if (window.isDestroyed() || !result || result.empty) return;
    const next = {
      width: Number(result.width) || size.width,
      height: Number(result.height) || size.height,
    };
    if (Math.abs(next.width - size.width) > 1 || Math.abs(next.height - size.height) > 1) {
      size = next;
      place();
    }
    reveal();
  };
  // Mede logo após o load e segue medindo: rápido nos primeiros segundos, depois devagar.
  let timer = null;
  const watch = (startedAt) => {
    clearTimeout(timer);
    if (window.isDestroyed()) return;
    void measure().then(() => {
      if (window.isDestroyed()) return;
      timer = setTimeout(() => watch(startedAt), Date.now() - startedAt < 2500 ? 120 : 600);
    });
  };
  window.webContents.on("did-finish-load", () => watch(Date.now()));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isWebUrl(url)) send(ctx, "agzos:open-request", { url });
    return { action: "deny" };
  });
  // Página que não termina o load: aparece no tamanho de partida.
  setTimeout(reveal, 1500);
  window.on("blur", () => {
    if (window.isDestroyed() || window.webContents.isDevToolsOpened()) return;
    lastPopupClose = { dir: info.dir, at: Date.now() };
    if (extensionPopup === popup) extensionPopup = null;
    window.destroy();
  });
  window.on("closed", () => {
    clearTimeout(timer);
    if (extensionPopup === popup) extensionPopup = null;
  });
  void window.loadURL(info.popup).catch(() => {});
  if (inspect) window.webContents.openDevTools({ mode: "detach" });
}

/** Origem da guia (para "acesso a este site"). */
function tabOrigin(ctx, tabId) {
  const contents = tabContents(ctx, tabId);
  try {
    const url = new URL(contents?.getURL() ?? "");
    return /^https?:$/.test(url.protocol) ? url.origin : null;
  } catch {
    return null;
  }
}

function isExecutableFile(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (process.platform !== "win32") fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** cloudflared: o escolhido pelo usuário (meta cloudflaredPath), o PATH ou as pastas padrão. */
function cloudflaredBinary() {
  const configured = database?.getMeta("cloudflaredPath");
  return findCloudflared(
    {
      configured: typeof configured === "string" ? configured : null,
      env: process.env,
      platform: process.platform,
      home: os.homedir(),
    },
    isExecutableFile,
  );
}

const gxControl = createGxControl({
  cores: Math.max(1, os.cpus().length),
  metrics: () => app.getAppMetrics(),
  tabs: gxTabs,
  hibernate: (ctx, id) => hibernateTab(ctx, id),
  sessions: () => pageSessions(),
});

/** Cache de disco das sessões das páginas (bytes). */
async function gxCacheSize() {
  let total = 0;
  for (const ses of pageSessions()) {
    total += await ses.getCacheSize().catch(() => 0);
  }
  return total;
}

/**
 * Limpeza do GX Control: cache HTTP, código compilado, shaders e Cache Storage dos sites.
 * Cookies, logins e dados dos sites (localStorage, IndexedDB) ficam.
 */
async function gxClearCache() {
  const before = await gxCacheSize();
  for (const ses of pageSessions()) {
    await ses.clearCache().catch(() => {});
    await ses.clearCodeCaches({}).catch(() => {});
    await ses.clearHostResolverCache().catch(() => {});
    await ses.clearStorageData({ storages: ["shadercache", "cachestorage"] }).catch(() => {});
  }
  const after = await gxCacheSize();
  return { freedBytes: Math.max(0, before - after), cacheBytes: after };
}

/** Guia hibernada volta com o histórico (voltar/avançar e rolagem da página). */
function restoreHibernated(contents, history, url) {
  const current = history.entries[history.index];
  const { main, isolated } = adblock ? adblock.scriptletsFor(url) : { main: [], isolated: [] };
  // Site com scriptlets precisa da preparação com about:blank, que impede o restore:
  // volta só a página atual (mesmo caminho de uma guia nova).
  if (current?.url !== url || main.length || isolated.length) {
    void loadWithScriptlets(contents, url);
    return;
  }
  contents.navigationHistory.restore(history).catch(() => {
    if (!contents.isDestroyed()) void loadWithScriptlets(contents, url);
  });
}

// --- Picture-in-picture (qualquer player: YouTube, Vimeo, players embutidos em iframe). ---

// Vídeos do quadro, inclusive dentro de shadow DOM (players em web components).
const PIP_FIND_VIDEOS = `const agzosVideos = () => {
  const found = [];
  const visit = (root, depth) => {
    for (const video of root.querySelectorAll("video")) found.push(video);
    if (depth > 3) return;
    for (const element of root.querySelectorAll("*")) {
      if (element.shadowRoot) visit(element.shadowRoot, depth + 1);
    }
  };
  visit(document, 0);
  return found.filter((video) => video.readyState > 0 && video.videoWidth > 0);
};
const agzosScore = (video) => {
  const rect = video.getBoundingClientRect();
  const area = Math.max(0, rect.width) * Math.max(0, rect.height);
  return (video.paused ? 0 : 1e9) + area;
};`;

// Nota do melhor vídeo do quadro (-1 sem vídeo; 2e9 quando este quadro já está em PiP).
const PIP_SCAN_SOURCE = `(() => {
  ${PIP_FIND_VIDEOS}
  if (document.pictureInPictureElement) return 2e9;
  return agzosVideos().reduce((best, video) => Math.max(best, agzosScore(video)), -1);
})()`;

const PIP_TOGGLE_SOURCE = `(async () => {
  ${PIP_FIND_VIDEOS}
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture();
    return "off";
  }
  const video = agzosVideos().sort((a, b) => agzosScore(b) - agzosScore(a))[0];
  if (!video) return "none";
  // Alguns players desligam o PiP do navegador; o usuário pediu, então vale.
  video.disablePictureInPicture = false;
  video.removeAttribute("disablepictureinpicture");
  await video.requestPictureInPicture();
  return "on";
})()`;

// Guias com vídeo em PiP: não hibernam (a janela flutuante fecharia).
const pipContents = new WeakSet();

function liveFrames(contents) {
  try {
    return contents.mainFrame.framesInSubtree.filter((frame) => !frame.detached);
  } catch {
    return [];
  }
}

/**
 * Liga ou desliga o PiP da guia: escolhe o vídeo tocando (e maior) em todos os quadros. O
 * gesto do usuário (atalho, botão, menu) vai junto (`userGesture`), que o Chromium exige.
 */
async function toggleNativePip(contents) {
  if (!contents || contents.isDestroyed()) return { ok: false, active: false };
  let best = null;
  let bestScore = -1;
  for (const frame of liveFrames(contents)) {
    const score = await frame.executeJavaScript(PIP_SCAN_SOURCE).catch(() => -1);
    if (typeof score === "number" && score > bestScore) {
      best = frame;
      bestScore = score;
    }
  }
  if (!best) return { ok: false, active: false, reason: "sem-video" };
  try {
    const result = await best.executeJavaScript(PIP_TOGGLE_SOURCE, true);
    const active = result === "on";
    if (active) pipContents.add(contents);
    else pipContents.delete(contents);
    emitTab(contents, { type: "pip", active });
    return { ok: result !== "none", active };
  } catch (error) {
    console.error("Agzos: picture-in-picture falhou.", error);
    return { ok: false, active: false, reason: "erro" };
  }
}

// --- 4.9: janela de vídeo (electron/video-window.cjs). ---

// "agzos" (janela de vídeo com controles) ou "nativo" (PiP do Chromium). A casca manda a
// preferência a cada pedido e ela fica em meta:pipMode, que vale também para os apps
// instalados e para o menu de contexto da página.
function currentPipMode(mode = null) {
  if (mode === "agzos" || mode === "nativo") {
    try {
      if (database?.getMeta("pipMode") !== mode) database?.setMeta("pipMode", mode);
    } catch {
      // Sem banco: vale só agora.
    }
    return mode;
  }
  try {
    return database?.getMeta("pipMode") === "nativo" ? "nativo" : "agzos";
  } catch {
    return "agzos";
  }
}
// Uma janela de vídeo por vez: { win, overlay, owner, view, contents, frame, frames, key, ... }.
let videoWindow = null;
// 4.9.1: dono da página de cada app instalado (preenchido por openPwaWindowHere).
const pwaVideoOwners = new WeakMap();

/**
 * Dono da página de uma guia: tirar da janela do navegador, devolver e avisar a casca.
 * Os apps instalados têm o deles (pwaVideoOwners). `view` é a WebContentsView da página.
 */
function tabVideoOwner(contents, { ctx, id }) {
  const entry = ctx.views.get(id);
  if (!entry) return null;
  return {
    view: entry.view,
    window: ctx.window,
    alive: () => !ctx.window.isDestroyed() && ctx.views.get(id) === entry,
    detach: () => {
      closePanelLayer(ctx, { notify: true });
      ctx.window.contentView.removeChildView(entry.view);
      ctx.covered.add(id);
      applyLayout(ctx);
    },
    active: (on) => {
      if (contents.isDestroyed() || !tabOfContents.has(contents.id)) return;
      emitTab(contents, { type: "pip", active: on });
      emitTab(contents, { type: "video-window", active: on });
    },
    restore: ({ focus }) => {
      ctx.covered.delete(id);
      if (ctx.window.isDestroyed()) return;
      if (ctx.views.get(id) === entry) {
        ctx.window.contentView.addChildView(entry.view);
        raisePanelLayer(ctx);
      }
      applyLayout(ctx);
      if (focus) {
        if (ctx.window.isMinimized()) ctx.window.restore();
        ctx.window.focus();
      }
    },
  };
}

/**
 * Liga ou desliga o PiP de uma página (guia ou app instalado): a janela de vídeo, salvo
 * preferência pelo PiP do Chromium.
 */
async function togglePictureInPicture(contents, mode = null) {
  const pipMode = currentPipMode(mode);
  if (!contents || contents.isDestroyed()) return { ok: false, active: false };
  if (videoWindow?.contents === contents) {
    closeVideoWindow();
    return { ok: true, active: false };
  }
  const where = tabOfContents.get(contents.id);
  const owner = where ? tabVideoOwner(contents, where) : (pwaVideoOwners.get(contents) ?? null);
  if (pipMode === "agzos" && owner) return openVideoWindow(contents, owner);
  return toggleNativePip(contents);
}

async function openVideoWindow(contents, owner) {
  if (!owner.alive()) return { ok: false, active: false };
  if (videoWindow) closeVideoWindow();
  let best = null;
  let bestScore = -1;
  for (const frame of liveFrames(contents)) {
    const score = await frame.executeJavaScript(PIP_SCAN_SOURCE).catch(() => -1);
    if (typeof score === "number" && score > bestScore) {
      best = frame;
      bestScore = score;
    }
  }
  if (!best || bestScore < 0) return { ok: false, active: false, reason: "sem-video" };
  const key = `__agzosVideo${require("node:crypto").randomBytes(6).toString("hex")}`;
  const marked = await best
    .executeJavaScript(videoWin.pageScript(videoWin.isolateInPage, { key, childUrl: null }))
    .catch(() => null);
  if (!marked) return { ok: false, active: false, reason: "sem-video" };
  // Player embutido: o <iframe> de cada nível também ocupa a página de cima.
  const frames = [best];
  for (let frame = best; frame.parent; frame = frame.parent) {
    await frame.parent
      .executeJavaScript(videoWin.pageScript(videoWin.isolateInPage, { key, childUrl: frame.url }))
      .catch(() => null);
    frames.push(frame.parent);
  }
  const restoreScript = videoWin.pageScript(videoWin.restoreInPage, { key });
  if (!owner.alive() || contents.isDestroyed() || videoWindow) {
    for (const frame of frames) {
      if (!frame.detached) frame.executeJavaScript(restoreScript).catch(() => {});
    }
    return { ok: false, active: false };
  }
  let saved = null;
  try {
    saved = database?.getMeta("videoWindowBounds") ?? null;
  } catch {
    saved = null;
  }
  const display = screen.getDisplayMatching(owner.window.getBounds());
  const bounds = videoWin.initialBounds({
    videoWidth: marked.width,
    videoHeight: marked.height,
    workArea: display.workArea,
    saved,
  });
  const win = new BrowserWindow({
    title: contents.getTitle() || "Janela de vídeo",
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: 240,
    minHeight: 135,
    maxWidth: Math.round(display.workArea.width * 0.8),
    maxHeight: Math.round(display.workArea.height * 0.8),
    frame: false,
    thickFrame: true,
    show: false,
    alwaysOnTop: true,
    fullscreenable: false,
    maximizable: false,
    backgroundColor: "#000000",
    ...(process.platform === "darwin" ? {} : { icon: path.join(__dirname, "icons", "icon.png") }),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  // Por cima das outras janelas, como o PiP do sistema: é para isso que ela existe.
  win.setAlwaysOnTop(true, "floating");
  if (process.platform === "darwin") {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (bounds.ratio > 0) win.setAspectRatio(bounds.ratio);
  }
  const overlay = createLayerView(WebContentsView, {
    preload: path.join(__dirname, "video-window-preload.cjs"),
  });
  const { view } = owner;
  owner.detach();
  win.contentView.addChildView(view);
  win.contentView.addChildView(overlay);
  const current = {
    win,
    overlay,
    owner,
    view,
    contents,
    frame: best,
    frames,
    key,
    ratio: bounds.ratio,
    misses: 0,
    closing: false,
    timer: null,
    saveTimer: null,
    cleanup: [],
  };
  videoWindow = current;
  const layout = () => {
    if (win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    view.setBounds({ x: 0, y: 0, width, height });
    overlay.setBounds({ x: 0, y: 0, width, height });
  };
  layout();
  const saveBounds = () => {
    clearTimeout(current.saveTimer);
    current.saveTimer = setTimeout(() => {
      if (!win.isDestroyed()) database?.setMeta("videoWindowBounds", win.getBounds());
    }, 300);
  };
  win.on("resize", () => {
    layout();
    saveBounds();
  });
  win.on("move", saveBounds);
  win.on("close", (event) => {
    if (current.closing || quitting) return;
    // Fechar a janela (Alt+F4, ⌘W) é o mesmo que o ×: pausa e devolve a página.
    event.preventDefault();
    closeVideoWindow({ pause: true });
  });
  win.on("closed", () => {
    if (videoWindow === current) closeVideoWindow({ restore: false });
  });
  // A página foi embora (outro endereço, travou): a guia volta para a janela dela.
  const onNavigate = (details) => {
    if (details.isMainFrame && !details.isSameDocument) closeVideoWindow();
  };
  const onGone = () => closeVideoWindow();
  contents.on("did-start-navigation", onNavigate);
  contents.on("render-process-gone", onGone);
  current.cleanup.push(() => {
    contents.off("did-start-navigation", onNavigate);
    contents.off("render-process-gone", onGone);
  });
  // A camada carregada mostra a janela (sem roubar o foco da janela de origem).
  overlay.webContents.once("did-finish-load", () => {
    if (!win.isDestroyed() && !win.isVisible()) win.showInactive();
  });
  void overlay.webContents
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(videoWin.controlsHtml())}`)
    .catch(() => {});
  pipContents.add(contents);
  gxControl.visible(contents.id);
  owner.active(true);
  current.timer = setInterval(() => void pushVideoState(), 500);
  return { ok: true, active: true };
}

/** Estado do vídeo para a camada. Sem vídeo por 2 s (trocou de página): volta à guia. */
async function pushVideoState() {
  const current = videoWindow;
  if (!current || current.overlay.webContents.isDestroyed()) return;
  const raw = current.frame.detached
    ? null
    : await current.frame
        .executeJavaScript(videoWin.pageScript(videoWin.stateInPage, { key: current.key }))
        .catch(() => null);
  if (videoWindow !== current) return;
  if (!raw) {
    current.misses += 1;
    if (current.misses >= 4) closeVideoWindow();
    return;
  }
  current.misses = 0;
  if (raw.videoWidth > 0 && raw.videoHeight > 0) {
    const nextRatio = raw.videoWidth / raw.videoHeight;
    if (Math.abs(current.ratio - nextRatio) > 0.05) {
      current.ratio = nextRatio;
      if (process.platform === "darwin" && !current.win.isDestroyed()) {
        current.win.setAspectRatio(nextRatio);
      }
    }
  }
  const title = current.contents.isDestroyed() ? "" : current.contents.getTitle();
  if (!current.win.isDestroyed()) current.win.setTitle(title || "Janela de vídeo");
  current.overlay.webContents.send("video-window:state", videoWin.overlayState(raw, title));
}

/**
 * Fecha a janela de vídeo. `restore`: a página volta para a guia (falso quando a guia está
 * fechando); `pause`: o × pausa, como no PiP do Chrome; "voltar para a guia" não pausa.
 */
function closeVideoWindow({ restore = true, pause = false, focus = false } = {}) {
  const current = videoWindow;
  if (!current) return;
  videoWindow = null;
  current.closing = true;
  clearInterval(current.timer);
  clearTimeout(current.saveTimer);
  for (const undo of current.cleanup) undo();
  const { contents, win, overlay, view, key } = current;
  if (!win.isDestroyed()) {
    win.contentView.removeChildView(overlay);
    win.contentView.removeChildView(view);
  }
  if (!overlay.webContents.isDestroyed()) overlay.webContents.close();
  if (!contents.isDestroyed()) {
    const restoreScript = videoWin.pageScript(videoWin.restoreInPage, { key });
    const pauseFirst =
      pause && !current.frame.detached
        ? current.frame
            .executeJavaScript(
              videoWin.pageScript(videoWin.commandInPage, { key, command: { type: "pause" } }),
            )
            .catch(() => {})
        : Promise.resolve();
    void pauseFirst.then(() => {
      for (const frame of current.frames) {
        if (!frame.detached) frame.executeJavaScript(restoreScript).catch(() => {});
      }
    });
    pipContents.delete(contents);
    current.owner.active(false);
    if (restore) current.owner.restore({ focus });
  }
  if (!win.isDestroyed()) win.destroy();
}

ipcMain.on("video-window:run", (event, raw) => {
  const current = videoWindow;
  if (!current || event.sender !== current.overlay.webContents) return;
  const command = videoWin.videoCommand(raw);
  if (!command) return;
  if (command.type === "back") return closeVideoWindow({ focus: true });
  if (command.type === "close") return closeVideoWindow({ pause: true });
  if (current.frame.detached) return;
  // Com gesto do usuário: o play() precisa dele (autoplay-policy user-gesture-required).
  void current.frame
    .executeJavaScript(
      videoWin.pageScript(videoWin.commandInPage, { key: current.key, command }),
      true,
    )
    .catch(() => {})
    .then(() => pushVideoState());
});

ipcMain.on("video-window:ready", (event) => {
  if (videoWindow && event.sender === videoWindow.overlay.webContents) void pushVideoState();
});

// --- Prévia da guia (cartão ao pausar o mouse; ver hover-card.cjs). ---

function previewLayer(ctx) {
  if (ctx.preview && !ctx.preview.webContents.isDestroyed()) return ctx.preview;
  // Só a casca mexe no cartão: nada de navegar, abrir janelas ou receber foco de teclado.
  const view = createLayerView(WebContentsView);
  void view.webContents
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(HOVER_CARD_HTML)}`)
    .catch(() => {});
  ctx.preview = view;
  ctx.previewReady = new Promise((resolve) => {
    view.webContents.once("did-finish-load", resolve);
    view.webContents.once("destroyed", resolve);
  });
  return view;
}

/** Memória e CPU do processo da página (sites iguais podem dividir o mesmo processo). */
function tabMetrics(contents) {
  try {
    const pid = contents.getOSProcessId();
    const metric = app.getAppMetrics().find((item) => item.pid === pid);
    let shared = 0;
    for (const other of allTabContents()) {
      if (!other.isDestroyed() && other.getOSProcessId() === pid) shared += 1;
    }
    // No Windows os bytes privados são o número do Gerenciador de Tarefas.
    const memoryKB = metric?.memory?.privateBytes ?? metric?.memory?.workingSetSize ?? null;
    return {
      pid,
      memoryKB,
      cpu: metric?.cpu?.percentCPUUsage ?? null,
      shared: Math.max(1, shared),
    };
  } catch {
    return {};
  }
}

let previewSeq = 0;

async function showPreview(ctx, { id, rect, side, card }) {
  // Um overlay por vez: com painel aberto não há prévia.
  if (ctx.overlay?.model) return;
  const seq = ++previewSeq;
  ctx.previewSeq = seq;
  const view = previewLayer(ctx);
  await ctx.previewReady;
  const contents = tabContents(ctx, id);
  const model = { ...card };
  if (contents) {
    model.stats = [...metricRows(tabMetrics(contents)), ...(card.stats ?? [])];
    // Guia à vista: foto na hora (a miniatura guardada pode estar velha).
    if (id === ctx.activeTabId && isVisible(contents)) {
      try {
        const image = await contents.capturePage();
        if (!image.isEmpty()) {
          const small = image.resize({ width: 560, quality: "good" });
          model.image = `data:image/jpeg;base64,${small.toJPEG(78).toString("base64")}`;
        }
      } catch {
        // Fica a miniatura guardada.
      }
    }
  }
  if (ctx.previewSeq !== seq || view.webContents.isDestroyed() || ctx.window.isDestroyed()) return;
  let height = 0;
  try {
    height = Number(
      await view.webContents.executeJavaScript(`window.render(${JSON.stringify(model)})`),
    );
  } catch {
    return;
  }
  if (ctx.previewSeq !== seq || ctx.window.isDestroyed()) return;
  const [width, windowHeight] = ctx.window.getContentSize();
  // Por cima de tudo (guias abertas depois ficariam na frente).
  ctx.window.contentView.addChildView(view);
  view.setBounds(cardBounds(rect, { width, height: windowHeight }, height || 200, side));
}

// --- Seletor do Ctrl+Tab na camada acima da página (switcher-layer.cjs). ---

function switcherLayer(ctx) {
  if (ctx.switcherView && !ctx.switcherView.webContents.isDestroyed()) return ctx.switcherView;
  const view = createLayerView(WebContentsView);
  const contents = view.webContents;
  // Clique num cartão: agzos-switcher://N vira "confirmar a guia N".
  contents.on("will-navigate", (event, url) => {
    event.preventDefault();
    const index = switcherChoice(url);
    if (index !== null) send(ctx, "agzos:switcher-key", { key: "commit", index });
  });
  // Teclas com o foco na camada (depois de um clique) valem como na página.
  contents.on("before-input-event", (event, input) => {
    if (input.type === "keyUp" && (input.key === "Control" || input.key === "Meta")) {
      send(ctx, "agzos:modifier-up", { key: input.key });
    } else if (input.type === "keyDown" && SWITCHER_KEYS.has(input.key)) {
      event.preventDefault();
      send(ctx, "agzos:switcher-key", { key: input.key });
    } else if (input.type === "keyDown") {
      forwardAppShortcut(ctx, input, event, { page: true, contents });
    }
  });
  void contents
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SWITCHER_HTML)}`)
    .catch(() => {});
  ctx.switcherView = view;
  ctx.switcherReady = new Promise((resolve) => {
    contents.once("did-finish-load", resolve);
    contents.once("destroyed", resolve);
  });
  return view;
}

let switcherSeq = 0;

/** model: { cards, index, dark } desenha; { index } só muda a seleção; null esconde. */
async function renderSwitcher(ctx, model) {
  const seq = ++switcherSeq;
  ctx.switcherSeq = seq;
  if (!model) {
    const view = ctx.switcherView;
    if (!view || view.webContents.isDestroyed()) return;
    const hadFocus = view.webContents.isFocused();
    view.setBounds(HIDDEN_RECT);
    // Clicou num cartão: o foco volta para a página ativa.
    if (hadFocus) activeViewEntry(ctx)?.view.webContents.focus();
    return;
  }
  const view = switcherLayer(ctx);
  await ctx.switcherReady;
  if (ctx.switcherSeq !== seq || view.webContents.isDestroyed() || ctx.window.isDestroyed()) {
    return;
  }
  const [width, height] = ctx.window.getContentSize();
  if (!Array.isArray(model.cards)) {
    void view.webContents
      .executeJavaScript(`window.select(${Number(model.index) || 0})`)
      .catch(() => {});
    return;
  }
  let size = null;
  try {
    // Desenha com a largura da janela (com 0 px os cartões ficariam empilhados) e depois
    // encolhe para o tamanho do painel. A camada é transparente: a página segue à vista.
    view.setBounds({ x: 0, y: 0, width, height });
    const layout = { ...model, maxWidth: Math.max(240, Math.min(1040, width - 96)) };
    size = await view.webContents.executeJavaScript(`window.render(${JSON.stringify(layout)})`);
  } catch {
    return;
  }
  if (ctx.switcherSeq !== seq || ctx.window.isDestroyed() || !size) return;
  ctx.window.contentView.addChildView(view);
  view.setBounds(switcherBounds(size, { width, height }));
}

function hidePreview(ctx) {
  ctx.previewSeq = ++previewSeq;
  const view = ctx.preview;
  if (!view || view.webContents.isDestroyed()) return;
  view.setBounds(HIDDEN_RECT);
  void view.webContents.executeJavaScript("window.hide && window.hide()").catch(() => {});
}

// --- Painéis da toolbar na camada acima da página (chrome-overlay.cjs). ---

const logOverlay = overlayDebugger();
const OVERLAY_PAGE = path.join(__dirname, "..", "dist", "overlay.html");
const PAGE_PRELOAD = path.join(__dirname, "page-preload.cjs");
const OVERLAY_LOAD_TIMEOUT_MS = 10_000;
const pendingOverlayCalls = new Map();
let overlayCallSeq = 0;

/** A camada dos painéis da janela: criada na primeira abertura e reusada depois. */
function panelLayer(ctx) {
  if (ctx.overlay && !ctx.overlay.view.webContents.isDestroyed()) return ctx.overlay;
  if (!fs.existsSync(OVERLAY_PAGE)) return null;
  const view = createLayerView(WebContentsView, {
    preload: path.join(__dirname, "overlay-preload.cjs"),
    menuShortcuts: true,
  });
  view.setVisible(false);
  const contents = view.webContents;
  const layer = { view, ready: false, model: null, returnFocus: null, position: null };
  layer.loaded = new Promise((resolve) => {
    layer.markReady = resolve;
    contents.once("destroyed", () => resolve(false));
    contents.once("did-fail-load", () => resolve(false));
  });
  // Atalhos do app com o foco no painel: o painel fecha e o atalho segue para a casca
  // (Ctrl+T abre a guia, Ctrl+Tab abre o seletor). Mesmo caminho das teclas da página,
  // inclusive o Ctrl sintético que tira a supressão de teclas do Chromium.
  contents.on("before-input-event", (event, input) => {
    if (input.type === "keyUp" && (input.key === "Control" || input.key === "Meta")) {
      send(ctx, "agzos:modifier-up", { key: input.key });
      return;
    }
    if (input.type !== "keyDown" || !FORWARDED_SHORTCUTS.has(shortcutCombo(input))) return;
    closePanelLayer(ctx, { notify: true, refocus: false });
    forwardAppShortcut(ctx, input, event, { contents });
  });
  // A camada caiu: fecha o painel e descarta a camada (a próxima abertura cria outra).
  contents.on("render-process-gone", () => {
    closePanelLayer(ctx, { notify: true });
    if (ctx.overlay === layer) ctx.overlay = null;
    if (!ctx.window.isDestroyed()) ctx.window.contentView.removeChildView(view);
    if (!contents.isDestroyed()) contents.close();
  });
  void contents.loadFile(OVERLAY_PAGE).catch(() => layer.markReady(false));
  ctx.overlay = layer;
  return layer;
}

function overlayOfEvent(event) {
  for (const ctx of contexts.values()) {
    if (ctx.overlay?.view.webContents === event.sender) return ctx;
  }
  return null;
}

function renderPanelLayer(ctx) {
  const layer = ctx.overlay;
  if (!layer?.ready || layer.view.webContents.isDestroyed()) return;
  layer.view.webContents.send("agzos:overlay-render", layer.model);
}

/** Cobre a área de conteúdo da janela: o painel fica onde a casca o desenharia. */
function placePanelLayer(ctx) {
  const layer = ctx.overlay;
  if (!layer?.model || ctx.window.isDestroyed()) return;
  // Por cima de tudo (guias abertas depois ficariam na frente).
  ctx.window.contentView.addChildView(layer.view);
  layer.view.setBounds(fullRect(ctx));
  layer.view.setVisible(true);
}

/** Abre (ou troca) o painel. false: a camada não existe; a casca usa a foto (plano B). */
async function openPanelLayer(ctx, model) {
  const layer = panelLayer(ctx);
  if (!layer) {
    logOverlay("snapshot-fallback", `kind=${model.kind} reason=no-overlay-page`);
    return { ok: false };
  }
  const opening = !layer.model;
  layer.model = model;
  ctx.tooltip?.hide();
  // O popup de autofill aparece sozinho ao abrir a página de login: não tira o foco dela
  // (o usuário pode estar digitando no site).
  const passive = model.kind === "autofill";
  if (opening) {
    // Um overlay por vez: o painel ganha da prévia.
    hidePreview(ctx);
    const focused = webContents.getFocusedWebContents();
    layer.returnFocus = focused && focused !== layer.view.webContents ? focused : null;
    layer.position = ctx.window.getPosition();
  }
  // Primeira abertura carrega a camada (o bundle da casca); com o main ocupado (listas do
  // adblock montando na partida) pode levar alguns segundos. Passou disso: plano B.
  const ready = await Promise.race([
    layer.loaded,
    new Promise((resolve) => setTimeout(() => resolve(false), OVERLAY_LOAD_TIMEOUT_MS)),
  ]);
  if (layer.model !== model) return { ok: true };
  if (!ready || layer.view.webContents.isDestroyed() || ctx.window.isDestroyed()) {
    layer.model = null;
    logOverlay("snapshot-fallback", `kind=${model.kind} reason=overlay-not-ready`);
    return { ok: false };
  }
  renderPanelLayer(ctx);
  placePanelLayer(ctx);
  followFolderPointer(ctx);
  // Foco na camada ao abrir, ou quando o autofill (sem foco) vira um painel de verdade.
  if (!passive && (opening || layer.passive)) layer.view.webContents.focus();
  layer.passive = passive;
  if (opening) {
    logOverlay("live-overlay", `kind=${model.kind} window=${ctx.key}`);
  }
  return { ok: true };
}

const FOLDER_POINTER_MS = 50;

/**
 * Menu de pasta dos favoritos aberto: o main acompanha o cursor e avisa a camada, que
 * troca de pasta quando ele passa por cima de outra. Sem depender do hover da própria
 * camada: em alguns sistemas o WebContentsView transparente recém-mostrado não recebe o
 * movimento do mouse até um clique, e a troca pelo hover não acontecia.
 */
function followFolderPointer(ctx) {
  const layer = ctx.overlay;
  if (!layer || layer.model?.kind !== "folder" || layer.pointerTimer) return;
  let last = "";
  layer.pointerTimer = setInterval(() => {
    if (layer.model?.kind !== "folder" || ctx.window.isDestroyed()) {
      stopFolderPointer(layer);
      return;
    }
    const contents = layer.view.webContents;
    if (contents.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const bounds = ctx.window.getContentBounds();
    const x = Math.round(cursor.x - bounds.x);
    const y = Math.round(cursor.y - bounds.y);
    const key = `${x},${y}`;
    if (key === last) return;
    last = key;
    if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return;
    contents.send("agzos:overlay-pointer", { x, y });
  }, FOLDER_POINTER_MS);
}

function stopFolderPointer(layer) {
  if (!layer?.pointerTimer) return;
  clearInterval(layer.pointerTimer);
  layer.pointerTimer = null;
}

const UI_POINTER_MS = 60;

/**
 * 5.4 "Ocultar a interface": manda à casca o ponteiro (coordenadas do conteúdo da janela)
 * enquanto as barras estão escondidas. Fora da janela vai `null`, uma vez.
 */
function watchUiPointer(ctx) {
  if (ctx.uiPointerTimer) return;
  let last = "";
  ctx.uiPointerTimer = setInterval(() => {
    if (ctx.window.isDestroyed()) {
      stopUiPointer(ctx);
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    const bounds = ctx.window.getContentBounds();
    const x = Math.round(cursor.x - bounds.x);
    const y = Math.round(cursor.y - bounds.y);
    const inside = x >= 0 && y >= 0 && x < bounds.width && y < bounds.height;
    const key = inside ? `${x},${y}` : "out";
    if (key === last) return;
    last = key;
    send(ctx, "agzos:ui-pointer", inside ? { x, y } : null);
  }, UI_POINTER_MS);
}

function stopUiPointer(ctx) {
  if (!ctx?.uiPointerTimer) return;
  clearInterval(ctx.uiPointerTimer);
  ctx.uiPointerTimer = null;
}

/**
 * Esconde a camada. `notify`: quem fechou foi o main/camada (a casca limpa o painel);
 * `click`: fechou por um clique fora, que segue para o que está embaixo.
 */
function closePanelLayer(ctx, { notify = false, refocus = true, click = false } = {}) {
  const layer = ctx.overlay;
  if (!layer?.model) return;
  const { kind } = layer.model;
  layer.model = null;
  layer.passive = false;
  stopFolderPointer(layer);
  const contents = layer.view.webContents;
  const hadFocus = !contents.isDestroyed() && contents.isFocused();
  layer.view.setVisible(false);
  layer.view.setBounds(HIDDEN_RECT);
  if (!contents.isDestroyed()) contents.send("agzos:overlay-render", null);
  if (notify) send(ctx, "agzos:overlay-dismissed", { kind, click });
  // Camada escondida não fica com o foco: volta para onde estava (a casca, em geral).
  if (refocus && hadFocus && !ctx.window.isDestroyed()) {
    const back = layer.returnFocus;
    if (back && !back.isDestroyed()) back.focus();
    else ctx.window.webContents.focus();
  }
  layer.returnFocus = null;
}

/**
 * O clique fora do painel vale para o que está embaixo: a página (em coordenadas dela) ou
 * a casca (guias, barra de endereço, botões). O alvo recebe o foco, como num clique real.
 */
function clickTarget(ctx, payload) {
  if (ctx.window.isDestroyed()) return null;
  const x = Number(payload?.x);
  const y = Number(payload?.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const pane = paneAt(ctx, { x, y });
  const target = pane ? pane.contents : ctx.window.webContents;
  const point = pane?.point ?? { x: Math.round(x), y: Math.round(y) };
  return { target, point, where: pane ? "page" : "shell" };
}

function clickThrough({ target, point }, button) {
  if (target.isDestroyed()) return;
  target.focus();
  for (const input of clickEvents(point, button)) target.sendInputEvent(input);
}

// --- Painéis laterais (2.0): WhatsApp, Telegram… cada um no seu WebContentsView. ---

// webContents do painel → janela dona (links abrem guias nela, permissões perguntam nela).
const sidePanelOwner = new Map();

// Saída anterior (gravada ao sair): explica no log por que um app pediu login de novo.
let previousPanelExit;
let panelLog = null;
// webContents liberados para descarregar mesmo com beforeunload pedindo para ficar.
const unloadingPanels = new WeakSet();

function logPanel(message) {
  panelLog ??= createPanelLog(path.join(app.getPath("userData"), "logs"));
  panelLog(message);
}

function panelZooms() {
  return parsePanelZooms(database?.getMeta("sidePanelZoom"));
}

/** Zoom do painel (3.1.1): só nele, gravado por app, e a casca mostra o valor. */
function setPanelZoom(ctx, app, direction) {
  const entry = ctx?.sidePanels.get(app);
  if (!entry || entry.view.webContents.isDestroyed()) return;
  const contents = entry.view.webContents;
  const factor = panelZoomStep(contents.getZoomFactor(), direction);
  contents.setZoomFactor(factor);
  const zooms = panelZooms();
  if (factor === 1) delete zooms[app];
  else zooms[app] = factor;
  database?.setMeta("sidePanelZoom", zooms);
  // O mesmo app aberto em outras janelas acompanha.
  for (const other of contexts.values()) {
    const twin = other.sidePanels.get(app);
    if (other !== ctx && twin && !twin.view.webContents.isDestroyed()) {
      twin.view.webContents.setZoomFactor(factor);
    }
    send(other, "agzos:side-panel-zoom", { app, factor });
  }
}

function sidePanelView(ctx, app, url) {
  const known = ctx.sidePanels.get(app);
  if (known && !known.view.webContents.isDestroyed()) return known;
  // Mesma sessão das guias (login compartilhado), isolado. Zoom "isolated":
  // o do painel não muda o de uma guia do mesmo site, nem o de outro painel.
  // O preload das páginas entra só pelos gestos (4.0): com --agzos-surface=panel ele não
  // observa login.
  const view = new WebContentsView({
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      zoomMode: "isolated",
      preload: PAGE_PRELOAD,
      additionalArguments: ["--agzos-surface=panel"],
    },
  });
  view.setBackgroundColor("#FFFFFF");
  view.setBounds(HIDDEN_RECT);
  const contents = view.webContents;
  const id = contents.id;
  contents.setZoomMode("isolated");
  const zoom = panelZooms()[app] ?? 1;
  if (zoom !== 1) contents.setZoomFactor(zoom);
  sidePanelOwner.set(id, ctx);
  contents.once("destroyed", () => sidePanelOwner.delete(id));
  // Links e janelas novas viram guias da janela (popups de login seguem como popup).
  wirePopups(contents);
  wireShortcuts(contents, {
    zoom: (direction) => setPanelZoom(ownerCtx(contents), app, direction),
  });
  // Ctrl+roda do mouse no painel (um passo por roda, como nas guias).
  const wheelZoom = createWheelZoomGate();
  contents.on("zoom-changed", (_event, direction) => {
    if (wheelZoom(direction)) setPanelZoom(ownerCtx(contents), app, direction === "in" ? 1 : -1);
  });
  contents.on("render-process-gone", (_event, details) => {
    if (details.reason !== "clean-exit" && !contents.isDestroyed()) contents.reload();
  });
  // Ao sair do app a página precisa descarregar (o Discord grava o token aí).
  contents.on("will-prevent-unload", (event) => {
    if (unloadingPanels.has(contents)) event.preventDefault();
  });
  const entry = { view, url, loginLogged: false };
  const checkLogin = (_event, pageUrl) => {
    if (entry.loginLogged || !isPanelLoginPage(app, pageUrl)) return;
    entry.loginLogged = true;
    logPanel(loginReason(app, previousPanelExit, contents.getUserAgent()));
  };
  contents.on("did-navigate", checkLogin);
  // O zoom posto antes da primeira carga não sobrevive a ela: confere a cada navegação.
  contents.on("did-navigate", () => {
    const factor = panelZooms()[app] ?? 1;
    if (Math.abs(contents.getZoomFactor() - factor) > 0.001) contents.setZoomFactor(factor);
  });
  contents.on("did-navigate-in-page", checkLogin);
  ctx.window.contentView.addChildView(view);
  raisePanelLayer(ctx);
  void contents.loadURL(url).catch(() => {});
  ctx.sidePanels.set(app, entry);
  send(ctx, "agzos:side-panel-zoom", { app, factor: zoom });
  return entry;
}

/**
 * Antes de fechar janela(s): descarrega as páginas dos painéis e grava cookies e storage.
 * O que já foi feito (ctx.panelsReleased) não repete.
 */
async function releaseSidePanels(ctxs) {
  const pending = ctxs.filter((ctx) => !ctx.panelsReleased);
  const entries = pending.flatMap((ctx) => [...ctx.sidePanels.entries()]);
  for (const ctx of pending) ctx.panelsReleased = true;
  if (!entries.length) return;
  await unloadPanelPages(
    entries.map(([, entry]) => entry.view.webContents),
    { allowUnload: (contents) => unloadingPanels.add(contents) },
  );
  const apps = [...new Set(entries.map(([app]) => app))];
  try {
    session.defaultSession.flushStorageData();
    await session.defaultSession.cookies.flushStore();
  } catch (error) {
    logPanel(`não foi possível gravar o storage dos painéis (${error?.message ?? error}).`);
  }
  database?.setMeta("sidePanelExit", { clean: true, at: Date.now(), apps });
}

function anyUnreleasedPanels() {
  return [...contexts.values()].some((ctx) => !ctx.panelsReleased && ctx.sidePanels.size > 0);
}

// --- Arrastar a largura do painel (3.1.1) ---
// A alça fica na casca, mas o cursor passa por cima das páginas (WebContentsView), que
// ficam com os eventos do mouse. O main acompanha o cursor e avisa a casca até soltar.

function stopPanelDrag(ctx) {
  const drag = ctx?.panelDrag;
  if (!drag) return;
  ctx.panelDrag = null;
  clearInterval(drag.timer);
  clearTimeout(drag.limit);
  for (const [contents, listener] of drag.listeners) {
    if (!contents.isDestroyed()) contents.off("before-mouse-event", listener);
  }
  send(ctx, "agzos:side-panel-drag", { done: true });
}

function startPanelDrag(ctx) {
  stopPanelDrag(ctx);
  if (ctx.window.isDestroyed()) return;
  const drag = { timer: null, limit: null, lastX: null, lastY: null, listeners: new Map() };
  ctx.panelDrag = drag;
  const tick = () => {
    if (ctx.window.isDestroyed()) return stopPanelDrag(ctx);
    const point = screen.getCursorScreenPoint();
    const content = ctx.window.getContentBounds();
    const x = Math.round(point.x - content.x);
    // y: alça do terminal (4.0), que arrasta na vertical.
    const y = Math.round(point.y - content.y);
    if (x === drag.lastX && y === drag.lastY) return;
    drag.lastX = x;
    drag.lastY = y;
    send(ctx, "agzos:side-panel-drag", { x, y });
  };
  drag.timer = setInterval(tick, 16);
  // Soltou o botão em cima de uma página (ou ela recebeu movimento sem o botão).
  const views = [
    ...[...ctx.views.values()].map((entry) => entry.view?.webContents),
    ...[...ctx.sidePanels.values()].map((entry) => entry.view.webContents),
    ...devtoolsDocks.views(ctx.window).map((view) => view.webContents),
  ].filter((contents) => contents && !contents.isDestroyed());
  for (const contents of views) {
    const listener = (event, mouse) => {
      const held = mouse.modifiers?.includes("leftbuttondown");
      if (mouse.type === "mouseUp" || (mouse.type === "mouseMove" && !held)) {
        stopPanelDrag(ctx);
        return;
      }
      if (mouse.type === "mouseMove" || mouse.type === "mouseDown") event.preventDefault();
    };
    contents.on("before-mouse-event", listener);
    drag.listeners.set(contents, listener);
  }
  drag.limit = setTimeout(() => stopPanelDrag(ctx), 60_000);
  tick();
}

function layoutSidePanels(ctx) {
  if (ctx.window.isDestroyed()) return;
  for (const [app, entry] of ctx.sidePanels) {
    const shown =
      ctx.sidePanel === app && ctx.sidePanelRect && !ctx.panelOpen && !ctx.fullscreenActive;
    entry.view.setBounds(shown ? ctx.sidePanelRect : HIDDEN_RECT);
  }
}

function unloadSidePanel(ctx, app) {
  const entry = ctx.sidePanels.get(app);
  if (!entry) return;
  ctx.sidePanels.delete(app);
  if (!ctx.window.isDestroyed()) ctx.window.contentView.removeChildView(entry.view);
  if (!entry.view.webContents.isDestroyed()) entry.view.webContents.close();
}

/** Guia nova por cima da camada: a camada volta ao topo. */
function raisePanelLayer(ctx) {
  if (ctx.overlay?.model) ctx.window.contentView.addChildView(ctx.overlay.view);
}

function tabSession(tab) {
  return { tabs: [{ ...tab, id: 1 }], activeId: 1 };
}

// Certificados inválidos aceitos pelo usuário ("Continuar mesmo assim"): só nesta
// execução, por host e impressão digital (como no Chrome).
const allowedCertificates = new Set();
const lastCertificateError = new Map();

function certificateKey(url, fingerprint) {
  try {
    return `${new URL(url).host}|${fingerprint}`;
  } catch {
    return null;
  }
}

const MAX_SESSION_BYTES = 2 * 1024 * 1024;

// --- Agzos Key: scripts injetados na página para preencher e ler o login ----------------
// Rodam no mundo da página (executeJavaScript). Ficam como funções de verdade (lint e
// testes) e vão para a página por toString().

function fillLoginScript(data) {
  const visible = (el) =>
    el && !el.disabled && !el.readOnly && (el.offsetWidth > 0 || el.offsetHeight > 0);
  const set = (el, value) => {
    if (!el) return false;
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
    if (setter && setter.set) setter.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };
  // Campos dentro de web components (shadow DOM aberto) também contam.
  const allInputs = () => {
    const out = [];
    const walk = (root) => {
      out.push(...root.querySelectorAll("input"));
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return out;
  };
  const inputs = allInputs().filter(visible);
  let active = document.activeElement;
  while (active && active.shadowRoot && active.shadowRoot.activeElement)
    active = active.shadowRoot.activeElement;
  // O campo de senha do formulário em foco ganha; senão o primeiro visível.
  const passwords = inputs.filter((i) => i.type === "password");
  const pass =
    (active && active.type === "password" && visible(active) ? active : null) ||
    passwords.find((i) => active && active.form && i.form === active.form) ||
    passwords.find((i) => !/new|confirm/i.test(i.autocomplete || "")) ||
    passwords[0] ||
    null;
  const scope = (pass && pass.form) || (active && active.form) || document;
  const candidates = inputs.filter(
    (i) =>
      (scope === document || i.form === scope) &&
      ["text", "email", "tel", ""].includes(i.type) &&
      !/one-time-code/i.test(i.autocomplete || ""),
  );
  const hint = (i) => `${i.name} ${i.id} ${i.autocomplete} ${i.placeholder} ${i.ariaLabel || ""}`;
  const before = pass
    ? candidates.filter((i) => i.compareDocumentPosition(pass) & Node.DOCUMENT_POSITION_FOLLOWING)
    : candidates;
  const user =
    candidates.find((i) => /username/i.test(i.autocomplete || "")) ||
    candidates.find((i) => i.type === "email") ||
    before.reverse().find((i) => /e-?mail|user|login|usu|conta|account|ident|cpf/i.test(hint(i))) ||
    before[0] ||
    (active && candidates.includes(active) ? active : null);
  let filled = false;
  if (data.username && user) filled = set(user, data.username) || filled;
  if (data.password && pass) filled = set(pass, data.password) || filled;
  // Deixa o foco na senha (Enter já entra), ou no usuário no login em etapas.
  if (pass && data.password) pass.focus();
  return { filled, password: Boolean(pass), username: Boolean(user) };
}

function fillOtpScript(code) {
  const visible = (el) => el && !el.disabled && (el.offsetWidth > 0 || el.offsetHeight > 0);
  const set = (el, value) => {
    el.focus();
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value");
    if (setter && setter.set) setter.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };
  // Campos dentro de web components (shadow DOM aberto) também contam.
  const allInputs = () => {
    const out = [];
    const walk = (root) => {
      out.push(...root.querySelectorAll("input"));
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return out;
  };
  const inputs = allInputs().filter(
    (i) => visible(i) && ["text", "tel", "number", "password", ""].includes(i.type),
  );
  const boxes = inputs.filter((i) => i.maxLength === 1);
  if (boxes.length >= code.length) {
    boxes.slice(0, code.length).forEach((box, index) => set(box, code[index]));
    return { filled: true };
  }
  const hint = (i) => `${i.name} ${i.id} ${i.autocomplete} ${i.placeholder} ${i.ariaLabel || ""}`;
  const field =
    inputs.find((i) => /one-time-code/i.test(i.autocomplete || "")) ||
    inputs.find(
      (i) =>
        i.type !== "password" &&
        /otp|totp|2fa|mfa|token|c[oó]digo|code|verifica|authenticator/i.test(hint(i)),
    ) ||
    (document.activeElement && inputs.includes(document.activeElement)
      ? document.activeElement
      : null);
  if (!field) return { filled: false };
  set(field, code);
  return { filled: true };
}

function readLoginScript() {
  const visible = (el) => el && (el.offsetWidth > 0 || el.offsetHeight > 0);
  // Campos dentro de web components (shadow DOM aberto) também contam.
  const allInputs = () => {
    const out = [];
    const walk = (root) => {
      out.push(...root.querySelectorAll("input"));
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) walk(el.shadowRoot);
    };
    walk(document);
    return out;
  };
  const inputs = allInputs().filter(visible);
  const pass = inputs.find((i) => i.type === "password" && i.value);
  const scope = (pass && pass.form) || document;
  const texts = inputs.filter(
    (i) =>
      (scope === document || i.form === scope) && ["text", "email", "tel", ""].includes(i.type),
  );
  const user =
    texts.find((i) => i.value && /username/i.test(i.autocomplete || "")) ||
    texts.find((i) => i.value && i.type === "email") ||
    texts.find(
      (i) => i.value && /e-?mail|user|login|usu|conta|account|ident|cpf/i.test(`${i.name} ${i.id}`),
    ) ||
    texts.find((i) => i.value);
  return { username: user ? user.value : "", password: pass ? pass.value : "" };
}

/**
 * URL "de site" de um frame: a dele quando http(s); about:blank/srcdoc herdam a origem
 * (`frame.origin`) ou, sem ela, a do frame pai.
 */
function frameSiteUrl(frame) {
  for (let node = frame, depth = 0; node && depth < 12; node = node.parent, depth++) {
    if (/^https?:/i.test(node.url || "")) return node.url;
    if (/^https?:/i.test(node.origin || "")) return node.origin;
  }
  return "";
}

/** e2e: pares "topo>frame" tratados como embutido confiável (nunca no app empacotado). */
function testEmbeds() {
  if (app.isPackaged || !process.env.AGZOS_TEST_EMBED) return [];
  return process.env.AGZOS_TEST_EMBED.split(",")
    .map((pair) => pair.split(">"))
    .filter((pair) => pair.length === 2)
    .map(([top, frame]) => ({ top: top.trim(), frame: frame.trim() }));
}

/**
 * O frame pode receber/mandar a credencial da guia? O de cima sempre; os outros, do mesmo
 * site (domínio registrável) ou embutido confiável (HTML do Apps Script). Anúncio e
 * widget de outro site nunca.
 */
function loginFrameAllowed(contents, frame) {
  if (!frame || frame.detached) return false;
  if (frame === contents.mainFrame) return true;
  return formIntel.frameAllowed(contents.getURL(), frameSiteUrl(frame), testEmbeds());
}

/** Frames permitidos da guia; o último em que o usuário clicou num campo vem primeiro. */
function loginFrames(contents) {
  const top = contents.mainFrame;
  const frames = [
    top,
    ...top.framesInSubtree.filter((frame) => frame !== top && !frame.detached),
  ].filter((frame) => loginFrameAllowed(contents, frame));
  const last = lastFormFrame.get(contents.id);
  const preferred = last
    ? frames.find(
        (frame) => frame.processId === last.processId && frame.routingId === last.routingId,
      )
    : null;
  return preferred ? [preferred, ...frames.filter((frame) => frame !== preferred)] : frames;
}

/**
 * Roda o script na página e nos iframes permitidos; vale o primeiro que preencheu.
 * Frames de outro site (anúncio, widget) nunca recebem a credencial.
 */
async function runInLoginFrames(contents, script) {
  for (const frame of loginFrames(contents)) {
    try {
      const result = await frame.executeJavaScript(script, true);
      if (result && result.filled) return { ok: true, filled: true };
    } catch {
      /* frame navegando ou destruído: tenta o próximo */
    }
  }
  return { ok: true, filled: false };
}

// --- Autofill pelo page-preload (mundo isolado de cada frame) ----------------------------
// O main manda o pedido (login, perfil ou leitura) só aos frames permitidos com preload
// (http/https; os about:blank filhos são cuidados pelo frame pai) e espera a resposta.

/** Último frame em que o usuário focou um campo, por guia (webContents.id). */
const lastFormFrame = new Map();
const frameRequests = new Map();
let frameRequestSeq = 0;

function askFrame(frame, payload, timeoutMs = 1200) {
  return new Promise((resolve) => {
    const nonce = `${Date.now().toString(36)}-${++frameRequestSeq}`;
    const timer = setTimeout(() => {
      frameRequests.delete(nonce);
      resolve(null);
    }, timeoutMs);
    frameRequests.set(nonce, {
      frame,
      resolve: (result) => {
        clearTimeout(timer);
        frameRequests.delete(nonce);
        resolve(result);
      },
    });
    try {
      frame.send("agzos:fill", { ...payload, nonce });
    } catch {
      frameRequests.get(nonce)?.resolve(null);
    }
  });
}

/** Pede aos frames permitidos, um por vez; para no primeiro que `done` aceitar. */
async function askLoginFrames(contents, payload, done) {
  let answered = false;
  for (const frame of loginFrames(contents)) {
    if (!/^https?:/i.test(frame.url || "")) continue;
    const result = await askFrame(frame, payload);
    if (result) answered = true;
    if (result && done(result)) return { answered, result };
  }
  return { answered, result: null };
}

/** URL da guia para o Agzos Key quando o aviso vem de um frame permitido; null se não. */
function loginEventUrl(event) {
  const contents = event.sender;
  const frame = event.senderFrame;
  if (!frame || !loginFrameAllowed(contents, frame)) return null;
  return contents.getURL();
}

let autofillStoreInstance = null;
function autofillStore() {
  allowTestKeyring();
  autofillStoreInstance ??= createAutofillStore({
    file: path.join(app.getPath("userData"), "autofill-profiles.bin"),
    safeStorage,
  });
  return autofillStoreInstance;
}

/** Mudou perfil, mapeamento ou preferência: todas as janelas releem. */
function autofillChanged(result) {
  if (result && result.ok) broadcast("agzos:autofill-changed", autofillStore().state());
  return result;
}

// --- 5.4: leitor de feeds e calendário ------------------------------------------------

/** webContents.id da guia → feeds que a página anuncia (<link rel=alternate>). */
const feedLinks = new Map();
const feedWired = new WeakSet();
let feedService = null;

function feedFetch(url, init) {
  return net.fetch(url, init).catch((error) => {
    console.log(`Agzos: feeds: net.fetch falhou (${error?.message}); usando o fetch do Node.`);
    return fetch(url, init);
  });
}

function emitFeeds(contents) {
  const where = tabOfContents.get(contents.id);
  if (!where) return;
  send(where.ctx, "agzos:feed-state", { tabId: where.id, feeds: feedLinks.get(contents.id) ?? [] });
}

function forgetFeeds(contents) {
  if (!feedLinks.delete(contents.id)) return;
  emitFeeds(contents);
}

function registerFeedsIpc() {
  feedService = feedsLib.createFeedService({
    fetchImpl: feedFetch,
    getMeta: (key) => database?.getMeta(key) ?? null,
    setMeta: (key, value) => database?.setMeta(key, value),
    loadSection: () => {
      try {
        return database?.loadState().feeds ?? null;
      } catch {
        return null;
      }
    },
    emit: (payload) => broadcast("agzos:feeds-updated", payload),
    enabled: () => featureFlags().feeds,
    log: (message) => console.log(`Agzos: ${message}`),
  });
  if (!pwaHost) feedService.start();

  // A page-preload (mundo isolado, só lê o <head>) manda os <link rel=alternate> da página.
  ipcMain.on("agzos:feed-detect", (event, payload = {}) => {
    const contents = event.sender;
    if (!tabOfContents.has(contents.id) || isPrivateContents(contents)) return;
    if (!featureFlags().feeds) return;
    if (!feedWired.has(contents)) {
      feedWired.add(contents);
      const id = contents.id;
      contents.once("destroyed", () => feedLinks.delete(id));
    }
    const feeds = feedsLib.cleanDetected(payload.feeds, contents.getURL());
    const before = JSON.stringify(feedLinks.get(contents.id) ?? []);
    if (feeds.length) feedLinks.set(contents.id, feeds);
    else feedLinks.delete(contents.id);
    if (JSON.stringify(feeds) !== before) emitFeeds(contents);
  });
  ipcMain.handle("feeds:page", (event, { tabId } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    return contents ? (feedLinks.get(contents.id) ?? []) : [];
  });
  ipcMain.handle("feeds:resolve", (event, { url } = {}) => {
    if (!ctxOfEvent(event)) return { ok: false, error: "window" };
    return feedService.resolve(url);
  });
  ipcMain.handle("feeds:refresh", (event, { urls, force } = {}) => {
    if (!ctxOfEvent(event)) return { ok: false, updated: 0 };
    const list = Array.isArray(urls) ? urls.filter((url) => typeof url === "string") : null;
    return feedService.refresh({ urls: list, force: force === true });
  });
  ipcMain.handle("feeds:items", (event) => {
    if (!ctxOfEvent(event) || !featureFlags().feeds) return { feeds: {}, items: [] };
    return feedService.items();
  });
  ipcMain.handle("feeds:content", (event, { feedUrl, id } = {}) => {
    if (!ctxOfEvent(event) || typeof feedUrl !== "string" || typeof id !== "string") return null;
    return feedService.content(feedUrl, id);
  });

  // Calendário: assinatura ICS por URL (só leitura, a casca interpreta) e lembretes, um aviso
  // por ocorrência venha de quantas janelas vier.
  ipcMain.handle("calendar:fetch", async (event, { url } = {}) => {
    if (!ctxOfEvent(event) || !featureFlags().calendar) return { ok: false, error: "disabled" };
    const target = feedsLib.normalizeInput(
      typeof url === "string" ? url.replace(/^webcals?:\/\//i, "https://") : "",
    );
    if (!target) return { ok: false, error: "url" };
    const result = await feedsLib.fetchLimited(feedFetch, target, {
      maxBytes: 3 * 1024 * 1024,
      accept: "text/calendar, text/plain;q=0.5, */*;q=0.1",
    });
    if (!result.ok) return { ok: false, error: result.error };
    if (!/BEGIN:VCALENDAR/i.test(result.text ?? "")) return { ok: false, error: "parse" };
    return { ok: true, url: result.url, text: result.text };
  });
  const notifyCalendar = focusTools.createFocusNotifier({
    show: ({ title, body }) => {
      if (!Notification.isSupported()) return;
      new Notification({ title, body }).show();
    },
  });
  ipcMain.handle("calendar:notify", (event, payload) => {
    if (!ctxOfEvent(event) || !featureFlags().calendar) return { first: false };
    return notifyCalendar(payload);
  });
}

// --- 5.5.6: monitor de páginas -----------------------------------------------------------

let pageWatchService = null;
let watchView = null;
let watchIdleTimer = null;
const PAGE_WATCH_PREFIX = "agzos-page-watch:";
const watchTeachTokens = new WeakMap();
// Re-arma o "ensinar" se a guia navegar/recarregar antes da resposta (para ao responder, ao
// destruir a guia ou após 60 s).
const watchTeachRearm = new WeakMap();

function stopTeachRearm(contents) {
  const stop = watchTeachRearm.get(contents);
  if (stop) stop();
}

// Origem http(s) real; "" para vazio, about:blank ou esquema sem origem (primeira carga pendente).
function teachOriginOf(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : "";
  } catch {
    return "";
  }
}

function startTeachRearm(contents, token) {
  stopTeachRearm(contents);
  let origin = teachOriginOf(contents.getURL());
  const onLoad = () => {
    if (contents.isDestroyed()) return;
    // Outra origem: o escolhido não valeria para a página monitorada. Cancela.
    const now = teachOriginOf(contents.getURL());
    // Armado antes da primeira navegação confirmar: a primeira origem real vale como a armada.
    if (!origin && now) origin = now;
    // Ainda sem origem real (about:blank antes da primeira carga): espera a próxima.
    if (!now && !origin) return;
    if (!now || now !== origin) {
      const where = tabOfContents.get(contents.id);
      stop();
      if (where) send(where.ctx, "agzos:page-watch-taught", { tabId: where.id, cancel: true });
      return;
    }
    contents
      .executeJavaScriptInIsolatedWorld(pageWatchPage.PAGE_WATCH_WORLD, [
        { code: pageWatchPage.teachSource(token) },
      ])
      .catch(() => {});
  };
  const stop = () => {
    clearTimeout(timer);
    watchTeachRearm.delete(contents);
    if (contents.isDestroyed()) return;
    contents.removeListener("did-finish-load", onLoad);
    contents.removeListener("destroyed", stop);
  };
  const timer = setTimeout(stop, 60_000);
  contents.on("did-finish-load", onLoad);
  contents.once("destroyed", stop);
  watchTeachRearm.set(contents, stop);
}
// Só para testes (AGZOS_TEST_HOME, ignorado empacotado): avisos emitidos pelo monitor.
const pageWatchTestNotices = [];

function watchedSelector(url) {
  try {
    const section = database?.loadState().feeds;
    const list = section && Array.isArray(section.subscriptions) ? section.subscriptions : [];
    const sub = list.find((entry) => entry && entry.url === url && entry.watch);
    return typeof sub?.watch?.selector === "string" ? sub.watch.selector : undefined;
  } catch {
    return undefined;
  }
}

function isWatchContents(contents) {
  return Boolean(watchView && contents && contents === watchView.webContents);
}

function destroyWatchView() {
  clearTimeout(watchIdleTimer);
  watchIdleTimer = null;
  const view = watchView;
  watchView = null;
  if (!view) return;
  try {
    if (!view.webContents.isDestroyed()) view.webContents.close();
  } catch {}
}

/**
 * Renderização escondida: uma WebContentsView na sessão padrão, nunca anexada a janela (não
 * entra em `tabOfContents` nem `contexts`). Uma por vez (o serviço encadeia), 30 s de limite,
 * e destruída após 2 min ocioso.
 */
/** Amostra do item ensinado: só `{ title?, image? }`, texto curto e imagem http(s). */
function teachSampleOf(value) {
  if (!value || typeof value !== "object") return {};
  const out = {};
  if (typeof value.title === "string" && value.title.trim())
    out.title = value.title.trim().slice(0, 120);
  if (typeof value.image === "string" && value.image.length <= 2000) {
    try {
      const url = new URL(value.image);
      if (url.protocol === "http:" || url.protocol === "https:") out.image = url.href;
    } catch {}
  }
  return out;
}

async function renderHidden(url, selector) {
  clearTimeout(watchIdleTimer);
  if (!watchView || watchView.webContents.isDestroyed()) {
    watchView = new WebContentsView({
      webPreferences: {
        session: session.defaultSession,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        disableDialogs: true,
      },
    });
    watchView.webContents.on("will-prevent-unload", (event) => event.preventDefault());
    watchView.webContents.setAudioMuted(true);
    watchView.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  }
  const contents = watchView.webContents;
  let timer = null;
  const cleanups = [];
  try {
    const work = (async () => {
      await new Promise((resolve, reject) => {
        const cleanup = () => {
          contents.removeListener("did-finish-load", onDone);
          contents.removeListener("did-fail-load", onFail);
          cleanups.splice(cleanups.indexOf(cleanup), 1);
        };
        const onDone = () => {
          if (contents.getURL() === "about:blank") return;
          cleanup();
          resolve();
        };
        const onFail = (_event, code, _text, _failedUrl, isMainFrame) => {
          if (!isMainFrame || code === -3) return;
          cleanup();
          reject(new Error("render"));
        };
        cleanups.push(cleanup);
        contents.on("did-finish-load", onDone);
        contents.on("did-fail-load", onFail);
        contents.loadURL(url).catch(() => {});
      });
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const result = await contents.executeJavaScriptInIsolatedWorld(
        pageWatchPage.PAGE_WATCH_WORLD,
        [{ code: pageWatchPage.extractSource(selector) }],
      );
      return { ok: true, html: String(result?.html ?? "") };
    })();
    const limit = new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, error: "timeout" }), 30000);
    });
    // Se o limite vencer, o trabalho ainda pode falhar depois (navegação para about:blank).
    work.catch(() => {});
    return await Promise.race([work, limit]);
  } catch {
    return { ok: false, error: "render" };
  } finally {
    clearTimeout(timer);
    for (const cleanup of [...cleanups]) cleanup();
    try {
      // Espera o about:blank assentar: o próximo carregamento não pode confundir os eventos.
      if (!contents.isDestroyed()) await contents.loadURL("about:blank").catch(() => {});
    } catch {}
    watchIdleTimer = setTimeout(destroyWatchView, 2 * 60 * 1000);
  }
}

/** Janela do navegador em foco (nunca PWA nem perfil de host): a mais recente. */
function pageWatchWindow() {
  const usable = (ctx) => ctx && !ctx.window.isDestroyed() && !ctx.profile;
  if (usable(lastFocused)) return lastFocused;
  return [...contexts.values()].find(usable) ?? null;
}

function registerPageWatchIpc() {
  const notifyWatch = focusTools.createFocusNotifier({
    show: ({ title, body }) => {
      if (!app.isPackaged && process.env.AGZOS_TEST_HOME)
        pageWatchTestNotices.push({ title, body });
      if (!Notification.isSupported()) return;
      const note = new Notification({ title, body });
      note.on("click", () => {
        const ctx = pageWatchWindow();
        if (!ctx) return;
        if (ctx.window.isMinimized()) ctx.window.restore();
        ctx.window.show();
        ctx.window.focus();
        send(ctx, "agzos:open-request", { url: "agzos://feeds" });
      });
      note.show();
    },
  });
  pageWatchService = pageWatchLib.createPageWatchService({
    fetchImpl: feedFetch,
    render: (url) => renderHidden(url, watchedSelector(url)),
    loadSection: () => {
      try {
        return database?.loadState().feeds ?? null;
      } catch {
        return null;
      }
    },
    cacheEntry: (url) => feedService.cacheEntry(url),
    putEntry: (url, entry) => feedService.putEntry(url, entry),
    notify: ({ key, title, body }) => notifyWatch({ key, title, body }),
    enabled: () => featureFlags().page_watch,
    log: (message) => console.log(`Agzos: ${message}`),
  });
  if (!pwaHost) pageWatchService.start();

  ipcMain.handle("page-watch:preview", (event, { url, watch } = {}) => {
    if (!ctxOfEvent(event) || !featureFlags().page_watch) return { ok: false, error: "disabled" };
    return pageWatchService.preview(url, watch);
  });
  ipcMain.handle("page-watch:test-stats", (event) => {
    if (app.isPackaged || !process.env.AGZOS_TEST_HOME || !ctxOfEvent(event)) return null;
    return { notices: pageWatchTestNotices.slice() };
  });
  ipcMain.handle("page-watch:check", (event, { url } = {}) => {
    if (!ctxOfEvent(event) || !featureFlags().page_watch) return { ok: false, error: "disabled" };
    return pageWatchService.check(url);
  });
  ipcMain.handle("page-watch:teach-off", async (event, { tabId } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !featureFlags().page_watch) return { ok: false };
    const contents = tabContents(ctx, tabId);
    if (!contents || contents.isDestroyed()) return { ok: false };
    stopTeachRearm(contents);
    try {
      await contents.executeJavaScriptInIsolatedWorld(pageWatchPage.PAGE_WATCH_WORLD, [
        { code: pageWatchPage.teachOffSource() },
      ]);
    } catch {}
    return { ok: true };
  });
  ipcMain.handle("page-watch:teach", async (event, { tabId } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !featureFlags().page_watch) return { ok: false, error: "disabled" };
    const contents = tabContents(ctx, tabId);
    if (!contents || contents.isDestroyed() || isPrivateContents(contents))
      return { ok: false, error: "tab" };
    let token = watchTeachTokens.get(contents);
    if (!token) {
      token = require("node:crypto").randomBytes(16).toString("hex");
      watchTeachTokens.set(contents, token);
      contents.on("console-message", (consoleEvent) => {
        const message = String(consoleEvent?.message ?? "");
        const prefix = `${PAGE_WATCH_PREFIX}${token}:`;
        if (!message.startsWith(prefix) || !featureFlags().page_watch) return;
        const where = tabOfContents.get(contents.id);
        if (!where) return;
        let data = null;
        try {
          data = JSON.parse(message.slice(prefix.length));
        } catch {
          return;
        }
        if (data?.cancel === true) {
          stopTeachRearm(contents);
          send(where.ctx, "agzos:page-watch-taught", { tabId: where.id, cancel: true });
          return;
        }
        if (typeof data?.selector !== "string" || !data.selector) return;
        stopTeachRearm(contents);
        send(where.ctx, "agzos:page-watch-taught", {
          tabId: where.id,
          selector: data.selector.slice(0, 500),
          count: Number.isFinite(data.count) ? data.count : 0,
          sample: teachSampleOf(data.sample),
        });
      });
    }
    try {
      await contents.executeJavaScriptInIsolatedWorld(pageWatchPage.PAGE_WATCH_WORLD, [
        { code: pageWatchPage.teachSource(token) },
      ]);
    } catch {
      return { ok: false, error: "inject" };
    }
    startTeachRearm(contents, token);
    return { ok: true, token };
  });
}

function registerIpc() {
  // 5.1: media:* e o protocolo agzos-media:// da sessão padrão (a casca).
  media.installMedia({
    ipcMain,
    session,
    dialog,
    BrowserWindow,
    app,
    allow: (event) => Boolean(ctxOfEvent(event)),
  });
  // Fonte do motor semântico para o page-preload (sandbox: sem require de arquivo local).
  ipcMain.on("agzos:form-intel-source", (event) => {
    event.returnValue = tabOfContents.has(event.sender.id) ? formIntel.FORM_INTEL_SOURCE : "";
  });

  // Resposta de um frame a um pedido de preenchimento/leitura (askFrame).
  ipcMain.on("agzos:fill-result", (event, payload) => {
    const pending = payload && frameRequests.get(payload.nonce);
    const frame = event.senderFrame;
    if (!pending || !frame) return;
    if (pending.frame.processId !== frame.processId || pending.frame.routingId !== frame.routingId)
      return;
    pending.resolve(payload.result && typeof payload.result === "object" ? payload.result : {});
  });

  // Login enviado numa página (detectado pelo page-preload.cjs): acha a janela/guia dona
  // pela webContents que mandou e repassa para a casca oferecer salvar no Agzos Key. Vale
  // também de iframe permitido (mesmo site ou HTML do Apps Script), com a URL da guia.
  ipcMain.on("agzos:page-login", (event, payload) => {
    const where = tabOfContents.get(event.sender.id);
    if (!where || !payload || typeof payload.password !== "string" || !payload.password) return;
    const url = loginEventUrl(event);
    if (url === null) return;
    const { ctx, id } = where;
    send(ctx, "agzos:tab-event", {
      type: "login-detected",
      id,
      url,
      username: typeof payload.username === "string" ? payload.username.slice(0, 256) : "",
      password: payload.password.slice(0, 1024),
    });
  });

  // Formulário de login na página (page-preload.cjs): à vista (`focused` false) ou com o
  // usuário clicando num campo de usuário/senha/código MFA. A casca busca no cofre.
  ipcMain.on("agzos:login-form", (event, payload) => {
    const where = tabOfContents.get(event.sender.id);
    if (!where || !payload) return;
    const field = ["password", "username", "otp"].includes(payload.field) ? payload.field : null;
    if (!field) return;
    const url = loginEventUrl(event);
    if (url === null) return;
    if (payload.focused === true && event.senderFrame) {
      lastFormFrame.set(event.sender.id, {
        processId: event.senderFrame.processId,
        routingId: event.senderFrame.routingId,
      });
    }
    send(where.ctx, "agzos:tab-event", {
      type: "login-form",
      id: where.id,
      url,
      focused: payload.focused === true,
      field,
    });
  });

  // Campo de um formulário de dados (endereço, contato, cadastro) clicado: a casca oferece
  // os perfis de preenchimento, se o autofill de formulários estiver ligado neste site.
  ipcMain.on("agzos:form-field", (event, payload) => {
    const where = tabOfContents.get(event.sender.id);
    if (!where || !payload || payload.focused !== true) return;
    const url = loginEventUrl(event);
    if (url === null) return;
    const store = autofillStore();
    const settings = store.settings();
    if (!settings.forms || !settings.suggest || store.isNever(url)) return;
    if (event.senderFrame) {
      lastFormFrame.set(event.sender.id, {
        processId: event.senderFrame.processId,
        routingId: event.senderFrame.routingId,
      });
    }
    const type = formIntel.ALL_TYPES.includes(payload.type) ? payload.type : null;
    send(where.ctx, "agzos:tab-event", {
      type: "form-field",
      id: where.id,
      url,
      kind: typeof payload.kind === "string" ? payload.kind.slice(0, 20) : "generic",
      field: type,
      fillable: Math.max(0, Math.min(99, Number(payload.fillable) || 0)),
    });
  });

  // O usuário corrigiu um campo preenchido pelo perfil: a casca pergunta se lembra.
  ipcMain.on("agzos:form-correction", (event, payload) => {
    const where = tabOfContents.get(event.sender.id);
    if (!where || !payload || typeof payload.signature !== "string") return;
    const url = loginEventUrl(event);
    if (url === null || !autofillStore().settings().learn) return;
    const to = payload.to === "ignore" || formIntel.FILLABLE.has(payload.to) ? payload.to : null;
    if (!to) return;
    send(where.ctx, "agzos:tab-event", {
      type: "form-learn",
      id: where.id,
      site: formIntel.siteKey(url),
      signature: payload.signature.slice(0, 140),
      label: typeof payload.label === "string" ? payload.label.slice(0, 80) : "",
      from: formIntel.ALL_TYPES.includes(payload.from) ? payload.from : null,
      to,
    });
  });

  // PiP avisado pela própria página (ver PIP no page-preload.cjs). Mantém o pipContents
  // sempre certo sem sondar a aba: era essa sondagem, a cada verificação de hibernação, que
  // travava a barra lateral e a navegação.
  // 6.0: ponte de Chromecast da página (ver castBridge) e controles da casca.
  ipcMain.on("agzos:cast-allowed", (event) => {
    event.returnValue = castBridge.allowedSync(event);
  });
  ipcMain.handle("agzos:cast", (event, payload) =>
    typeof payload?.op === "string"
      ? castBridge.handle(event, payload.op, payload.args)
      : { ok: false, error: "cast_invalid" },
  );
  ipcMain.handle("cast:sessions", (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return [];
    const out = [];
    for (const [contentsId, where] of tabOfContents) {
      if (where.ctx !== ctx) continue;
      const entry = castSessionsOfTab(contentsId, where.id);
      if (entry.sessions.length) out.push(entry);
    }
    return out;
  });
  ipcMain.handle("cast:control", async (event, { sessionId, action, value } = {}) => {
    const ctx = ctxOfEvent(event);
    const ownerKey = castService.ownerKeyOf(sessionId);
    const where = ownerKey === null ? null : tabOfContents.get(ownerKey);
    if (!ctx || !where || where.ctx !== ctx) return { ok: false, error: "cast_no_session" };
    try {
      await castService.control(ownerKey, sessionId, { action, value });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error?.code ?? "cast_error" };
    }
  });

  // 5.5: volume por guia (painel da camada, indicador na guia, lista do que toca).
  ipcMain.handle("volume:list", (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !featureFlags().volume_boost) return { enabled: false, items: [] };
    const items = volumeService
      .playingContents()
      .map((contents) => volumeItem(contents, ctx))
      .filter(Boolean)
      .slice(0, 30);
    return { enabled: true, items };
  });
  ipcMain.handle("volume:get", async (event, { id } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = ctx && featureFlags().volume_boost ? tabContents(ctx, id) : null;
    if (!contents) return null;
    await volumeService.refresh(contents);
    return volumeItem(contents, ctx);
  });
  ipcMain.handle("volume:set", async (event, { target, level } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = ctx ? volumeTarget(target) : null;
    if (!contents) return null;
    await volumeService.setLevel(contents, level);
    return volumeItem(contents, ctx);
  });
  ipcMain.handle("volume:mute", (event, { target, muted } = {}) => {
    const contents = ctxOfEvent(event) ? volumeTarget(target) : null;
    if (!contents || typeof muted !== "boolean") return false;
    contents.setAudioMuted(muted);
    return true;
  });
  ipcMain.handle("volume:remember", (event, { target, on } = {}) => {
    const contents = ctxOfEvent(event) ? volumeTarget(target) : null;
    return contents ? volumeService.remember(contents, on === true) : false;
  });
  // "Ir para a guia": a janela dela vem para a frente e a casca ativa a guia.
  ipcMain.handle("volume:focus", (event, { target } = {}) => {
    const contents = ctxOfEvent(event) ? volumeTarget(target) : null;
    if (!contents) return false;
    const where = tabOfContents.get(contents.id);
    const win = where ? where.ctx.window : pwaWindowOfPage.get(contents);
    if (!win || win.isDestroyed()) return false;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (where) emitTab(contents, { type: "focused" });
    return true;
  });

  ipcMain.on("agzos:pip", (event, payload) => {
    if (!payload || typeof payload.active !== "boolean") return;
    if (payload.active) pipContents.add(event.sender);
    else pipContents.delete(event.sender);
  });

  // A página saiu da tela cheia (fullscreenchange sem elemento). Normalmente o
  // leave-html-full-screen já cuidou disso; quando ele não vem (vídeo em tela cheia indo
  // para o PiP no macOS), a casca ficava sem barra lateral e com a página por cima.
  ipcMain.on("agzos:page-fullscreen", (event, payload) => {
    if (!payload || payload.active !== false) return;
    const where = tabOfContents.get(event.sender.id);
    if (where && where.id === where.ctx.activeTabId) leaveHtmlFullscreen(where.ctx);
  });

  // Autofill: a casca pede para preencher usuário/senha na guia. Vai ao page-preload dos
  // frames permitidos (página, iframes do mesmo site e o HTML do Apps Script), primeiro o
  // que o usuário clicou; sem resposta de nenhum, o script antigo no mundo da página.
  ipcMain.handle("tab:autofill", async (event, { id, username, password } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed()) return { ok: false };
    const data = {
      username: typeof username === "string" ? username : "",
      password: typeof password === "string" ? password : "",
    };
    const ctx = ctxOfEvent(event);
    const asked = await askLoginFrames(contents, { mode: "login", ...data }, (r) => r.filled);
    const result =
      asked.result || asked.answered
        ? { ok: true, filled: Boolean(asked.result?.filled) }
        : await runInLoginFrames(
            contents,
            `(${fillLoginScript.toString()})(${JSON.stringify(data)})`,
          );
    // Preenchido: o foco vai para a página (Enter já entra), também quando o pedido veio
    // do popup da chave, que ao fechar devolveria o foco para a casca.
    if (result.filled && !contents.isDestroyed()) {
      if (ctx?.overlay?.model) ctx.overlay.returnFocus = contents;
      else contents.focus();
    }
    return result;
  });

  // Perfil de preenchimento (Pessoal, Trabalho…) no formulário em foco da guia. Os valores
  // saem do arquivo cifrado direto para o frame; a casca só manda o id do perfil.
  ipcMain.handle("tab:fill-profile", async (event, { id, profileId } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!contents || contents.isDestroyed()) return { ok: false };
    const store = autofillStore();
    const profile = typeof profileId === "string" ? store.profile(profileId) : null;
    if (!profile) return { ok: false, error: "profile" };
    const url = contents.getURL();
    if (!store.settings().forms || store.isNever(url)) return { ok: false, error: "off" };
    const asked = await askLoginFrames(
      contents,
      {
        mode: "profile",
        values: formIntel.profileValues(profile.fields),
        mappings: store.mappingsFor(url),
        learn: store.settings().learn,
      },
      (r) => r.filled,
    );
    const filled = Boolean(asked.result?.filled);
    if (filled && !contents.isDestroyed()) {
      if (ctx?.overlay?.model) ctx.overlay.returnFocus = contents;
      else contents.focus();
    }
    return { ok: true, filled, count: Number(asked.result?.count) || 0 };
  });

  // 5.3.0: endereço, documento ou cartão do Agzos Key no formulário em foco. Os valores vêm
  // da casca (que já tem o cofre aberto), só depois de o usuário escolher a entrada no
  // popup; aqui só passam os tipos conhecidos, nunca CVV, e só para http(s).
  ipcMain.handle("tab:fill-values", async (event, { id, values, card } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!contents || contents.isDestroyed()) return { ok: false };
    const url = contents.getURL();
    if (!/^https?:/i.test(url)) return { ok: false, error: "url" };
    const store = autofillStore();
    if (!store.settings().forms || store.isNever(url)) return { ok: false, error: "off" };
    const allowed = card === true ? formIntel.CARD_FILLABLE : formIntel.FILLABLE;
    const clean = {};
    if (values && typeof values === "object") {
      for (const [type, value] of Object.entries(values)) {
        if (!allowed.has(type) || typeof value !== "string" || !value.trim()) continue;
        clean[type] = value.trim().slice(0, 200);
      }
    }
    if (!Object.keys(clean).length) return { ok: false, error: "empty" };
    const asked = await askLoginFrames(
      contents,
      card === true
        ? { mode: "profile", values: clean, mappings: {}, learn: false, card: true }
        : {
            mode: "profile",
            values: formIntel.profileValues(clean),
            mappings: store.mappingsFor(url),
            learn: false,
          },
      (r) => r.filled,
    );
    const filled = Boolean(asked.result?.filled);
    if (filled && !contents.isDestroyed()) {
      if (ctx?.overlay?.model) ctx.overlay.returnFocus = contents;
      else contents.focus();
    }
    return { ok: true, filled, count: Number(asked.result?.count) || 0 };
  });

  // Perfis, mapeamentos por site e preferências do autofill de formulários.
  ipcMain.handle("autofill:state", () => autofillStore().state());
  ipcMain.handle("autofill:settings", (_event, partial) =>
    autofillChanged(autofillStore().setSettings(partial)),
  );
  ipcMain.handle("autofill:save-profile", (_event, profile) =>
    autofillChanged(autofillStore().saveProfile(profile)),
  );
  ipcMain.handle("autofill:remove-profile", (_event, payload) =>
    autofillChanged(autofillStore().removeProfile(String(payload?.id ?? ""))),
  );
  ipcMain.handle("autofill:set-mapping", (_event, payload = {}) =>
    autofillChanged(
      autofillStore().setMapping(payload.site, payload.signature, payload.type, payload.label),
    ),
  );
  ipcMain.handle("autofill:remove-mapping", (_event, payload = {}) =>
    autofillChanged(autofillStore().removeMapping(payload.site, payload.signature)),
  );
  ipcMain.handle("autofill:never", (_event, payload = {}) =>
    autofillChanged(autofillStore().setNever(payload.site, payload.never === true)),
  );

  // Código MFA (TOTP) no campo de código da página (ou nas caixinhas de 1 dígito).
  ipcMain.handle("tab:autofill-otp", (event, { id, code } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed() || !/^\d{4,10}$/.test(String(code ?? "")))
      return { ok: false };
    return runInLoginFrames(contents, `(${fillOtpScript.toString()})(${JSON.stringify(code)})`);
  });

  // "Salvar login" pela chave da barra de endereço: o que o usuário já digitou na página.
  ipcMain.handle("tab:login-fields", async (event, { id } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed()) return { username: "", password: "" };
    // Primeiro os frames permitidos (login em iframe, Apps Script); senão, a página.
    const asked = await askLoginFrames(contents, { mode: "read" }, (r) => r.password);
    if (asked.result?.password) {
      return {
        username: typeof asked.result.username === "string" ? asked.result.username : "",
        password: String(asked.result.password),
      };
    }
    return contents
      .executeJavaScript(`(${readLoginScript.toString()})()`, true)
      .then((result) => ({
        username: typeof result?.username === "string" ? result.username : "",
        password: typeof result?.password === "string" ? result.password : "",
      }))
      .catch(() => ({ username: "", password: "" }));
  });

  ipcMain.handle("tab:attach", (event, { id, url, options }) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.views.has(id)) return;
    const view = new WebContentsView({
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        preload: PAGE_PRELOAD,
        // Agzos Key em iframes: o preload também roda nos sub-frames (só a parte de login e
        // formulários; gestos, PiP e PWA continuam só no quadro de cima).
        nodeIntegrationInSubFrames: true,
        partition: tabPartition(options, ctx),
        // 4.7: visualizador de PDF do Chromium na guia (como no Chrome); o ícone PDF da
        // barra leva o documento ao PDF Tools.
        plugins: true,
      },
    });
    if ((typeof options?.session === "string" || ctx.profile) && !options?.private) {
      sessionTabSessions.add(view.webContents.session);
    }
    // Fundo base da página branco, como no Chrome: com o tema escuro (padrão desde a 4.5) um
    // fundo escuro aqui deixava sites sem cor de fundo pretos, com texto preto.
    view.setBackgroundColor("#FFFFFF");
    view.setBounds(HIDDEN_RECT);
    ctx.views.set(id, { view, hiddenSince: null });
    tabOfContents.set(view.webContents.id, { ctx, id });
    ctx.window.contentView.addChildView(view);
    raisePanelLayer(ctx);
    // Guia nova já na posição dela (na tela dividida o outro pane não passa por activate).
    applyLayout(ctx);
    wirePermissions(view.webContents.session);
    ensureFileProtocol(view.webContents.session);
    wireView(view);
    watchProfileTab(ctx, view.webContents);
    const history = ctx.hibernated.get(id);
    ctx.hibernated.delete(id);
    if (!isWebUrl(url)) return;
    if (history) {
      restoreHibernated(view.webContents, history, url);
      return;
    }
    // O comando CDP sai antes do loadURL (sem esperar: numa aba nova ele só responde
    // depois da primeira navegação, e já vale para ela).
    void loadWithScriptlets(view.webContents, url);
  });

  ipcMain.handle("tab:activate", (event, { id }) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    // Foto da aba que sai, ainda visível (o seletor do Ctrl+Tab mostra o estado mais recente).
    if (ctx.activeTabId !== id && ctx.activeTabId !== null) {
      const leaving = tabContents(ctx, ctx.activeTabId);
      if (leaving) void captureThumbnail(leaving, { leaving: true });
    }
    ctx.activeTabId = id;
    applyLayout(ctx);
    const contents = tabContents(ctx, id);
    if (contents) scheduleThumbnail(contents, 800);
  });

  ipcMain.handle("tab:capture", (event, { id }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    return contents ? captureThumbnail(contents) : undefined;
  });

  // Foto da página visível, em tamanho real: a casca mostra no lugar dela enquanto um
  // painel está aberto (o WebContentsView precisa sair da frente do painel).
  ipcMain.handle("tab:snapshot", async (event, { id }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || !isVisible(contents)) return null;
    logOverlay("snapshot-fallback", "capturePage");
    try {
      const image = await contents.capturePage();
      if (image.isEmpty()) return null;
      return `data:image/jpeg;base64,${image.toJPEG(88).toString("base64")}`;
    } catch {
      return null;
    }
  });

  // Área da página na janela. Com `id` (2.0), a do pane daquela guia na tela dividida.
  ipcMain.handle("tab:bounds", (event, rect, id) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.fullscreenActive) return;
    if (rect && rect.width > 0 && rect.height > 0) {
      if (Number.isSafeInteger(id)) ctx.paneRects.set(id, rect);
      // Fora da tela dividida vale a área de sempre (a guia pode estar virando a ativa).
      if (!Number.isSafeInteger(id) || !ctx.split || id === ctx.activeTabId) ctx.lastRect = rect;
    }
    applyLayout(ctx);
  });

  // Painéis laterais (2.0).
  ipcMain.handle("sidepanel:show", (event, { app, url } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || typeof app !== "string" || !/^[a-z0-9-]{1,30}$/.test(app)) return;
    // 4.6.1: o side_panel de uma extensão carregada também abre aqui (id "ext-…").
    const extensionPage = /^ext-[a-p]{26}$/.test(app) && extensions?.isExtensionUrl(url);
    if (typeof url !== "string" || (!/^https:\/\//.test(url) && !extensionPage)) return;
    // Testes: uma página local no lugar do app (sem depender da internet).
    sidePanelView(ctx, app, extensionPage ? url : process.env.AGZOS_SIDE_PANEL_URL || url);
    ctx.sidePanel = app;
    layoutSidePanels(ctx);
  });

  ipcMain.handle("sidepanel:hide", (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    // O painel sai de cena mas continua carregado (as mensagens seguem chegando).
    const entry = ctx.sidePanels.get(ctx.sidePanel);
    const hadFocus =
      entry && !entry.view.webContents.isDestroyed() && entry.view.webContents.isFocused();
    ctx.sidePanel = null;
    ctx.sidePanelExpanded = false;
    applyLayout(ctx);
    if (hadFocus && !ctx.window.isDestroyed()) ctx.window.webContents.focus();
  });

  // 4.5: painel de portas. Matar só vale para um PID da última leitura (e nunca o app).
  ipcMain.handle("ports:list", async () => {
    try {
      return { ok: true, ports: await portsService.scan() };
    } catch {
      return { ok: false, ports: [] };
    }
  });

  ipcMain.handle("ports:kill", (_event, { pid } = {}) =>
    portsService.kill(Number(pid)).catch(() => ({ ok: false, error: "gone" })),
  );

  // Túnel HTTPS: a URL pública já vai para a área de transferência.
  ipcMain.handle("tunnel:status", (event) => {
    const ctx = ctxOfEvent(event);
    return {
      binary: cloudflaredBinary(),
      tunnels: ctx ? tunnels.list(ctx.key) : [],
    };
  });

  ipcMain.handle("tunnel:start", async (event, { port } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return { ok: false, error: "window" };
    const binary = cloudflaredBinary();
    if (!binary) return { ok: false, error: "missing" };
    const result = await tunnels.start(ctx.key, Number(port), binary);
    if (result.ok && result.url) clipboard.writeText(result.url);
    return result;
  });

  ipcMain.handle("tunnel:stop", (event, { port } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return false;
    if (port === undefined || port === null) {
      tunnels.stopOwner(ctx.key);
      return true;
    }
    return tunnels.stop(ctx.key, Number(port));
  });

  // Sem cloudflared no PATH: o usuário aponta o binário (nada é baixado pelo app).
  ipcMain.handle("tunnel:pick-binary", async (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.window.isDestroyed()) return { ok: false };
    const result = await dialog.showOpenDialog(ctx.window, {
      title: "Escolher o cloudflared",
      properties: ["openFile"],
      ...(process.platform === "win32"
        ? { filters: [{ name: "cloudflared", extensions: ["exe"] }] }
        : {}),
    });
    const file = result.canceled ? null : result.filePaths[0];
    if (!file) return { ok: false };
    if (!looksLikeCloudflared(file) || !isExecutableFile(file)) {
      return { ok: false, error: "invalid" };
    }
    database?.setMeta("cloudflaredPath", file);
    return { ok: true, binary: file };
  });

  // Enviar ao Flix: o token e os cookies ficam aqui; a casca só vê estado e avisos.
  ipcMain.handle("flix:status", (event) => (ctxOfEvent(event) ? flixService().status() : null));
  ipcMain.handle("flix:configure", (event, payload) =>
    ctxOfEvent(event) ? flixService().configure(payload) : { ok: false, error: "window" },
  );
  ipcMain.handle("flix:clear", (event) =>
    ctxOfEvent(event) ? flixService().clear() : { ok: false, error: "window" },
  );
  ipcMain.handle("flix:test", (event) =>
    ctxOfEvent(event) ? flixService().test() : { ok: false, error: "window" },
  );
  ipcMain.handle("flix:job", (event, payload) =>
    ctxOfEvent(event) ? flixService().job(payload) : { ok: false, error: "window" },
  );
  ipcMain.handle("flix:send", async (event, payload) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return { ok: false, error: "window" };
    const parsed = flixLib.parseIpcPayload("send", payload);
    if (!parsed) return { ok: false, error: "payload", message: flixLib.errorText("payload") };
    const entry = parsed.tabId != null ? ctx.views.get(parsed.tabId) : null;
    const contents = entry?.view?.webContents;
    if (!contents || contents.isDestroyed()) {
      return { ok: false, error: "tab", message: flixLib.errorText("tab") };
    }
    const remembered = flixTargets.get(contents.id) ?? {};
    const result = await flixService().send({
      mode: parsed.mode,
      contents,
      linkUrl: parsed.mode === "link" ? (parsed.url ?? remembered.linkURL ?? "") : "",
      srcUrl: parsed.mode === "media" ? (parsed.url ?? remembered.srcURL ?? "") : "",
    });
    if (!result.ok) return { ok: false, error: result.error, message: result.message };
    return { ok: true };
  });

  // 5.0: yt-dlp: estado, instalação (SHA-256 do release), binário escolhido e início.
  ytdlp.registerYtdlpIpc(ipcMain, ytdlpService, {
    ctxOf: ctxOfEvent,
    queue: ytdlpQueue,
    config: ytdlpConfig,
    reveal: (target, isFile) => {
      if (isFile && target && fs.existsSync(target)) shell.showItemInFolder(target);
      else void shell.openPath(target || ytdlpConfig.get().dir || downloadsDir());
    },
    pickDir: async (event) => {
      const ctx = ctxOfEvent(event);
      if (!ctx || ctx.window.isDestroyed()) return null;
      const result = await dialog.showOpenDialog(ctx.window, {
        title: "Pasta dos vídeos do yt-dlp",
        properties: ["openDirectory", "createDirectory"],
        defaultPath: ytdlpConfig.get().dir || downloadsDir(),
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
    pick: async (event) => {
      const ctx = ctxOfEvent(event);
      if (!ctx || ctx.window.isDestroyed()) return null;
      const result = await dialog.showOpenDialog(ctx.window, {
        title: "Escolher o yt-dlp",
        properties: ["openFile"],
        ...(process.platform === "win32"
          ? { filters: [{ name: "yt-dlp", extensions: ["exe"] }] }
          : {}),
      });
      return result.canceled ? null : (result.filePaths[0] ?? null);
    },
  });

  // 4.5: mira de elemento (Ctrl+Shift+C) num mundo isolado; liga ou desliga.
  ipcMain.handle("inspector:toggle", async (event, { id } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed() || !isWebUrl(contents.getURL())) {
      return { ok: false };
    }
    try {
      const active = await contents.executeJavaScriptInIsolatedWorld(
        INSPECTOR_WORLD,
        [{ code: inspectorSource({ devtoolsToken: inspectorDevtoolsToken(contents) }) }],
        true,
      );
      // O foco vai para a página: o Esc e o clique chegam nela.
      contents.focus();
      return { ok: true, active: Boolean(active) };
    } catch {
      return { ok: false };
    }
  });

  // 4.8 (Fase 1): DevTools encaixado. A casca manda a ação e o lado gravado do workspace.
  ipcMain.handle("devtools:action", async (event, { id, action, side, x, y } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!ctx || !contents) return { ok: false, open: false, side: null, reason: "tab" };
    if (!featureFlags().devtools) {
      return { ok: false, open: false, side: null, reason: "disabled" };
    }
    const options = { side, window: ctx.window };
    let ok = true;
    switch (action) {
      case "toggle":
        devtoolsDocks.toggle(contents, options);
        break;
      case "open":
        devtoolsDocks.open(contents, options);
        break;
      case "close":
        devtoolsDocks.close(contents);
        break;
      case "console":
      case "elements":
      case "inspect":
      case "device":
        devtoolsDocks.open(contents, options);
        raisePanelLayer(ctx);
        applyLayout(ctx);
        ok = await devtoolsDocks.run(contents, action);
        break;
      case "inspect-at": {
        devtoolsDocks.open(contents, options);
        const point = [x, y].map((value) => (Number.isFinite(value) ? Math.round(value) : 0));
        if (!contents.isDestroyed()) contents.inspectElement(point[0], point[1]);
        break;
      }
      default:
        return { ok: false, open: devtoolsDocks.isOpen(contents), side: null, reason: "action" };
    }
    raisePanelLayer(ctx);
    applyLayout(ctx);
    return { ok, open: devtoolsDocks.isOpen(contents), side: devtoolsDocks.sideOf(contents) };
  });

  // Área do dock na casca; null esconde (aba Terminal, tela cheia, dock fechado).
  ipcMain.handle("devtools:bounds", (event, rect) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    ctx.devtoolsRect = validDockRect(rect);
    layoutDevtools(ctx);
  });

  // Lado e tamanho do dock por workspace (meta devtoolsDock).
  ipcMain.handle("devtools:dock-get", () => cleanDockMap(database?.getMeta("devtoolsDock")));
  ipcMain.handle("devtools:dock-set", (_event, { workspace, dock } = {}) => {
    const next = withDock(database?.getMeta("devtoolsDock"), workspace, dock);
    database?.setMeta("devtoolsDock", next);
    return next;
  });

  // 4.5: modo leitura. O artigo sai da página (mundo isolado) já em blocos validados.
  ipcMain.handle("reader:extract", async (event, { id } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed() || !/^https?:/.test(contents.getURL())) {
      return { ok: false, reason: "page" };
    }
    try {
      const raw = await contents.executeJavaScriptInIsolatedWorld(
        READER_WORLD,
        [{ code: readerSource({ clean: Boolean(featureFlags().reader_clean) }) }],
        true,
      );
      const article = cleanArticle(raw);
      return article ? { ok: true, article } : { ok: false, reason: "empty" };
    } catch {
      return { ok: false, reason: "page" };
    }
  });

  // 4.5: captura de tela. "tab": a página ativa; "window": casca + páginas à vista, cada
  // camada com a área dela (a casca junta tudo num canvas). Nada fora da janela do app.
  ipcMain.handle("capture:take", async (event, { mode } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.window.isDestroyed()) return { ok: false };
    const shot = async (contents) => {
      const image = await capturePageRetry(contents);
      return image.isEmpty() ? null : image.toDataURL();
    };
    try {
      if (mode === "window") {
        const layers = [];
        const shell = await shot(ctx.window.webContents);
        const size = ctx.window.getContentBounds();
        if (shell)
          layers.push({ dataUrl: shell, x: 0, y: 0, width: size.width, height: size.height });
        const visible = [
          ...[...ctx.views.entries()]
            .filter(([id]) => isShown(ctx, id))
            .map(([id, entry]) => ({ contents: entry.view.webContents, rect: rectOf(ctx, id) })),
          ...[...ctx.sidePanels.entries()]
            .filter(([app]) => app === ctx.sidePanel && ctx.sidePanelRect && !ctx.panelOpen)
            .map(([, entry]) => ({ contents: entry.view.webContents, rect: ctx.sidePanelRect })),
        ];
        for (const item of visible) {
          if (!item.rect || item.contents.isDestroyed()) continue;
          const dataUrl = await shot(item.contents);
          if (dataUrl) layers.push({ dataUrl, ...item.rect });
        }
        return layers.length ? { ok: true, layers } : { ok: false };
      }
      const entry = activeViewEntry(ctx);
      const contents = entry?.view.webContents;
      if (!contents || contents.isDestroyed() || !isShown(ctx, ctx.activeTabId)) {
        return { ok: false, reason: "tab" };
      }
      // 4.9.7: página inteira, rolando a guia de tela em tela (page-capture.cjs).
      if (mode === "page") {
        const result = await pageCapture.capturePageStrips({
          run: (code) =>
            contents.executeJavaScriptInIsolatedWorld(pageCapture.CAPTURE_WORLD, [{ code }], false),
          shot: (rect) => capturePageRetry(contents, rect),
        });
        return result ? { ok: true, ...result } : { ok: false };
      }
      const dataUrl = await shot(contents);
      const rect = rectOf(ctx, ctx.activeTabId);
      return dataUrl && rect
        ? { ok: true, layers: [{ dataUrl, x: 0, y: 0, width: rect.width, height: rect.height }] }
        : { ok: false };
    } catch {
      return { ok: false };
    }
  });

  // Electron 44: a área de transferência é assíncrona (ClipboardItem, como no W3C).
  ipcMain.handle("capture:copy", async (_event, { dataUrl } = {}) => {
    if (!isPngDataUrl(dataUrl)) return false;
    const data = Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
    try {
      await clipboard.write([
        new ClipboardItem({ "image/png": new Blob([data], { type: "image/png" }) }),
      ]);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle("capture:save", async (event, { dataUrl } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !isPngDataUrl(dataUrl)) return { ok: false };
    const remembered = database?.getMeta("captureDir");
    const folder =
      typeof remembered === "string" && fs.existsSync(remembered)
        ? remembered
        : app.getPath("pictures");
    const result = await dialog.showSaveDialog(ctx.window, {
      title: "Salvar captura",
      defaultPath: path.join(folder, captureFileName(new Date())),
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    const file = /\.png$/i.test(result.filePath) ? result.filePath : `${result.filePath}.png`;
    try {
      fs.writeFileSync(file, Buffer.from(dataUrl.slice(dataUrl.indexOf(",") + 1), "base64"));
      database?.setMeta("captureDir", path.dirname(file));
      return { ok: true, path: file };
    } catch {
      return { ok: false };
    }
  });

  // 4.5: API Scratchpad. Captura liga o Network da guia; o envio usa a sessão dela.
  ipcMain.handle("scratchpad:capture", (event, { id, on } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!ctx || !contents || contents.isDestroyed()) return { ok: false, requests: [] };
    if (!on) {
      netCapture.stop(contents);
      return { ok: true, requests: [] };
    }
    const result = netCapture.start(contents, { tabId: id, owner: ctx });
    return { ...result, requests: netCapture.requests(contents) };
  });

  ipcMain.handle("scratchpad:send", (event, { request, tabId } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, tabId);
    const ses = contents && !contents.isDestroyed() ? contents.session : session.defaultSession;
    return sendRequest((url, init) => ses.fetch(url, init), request);
  });

  // 4.5: extensões (Configurações → Extensões).
  ipcMain.handle("extensions:list", () => ({
    supported: Boolean(extensions),
    list: extensions?.list() ?? [],
  }));

  ipcMain.handle("extensions:add-unpacked", async (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !extensions) return { ok: false, error: "unsupported" };
    const result = await dialog.showOpenDialog(ctx.window, {
      title: "Carregar extensão descompactada (pasta com manifest.json)",
      properties: ["openDirectory"],
    });
    const dir = result.canceled ? null : result.filePaths[0];
    if (!dir) return { ok: false, canceled: true };
    return extensionsChanged(extensions.addUnpacked(dir));
  });

  ipcMain.handle("extensions:install-store", (_event, { input } = {}) =>
    extensions
      ? extensionsChanged(extensions.installFromStore(String(input ?? "")))
      : { ok: false, error: "unsupported" },
  );

  ipcMain.handle("extensions:set-enabled", (_event, { dir, enabled } = {}) =>
    extensions
      ? extensionsChanged(extensions.setEnabled(String(dir ?? ""), Boolean(enabled)))
      : { ok: false },
  );

  ipcMain.handle("extensions:reload", (_event, { dir } = {}) =>
    extensions ? extensionsChanged(extensions.reload(String(dir ?? ""))) : { ok: false },
  );

  ipcMain.handle("extensions:remove", (_event, { dir } = {}) => {
    const result = extensions ? extensions.remove(String(dir ?? "")) : { ok: false };
    broadcast("agzos:extensions-changed", {});
    return result;
  });

  // 4.6.1: dica dos botões da barra (texto curto da casca, área do botão na janela).
  ipcMain.handle("tooltip:show", (event, { text, anchor, dark } = {}) => {
    const ctx = ctxOfEvent(event);
    const area = validAnchor(anchor);
    // Com um painel aberto a dica não aparece (nem fica por cima da camada).
    if (!ctx || !area || ctx.overlay?.model) return;
    ctx.tooltip ??= createTooltip({
      window: ctx.window,
      createView: () => createLayerView(WebContentsView),
    });
    return ctx.tooltip.show(text, area, Boolean(dark));
  });

  ipcMain.handle("tooltip:hide", (event) => {
    ctxOfEvent(event)?.tooltip?.hide();
  });

  // 4.6.1: atualizar a extensão da loja quando o usuário pede (a badge só avisa).
  ipcMain.handle("extensions:update", (_event, { dir } = {}) =>
    extensions ? extensionsChanged(extensions.update(String(dir ?? ""))) : { ok: false },
  );

  ipcMain.handle("extensions:check-updates", async () => {
    const count = (await extensions?.checkUpdates().catch(() => 0)) ?? 0;
    broadcast("agzos:extensions-changed", {});
    return { count };
  });

  // 4.6: alfinete (ícone fixo na barra).
  ipcMain.handle("extensions:pin", (_event, { dir, pinned } = {}) => {
    const result = extensions?.setPinned(String(dir ?? ""), Boolean(pinned)) ?? { ok: false };
    broadcast("agzos:extensions-changed", {});
    return result;
  });

  // 4.6: pop-up da extensão ancorado no ícone (área em coordenadas da janela).
  ipcMain.handle("extensions:popup", (event, { dir, anchor } = {}) => {
    const ctx = ctxOfEvent(event);
    const info = extensions?.info(String(dir ?? ""));
    if (!ctx || !info?.popup) return { ok: false };
    // O clique no ícone do pop-up aberto só fecha (como no Chrome).
    if (lastPopupClose.dir === info.dir && Date.now() - lastPopupClose.at < 400) {
      lastPopupClose = { dir: null, at: 0 };
      return { ok: true, closed: true };
    }
    openExtensionPopup(ctx, info, validAnchor(anchor));
    return { ok: true };
  });

  // 4.6: acesso da extensão ao site da guia (o menu é da casca, com o visual do app).
  ipcMain.handle("extensions:site-access", async (event, { dir, tabId, allowed } = {}) => {
    const ctx = ctxOfEvent(event);
    const origin = ctx ? tabOrigin(ctx, tabId) : null;
    if (!origin || !extensions) return { ok: false };
    return extensionsChanged(extensions.setSiteAccess(String(dir ?? ""), origin, Boolean(allowed)));
  });

  // 4.6: "Inspecionar pop-up": abre o pop-up com o DevTools dele.
  ipcMain.handle("extensions:inspect", (event, { dir, anchor } = {}) => {
    const ctx = ctxOfEvent(event);
    const info = extensions?.info(String(dir ?? ""));
    if (!ctx || !info?.popup) return { ok: false };
    openExtensionPopup(ctx, info, validAnchor(anchor), { inspect: true });
    return { ok: true };
  });

  // 4.5: Widevine (só no build com o CDM da castLabs; o Electron oficial não traz).
  ipcMain.handle("widevine:status", () => widevineStatus());

  // 4.5: modo leitura cobre a guia (a casca mostra o artigo); sair devolve a página.
  ipcMain.handle("tab:cover", (event, { id, covered } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !Number.isSafeInteger(id)) return;
    if (covered) ctx.covered.add(id);
    else ctx.covered.delete(id);
    applyLayout(ctx);
  });

  // 4.5: expandir leva o painel para a área das guias; recolher volta ao painel menor. A
  // casca manda a área nova pelo sidepanel:bounds (a mesma view, sem recarregar).
  ipcMain.handle("sidepanel:expand", (event, { expanded } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    ctx.sidePanelExpanded = Boolean(expanded) && Boolean(ctx.sidePanel);
    applyLayout(ctx);
  });

  ipcMain.handle("sidepanel:bounds", (event, rect) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    const valid = rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite);
    ctx.sidePanelRect = valid && rect.width > 0 && rect.height > 0 ? rect : null;
    layoutSidePanels(ctx);
  });

  ipcMain.handle("sidepanel:reload", (event, { app } = {}) => {
    const entry = ctxOfEvent(event)?.sidePanels.get(app);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    void entry.view.webContents.loadURL(entry.url).catch(() => {});
  });

  ipcMain.handle("sidepanel:zoom", (event, { app, direction } = {}) => {
    if (![1, -1, 0].includes(direction)) return;
    setPanelZoom(ctxOfEvent(event), app, direction);
  });

  ipcMain.handle("sidepanel:zoom-get", (event, { app } = {}) => {
    const entry = ctxOfEvent(event)?.sidePanels.get(app);
    if (entry && !entry.view.webContents.isDestroyed()) {
      return entry.view.webContents.getZoomFactor();
    }
    return panelZooms()[app] ?? 1;
  });

  ipcMain.handle("sidepanel:drag", (event, { active } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    if (active) startPanelDrag(ctx);
    else stopPanelDrag(ctx);
  });

  ipcMain.handle("sidepanel:unload", (event, { app } = {}) => {
    const ctx = ctxOfEvent(event);
    if (ctx) unloadSidePanel(ctx, app);
  });

  // Tela dividida (2.0) / tiling (5.3): as guias dos panes à vista (2 a 9), ou null.
  // Com a flag tab_tiling desligada, só a tela dividida de 2.
  ipcMain.handle("tab:split", (event, ids) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    const limit = featureFlags().tab_tiling ? TILE_LIMIT : 2;
    const valid =
      Array.isArray(ids) &&
      ids.length >= 2 &&
      ids.length <= limit &&
      ids.every(Number.isSafeInteger) &&
      new Set(ids).size === ids.length;
    ctx.split = valid ? [...ids] : null;
    for (const key of [...ctx.paneRects.keys()]) {
      if (!ctx.split?.includes(key)) ctx.paneRects.delete(key);
    }
    applyLayout(ctx);
  });

  // 5.3: guia arrastada da barra para o tiling. As páginas saem de cena enquanto dura (a
  // casca desenha a prévia de onde a guia cai e recebe o ponteiro por cima delas). Se a
  // casca não avisar o fim (recarregou, travou), em 20 s as páginas voltam sozinhas.
  ipcMain.handle("tab:tile-drag", (event, active) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || (!featureFlags().tab_tiling && active)) return;
    const on = active === true;
    if (ctx.tileDragTimer) clearTimeout(ctx.tileDragTimer);
    ctx.tileDragTimer = on
      ? setTimeout(() => {
          ctx.tileDragTimer = null;
          ctx.tileDragging = false;
          if (!ctx.window.isDestroyed()) applyLayout(ctx);
        }, 20_000)
      : null;
    if (ctx.tileDragging === on) return;
    ctx.tileDragging = on;
    applyLayout(ctx);
  });

  ipcMain.handle("tab:navigate", (event, { id, url }) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!contents || !isWebUrl(url)) return;
    // 5.0.3: com erro ou guia travada, o mesmo endereço tenta de novo (não é "já está lá").
    const stuck = ctx.failed.has(id) || ctx.crashed.has(id);
    if (contents.getURL() === url && !stuck) return;
    void loadWithScriptlets(contents, url);
  });

  ipcMain.handle("tab:back", (event, { id }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (contents?.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
  });

  ipcMain.handle("tab:forward", (event, { id }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (contents?.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
  });

  ipcMain.handle("tab:reload", async (event, { id, ignoreCache, emptyCache }) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, id);
    if (!contents) return;
    // Página com erro: "Tentar novamente" carrega de novo a URL que falhou.
    const failure = ctx.failed.get(id);
    if (failure?.url && isWebUrl(failure.url) && contents.getURL() !== failure.url) {
      void loadWithScriptlets(contents, failure.url);
      return;
    }
    await reloadTabContents(contents, { ignoreCache, emptyCache });
  });

  ipcMain.handle("tab:zoom", (event, { id, direction }) => {
    if (![-1, 0, 1].includes(direction)) return;
    changeZoom(tabContents(ctxOfEvent(event), id), direction);
  });

  // 5.4: slider de zoom da barra de status; só os degraus conhecidos (ZOOM_STEPS).
  ipcMain.handle("tab:zoom-to", (event, { id, factor } = {}) => {
    if (!featureFlags().status_bar || !isZoomStep(factor)) return;
    setHostZoom(tabContents(ctxOfEvent(event), id), factor);
  });

  // 5.4: "Ocultar a interface": o main acompanha o ponteiro (por cima das páginas a casca
  // não recebe o mouse) e a casca decide qual faixa mostrar.
  ipcMain.handle("ui:pointer-watch", (event, on) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    if (on === true && featureFlags().auto_hide_ui) watchUiPointer(ctx);
    else stopUiPointer(ctx);
  });

  ipcMain.handle("find:start", (event, { id, text, forward, newSession }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || typeof text !== "string" || !text) return;
    // findNext=true abre uma busca nova; false vai para o próximo/anterior resultado.
    contents.findInPage(text.slice(0, 500), {
      forward: forward !== false,
      findNext: Boolean(newSession),
    });
  });

  ipcMain.handle("find:stop", (event, { id }) => {
    tabContents(ctxOfEvent(event), id)?.stopFindInPage("clearSelection");
  });

  ipcMain.handle("window:toggle-fullscreen", (event) => {
    const window = ctxOfEvent(event)?.window;
    if (window && !window.isDestroyed()) window.setFullScreen(!window.isFullScreen());
  });

  ipcMain.handle("window:new", (event, options) => {
    const near = ctxOfEvent(event);
    // 5.3.0: janela fechada reaberta pelo ⋯ › Histórico (as guias dela, só sites).
    if (Array.isArray(options?.pages)) {
      const tabs = options.pages
        .filter((page) => typeof page?.url === "string" && isWebUrl(page.url))
        .slice(0, 50)
        .map((page, index) => ({
          id: index + 1,
          history: [
            {
              title: typeof page.title === "string" ? page.title.slice(0, 500) : page.url,
              url: page.url,
              kind: "page",
            },
          ],
          index: 0,
        }));
      if (tabs.length) {
        const active = tabs.find((tab) => tab.history[0].url === options.activeUrl) ?? tabs[0];
        createWindow({ near, session: { tabs, activeId: active.id } });
        return { ok: true };
      }
    }
    const url = typeof options?.url === "string" && isWebUrl(options.url) ? options.url : null;
    // 5.3: "Abrir numa nova janela" das Sessões salvas (a casca nova valida as guias, como
    // ao restaurar; só a ativa carrega).
    const saved = options?.session ? validSession(options.session) : null;
    if (saved && JSON.stringify(saved).length > MAX_SESSION_BYTES) return { ok: false };
    createWindow({
      near,
      session: saved?.tabs.length
        ? saved
        : url
          ? tabSession({ history: [{ title: url, url, kind: "page" }], index: 0 })
          : null,
    });
    return { ok: true };
  });

  // 5.3 Sessões salvas → "Todas as janelas": as sessões das outras janelas do mesmo perfil
  // (a desta janela a casca tem ao vivo).
  ipcMain.handle("sessions:windows", (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return [];
    return [...contexts.values()]
      .filter((other) => other !== ctx && other.profile === ctx.profile && other.session)
      .map((other) => other.session);
  });

  // 5.4 Temas: exportar/importar `.agzostheme` (só a casca da janela, flag theme_share).
  themeShare.installThemeShare({
    ipcMain,
    dialog,
    fs,
    parentOf: (event) => ctxOfEvent(event)?.window ?? null,
    enabled: () => featureFlags().theme_share !== false,
    defaultDir: () => {
      try {
        return app.getPath("documents");
      } catch {
        return null;
      }
    },
  });

  // 5.5 (flag cookie_editor): editor de cookies da guia, na partição dela (normal, anônima,
  // Session Tab ou perfil Google). Só a casca da janela; a guia tem de ser dela.
  cookieEditor.installCookieEditor({
    ipcMain,
    dialog,
    fs,
    clipboard,
    enabled: () => featureFlags().cookie_editor !== false,
    targetOf: (event, tabId) => {
      const ctx = ctxOfEvent(event);
      const contents = Number.isInteger(tabId) ? tabContents(ctx, tabId) : null;
      if (!ctx || !contents || ctx.window.isDestroyed()) return null;
      const ses = contents.session;
      const partition =
        ses === privateSession()
          ? "private"
          : sessionTabSessions.has(ses)
            ? "session"
            : ses === session.defaultSession
              ? "default"
              : "profile";
      return { contents, parent: ctx.window, partition };
    },
    defaultDir: () => {
      try {
        return app.getPath("downloads");
      } catch {
        return null;
      }
    },
  });

  // 5.3 Foco: aviso do fim de fase (um por fase, venha de quantas janelas vier) e o modo
  // pausa (pausa a mídia de todas as guias de todas as janelas).
  const notifyFocus = focusTools.createFocusNotifier({
    show: ({ title, body }) => {
      if (!Notification.isSupported()) return;
      new Notification({ title, body, silent: true }).show();
    },
  });
  ipcMain.handle("focus:notify", (event, payload) => {
    if (!ctxOfEvent(event)) return { first: false };
    return notifyFocus(payload);
  });
  ipcMain.handle("focus:pause-media", async (event) => {
    if (!ctxOfEvent(event)) return { paused: 0 };
    const pages = [...contexts.values()].flatMap((ctx) =>
      [...ctx.views.values()].map((entry) => entry.view.webContents),
    );
    return { paused: await focusTools.pauseMediaIn(pages) };
  });

  registerFeedsIpc();
  registerPageWatchIpc();

  // "Mover para nova janela": o WebContentsView muda de janela sem recarregar a página.
  ipcMain.handle("tab:move-to-window", (event, { id, tab } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !Number.isSafeInteger(id)) return { ok: false };
    const request = tabMoves.validMoveRequest({ ids: [id], tabs: [tab] }, MAX_SESSION_BYTES);
    if (!request) return { ok: false };
    const moved = detachTabViews(ctx, request.ids);
    createWindow({ near: ctx, session: tabMoves.movedSession(request), adopt: moved });
    return { ok: true, target: "new" };
  });

  // 5.3: destacar guia (ou pilha) arrastando para fora da barra. Solta sobre outra janela
  // do navegador (mesmo perfil), entra nela; senão abre uma janela nova onde foi solta.
  ipcMain.handle("tabs:move-to-window", (event, payload = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.window.isDestroyed()) return { ok: false };
    const request = tabMoves.validMoveRequest(payload, MAX_SESSION_BYTES);
    if (!request) return { ok: false };
    const target = request.point ? windowAtPoint(request.point, ctx) : null;
    if (target) {
      const moved = detachTabViews(ctx, request.ids);
      offerAdoption(target, request, moved);
      if (request.all) setTimeout(() => closeEmptiedWindow(ctx), 0);
      return { ok: true, target: "existing" };
    }
    // Sozinha na janela e solta no vazio: não há o que destacar.
    if (request.all && request.point) return { ok: false };
    const moved = detachTabViews(ctx, request.ids);
    const bounds = request.point
      ? tabMoves.boundsAtPoint(ctx.window.getNormalBounds(), request.point)
      : null;
    createWindow({ near: ctx, session: tabMoves.movedSession(request), adopt: moved, bounds });
    return { ok: true, target: "new" };
  });

  // A casca da janela de destino deu ids às guias recebidas: as páginas entram nela.
  ipcMain.handle("tabs:claim-adopted", (event, { token, ids } = {}) => {
    const ctx = ctxOfEvent(event);
    const pending = typeof token === "string" ? pendingAdoptions.get(token) : null;
    if (!ctx || !pending || pending.target !== ctx || !Array.isArray(ids)) return { ok: false };
    if (ids.length !== pending.moved.length || !ids.every(Number.isSafeInteger)) {
      return { ok: false };
    }
    pendingAdoptions.delete(token);
    clearTimeout(pending.timer);
    pending.moved.forEach((moved, index) => adoptView(ctx, ids[index], moved));
    applyLayout(ctx);
    return { ok: true };
  });

  // A casca avisa quais guias existem (depois de recarregar): as outras fecham.
  ipcMain.handle("tabs:known", (event, { ids }) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !Array.isArray(ids)) return;
    const known = new Set(ids.filter(Number.isSafeInteger));
    for (const [id, entry] of [...ctx.views]) if (!known.has(id)) dropView(ctx, id, entry);
    for (const id of [...ctx.hibernated.keys()]) if (!known.has(id)) ctx.hibernated.delete(id);
  });

  ipcMain.handle("tab:pip", (event, { id, mode } = {}) =>
    togglePictureInPicture(tabContents(ctxOfEvent(event), id), mode),
  );

  ipcMain.handle("tab:hibernate", async (event, { id } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !Number.isSafeInteger(id)) return { ok: false, reason: "unloaded" };
    return hibernateOnRequest(ctx, id);
  });

  // GX Control: retrato de uso (totais do app, guias desta janela), teste de velocidade e
  // limpeza de cache.
  ipcMain.handle("gx:stats", (event) => gxControl.stats(ctxOfEvent(event), os));
  ipcMain.handle("gx:speedtest", async () => {
    try {
      return { ok: true, ...(await runSpeedTest((url, init) => net.fetch(url, init))) };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  });
  ipcMain.handle("gx:cache-size", () => gxCacheSize());
  ipcMain.handle("gx:clear-cache", () => gxClearCache());
  // --- Agzos AI (4.0): a chave e as chamadas à Groq ficam aqui; a casca só vê o texto. ---
  const aiShell = (event) =>
    Boolean(
      ctxOfEvent(event) &&
      isAppInterface(event.sender) &&
      event.senderFrame === event.sender.mainFrame,
    );
  ipcMain.handle("ai:state", (event) => (aiShell(event) ? aiService().state() : null));
  ipcMain.handle("ai:set-key", async (event, payload = {}) => {
    if (!aiShell(event)) return { ok: false, error: "request" };
    const result = await aiService().setKey(payload);
    if (result.ok) agzosSyncService().scheduleSync();
    return result;
  });
  ipcMain.handle("ai:remove-key", (event, { provider } = {}) => {
    if (!aiShell(event)) return { ok: false, error: "request" };
    const result = aiService().removeKey(provider);
    if (result.ok) agzosSyncService().scheduleSync();
    return result;
  });
  ipcMain.handle("ai:providers", (event) => (aiShell(event) ? aiService().providers() : null));
  ipcMain.handle("ai:configure", (_event, config = {}) => {
    const result = aiService().configure(config);
    if (result.ok) agzosSyncService().scheduleSync();
    return result;
  });
  ipcMain.handle("ai:models", (event, { provider, refresh } = {}) =>
    aiShell(event)
      ? aiService().models({ provider, refresh: Boolean(refresh) })
      : { ok: false, error: "request" },
  );
  // Conversas (4.1.3): a lista vai para todas as janelas; as mensagens, só quando pedidas.
  ipcMain.handle("ai:library", () => aiService().library());
  ipcMain.handle("ai:messages", (_event, { chatId } = {}) => aiService().messages(chatId));
  ipcMain.handle("ai:library-action", (_event, action = {}) => {
    const result = aiService().libraryAction(action);
    broadcast("agzos:ai-library", result.library);
    return result;
  });
  ipcMain.handle("ai:abort", (_event, { requestId } = {}) => aiService().abort(requestId));
  // Tradução da página e de trechos: só a guia da janela que pediu.
  registerTranslateIpc(ipcMain, translateService(), (event, id) =>
    tabContents(ctxOfEvent(event), id),
  );
  ipcMain.handle("ai:chat", async (event, payload = {}) => {
    const sender = event.sender;
    const requestId = String(payload.requestId ?? "");
    const result = await aiService().chat(
      {
        requestId,
        chatId: payload.chatId,
        projectId: payload.projectId,
        model: payload.model,
        text: payload.text,
        context: payload.context,
      },
      (delta) => {
        if (!sender.isDestroyed()) sender.send("agzos:ai-delta", { requestId, delta });
      },
    );
    if (result.ok) broadcast("agzos:ai-library", aiService().library());
    return result;
  });
  // Texto selecionado na guia: só lido quando o usuário marca "enviar contexto" e envia.
  ipcMain.handle("tab:selection", (event, { id } = {}) => {
    const contents = tabContents(ctxOfEvent(event), id);
    if (!contents || contents.isDestroyed()) return "";
    return contents
      .executeJavaScript("String(window.getSelection ? window.getSelection() : '')", true)
      .then((text) => (typeof text === "string" ? text.slice(0, 8000) : ""))
      .catch(() => "");
  });
  // --- Terminal (4.0): cada janela só vê e escreve nas sessões dela. ---
  ipcMain.handle("terminal:available", () => terminalService().available());
  ipcMain.handle("terminal:open", (event, options = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx) return { ok: false, error: "window" };
    return terminalService().open(ctx, options);
  });
  ipcMain.on("terminal:write", (event, { id, data } = {}) => {
    const ctx = terminalCtx(event);
    if (ctx) terminals?.write(ctx, id, data);
  });
  ipcMain.handle("terminal:resize", (event, { id, cols, rows } = {}) => {
    const ctx = terminalCtx(event);
    return ctx ? Boolean(terminals?.resize(ctx, id, cols, rows)) : false;
  });
  ipcMain.handle("terminal:kill", (event, { id } = {}) => {
    const ctx = terminalCtx(event);
    return ctx ? Boolean(terminals?.kill(ctx, id)) : false;
  });
  ipcMain.handle("terminal:focus", (event, { focused } = {}) => {
    // Só a casca: o terminal flutuante não tem atalhos do navegador para desviar.
    const ctx = ctxOfEvent(event);
    if (ctx) ctx.terminalFocused = Boolean(focused);
  });
  // Abas e pastas das sessões (para reabrir no último cwd); a casca grava a lista dela.
  ipcMain.handle("terminal:saved", () => {
    const list = database?.getMeta("terminalSessions");
    return Array.isArray(list) ? list.slice(0, 12) : [];
  });
  ipcMain.handle("terminal:save", (_event, list) => {
    if (!Array.isArray(list)) return { ok: false };
    const clean = list
      .slice(0, 12)
      .filter((item) => item && typeof item === "object")
      .map((item) => ({
        shell: typeof item.shell === "string" ? item.shell.slice(0, 40) : "",
        cwd: typeof item.cwd === "string" ? item.cwd.slice(0, 1024) : "",
      }));
    database?.setMeta("terminalSessions", clean);
    return { ok: true };
  });
  // --- Terminal 4.1: posições, aparência/aliases, chaves de API, SSH e voz. ---
  ipcMain.handle("terminal:list", (event) => {
    const ctx = terminalCtx(event);
    return ctx && terminals ? terminals.list(ctx) : [];
  });
  ipcMain.handle("terminal:open-ssh", (event, { connection, cols, rows } = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx) return { ok: false, error: "window" };
    const args = sshArgs(connection);
    if (!args) return { ok: false, error: "ssh-invalid" };
    const name = typeof connection?.name === "string" ? connection.name.trim() : "";
    return terminalService().open(ctx, {
      ssh: args,
      cols,
      rows,
      title: `ssh · ${name || connection.host}`,
    });
  });
  // Preferências do terminal vindas da casca: aliases e a chave da Groq valem nas sessões
  // novas; o resto (tema, fonte) vai para o terminal flutuante.
  ipcMain.handle("terminal:config", (_event, config) => {
    if (!config || typeof config !== "object") return;
    terminalConfig = { ...config, aliases: cleanAliases(config.aliases) };
    for (const ctx of contexts.values()) {
      const pip = ctx.terminalPip;
      if (pip && !pip.isDestroyed()) pip.webContents.send("agzos:terminal-config", terminalConfig);
    }
  });
  ipcMain.handle("terminal:config-get", () => terminalConfig);
  ipcMain.handle("terminal:pip", (event, { open } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    if (open) openTerminalPip(ctx);
    else closeTerminalPip(ctx);
  });
  // Botões do terminal flutuante ("encaixar embaixo/à direita", esconder) → casca.
  ipcMain.handle("terminal:dock", (event, { dock } = {}) => {
    const ctx = terminalPipOwner.get(event.sender.id);
    if (!ctx) return;
    if (dock === "bottom" || dock === "right") send(ctx, "agzos:terminal-pip", { dock });
    else send(ctx, "agzos:terminal-pip", { open: false });
  });
  ipcMain.handle("terminal:tools", (_event, { commands } = {}) =>
    detectCommands(commands, {
      platform: process.platform,
      env: cliEnv(),
      exists: fs.existsSync,
    }),
  );
  // --- 4.1.1: nome da aba, CLIs de IA, arquivos, skills e modo agente. ---
  ipcMain.handle("terminal:rename", (event, { id, title } = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx || !terminals?.rename(ctx, id, title)) return false;
    sendTerminal(ctx, "agzos:terminal-title", {
      id,
      title: typeof title === "string" ? title.trim().slice(0, 60) : "",
    });
    return true;
  });
  // Instalação das CLIs: aba nova com o script (Linux/macOS) ou os comandos digitados numa
  // sessão do PowerShell (Windows). Só ids da lista fixa; o usuário vê tudo rodando.
  ipcMain.handle("terminal:install-tools", (event, { ids, cols, rows } = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx) return { ok: false, error: "window" };
    const list = cleanToolIds(ids);
    if (!list.length) return { ok: false, error: "empty" };
    const service = terminalService();
    if (process.platform === "win32") {
      const result = service.open(ctx, { cols, rows, title: "Instalar CLIs de IA" });
      if (!result.ok) return result;
      const lines = windowsInstallLines(list, { home: os.homedir(), env: process.env });
      // O PowerShell guarda o que chega antes do prompt; cada linha é um comando.
      setTimeout(() => terminals?.write(ctx, result.id, `${lines.join("\r")}\r`), 700);
      return result;
    }
    const dir = path.join(app.getPath("userData"), "terminal-init");
    const file = path.join(dir, "install-clis.sh");
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        file,
        unixInstallScript(list, { home: os.homedir(), platform: process.platform }),
        { mode: 0o700 },
      );
    } catch {
      return { ok: false, error: "storage" };
    }
    return service.open(ctx, {
      cols,
      rows,
      title: "Instalar CLIs de IA",
      program: installProgram({ file }),
    });
  });
  ipcMain.handle("terminal:open-agent", (event, { tool, prompt, cwd, title, cols, rows } = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx) return { ok: false, error: "window" };
    const recipe = CLI_TOOLS[tool];
    if (!recipe?.headless) return { ok: false, error: "headless" };
    const env = cliEnv();
    const binary = onPathOf(recipe.command, env);
    if (!binary) return { ok: false, error: "no-tool" };
    const program = agentProgram({ tool, prompt, binary, platform: process.platform, env });
    if (!program) return { ok: false, error: "request" };
    return terminalService().open(ctx, {
      cwd,
      cols,
      rows,
      title: typeof title === "string" && title.trim() ? title.trim().slice(0, 60) : recipe.name,
      program,
    });
  });
  ipcMain.handle("agent:groq", async (_event, { prompt } = {}) =>
    aiService().complete({ system: AGENT_GROQ_SYSTEM, user: prompt, maxTokens: 4096 }),
  );
  ipcMain.handle("agent:plan", async (_event, { goal, tools } = {}) => {
    const allowed = (Array.isArray(tools) ? tools : []).filter(
      (tool) => tool === "groq" || CLI_TOOLS[tool]?.headless,
    );
    if (!allowed.length) allowed.push("groq");
    const result = await aiService().complete({
      system: AGENT_PLAN_SYSTEM,
      user: `Ferramentas disponíveis: ${allowed.join(", ")}\n("groq" responde texto; as outras são CLIs que leem e editam arquivos na pasta do projeto.)\n\nObjetivo: ${String(goal ?? "").slice(0, 4000)}`,
      json: true,
    });
    if (!result.ok) return result;
    const steps = parseAgentPlan(result.text, allowed);
    return steps.length ? { ok: true, steps } : { ok: false, error: "plan" };
  });
  ipcMain.handle("terminal:skills", (_event, { cwd } = {}) =>
    findSkills({ home: os.homedir(), cwd: typeof cwd === "string" ? cwd : "" }),
  );
  ipcMain.handle("terminal:skill-create", (_event, options = {}) =>
    createSkill({ ...options, home: os.homedir() }),
  );
  ipcMain.handle("files:list", (event, { dir, hidden } = {}) => {
    if (!isAppInterface(event.sender)) return { ok: false, error: "access" };
    return listDirectory(typeof dir === "string" && dir ? dir : os.homedir(), {
      hidden: hidden === true,
    });
  });
  ipcMain.handle("files:home", () => os.homedir());
  ipcMain.handle("files:open", (event, { file, where } = {}) => {
    const ctx = terminalCtx(event);
    if (!ctx || typeof file !== "string" || !path.isAbsolute(file)) return false;
    if (where === "system") {
      void shell.openPath(file);
      return true;
    }
    if (where === "folder") {
      shell.showItemInFolder(file);
      return true;
    }
    openPathsInTabs(ctx, [file]);
    return true;
  });
  // Ctrl+O: escolhe arquivos e abre cada um numa guia.
  ipcMain.handle("files:pick", async (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return 0;
    const result = await dialog.showOpenDialog(ctx.window, {
      title: "Abrir arquivo",
      properties: ["openFile", "multiSelections"],
    });
    if (result.canceled) return 0;
    openPathsInTabs(ctx, result.filePaths);
    return result.filePaths.length;
  });
  // 5.0.3: editor de texto (agzos://editor). Gravar só o que a janela abriu ou escolheu.
  ipcMain.handle("editor:open", async (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return { paths: [] };
    const result = await dialog.showOpenDialog(ctx.window, {
      title: "Abrir no editor",
      properties: ["openFile", "multiSelections"],
    });
    if (result.canceled) return { paths: [] };
    const paths = result.filePaths.slice(0, 20);
    for (const file of paths) editor.access.allow(ctx, file);
    return { paths };
  });
  ipcMain.handle("editor:read", (event, { file } = {}) => {
    const ctx = ctxOfEvent(event);
    return ctx ? editor.read(ctx, file) : { ok: false, error: "forbidden" };
  });
  ipcMain.handle("editor:stat", (event, { file } = {}) => {
    const ctx = ctxOfEvent(event);
    return ctx ? editor.stat(ctx, file) : { ok: false, error: "forbidden" };
  });
  ipcMain.handle("editor:save", (event, payload = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return { ok: false, error: "forbidden" };
    return editor.save(ctx, { ...payload, path: payload.file });
  });
  ipcMain.handle("editor:save-as", async (event, payload = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return { ok: false, error: "forbidden" };
    const name = path
      .basename(String(payload.name || "sem-titulo.txt"))
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_");
    const result = await dialog.showSaveDialog(ctx.window, {
      title: "Salvar como",
      defaultPath: path.join(app.getPath("documents"), name || "sem-titulo.txt"),
      filters: [{ name: "Todos os arquivos", extensions: ["*"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, error: "canceled" };
    editor.access.allow(ctx, result.filePath);
    const saved = editor.save(ctx, { ...payload, path: result.filePath });
    return saved.ok ? { ...saved, file: result.filePath } : saved;
  });
  ipcMain.handle("editor:watch", (event, { file } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return false;
    return editor.watchFile(ctx, file, (changed) =>
      send(ctx, "agzos:editor-changed", { file: changed }),
    );
  });
  ipcMain.handle("editor:unwatch", (event, { file } = {}) => {
    const ctx = ctxOfEvent(event);
    return ctx ? editor.unwatchFile(ctx, file) : false;
  });

  // "Abrir no app do sistema" da página de um arquivo (agzos-file): só o arquivo dela.
  ipcMain.on("agzos:file-open-external", (event) => {
    const file = pathOfFileUrl(event.sender.getURL(), fileToken());
    if (file) void shell.openPath(file);
  });
  // Visualizador de imagem: os bytes da própria imagem da guia (exportar com anotações
  // quando o canvas não pode ler um arquivo local). Só o endereço de quem pede.
  ipcMain.handle("agzos:image-bytes", async (event) => {
    if (!tabOfContents.has(event.sender.id)) return null;
    const url = event.sender.getURL();
    try {
      if (url.startsWith("file:")) {
        const file = require("node:url").fileURLToPath(url);
        if (fs.statSync(file).size > 200 * 1024 * 1024) return null;
        return new Uint8Array(fs.readFileSync(file));
      }
      if (/^https?:/i.test(url)) {
        const response = await event.sender.session.fetch(url);
        return response.ok ? new Uint8Array(await response.arrayBuffer()) : null;
      }
    } catch {
      return null;
    }
    return null;
  });
  // 5.5: resposta do preload com os bytes de uma imagem blob: (só quem foi perguntado).
  ipcMain.on("agzos:image-blob-reply", (event, { id, bytes } = {}) => {
    const pending = pendingImageBlobs.get(id);
    if (!pending || pending.contentsId !== event.sender.id) return;
    pendingImageBlobs.delete(id);
    clearTimeout(pending.timer);
    const ok =
      bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= imageMenu.MAX_IMAGE_BYTES;
    pending.resolve(ok ? Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) : null);
  });
  // 5.5: "Mostrar na pasta" do aviso da página: o caminho fica no main, a página só tem o id.
  ipcMain.on("agzos:page-toast-action", (event, { id } = {}) => {
    if (!tabOfContents.has(event.sender.id)) return;
    imageActions()?.reveal(event.sender, id);
  });
  // 5.5: botões do visualizador de imagem (Salvar, Exportar PNG, Copiar, Editar).
  ipcMain.handle("agzos:image-viewer", async (event, { action, bytes, name } = {}) => {
    const contents = event.sender;
    const actions = imageActions();
    if (!tabOfContents.has(contents.id) || !actions) return false;
    if (action === "save") return actions.viewerSave(contents);
    if (action === "export") return actions.viewerExport(contents, bytes, name);
    if (action === "copy") return actions.viewerCopy(contents, bytes, ClipboardItem);
    if (action === "edit") return actions.edit(contents, contents.getURL());
    return false;
  });
  // --- PWA (4.1.1) ---
  ipcMain.on("agzos:pwa-detect", (event, payload = {}) => {
    if (typeof payload.manifestUrl !== "string") return;
    void detectPwa(event.sender, {
      manifestUrl: payload.manifestUrl,
      serviceWorker: payload.serviceWorker === true,
    }).catch(() => {});
  });
  ipcMain.handle("pwa:state", (event, { tabId } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    return contents ? pwaStateOf(contents) : null;
  });
  ipcMain.handle("pwa:check", (event, { tabId } = {}) =>
    checkPwa(tabContents(ctxOfEvent(event), tabId)),
  );
  ipcMain.handle("pwa:install", (event, { tabId } = {}) => {
    const ctx = ctxOfEvent(event);
    return ctx ? installPwa(ctx, tabId) : { ok: false, error: "window" };
  });
  ipcMain.handle("pwa:open", (_event, { id } = {}) => openPwaWindow(id));
  ipcMain.handle("pwa:uninstall", (event, { id } = {}) =>
    uninstallPwa(id, { parent: ctxOfEvent(event)?.window ?? null }),
  );
  ipcMain.handle("pwa:list", () =>
    (pwaStore?.list() ?? []).map((record) => ({
      id: record.id,
      name: record.name,
      startUrl: record.startUrl,
      origin: record.origin,
      installedAt: record.installedAt,
      icon: pwaIconDataUrl(record.id),
      open: Boolean(pwaWindows.get(record.id) && !pwaWindows.get(record.id).isDestroyed()),
    })),
  );
  ipcMain.handle("pwa:update-meta", (_event, { id, name, iconUrl } = {}) => {
    if (typeof id !== "string" || !ID_RE.test(id)) return { ok: false, error: "id" };
    return updatePwaMeta(id, { name, iconUrl });
  });
  ipcMain.handle("terminal:secrets", () => ({
    names: terminalSecrets().names(),
    encryption: terminalSecrets().encryption(),
  }));
  ipcMain.handle("terminal:secret-set", (_event, { name, value } = {}) =>
    terminalSecrets().set(name, value),
  );
  ipcMain.handle("terminal:secret-remove", (_event, { name } = {}) =>
    terminalSecrets().remove(name),
  );
  ipcMain.handle("ssh:keys", () => listKeys(path.join(os.homedir(), ".ssh")));
  ipcMain.handle("ssh:generate", (_event, { name, comment, passphrase } = {}) =>
    generateKey({
      sshDir: path.join(os.homedir(), ".ssh"),
      name,
      comment,
      passphrase,
      execFile: require("node:child_process").execFile,
      binary: keygenBinary({
        platform: process.platform,
        env: process.env,
        exists: fs.existsSync,
      }),
    }),
  );
  ipcMain.handle("ai:transcribe", (_event, { audio, mime, language } = {}) =>
    aiService().transcribe({
      audio: audio instanceof Uint8Array ? audio : audio ? new Uint8Array(audio) : null,
      mime,
      language,
    }),
  );
  // macOS pede a permissão do microfone ao sistema uma vez.
  ipcMain.handle("media:mic-access", async () => {
    if (process.platform !== "darwin") return true;
    try {
      if (systemPreferences.getMediaAccessStatus("microphone") === "granted") return true;
      return await systemPreferences.askForMediaAccess("microphone");
    } catch {
      return false;
    }
  });
  ipcMain.handle("terminal:clipboard-read", () => clipboard.readText());
  ipcMain.handle("terminal:clipboard-image", async (event, { id } = {}) => {
    try {
      // 4.9.7: na sessão SSH o print vai para a máquina remota.
      const ctx = terminalCtx(event);
      const ssh = ctx && terminals && Number.isInteger(id) ? terminals.sshOf(ctx, id) : null;
      if (ssh) {
        return await clipboardImage.pasteClipboardImageRemote(
          { clipboard, nativeImage },
          {
            args: ssh,
            execFile: require("node:child_process").execFile,
            sshFile: sshBinary({
              platform: process.platform,
              env: process.env,
              exists: fs.existsSync,
            }),
          },
        );
      }
      return await clipboardImage.pasteClipboardImage({ clipboard, nativeImage });
    } catch (error) {
      console.error("[terminal] print colado:", error?.message ?? error);
      return null;
    }
  });
  ipcMain.handle("terminal:clipboard-write", (_event, { text } = {}) => {
    // 5.1.0: também recebe o OSC 52 de tmux/vim; o teto vale mesmo se a casca falhar.
    if (typeof text === "string" && text.length > 0 && text.length <= 4 * 1024 * 1024) {
      clipboard.writeText(text);
    }
  });
  registerGestureIpc();
  // 5.4.0: navegação espacial (Shift+setas) nas guias.
  spatialNav = installSpatialNav({
    ipcMain,
    flagOn: () => featureFlags().spatial_nav === true,
    tabOf: (contents) => tabOfContents.get(contents.id) ?? null,
    openTab: (where, url) => send(where.ctx, "agzos:open-request", { url, from: where.id }),
    targets: () => {
      const list = [];
      for (const ctx of contexts.values()) {
        for (const entry of ctx.views.values()) list.push(entry.view.webContents);
      }
      return list;
    },
    log: (error) => console.warn("[spatial-nav]", error?.message ?? error),
  });
  ipcMain.handle("gestures:config", (_event, config) => {
    const value = config && typeof config === "object" ? config : {};
    gestureConfig = {
      swipe: value.swipe !== false,
      pinch: value.pinch !== false,
      draw: value.draw !== false,
      mouse: value.mouse !== false,
      // 5.3.0: desligados até a casca pedir.
      rockerLeft: value.rockerLeft === true,
      rockerRight: value.rockerRight === true,
      wheel: value.wheel === true,
      altDraw: value.altDraw === true,
      // 5.4.0: só os PWAs leem (sem casca, o main aplica o deslizar direto na página).
      swipeInverted: value.swipeInverted === true,
      keySound: gestureConfig.keySound,
    };
    pushGestureConfig();
  });
  ipcMain.handle("sounds:key-config", (event, enabled) => {
    if (!ctxOfEvent(event) || gestureConfig.keySound === (enabled === true)) return;
    gestureConfig = { ...gestureConfig, keySound: enabled === true };
    pushGestureConfig();
  });
  // Sem conteúdo: a página, o painel ou o menu nunca diz qual tecla foi. O PWA não tem
  // casca, então o som sai de uma janela do navegador.
  ipcMain.on("agzos:key-tick", (event) => {
    const ctx =
      gestureSurface(event.sender)?.ctx ??
      overlayOfEvent(event) ??
      (pwaPageGestures.has(event.sender) ? [...contexts.values()][0] : null);
    emitKeyTick(ctx);
  });
  // Clique direito sem gesto: o page-preload segurou o menu; repete o clique para ele abrir.
  ipcMain.on("agzos:context-menu-replay", (event, payload) => {
    const contents = event.sender;
    if (!payload || !gestureSurface(contents) || contents.isDestroyed()) return;
    const zoom = contents.getZoomFactor() || 1;
    const x = Math.round(Number(payload.x) * zoom);
    const y = Math.round(Number(payload.y) * zoom);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    contents.sendInputEvent({ type: "mouseDown", x, y, button: "right", clickCount: 1 });
    contents.sendInputEvent({ type: "mouseUp", x, y, button: "right", clickCount: 1 });
  });
  // Voltar/avançar/recarregar do painel lateral (gestos com o cursor sobre ele).
  ipcMain.handle("sidepanel:nav", (event, { app: appId, action } = {}) => {
    const contents = ctxOfEvent(event)?.sidePanels.get(appId)?.view.webContents;
    if (!contents || contents.isDestroyed()) return { ok: false };
    const history = contents.navigationHistory;
    if (action === "back" && history.canGoBack()) history.goBack();
    else if (action === "forward" && history.canGoForward()) history.goForward();
    else if (action === "reload") contents.reload();
    else return { ok: false };
    return { ok: true };
  });
  ipcMain.handle("gpu:status", () => gpuStatus(app, gpuRunMode));
  ipcMain.handle("gpu:set", (_event, { enabled } = {}) => ({
    ok: setGpuEnabled(app, enabled !== false),
  }));

  // "Encerrar página" (página sem resposta): derruba o processo; a tela de travada assume.
  ipcMain.handle("tab:kill", (event, { id }) => {
    tabContents(ctxOfEvent(event), id)?.forcefullyCrashRenderer();
  });

  ipcMain.handle("certificate:allow", (event, { id }) => {
    const contents = tabContents(ctxOfEvent(event), id);
    const key = contents ? lastCertificateError.get(contents.id) : null;
    if (!contents || !key) return { ok: false };
    allowedCertificates.add(key);
    contents.reload();
    return { ok: true };
  });

  // Só a primeira janela que perguntar mostra o aviso (uma vez por atualização).
  ipcMain.handle("app:version", () => app.getVersion());
  ipcMain.handle("app:whats-new", () => {
    const info = updatedFrom;
    updatedFrom = null;
    return info;
  });

  ipcMain.handle("window:startup", () => {
    if (startupNoticeShown || !startup.unclean) return null;
    startupNoticeShown = true;
    return { safe: startup.early, windows: startup.restoredWindows };
  });

  // Mudança no escudo vale na hora (o state:save tem debounce).
  ipcMain.handle("adblock:config", (_event, config) => {
    applyShieldConfig(config);
  });

  ipcMain.handle("adblock:stats", () =>
    adblock
      ? { available: adblock.available(), ...adblock.statsInfo() }
      : { available: false, today: 0, updatedAt: null, ready: false },
  );

  ipcMain.handle("adblock:update", async () => {
    if (!adblock) return { ok: false };
    return { ok: await adblock.update() };
  });

  ipcMain.handle("downloads:list", () => downloads?.list() ?? []);
  ipcMain.handle("downloads:dir", () => downloadsDir());
  ipcMain.handle("downloads:open-dir", () => void shell.openPath(downloadsDir()));
  ipcMain.handle("app:quit", () => app.quit());
  ipcMain.handle("shortcuts:extra", (_event, { combos } = {}) => {
    extraShortcuts = new Set(
      (Array.isArray(combos) ? combos : [])
        .filter((combo) => typeof combo === "string" && EXTRA_COMBO.test(combo))
        .filter((combo) => combo !== "shift+" && !/^shift\+[^+]+$/.test(combo))
        // 5.3.0: os atalhos das cadeias de comandos também passam por aqui.
        .slice(0, 64),
    );
  });
  // 4.7: PDF Tools.
  imageStudioService = imageStudio.installImageStudio({
    ipcMain,
    dialog,
    fs,
    isTab: (contents) => tabOfContents.has(contents.id),
    parentOf: (event) => ctxOfEvent(event)?.window ?? null,
    openTab: (contents, url) => {
      const from = tabOfContents.get(contents.id)?.id;
      send(
        ownerCtx(contents),
        "agzos:open-request",
        Number.isSafeInteger(from) ? { url, from } : { url },
      );
    },
    downloadsDir,
  });
  ipcMain.handle("pdf:open-dialog", async (event, { maxMb } = {}) => {
    const ctx = ctxOfEvent(event);
    const options = {
      title: "Abrir no PDF Tools",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "PDF, imagens e documentos",
          extensions: [
            "pdf",
            "png",
            "jpg",
            "jpeg",
            "doc",
            "docx",
            "odt",
            "rtf",
            "xls",
            "xlsx",
            "ods",
            "ppt",
            "pptx",
            "odp",
          ],
        },
        { name: "PDF", extensions: ["pdf"] },
      ],
    };
    const result = ctx
      ? await dialog.showOpenDialog(ctx.window, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
    const files = [];
    for (const file of result.filePaths.slice(0, 50)) {
      const read = pdfService().readFile(file, pdfMaxBytes(maxMb));
      if (!read.ok) return { ok: false, error: read.error, name: path.basename(file) };
      files.push(read.file);
    }
    return { ok: true, files };
  });
  // Só arquivos que o app conhece: downloads concluídos (ou já abertos no PDF Tools).
  ipcMain.handle("pdf:read-path", (_event, { path: file, maxMb } = {}) => {
    if (typeof file !== "string") return { ok: false, error: "missing" };
    const known =
      pdfService().canOverwrite(file) ||
      (downloads?.list() ?? []).some((row) => row.state === "completed" && row.path === file);
    if (!known || !fs.existsSync(file)) return { ok: false, error: "missing" };
    try {
      return pdfService().readFile(file, pdfMaxBytes(maxMb));
    } catch {
      return { ok: false, error: "missing" };
    }
  });
  // PDF de uma página (link ou a guia): baixado na session da guia (cookies dela).
  ipcMain.handle("pdf:from-url", async (event, { url, tabId, maxMb } = {}) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return { ok: false, error: "url" };
    const contents = Number.isInteger(tabId) ? tabContents(ctxOfEvent(event), tabId) : null;
    const ses = contents?.session ?? session.defaultSession;
    try {
      const response = await ses.fetch(url, { cache: "no-store" });
      if (!response.ok) return { ok: false, error: "download" };
      const limit = pdfMaxBytes(maxMb);
      const declared = Number(response.headers.get("content-length")) || 0;
      if (declared > limit) return { ok: false, error: "size" };
      const data = Buffer.from(await response.arrayBuffer());
      if (data.length > limit) return { ok: false, error: "size" };
      if (data.subarray(0, 1024).indexOf("%PDF") < 0) return { ok: false, error: "notpdf" };
      let name = "documento.pdf";
      try {
        name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "") || name;
      } catch {
        // Fica o nome padrão.
      }
      if (!/\.pdf$/i.test(name)) name = `${name || "documento"}.pdf`;
      return {
        ok: true,
        file: {
          name: safePdfName(name),
          path: "",
          size: data.length,
          bytes: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
        },
      };
    } catch {
      return { ok: false, error: "network" };
    }
  });
  ipcMain.handle("pdf:save", async (event, { bytes, name, path: file, mode, filters } = {}) => {
    if (!(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes))) return { ok: false };
    const data = bytes instanceof ArrayBuffer ? bytes : bytes.buffer;
    if (mode === "same" && pdfService().canOverwrite(file)) {
      try {
        pdfService().writeFile(file, data);
        return { ok: true, path: file };
      } catch {
        return { ok: false, error: "write" };
      }
    }
    const ctx = ctxOfEvent(event);
    const options = {
      title: "Exportar",
      defaultPath: path.join(
        typeof file === "string" && file && pdfService().canOverwrite(file)
          ? path.dirname(file)
          : downloadsDir(),
        safePdfName(name),
      ),
      ...(Array.isArray(filters) ? { filters: filters.slice(0, 4) } : {}),
    };
    const result = ctx
      ? await dialog.showSaveDialog(ctx.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      pdfService().writeFile(result.filePath, data);
    } catch {
      return { ok: false, error: "write" };
    }
    return { ok: true, path: result.filePath };
  });
  // Vários arquivos numa pasta que o usuário escolheu (sem sobrescrever nada).
  ipcMain.handle("pdf:save-into", (_event, { dir, name, bytes } = {}) => {
    if (typeof dir !== "string" || !pickedDirs.has(path.resolve(dir))) return { ok: false };
    if (!(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes))) return { ok: false };
    try {
      const file = uniquePath(dir, safePdfName(name, "arquivo"));
      pdfService().writeFile(file, bytes instanceof ArrayBuffer ? bytes : bytes.buffer);
      return { ok: true, path: file };
    } catch {
      return { ok: false };
    }
  });
  ipcMain.handle("pdf:session-start", () => pdfService().startSession());
  ipcMain.handle("pdf:session-end", (_event, { id } = {}) => pdfService().endSession(id));
  ipcMain.handle("pdf:ocr-asset", (_event, { name } = {}) => pdfService().ocrAsset(name));
  ipcMain.handle("pdf:ocr-languages", () => pdfService().ocrLanguages());

  // 4.8 (Fase 0): flags por bloco e capacidades medidas do runtime.
  ipcMain.handle("flags:get", () => featureFlags());
  ipcMain.handle("flags:set", (_event, { name, value } = {}) => {
    if (!FLAG_NAMES.includes(name) || (value !== null && typeof value !== "boolean")) {
      return featureFlags();
    }
    database?.setMeta("featureFlags", withUserFlag(database.getMeta("featureFlags"), name, value));
    const flags = featureFlags();
    // 4.8: DevTools desligado fecha os que estiverem abertos.
    if (!flags.devtools) devtoolsDocks.closeAll();
    // 5.4.0: a flag dos avisos de cookies vale na hora.
    if (name === "cookie_notices") applyShieldConfig({});
    // 5.5.8: religou os serviços Agzos: busca o catálogo que ficou parado.
    if (name === "agzos_services" && flags.agzos_services && agzosServicesClient) {
      void agzosServicesClient.refresh();
    }
    broadcast("agzos:flags", flags);
    // 5.4.0: as páginas ligam/desligam a navegação espacial na hora.
    spatialNav?.broadcast();
    return flags;
  });
  ipcMain.handle("capabilities:get", () => runtimeCapabilities());

  // 5.3: navegador padrão (default-browser.cjs). Só a casca de uma janela pergunta e pede.
  ipcMain.handle("defaultBrowser:state", async (event) => {
    if (!ctxOfEvent(event)) return null;
    const flags = featureFlags();
    if (!flags.default_browser) return { enabled: false };
    const current = await defaultBrowser().state();
    const dismissed = database?.getMeta("defaultBrowserPrompt") === "dismissed";
    return {
      enabled: true,
      ...current,
      offer: defaultBrowserRules.shouldOfferDefault({ enabled: true, ...current, dismissed }),
    };
  });
  ipcMain.handle("defaultBrowser:make", async (event) => {
    if (!ctxOfEvent(event) || !featureFlags().default_browser) {
      return { ok: false, error: "unsupported" };
    }
    const result = await defaultBrowser().makeDefault();
    if (result.ok && process.platform === "win32") {
      database?.setMeta(
        "defaultBrowserRegistered",
        defaultBrowserRules.registrationMark({
          version: app.getVersion(),
          execPath: process.execPath,
        }),
      );
    }
    return result;
  });
  ipcMain.handle("defaultBrowser:dismiss", (event) => {
    if (!ctxOfEvent(event)) return false;
    database?.setMeta("defaultBrowserPrompt", "dismissed");
    return true;
  });
  ipcMain.handle("pdf:ocr-download", (_event, { lang } = {}) =>
    pdfService().downloadLanguage(String(lang ?? "")),
  );
  ipcMain.handle("pdf:office", () => pdfService().office());
  ipcMain.handle("pdf:office-convert", async (_event, payload = {}) => {
    if (!(payload.bytes instanceof ArrayBuffer || ArrayBuffer.isView(payload.bytes))) {
      return { ok: false, error: "format" };
    }
    const service = pdfService();
    const { id } = service.startSession();
    try {
      return await service.convertOffice(id, {
        bytes: payload.bytes instanceof ArrayBuffer ? payload.bytes : payload.bytes.buffer,
        name: payload.name,
        to: payload.to,
      });
    } finally {
      service.endSession(id);
    }
  });
  ipcMain.handle("pdf:cloud-targets", () => pdfService().cloudTargets());
  ipcMain.handle("pdf:cloud-save", (_event, { bytes, name, target } = {}) => {
    if (!(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes))) return { ok: false };
    try {
      return pdfService().cloudSave({
        bytes: bytes instanceof ArrayBuffer ? bytes : bytes.buffer,
        name,
        target,
      });
    } catch {
      return { ok: false, error: "write" };
    }
  });
  // Resumo com o Agzos AI: só com o recurso ligado e a confirmação por arquivo na casca.
  ipcMain.handle("pdf:summarize", async (event, { requestId, text, language } = {}) => {
    const id = String(requestId ?? "");
    const body = typeof text === "string" ? text.slice(0, 400_000) : "";
    if (!id || !body.trim()) return { ok: false, error: "empty" };
    pdfSummaries.add(id);
    const sender = event.sender;
    const progress = (fraction) => {
      if (!sender.isDestroyed()) sender.send("agzos:pdf-progress", { requestId: id, fraction });
    };
    const lang = typeof language === "string" && language ? language.slice(0, 40) : "português";
    const chunks = [];
    for (let start = 0; start < body.length; start += 24_000)
      chunks.push(body.slice(start, start + 24_000));
    try {
      const partials = [];
      for (const [index, chunk] of chunks.entries()) {
        if (!pdfSummaries.has(id)) return { ok: false, error: "cancelled" };
        const result = await aiService().complete({
          system: `Você resume documentos. Responda em ${lang}, em tópicos curtos e fiéis ao texto, sem inventar.`,
          user: `Resuma este trecho de um PDF${chunks.length > 1 ? ` (parte ${index + 1} de ${chunks.length})` : ""}:\n\n${chunk}`,
          maxTokens: 900,
        });
        if (!result.ok) return { ok: false, error: result.error ?? "ai" };
        partials.push(result.text);
        progress((index + 1) / (chunks.length + (chunks.length > 1 ? 1 : 0)));
      }
      if (partials.length === 1) return { ok: true, text: partials[0] };
      if (!pdfSummaries.has(id)) return { ok: false, error: "cancelled" };
      const final = await aiService().complete({
        system: `Você junta resumos parciais de um documento. Responda em ${lang}, em tópicos curtos.`,
        user: partials.map((part, index) => `Parte ${index + 1}:\n${part}`).join("\n\n"),
        maxTokens: 1200,
      });
      progress(1);
      return final.ok ? { ok: true, text: final.text } : { ok: false, error: final.error ?? "ai" };
    } catch {
      return { ok: false, error: "network" };
    } finally {
      pdfSummaries.delete(id);
    }
  });
  ipcMain.handle("pdf:abort", (_event, { requestId } = {}) => {
    pdfSummaries.delete(String(requestId ?? ""));
  });
  const FINGERPRINT = /^[a-f0-9]{64}$/;
  ipcMain.handle("pdf:password-get", (_event, { fingerprint } = {}) => {
    if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return null;
    const saved = database?.getMeta("pdfPasswords") ?? {};
    return pdfService().openPassword(saved[fingerprint]);
  });
  ipcMain.handle("pdf:password-remember", (_event, { fingerprint, password } = {}) => {
    if (typeof fingerprint !== "string" || !FINGERPRINT.test(fingerprint)) return { ok: false };
    if (typeof password !== "string" || !password || password.length > 256) return { ok: false };
    const sealed = pdfService().sealPassword(password);
    if (!sealed) return { ok: false };
    const saved = { ...(database?.getMeta("pdfPasswords") ?? {}) };
    saved[fingerprint] = sealed;
    database?.setMeta("pdfPasswords", saved);
    return { ok: true };
  });
  ipcMain.handle("pdf:password-forget", (_event, { fingerprint } = {}) => {
    if (fingerprint === null) {
      database?.setMeta("pdfPasswords", {});
      return;
    }
    if (typeof fingerprint !== "string") return;
    const saved = { ...(database?.getMeta("pdfPasswords") ?? {}) };
    delete saved[fingerprint];
    database?.setMeta("pdfPasswords", saved);
  });

  // 4.7: ColorTools (conta-gotas e analisador da guia).
  ipcMain.handle("colors:pick", async (event, { tabId, dark } = {}) => {
    const ctx = ctxOfEvent(event);
    const contents = tabContents(ctx, tabId);
    const holder = ctx?.views.get(tabId)?.view;
    if (!ctx || !contents || !holder) return null;
    closePanelLayer(ctx, { notify: true, refocus: false });
    ctx.tooltip?.hide();
    const bounds = holder.getBounds();
    if (bounds.width < 2 || bounds.height < 2) return null;
    const color = await colorTools.openColorPicker({
      window: ctx.window,
      bounds,
      capture: () => contents.capturePage(),
      createView: () => createLayerView(WebContentsView),
      scaleFactor: screen.getDisplayMatching(ctx.window.getBounds()).scaleFactor,
      light: dark === false,
    });
    if (!contents.isDestroyed()) contents.focus();
    return color;
  });
  // Conta-gotas da tela inteira (outros apps, área de trabalho): as janelas do Agzos saem
  // da frente, a foto é do monitor sob o cursor e a camada abre numa janela que o cobre.
  ipcMain.handle("colors:pick-screen", async (event, { dark } = {}) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return null;
    closePanelLayer(ctx, { notify: true, refocus: false });
    ctx.tooltip?.hide();
    const color = await pickScreenColor({ light: dark === false });
    if (!ctx.window.isDestroyed()) ctx.window.focus();
    return color;
  });
  ipcMain.handle("colors:analyze", async (event, { tabId } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    if (!contents || !isWebUrl(contents.getURL())) return { ok: false, colors: [], scanned: 0 };
    try {
      const result = await contents.executeJavaScriptInIsolatedWorld(
        colorTools.COLOR_WORLD,
        [{ code: colorTools.colorAnalyzeSource() }],
        false,
      );
      return {
        ok: true,
        colors: Array.isArray(result?.colors) ? result.colors : [],
        scanned: Number(result?.scanned) || 0,
      };
    } catch {
      return { ok: false, colors: [], scanned: 0 };
    }
  });
  // Exportações da casca (ColorTools, PDF Tools): o usuário escolhe onde gravar.
  ipcMain.handle("file:save-as", async (event, { name, data, filters } = {}) => {
    const ctx = ctxOfEvent(event);
    const content =
      typeof data === "string"
        ? data
        : data instanceof ArrayBuffer || ArrayBuffer.isView(data)
          ? Buffer.from(data instanceof ArrayBuffer ? data : data.buffer)
          : null;
    if (content === null || content.length > 512 * 1024 * 1024) return { ok: false };
    const safeName = path.basename(String(name || "arquivo")).replace(/[\\/:*?"<>|]/g, "_");
    const options = {
      defaultPath: path.join(downloadsDir(), safeName || "arquivo"),
      ...(Array.isArray(filters)
        ? {
            filters: filters
              .filter(
                (item) => item && typeof item.name === "string" && Array.isArray(item.extensions),
              )
              .slice(0, 6)
              .map((item) => ({
                name: item.name.slice(0, 40),
                extensions: item.extensions.filter((ext) => /^[\w*]{1,8}$/.test(ext)).slice(0, 8),
              })),
          }
        : {}),
    };
    const result = ctx
      ? await dialog.showSaveDialog(ctx.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, content);
    } catch {
      return { ok: false };
    }
    return { ok: true, path: result.filePath };
  });
  ipcMain.handle("clipboard:write", (_event, { text } = {}) => {
    if (typeof text === "string" && text.length <= 100_000) clipboard.writeText(text);
  });

  // 4.7: tema da página por domínio.
  ipcMain.handle("page-theme:get", (event, { tabId } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    return contents ? pageThemeInfo(contents) : { domain: null, mode: "lightning", dark: false };
  });
  ipcMain.handle("page-theme:set", (event, { tabId, mode } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    if (!contents) return { domain: null, mode: "lightning", dark: false };
    return setPageThemeMode(contents, mode);
  });
  ipcMain.handle("page-theme:list", () => ({ ...themeMap(null) }));
  // Configurações: escolher o modo de um domínio (inclusive Auto) sem abrir o site.
  ipcMain.handle("page-theme:set-domain", (_event, { domain, mode } = {}) => {
    const clean = typeof domain === "string" ? pageTheme.registrableDomain(domain.trim()) : null;
    const value = pageTheme.cleanMode(mode);
    if (!clean || !value) return { ...themeMap(null) };
    const next = { ...themeMap(null) };
    if (value === "lightning") delete next[clean];
    else next[clean] = value;
    savedThemes = next;
    database?.setMeta("pageThemes", next);
    reapplyPageTheme(clean);
    return { ...next };
  });
  ipcMain.handle("page-theme:forget", (_event, { domain } = {}) => {
    const clean = typeof domain === "string" ? pageTheme.registrableDomain(domain) : null;
    const next = clean ? { ...themeMap(null) } : {};
    if (clean) delete next[clean];
    savedThemes = next;
    database?.setMeta("pageThemes", next);
    reapplyPageTheme(clean);
    return { ...next };
  });

  // 5.5 (flag reader_clean): leitura automática e página limpa por site.
  const noCleanInfo = { enabled: false, domain: null, reader: false, page: false, hidden: 0 };
  ipcMain.handle("reader-clean:get", (event, { tabId } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    if (!contents) return noCleanInfo;
    const info = cleanSiteInfo(contents);
    return { ...info, hidden: info.page ? (cleanedContents.get(contents.id)?.hidden ?? 0) : 0 };
  });
  ipcMain.handle("reader-clean:set", (event, { tabId, reader, page } = {}) => {
    const contents = tabContents(ctxOfEvent(event), tabId);
    if (!contents) return noCleanInfo;
    const patch = {};
    if (typeof reader === "boolean") patch.reader = reader;
    if (typeof page === "boolean") patch.page = page;
    const info = setCleanSiteChoice(contents, patch);
    return { ...info, hidden: info.page ? (cleanedContents.get(contents.id)?.hidden ?? 0) : 0 };
  });

  // 4.7: gerenciador de downloads (pasta global, por tipo, regras e etiquetas).
  ipcMain.handle("downloads:config", () => ({
    config: downloadsConfig(),
    defaults: defaultTypeFolders(systemDirs()),
    base: baseDownloadsDir(),
  }));
  ipcMain.handle("downloads:set-config", (_event, raw) => {
    const next = parseDownloadsConfig(raw, systemDirs());
    downloadsConfigCache = next;
    database?.setMeta("downloadsConfig", next);
    broadcast("agzos:downloads-config", next);
    return next;
  });
  ipcMain.handle("downloads:pick-dir", async (event, { title } = {}) => {
    const ctx = ctxOfEvent(event);
    const options = {
      title: typeof title === "string" ? title.slice(0, 80) : "Escolher pasta",
      defaultPath: downloadsDir(),
      properties: ["openDirectory", "createDirectory"],
    };
    const result = ctx
      ? await dialog.showOpenDialog(ctx.window, options)
      : await dialog.showOpenDialog(options);
    const picked = result.canceled ? null : (result.filePaths[0] ?? null);
    // 4.7: pasta escolhida pelo usuário: o PDF Tools pode gravar nela (dividir, imagens).
    if (picked) pickedDirs.add(path.resolve(picked));
    return picked;
  });
  // Exporta metadados da seleção (nunca o arquivo baixado) ou as regras do gerenciador.
  ipcMain.handle("downloads:export", async (event, { ids, format, what } = {}) => {
    const ctx = ctxOfEvent(event);
    const rules = what === "rules";
    const type = rules ? "json" : format === "csv" ? "csv" : "json";
    if (!rules && (!downloads || !Array.isArray(ids) || !ids.length)) return { ok: false };
    const content = rules
      ? `${JSON.stringify({ app: "Agzos Browser", kind: "downloads-rules", config: downloadsConfig() }, null, 2)}\n`
      : exportDownloads(downloads.rows(ids), type);
    const options = {
      title: rules ? "Exportar regras de download" : "Exportar downloads",
      defaultPath: path.join(
        downloadsDir(),
        rules ? "agzos-regras-download.json" : `agzos-downloads.${type}`,
      ),
      filters: [{ name: type.toUpperCase(), extensions: [type] }],
    };
    const result = ctx
      ? await dialog.showSaveDialog(ctx.window, options)
      : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    try {
      fs.writeFileSync(result.filePath, content);
    } catch {
      return { ok: false, error: "write" };
    }
    return { ok: true, path: result.filePath };
  });
  ipcMain.handle("downloads:import-rules", async (event) => {
    const ctx = ctxOfEvent(event);
    const options = {
      title: "Importar regras de download",
      properties: ["openFile"],
      filters: [{ name: "JSON", extensions: ["json"] }],
    };
    const result = ctx
      ? await dialog.showOpenDialog(ctx.window, options)
      : await dialog.showOpenDialog(options);
    const file = result.canceled ? null : result.filePaths[0];
    if (!file) return { ok: false, canceled: true };
    let parsed;
    try {
      if (fs.statSync(file).size > 512 * 1024) return { ok: false, error: "size" };
      parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return { ok: false, error: "json" };
    }
    if (parsed?.kind !== "downloads-rules" || !parsed.config) return { ok: false, error: "json" };
    const next = parseDownloadsConfig(parsed.config, systemDirs());
    downloadsConfigCache = next;
    database?.setMeta("downloadsConfig", next);
    broadcast("agzos:downloads-config", next);
    return { ok: true, config: next };
  });
  ipcMain.handle("download:action", async (event, { id, action, value }) => {
    if (!downloads || !Number.isInteger(id)) return { ok: false };
    switch (action) {
      case "restart":
        return { ok: downloads.restart(id) };
      case "tags":
        return { ok: downloads.setTags(id, Array.isArray(value) ? value : []) };
      case "destination": {
        let dir = typeof value === "string" && path.isAbsolute(value) ? value : null;
        if (!dir) {
          const ctx = ctxOfEvent(event);
          const options = {
            title: "Mudar destino deste download",
            properties: ["openDirectory", "createDirectory"],
          };
          const result = ctx
            ? await dialog.showOpenDialog(ctx.window, options)
            : await dialog.showOpenDialog(options);
          dir = result.canceled ? null : (result.filePaths[0] ?? null);
        }
        if (!dir) return { ok: false, canceled: true };
        return downloads.setDestination(id, dir);
      }
      case "pause":
        downloads.pause(id);
        return { ok: true };
      case "resume":
        downloads.resume(id);
        return { ok: true };
      case "cancel":
        downloads.cancel(id);
        return { ok: true };
      case "open": {
        const file = downloads.completedPath(id);
        if (file) void shell.openPath(file);
        return { ok: Boolean(file) };
      }
      case "show": {
        const file = downloads.anyPath(id);
        if (file && fs.existsSync(file)) shell.showItemInFolder(file);
        else void shell.openPath(downloadsDir());
        return { ok: true };
      }
      case "remove":
        return { ok: downloads.remove(id) };
      default:
        return { ok: false };
    }
  });
  ipcMain.handle("downloads:clear", () => {
    downloads?.clear();
    return downloads?.list() ?? [];
  });

  ipcMain.handle("tab:close", (event, { id }) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    volumeService.forget(`${volumeCtxKey(ctx)}${id}`);
    ctx.hibernated.delete(id);
    ctx.covered.delete(id);
    if (ctx.views.has(id)) dropView(ctx, id);
    if (ctx.activeTabId === id) ctx.activeTabId = null;
  });

  ipcMain.handle("tab:mute", (event, { id, muted }) => {
    tabContents(ctxOfEvent(event), id)?.setAudioMuted(muted);
  });

  ipcMain.handle("preview:show", (event, payload) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || !payload || typeof payload.card !== "object") return;
    const rect = payload.rect;
    if (![rect?.x, rect?.y, rect?.width, rect?.height].every(Number.isFinite)) return;
    return showPreview(ctx, {
      id: payload.id,
      rect,
      side: payload.side === "right" ? "right" : "below",
      card: payload.card,
    });
  });

  ipcMain.handle("preview:hide", (event) => {
    const ctx = ctxOfEvent(event);
    if (ctx) hidePreview(ctx);
  });

  ipcMain.handle("overlay:open", (event, payload) => {
    const ctx = ctxOfEvent(event);
    const model = sanitizeOverlay(payload);
    if (!ctx || !model) return { ok: false };
    return openPanelLayer(ctx, model);
  });

  ipcMain.handle("overlay:close", (event) => {
    const ctx = ctxOfEvent(event);
    if (ctx) closePanelLayer(ctx);
  });

  // A casca respondeu a uma chamada do painel (overlay:call).
  ipcMain.handle("overlay:reply", (event, { id, result }) => {
    const pending = pendingOverlayCalls.get(id);
    if (!pending || pending.ctx !== ctxOfEvent(event)) return;
    pendingOverlayCalls.delete(id);
    clearTimeout(pending.timer);
    pending.resolve(result);
  });

  ipcMain.on("overlay:ready", (event) => {
    const ctx = overlayOfEvent(event);
    if (!ctx) return;
    ctx.overlay.ready = true;
    ctx.overlay.markReady(true);
  });

  // Função do painel (onClose, onAction…): roda na casca, que tem o estado.
  ipcMain.handle("overlay:call", (event, { name, args }) => {
    const ctx = overlayOfEvent(event);
    if (!ctx?.overlay.model || !ctx.overlay.model.fns.includes(name)) return undefined;
    const id = ++overlayCallSeq;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingOverlayCalls.delete(id);
        resolve(undefined);
      }, 30_000);
      pendingOverlayCalls.set(id, { ctx, resolve, timer });
      send(ctx, "agzos:overlay-call", { id, name, args: Array.isArray(args) ? args : [] });
    });
  });

  // Esc, ou clique fora do painel (payload com o ponto): fecha e o clique segue adiante.
  ipcMain.on("overlay:dismiss", (event, payload) => {
    const ctx = overlayOfEvent(event);
    if (!ctx?.overlay?.model) return;
    const hit = payload && typeof payload === "object" ? clickTarget(ctx, payload) : null;
    // `click: "shell"`: o clique vai para a casca (se for o botão do próprio painel, ela
    // não o reabre).
    closePanelLayer(ctx, { notify: true, refocus: !hit, click: hit?.where ?? false });
    if (hit) clickThrough(hit, payload.button);
  });

  // Rolagem fora do painel: vai para a página por baixo.
  ipcMain.on("overlay:wheel", (event, payload) => {
    const ctx = overlayOfEvent(event);
    if (!ctx) return;
    const pane = paneAt(ctx, payload ?? {});
    if (!pane) return;
    const input = wheelEvent(rectOf(ctx, pane.id), payload);
    if (input) pane.contents.sendInputEvent(input);
  });

  ipcMain.handle("switcher:state", (event, { open }) => {
    const ctx = ctxOfEvent(event);
    if (ctx) ctx.switcherOpen = Boolean(open);
  });

  ipcMain.handle("switcher:render", (event, model) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    const valid =
      model && typeof model === "object" && (Array.isArray(model.cards) || "index" in model);
    return renderSwitcher(ctx, valid ? model : null);
  });

  ipcMain.handle("chrome:panel", (event, { open }) => {
    const ctx = ctxOfEvent(event);
    if (!ctx) return;
    ctx.panelOpen = Boolean(open);
    applyLayout(ctx);
  });

  ipcMain.handle("tabmenu:show", (event, context) => {
    const ctx = ctxOfEvent(event);
    if (ctx) buildTabContextMenu(ctx, context ?? {}).popup({ window: ctx.window });
  });

  ipcMain.handle("permission:respond", (_event, { id, allow, remember }) => {
    const pending = pendingPermissions.get(id);
    if (!pending) return;
    pendingPermissions.delete(id);
    if (remember) {
      permissions?.remember(pending.origin, pending.types, Boolean(allow), pending.isPrivate);
    }
    answerPermission(
      pending.contents,
      pending.types,
      Boolean(allow),
      pending.callback,
      windowOfContents(pending.contents),
    );
  });

  ipcMain.handle("permissions:list", () => permissions?.list() ?? []);
  ipcMain.handle("permissions:set", (_event, { origin, type, value }) => ({
    ok: Boolean(permissions?.set(origin, type, value ?? null)),
  }));
  ipcMain.handle("permissions:reset", (_event, { origin }) => ({
    ok: Boolean(permissions?.reset(origin)),
  }));

  ipcMain.handle("history:list", (_event, query) =>
    historyCall(
      (db) =>
        db.listHistory({
          text: typeof query?.text === "string" ? query.text.slice(0, 200) : "",
          before: Number.isFinite(query?.before) ? query.before : null,
          limit: Number.isInteger(query?.limit) ? query.limit : 100,
        }),
      [],
    ),
  );
  ipcMain.handle("history:search", (_event, { text, limit }) =>
    historyCall(
      (db) =>
        db.searchHistory(
          typeof text === "string" ? text.slice(0, 200) : "",
          Number.isInteger(limit) ? limit : 40,
        ),
      [],
    ),
  );
  ipcMain.handle("history:delete", (_event, { ids }) => {
    historyCall((db) => db.deleteVisits(ids));
  });
  ipcMain.handle("history:delete-url", (_event, { url }) => {
    if (typeof url === "string") historyCall((db) => db.deleteHistoryUrl(url));
  });
  ipcMain.handle("history:clear", (_event, range) => {
    historyCall((db) =>
      db.clearHistory({
        from: Number.isFinite(range?.from) ? range.from : 0,
        to: Number.isFinite(range?.to) ? range.to : Number.MAX_SAFE_INTEGER,
      }),
    );
  });

  ipcMain.handle("omnibox:suggest", (_event, { engine, text }) =>
    fetchSuggestions((url, init) => net.fetch(url, init), engine, text),
  );

  ipcMain.handle("menu:show", (event, items) => {
    const template = menuTemplateOf(items);
    const window = ctxOfEvent(event)?.window;
    if (!template.length || !window) return null;
    return new Promise((resolve) => {
      let chosen = null;
      const attachClicks = (entries) =>
        entries.map((entry) =>
          entry.submenu
            ? { ...entry, submenu: attachClicks(entry.submenu) }
            : entry.id !== undefined
              ? { ...entry, click: () => (chosen = entry.id) }
              : entry,
        );
      Menu.buildFromTemplate(attachClicks(template)).popup({
        window,
        // O click chega antes do fechamento; o setTimeout garante a ordem.
        callback: () => setTimeout(() => resolve(chosen), 0),
      });
    });
  });

  ipcMain.handle("update:state", () => updater?.state() ?? null);
  ipcMain.handle("update:check", () => updater?.check() ?? null);
  ipcMain.handle("update:install", () => ({ ok: Boolean(updater?.install({ reopen: true })) }));

  // Seções compartilhadas (preferências, favoritos, atalhos, guias fechadas) vêm do
  // SQLite; a sessão (guias) é a desta janela.
  ipcMain.handle("state:load", (event) => {
    if (!database) return { available: false, sections: {} };
    try {
      const sections = database.loadState();
      const windowSession = ctxOfEvent(event)?.session ?? null;
      if (windowSession) sections.session = windowSession;
      else delete sections.session;
      return { available: true, sections };
    } catch {
      return { available: false, sections: {} };
    }
  });

  ipcMain.handle("state:save", (event, sections) => {
    if (!sections || typeof sections !== "object" || Array.isArray(sections)) return { ok: false };
    // Escudo e hibernação seguem as preferências salvas.
    if (sections.prefs) applyPrefs(sections.prefs);
    if (!database) return { ok: false };
    const ctx = ctxOfEvent(event);
    const { session: windowSession, ...shared } = sections;
    try {
      if ("session" in sections) {
        if (JSON.stringify(windowSession ?? null).length > MAX_SESSION_BYTES) return { ok: false };
        if (ctx) {
          ctx.session = windowSession ?? null;
          windowStore?.update(ctx.key, { session: ctx.session });
        }
      }
      // Janela fechando: a cópia dela das fechadas é velha (falta a própria janela).
      if (ctx?.closedRemembered) delete shared.closedTabs;
      if (!Object.keys(shared).length) return { ok: true };
      const ok = database.saveState(shared);
      // As outras janelas passam a ver a mudança (tema, favoritos…).
      if (ok) broadcast("agzos:state-sync", shared, ctx);
      return { ok };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle("key:load", () => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return null;
      const blob = fs.readFileSync(keyStorePath());
      return JSON.parse(safeStorage.decryptString(blob).toString("utf8"));
    } catch {
      return null;
    }
  });

  ipcMain.handle("key:save", (_event, list) => {
    try {
      if (!safeStorage.isEncryptionAvailable()) return { ok: false };
      fs.writeFileSync(keyStorePath(), safeStorage.encryptString(JSON.stringify(list)));
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle("shell:openExternal", (_event, url) => {
    if (typeof url === "string" && /^https?:\/\//.test(url)) void shell.openExternal(url);
  });

  // --- Agzos Key: integração com o cofre de senhas (pareamento, unlock, sync) ---
  let agzosKey = null;
  const key = () => {
    if (!agzosKey) agzosKey = createAgzosKey({ userDataDir: app.getPath("userData"), safeStorage });
    return agzosKey;
  };
  // Envolve as chamadas: devolve { ok, error } em vez de rejeitar o IPC, para o renderer
  // tratar o erro (ex.: senha mestra errada) sem derrubar nada.
  const keyCall = (fn) =>
    Promise.resolve()
      .then(fn)
      .then((data) => ({ ok: true, data: data ?? null }))
      .catch((err) => ({ ok: false, error: err?.message || "key_error" }));

  ipcMain.handle("agzosKey:state", () => keyCall(() => key().state()));
  ipcMain.handle("agzosKey:pair", (_event, payload) =>
    keyCall(() => key().pair(payload?.pairingCode, payload?.deviceName)),
  );
  ipcMain.handle("agzosKey:unlock", (_event, payload) =>
    keyCall(() => key().unlock(payload?.masterPassword)),
  );
  ipcMain.handle("agzosKey:lock", () => keyCall(() => key().lock()));
  ipcMain.handle("agzosKey:list", () => keyCall(() => key().list()));
  ipcMain.handle("agzosKey:save", (_event, entry) => keyCall(() => key().save(entry)));
  ipcMain.handle("agzosKey:remove", (_event, payload) => keyCall(() => key().remove(payload?.id)));
  ipcMain.handle("agzosKey:unpair", () =>
    keyCall(() => {
      keyBio().disable();
      return key().unpair();
    }),
  );
  // Biometria (5.1): opt-in. A senha mestra só passa por aqui na hora de ligar e nunca
  // volta ao renderer; o diálogo do sistema só abre em enable/unlock, pedidos pelo usuário.
  let keyBiometrics = null;
  const keyBio = () => {
    if (!keyBiometrics) {
      keyBiometrics = createKeyBiometrics({
        userDataDir: app.getPath("userData"),
        safeStorage,
        systemPreferences,
      });
    }
    return keyBiometrics;
  };
  ipcMain.handle("agzosKey:bioState", () => keyCall(() => keyBio().state()));
  ipcMain.handle("agzosKey:bioEnable", (_event, payload) =>
    keyCall(() => keyBio().enable(payload?.masterPassword, (password) => key().unlock(password))),
  );
  ipcMain.handle("agzosKey:bioDisable", () => keyCall(() => keyBio().disable()));
  ipcMain.handle("agzosKey:bioUnlock", () =>
    keyCall(() => keyBio().unlockWith((password) => key().unlock(password))),
  );
}

app.commandLine.appendSwitch("autoplay-policy", "user-gesture-required");

let terminals = null;
/** Preferências do terminal (4.1) que o main usa: aliases, Groq no ambiente, tema… */
let terminalConfig = { aliases: [], groqEnv: false };
/** Terminal flutuante (PiP) → janela dona: as sessões continuam sendo da janela. */
const terminalPipOwner = new Map();
const TERMINAL_PAGE = path.join(__dirname, "..", "dist", "terminal.html");

/** Janela das sessões: a casca ou o terminal flutuante dela. */
function terminalCtx(event) {
  return ctxOfEvent(event) ?? terminalPipOwner.get(event.sender.id) ?? null;
}

/** Interface do próprio Agzos (casca ou terminal flutuante), nunca uma página. */
function isAppInterface(contents) {
  return Boolean(contents) && (contexts.has(contents.id) || terminalPipOwner.has(contents.id));
}

/** Eventos das sessões vão para a casca e para o terminal flutuante, se aberto. */
function sendTerminal(ctx, channel, payload) {
  send(ctx, channel, payload);
  const pip = ctx?.terminalPip;
  if (pip && !pip.isDestroyed()) pip.webContents.send(channel, payload);
}

/** e2e no Linux sem chaveiro: a cifra básica do Chromium (nunca no app empacotado). */
function allowTestKeyring() {
  if (!app.isPackaged && process.env.AGZOS_TEST_BASIC_KEYRING === "1") {
    safeStorage.setUsePlainTextEncryption?.(true);
  }
}

let secrets = null;
function terminalSecrets() {
  allowTestKeyring();
  secrets ??= createSecrets({
    file: path.join(app.getPath("userData"), "terminal-secrets.bin"),
    safeStorage,
  });
  return secrets;
}

/** Terminais (4.0): o node-pty carrega na primeira sessão (falha vira "indisponível"). */
function terminalService() {
  terminals ??= createTerminals({
    loadPty: () => require("node-pty"),
    homedir: os.homedir(),
    // 4.1.1: pastas das CLIs de IA (~/.local/bin, npm global…) no PATH das sessões.
    env: cliEnv(),
    readCwd: cwdReader(process.platform, require("node:child_process").execFile),
    onData: (ctx, id, data) => sendTerminal(ctx, "agzos:terminal-data", { id, data }),
    onExit: (ctx, id, info) => sendTerminal(ctx, "agzos:terminal-exit", { id, ...info }),
    onCwd: (ctx, id, cwd) => sendTerminal(ctx, "agzos:terminal-cwd", { id, cwd }),
    prepare: (shell) =>
      prepareAliases(
        shell,
        terminalConfig.aliases,
        path.join(app.getPath("userData"), "terminal-init"),
      ),
    // Chaves de API só no ambiente dos shells (nunca na casca).
    extraEnv: () => {
      const env = terminalSecrets().env();
      if (terminalConfig.groqEnv && !env.GROQ_API_KEY) {
        const key = aiService().keyForTerminal();
        if (key) env.GROQ_API_KEY = key;
      }
      return env;
    },
    sshBinary: () =>
      sshBinary({ platform: process.platform, env: process.env, exists: fs.existsSync }),
  });
  return terminals;
}

/** Terminal flutuante (4.1): janela pequena sempre por cima, com as sessões da janela. */
function openTerminalPip(ctx) {
  const current = ctx.terminalPip;
  if (current && !current.isDestroyed()) {
    current.show();
    current.focus();
    return;
  }
  if (!fs.existsSync(TERMINAL_PAGE)) return;
  let bounds = null;
  try {
    bounds = fitBounds(
      database?.getMeta("terminalPipBounds"),
      screen.getAllDisplays().map((display) => display.workArea),
    );
  } catch {
    bounds = null;
  }
  const background =
    typeof terminalConfig.theme?.background === "string" &&
    /^#[0-9a-f]{6}$/i.test(terminalConfig.theme.background)
      ? terminalConfig.theme.background
      : "#0E0E0E";
  const pip = new BrowserWindow({
    title: "Terminal — Agzos",
    width: 760,
    height: 440,
    ...(bounds ?? {}),
    minWidth: 360,
    minHeight: 200,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: background,
    ...(process.platform === "darwin" ? {} : { icon: path.join(__dirname, "icons", "icon.png") }),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // O terminal solto é uma janela normal, não flutuante: ele fica atrás do navegador
  // quando você mexe numa aba e só vem para a frente quando você clica nele. Antes ele
  // nascia com alwaysOnTop e setAlwaysOnTop("floating"), o que o deixava grudado na frente
  // de tudo — inclusive na frente das abas, do menu ⋯ e do que aparecesse por cima.
  const id = pip.webContents.id;
  terminalPipOwner.set(id, ctx);
  ctx.terminalPip = pip;
  // Só há o terminal nesta janela: toda tecla de digitação toca o som.
  pip.webContents.on("before-input-event", (_event, input) => {
    if (input.type !== "keyDown" || input.control || input.meta || input.alt) return;
    if (input.key.length === 1 || ["Backspace", "Delete", "Enter", "Dead"].includes(input.key)) {
      emitKeyTick(ctx);
    }
  });
  pip.once("ready-to-show", () => pip.show());
  let timer = null;
  const saveBounds = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!pip.isDestroyed()) database?.setMeta("terminalPipBounds", pip.getBounds());
    }, 300);
  };
  pip.on("resize", saveBounds);
  pip.on("move", saveBounds);
  pip.on("close", () => {
    // Fechada pelo usuário: a casca marca o terminal como escondido (as sessões ficam).
    if (!ctx.closingPip && !quitting) send(ctx, "agzos:terminal-pip", { open: false });
  });
  pip.on("closed", () => {
    clearTimeout(timer);
    terminalPipOwner.delete(id);
    ctx.closingPip = false;
    if (ctx.terminalPip === pip) ctx.terminalPip = null;
  });
  pip.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  pip.webContents.on("will-navigate", (event) => event.preventDefault());
  void pip.loadFile(TERMINAL_PAGE).catch(() => {});
}

function closeTerminalPip(ctx) {
  const pip = ctx?.terminalPip;
  if (!pip || pip.isDestroyed()) return;
  // O "close" pode chegar depois desta chamada: o aviso de "fechada pelo usuário" não vale.
  ctx.closingPip = true;
  pip.close();
}

// --- Arquivos locais (4.1.1): agzos-file://, navegador do terminal e "Abrir arquivo". ---

let fileTokenValue = null;
/** Token das URLs agzos-file (fica no banco: as guias restauradas continuam abrindo). */
function fileToken() {
  if (fileTokenValue) return fileTokenValue;
  let value = null;
  try {
    value = database?.getMeta("fileToken");
  } catch {
    value = null;
  }
  if (typeof value !== "string" || !/^[a-f0-9]{32}$/.test(value)) {
    value = require("node:crypto").randomBytes(16).toString("hex");
    try {
      database?.setMeta("fileToken", value);
    } catch {
      // Sem banco: vale só nesta execução.
    }
  }
  fileTokenValue = value;
  return value;
}

const fileProtocolSessions = new WeakSet();
function ensureFileProtocol(ses) {
  if (!ses || fileProtocolSessions.has(ses)) return;
  fileProtocolSessions.add(ses);
  try {
    ses.protocol.handle(FILE_SCHEME, (request) => handleFileRequest(request.url, fileToken()));
  } catch (error) {
    console.error("Agzos: agzos-file indisponível.", error?.message);
  }
}

/** Abre caminhos locais em guias novas da janela (HTML, PDF, imagem, código, qualquer um). */
function openPathsInTabs(ctx, files) {
  for (const file of files.slice(0, 20)) {
    if (typeof file !== "string" || !path.isAbsolute(file)) continue;
    send(ctx, "agzos:open-request", {
      url: editorRouteOf(ctx, file) ?? urlForPath(file, fileToken()),
    });
  }
}

/** Caminho de um file:// (null para outros esquemas ou URLs inválidas). */
function editorFileOfUrl(url) {
  try {
    return require("node:url").fileURLToPath(url);
  } catch {
    return null;
  }
}

/**
 * 5.0.3: texto e código abrem no editor (agzos://editor?file=), e a janela ganha o direito de
 * gravar o arquivo. Flag `editor` desligada ou arquivo que não é texto → null (agzos-file).
 */
function editorRouteOf(ctx, file) {
  if (!featureFlags().editor || editorFiles.editorKindOf(file) !== "text") return null;
  editor.access.allow(ctx, file);
  return editorFiles.editorUrlOf(file);
}

/**
 * Arquivos abertos pelo sistema (duplo clique, "Abrir com", arrastar para o ícone): cada um
 * numa guia da janela em foco. A janela recém-criada só ouve depois de carregar a casca.
 */
function openSystemFiles(files) {
  const valid = files.filter((file) => typeof file === "string" && path.isAbsolute(file));
  if (!valid.length) return;
  const ctx =
    lastFocused && !lastFocused.window.isDestroyed()
      ? lastFocused
      : ([...contexts.values()][0] ??
        (openSavedWindows() ? [...contexts.values()][0] : createWindow()));
  if (!ctx) return;
  const deliver = () => {
    openPathsInTabs(ctx, valid);
    if (ctx.window.isMinimized()) ctx.window.restore();
    ctx.window.show();
    ctx.window.focus();
  };
  const contents = ctx.window.webContents;
  if (contents.isLoading()) contents.once("did-finish-load", () => setTimeout(deliver, 800));
  else deliver();
}

/**
 * Links http(s) abertos pelo sistema (5.0.1: "Abrir com" no Windows e no Linux, open-url no
 * macOS): cada um numa guia nova da janela em foco, como os arquivos.
 */
function openSystemLinks(urls) {
  const valid = urls
    .filter((url) => typeof url === "string" && /^https?:\/\//i.test(url))
    .slice(0, 20);
  if (!valid.length) return;
  if (pwaHost) {
    for (const url of valid) openInBrowserFromHost(url);
    return;
  }
  const ctx =
    lastFocused && !lastFocused.window.isDestroyed()
      ? lastFocused
      : ([...contexts.values()][0] ??
        (openSavedWindows() ? [...contexts.values()][0] : createWindow()));
  if (!ctx) return;
  const deliver = () => {
    for (const url of valid) send(ctx, "agzos:open-request", { url });
    if (ctx.window.isMinimized()) ctx.window.restore();
    ctx.window.show();
    ctx.window.focus();
  };
  const contents = ctx.window.webContents;
  if (contents.isLoading()) contents.once("did-finish-load", () => setTimeout(deliver, 800));
  else deliver();
}

/** Home das integrações com o sistema (os e2e usam uma pasta temporária). */
function integrationHome() {
  return (!app.isPackaged && process.env.AGZOS_TEST_HOME) || os.homedir();
}

/** e2e: instalar/desinstalar PWA sem o diálogo (nunca no app empacotado). */
function skipPwaConfirm() {
  return !app.isPackaged && process.env.AGZOS_TEST_PWA_CONFIRM === "1";
}

/** Ambiente com as pastas das CLIs de IA no PATH (terminais e detecção). */
function cliEnv() {
  return withCliPath(process.env, { platform: process.platform, home: os.homedir() });
}

function onPathOf(command, env) {
  return onPath(command, { platform: process.platform, env, exists: fs.existsSync });
}

// --- Modo agente (4.1.1): nós que rodam CLIs sem interação ou a Groq. ---

const AGENT_GROQ_SYSTEM = [
  "Você é um agente que executa uma etapa de um fluxo com vários agentes.",
  "Responda só com o resultado da etapa, direto e completo, em português.",
].join(" ");

// --- PWA (4.1.1) ---

let pwaStore = null;
/** webContents.id da guia → o que a página anunciou ({ manifest, check, documentUrl }). */
const pwaDetected = new Map();
/** id do app → janela aberta. */
const pwaWindows = new Map();
const pwaSessions = new WeakSet();
// 4.8.5: a página do app é um WebContentsView sob a barra (pwa-chrome.cjs); estes mapas
// ligam janela, página e barra.
const pwaPageOfWindow = new WeakMap();
const pwaWindowOfPage = new WeakMap();
const pwaBars = new Map();
/** Mundo isolado da consulta do "Tentar instalar" (fora do 0 da página e do 999 do Electron). */
const PWA_PROBE_WORLD = 4131;

function pwaDir(id) {
  return path.join(app.getPath("userData"), "pwa", id);
}

function pwaLaunchArgs(id) {
  // Em desenvolvimento (electron .) o caminho do app vai antes do argumento.
  return [...(process.defaultApp ? [app.getAppPath()] : []), `--agzos-pwa=${id}`];
}

/** Estado do app da guia para a casca: instalável, já instalado ou nada. */
function pwaStateOf(contents) {
  const info = pwaDetected.get(contents.id);
  if (!info?.check.ok) return null;
  const installed = Boolean(pwaStore?.get(info.manifest.id));
  return { id: info.manifest.id, name: info.manifest.name, installed };
}

/** Apps mudaram: a casca refaz a lista e os cartões de Serviços Agzos mostram "App instalado". */
function broadcastPwaChanged() {
  broadcast("agzos:pwa-changed", {});
  if (agzosServicesClient) broadcast("agzos:services", agzosServicesClient.list());
}

function emitPwa(contents) {
  const where = tabOfContents.get(contents.id);
  if (where) send(where.ctx, "agzos:pwa-state", { tabId: where.id, pwa: pwaStateOf(contents) });
}

function forgetPwa(contents) {
  if (!pwaDetected.delete(contents.id)) return;
  emitPwa(contents);
}

/**
 * Manifesto como o Chromium o vê (CDP Page.getAppManifest, 4.1.3): pega o <link> inserido
 * depois da carga e o pedido com as credenciais certas. Sem resposta (o Chromium ainda não
 * buscou, ou a guia sem debugger), busca o `manifestHref` na session da guia.
 */
async function readPwaManifest(contents, manifestHref) {
  if (contents.debugger.isAttached()) {
    try {
      const result = await contents.debugger.sendCommand("Page.getAppManifest");
      const url = typeof result?.url === "string" ? result.url : "";
      if (url && result.data && /^https?:/.test(url) && result.data.length < 512 * 1024) {
        return { url, json: JSON.parse(result.data) };
      }
    } catch {
      // Segue pela busca direta.
    }
  }
  if (!manifestHref) return null;
  try {
    const response = await contents.session.fetch(manifestHref, { credentials: "include" });
    if (!response.ok) return { url: manifestHref, json: null };
    const text = await response.text();
    return { url: manifestHref, json: text.length < 512 * 1024 ? JSON.parse(text) : null };
  } catch {
    return { url: manifestHref, json: null };
  }
}

/**
 * A página tem manifesto: lê e decide se dá para instalar. `force` (Configurações → Tentar
 * instalar) lê de novo mesmo sem mudança.
 */
async function detectPwa(contents, { manifestUrl, serviceWorker }, { force = false } = {}) {
  if (!tabOfContents.has(contents.id) || isPrivateContents(contents)) return null;
  const documentUrl = contents.getURL();
  let manifestHref = null;
  if (manifestUrl) {
    try {
      const url = new URL(manifestUrl, documentUrl);
      if (url.protocol === "https:" || url.protocol === "http:") manifestHref = url.href;
    } catch {
      manifestHref = null;
    }
  }
  if (!manifestHref && !force) return null;
  const previous = pwaDetected.get(contents.id);
  if (
    !force &&
    previous &&
    previous.documentUrl === documentUrl &&
    previous.manifestUrl === manifestHref &&
    previous.serviceWorker === serviceWorker
  ) {
    emitPwa(contents);
    return previous;
  }
  const read = await readPwaManifest(contents, manifestHref);
  if (contents.isDestroyed() || contents.getURL() !== documentUrl) return null;
  const manifestFinal = read?.url ?? manifestHref;
  const manifest = read?.json
    ? parseManifest(read.json, { manifestUrl: manifestFinal, documentUrl })
    : null;
  const check = installability(manifest, { documentUrl });
  const info = {
    manifest,
    check,
    documentUrl,
    manifestUrl: manifestHref,
    serviceWorker,
    session: contents.session,
  };
  pwaDetected.set(contents.id, info);
  emitPwa(contents);
  return info;
}

/** Configurações → "Tentar instalar este site como app": verifica a guia na hora. */
async function checkPwa(contents) {
  if (!contents || contents.isDestroyed()) return { ok: false, reason: "tab" };
  if (isPrivateContents(contents)) return { ok: false, reason: "private" };
  if (!/^https?:/.test(contents.getURL())) return { ok: false, reason: "page" };
  let found = { manifestUrl: null, serviceWorker: false };
  try {
    // Mundo isolado: a página não intercepta a consulta.
    const [result] = await contents.executeJavaScriptInIsolatedWorld(PWA_PROBE_WORLD, [
      {
        code: `(async () => {
          const link = document.querySelector('link[rel~="manifest"]');
          let sw = false;
          try {
            const c = navigator.serviceWorker;
            sw = Boolean(c && (c.controller || (await c.getRegistration())));
          } catch {}
          return { manifestUrl: link ? link.href : null, serviceWorker: sw };
        })()`,
      },
    ]);
    if (result && typeof result === "object") {
      found = {
        manifestUrl: typeof result.manifestUrl === "string" ? result.manifestUrl : null,
        serviceWorker: Boolean(result.serviceWorker),
      };
    }
  } catch {
    // Página sem acesso (erro, carregando): o Chromium ainda pode ter o manifesto.
  }
  const info = await detectPwa(contents, found, { force: true });
  if (!info) return { ok: false, reason: "tab" };
  if (!info.check.ok) return { ok: false, reason: info.check.reason };
  return {
    ok: true,
    id: info.manifest.id,
    name: info.manifest.name,
    installed: Boolean(pwaStore?.get(info.manifest.id)),
  };
}

/**
 * Primeiro ícone do manifesto que o nativeImage consegue abrir.
 * Usa net.fetch como método primário (funciona de forma confiável no Windows, onde
 * session.fetch pode falhar silenciosamente por SSL/pilha de rede não inicializada).
 * Mantém ses.fetch como fallback para ícones que requerem cookies de autenticação.
 */
async function fetchPwaIcon(ses, icons) {
  for (const icon of iconCandidates(icons).slice(0, 10)) {
    try {
      let buffer = null;
      // net.fetch: pilha Chromium, sem dependência de sessão — resolve o problema no Windows.
      try {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), 8000);
        const response = await net.fetch(icon.src, { signal: ac.signal });
        clearTimeout(timer);
        if (response.ok) buffer = Buffer.from(await response.arrayBuffer());
      } catch {
        // Fallback: ses.fetch (necessário para ícones que requerem autenticação).
        try {
          const ac2 = new AbortController();
          const timer2 = setTimeout(() => ac2.abort(), 8000);
          const response2 = await ses.fetch(icon.src, { signal: ac2.signal });
          clearTimeout(timer2);
          if (response2.ok) buffer = Buffer.from(await response2.arrayBuffer());
        } catch {
          continue;
        }
      }
      if (!buffer || !buffer.length) continue;
      const image = nativeImage.createFromBuffer(buffer);
      if (!image.isEmpty()) return image;
    } catch {
      // Próximo candidato.
    }
  }
  return nativeImage.createFromPath(path.join(__dirname, "icons", "icon.png"));
}

const pngOf = (image, size) => image.resize({ width: size, height: size, quality: "best" }).toPNG();

/** Atalhos do sistema para o app. Devolve onde ficaram (para desinstalar). */
function writePwaShortcuts(record, image) {
  const dir = pwaDir(record.id);
  fs.mkdirSync(dir, { recursive: true });
  const png = path.join(dir, "icon.png");
  fs.writeFileSync(png, pngOf(image, 256));
  const home = integrationHome();
  const where = shortcutPaths({
    platform: process.platform,
    home,
    env: process.env,
    name: record.name,
    id: record.id,
  });
  const args = pwaLaunchArgs(record.id);
  const written = {};
  if (process.platform === "win32") {
    const ico = path.join(dir, "icon.ico");
    fs.writeFileSync(
      ico,
      icoFromPngs([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: pngOf(image, size) }))),
    );
    for (const key of ["menu", "desktop"]) {
      try {
        fs.mkdirSync(path.dirname(where[key]), { recursive: true });
        const ok = shell.writeShortcutLink(where[key], "replace", {
          target: process.execPath,
          args: args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg)).join(" "),
          icon: ico,
          iconIndex: 0,
          appUserModelId: `br.agzos.browser.pwa.${record.id}`,
          description: `${record.name} (Agzos Browser)`,
        });
        if (ok) written[key] = where[key];
      } catch {
        // Sem área de trabalho, por exemplo: segue com o outro atalho.
      }
    }
  } else if (process.platform === "darwin") {
    const bundle = where.bundle;
    const appBundle = /^(.*?\.app)\/Contents\/MacOS\//.exec(process.execPath)?.[1] ?? null;
    writeMacBundle(
      bundle,
      macBundleFiles({ id: record.id, name: record.name, appBundle, exec: process.execPath, args }),
      icnsFromPngs([32, 64, 128, 256, 512].map((size) => ({ size, png: pngOf(image, size) }))),
    );
    written.bundle = bundle;
  } else {
    fs.mkdirSync(path.dirname(where.menu), { recursive: true });
    fs.writeFileSync(
      where.menu,
      linuxDesktopEntry({
        name: record.name,
        exec: process.env.APPIMAGE || process.execPath,
        args,
        icon: png,
        url: record.origin,
      }),
      { mode: 0o755 },
    );
    written.menu = where.menu;
  }
  return written;
}

function removePwaShortcuts(record) {
  for (const file of Object.values(record.shortcuts ?? {})) {
    if (typeof file !== "string" || !file) continue;
    try {
      fs.rmSync(file, { recursive: true, force: true });
    } catch {
      // Já saiu.
    }
  }
}

async function installPwa(ctx, tabId) {
  const contents = tabContents(ctx, tabId);
  if (!contents) return { ok: false, error: "not-installable" };
  // Sem o aviso da página (ou com um antigo): verifica na hora antes de desistir.
  if (!pwaDetected.get(contents.id)?.check.ok) await checkPwa(contents);
  const info = pwaDetected.get(contents.id);
  if (!info?.check.ok) {
    return { ok: false, error: "not-installable", reason: info?.check.reason ?? "manifest" };
  }
  const { manifest } = info;
  if (pwaStore.get(manifest.id)) {
    openPwaWindow(manifest.id);
    return { ok: true, id: manifest.id, opened: true };
  }
  const image = await fetchPwaIcon(info.session, manifest.icons);
  // 5.5.8: site do catálogo com manifesto próprio também vira "App instalado" no cartão.
  const agzosService =
    agzosServicesClient && accountService().isLoggedIn()
      ? serviceForApp(agzosServicesClient.rawItems(), manifest)
      : null;
  const result = await installPwaRecord(ctx, manifest, image, { agzosService });
  if (result.ok) emitPwa(contents);
  return result;
}

/**
 * Cauda comum da instalação: confirmação, atalhos/app do Mac, registro e abertura. `manifest`
 * traz id, name, startUrl, scope, origin, themeColor, backgroundColor e display (manifesto lido
 * da guia ou registro montado do catálogo); `image` é o ícone já como NativeImage.
 */
async function installPwaRecord(ctx, manifest, image, { agzosService = null } = {}) {
  if (!skipPwaConfirm()) {
    const { response } = await dialog.showMessageBox(ctx.window, {
      type: "none",
      icon: image.resize({ width: 64, height: 64 }),
      buttons: ["Instalar", "Cancelar"],
      defaultId: 0,
      cancelId: 1,
      title: "Instalar app",
      message: `Instalar ${manifest.name}?`,
      detail:
        `${manifest.origin}\n\nO app abre em janela própria, sem a barra de guias, e ganha um ` +
        "ícone no sistema. Login, zoom e permissões dele ficam separados das guias.",
    });
    if (response !== 0) return { ok: false, error: "cancelled" };
  }
  const record = {
    id: manifest.id,
    name: manifest.name,
    startUrl: manifest.startUrl,
    scope: manifest.scope,
    origin: manifest.origin,
    themeColor: manifest.themeColor,
    backgroundColor: manifest.backgroundColor,
    display: manifest.display,
    installedAt: Date.now(),
    shortcuts: {},
    bounds: null,
    zoom: 0,
    ...(agzosService ? { agzosService } : {}),
  };
  // Mac (4.8.3): app próprio (clone do Agzos); se a montagem falhar, o lançador de antes.
  if (macPwaAppsOn()) {
    try {
      const built = await writeMacPwaApp(record, image);
      record.shortcuts = { bundle: built.bundle };
    } catch (error) {
      warnMacPwa(record, error);
    }
  }
  if (!record.shortcuts.bundle) {
    try {
      record.shortcuts = writePwaShortcuts(record, image);
    } catch (error) {
      console.error("Agzos: atalho do app não gravado.", error?.message);
    }
  }
  pwaStore.put(record);
  broadcastPwaChanged();
  openPwaWindow(record.id);
  return { ok: true, id: record.id };
}

async function uninstallPwa(id, { confirm = true, parent = null } = {}) {
  const record = pwaStore?.get(id);
  if (!record) return { ok: false, error: "missing" };
  if (confirm && !skipPwaConfirm()) {
    const options = {
      type: "question",
      buttons: ["Desinstalar", "Cancelar"],
      defaultId: 0,
      cancelId: 1,
      title: "Desinstalar app",
      message: `Desinstalar ${record.name}?`,
      detail: "O atalho do sistema e os dados do app (login, cache, permissões) saem.",
    };
    const { response } = parent
      ? await dialog.showMessageBox(parent, options)
      : await dialog.showMessageBox(options);
    if (response !== 0) return { ok: false, error: "cancelled" };
  }
  const win = pwaWindows.get(id);
  if (win && !win.isDestroyed()) win.destroy();
  pwaWindows.delete(id);
  // Mac (4.8.3): o app próprio fecha antes de o bundle e o perfil dele saírem.
  await quitMacPwa(record);
  removePwaShortcuts(record);
  try {
    fs.rmSync(hostUserData(app.getPath("userData"), id), { recursive: true, force: true });
  } catch {
    // Arquivo preso: sai na próxima desinstalação.
  }
  try {
    fs.rmSync(pwaDir(id), { recursive: true, force: true });
  } catch {
    // Ícone preso: sai na próxima.
  }
  const ses = session.fromPartition(`persist:pwa-${id}`);
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  try {
    database?.deleteSiteSettings(record.origin, `pwa:${id}:`);
  } catch {
    // Sem banco.
  }
  pwaStore.remove(id);
  broadcastPwaChanged();
  for (const ctx of contexts.values()) {
    for (const { view } of ctx.views.values()) {
      if (!view.webContents.isDestroyed() && pwaDetected.has(view.webContents.id)) {
        emitPwa(view.webContents);
      }
    }
  }
  return { ok: true };
}

/**
 * Edita os metadados de um PWA instalado: nome exibido e/ou ícone (por URL).
 * Recria os atalhos do sistema se algo mudar.
 */
async function updatePwaMeta(id, { name, iconUrl } = {}) {
  const record = pwaStore?.get(id);
  if (!record) return { ok: false, error: "missing" };
  const patch = {};
  if (typeof name === "string" && name.trim() && name.trim() !== record.name) {
    patch.name = name.trim().slice(0, 80);
  }
  let newImage = null;
  if (typeof iconUrl === "string" && iconUrl.trim()) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 8000);
      const response = await net.fetch(iconUrl.trim(), { signal: ac.signal });
      clearTimeout(timer);
      if (response.ok) {
        const buffer = Buffer.from(await response.arrayBuffer());
        const img = nativeImage.createFromBuffer(buffer);
        if (!img.isEmpty()) newImage = img;
      }
    } catch {
      return { ok: false, error: "icon-fetch" };
    }
    if (!newImage) return { ok: false, error: "icon-invalid" };
  }
  if (!Object.keys(patch).length && !newImage) return { ok: true }; // Nada mudou.
  const updated = { ...record, ...patch };
  // Se o nome mudou, remove os atalhos antigos antes de recriar.
  if (patch.name && Object.keys(record.shortcuts ?? {}).length) {
    removePwaShortcuts(record);
    updated.shortcuts = {};
  }
  const image = newImage ?? nativeImage.createFromPath(path.join(pwaDir(id), "icon.png"));
  if (!image.isEmpty()) {
    const dir = pwaDir(id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "icon.png"), pngOf(image, 256));
    if (process.platform === "win32") {
      const ico = path.join(dir, "icon.ico");
      fs.writeFileSync(
        ico,
        icoFromPngs([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: pngOf(image, size) }))),
      );
    }
  }
  // Recria atalhos com nome/ícone novo.
  if (macPwaAppsOn() && process.platform === "darwin") {
    try {
      const built = await writeMacPwaApp(updated, image);
      updated.shortcuts = { bundle: built.bundle };
    } catch (error) {
      warnMacPwa(updated, error);
    }
  }
  if (!updated.shortcuts?.bundle) {
    try {
      updated.shortcuts = writePwaShortcuts(updated, image);
    } catch (error) {
      console.error("Agzos: atalho do app não gravado após edição.", error?.message);
    }
  }
  pwaStore.put(updated);
  // Atualiza o ícone e o título da janela aberta, se houver.
  const win = pwaWindows.get(id);
  if (win && !win.isDestroyed()) {
    if (!image.isEmpty())
      win.setIcon(
        pwaIconFile(process.platform, pwaDir(id))
          ? nativeImage.createFromPath(pwaIconFile(process.platform, pwaDir(id)))
          : image,
      );
    if (patch.name) win.setTitle(patch.name);
  }
  broadcastPwaChanged();
  return { ok: true };
}

/** Permissões do app: salvas à parte (pwa:<id>:permission:<tipo>), perguntadas na janela dele. */
function wirePwaSession(ses, id) {
  if (pwaSessions.has(ses)) return;
  pwaSessions.add(ses);
  wireDisplayCapture(ses);
  const keyOf = (type) => `pwa:${id}:permission:${type}`;
  const saved = (origin, type) => {
    try {
      return database?.getSiteSetting(origin, keyOf(type)) ?? null;
    } catch {
      return null;
    }
  };
  ses.setPermissionRequestHandler((contents, permission, callback, details) => {
    const types = permissionTypesOf(permission, details);
    if (!types) {
      callback(AUTO_ALLOWED.includes(permission));
      return;
    }
    const origin = requestOrigin(details);
    if (!origin) {
      callback(false);
      return;
    }
    const values = types.map((type) => saved(origin, type));
    const parent = windowOfContents(contents);
    if (values.includes("block")) return callback(false);
    if (values.every((value) => value === "allow")) {
      answerPermission(contents, types, true, callback, parent);
      return;
    }
    const labels = {
      camera: "câmera",
      microphone: "microfone",
      notifications: "notificações",
      geolocation: "localização",
      "clipboard-read": "área de transferência",
      midi: "MIDI",
    };
    const options = {
      type: "question",
      buttons: ["Permitir", "Bloquear"],
      defaultId: 0,
      cancelId: 1,
      title: "Permissão",
      message: `${new URL(origin).host} quer usar: ${types.map((type) => labels[type] ?? type).join(", ")}`,
      checkboxLabel: "Lembrar a decisão neste app",
      checkboxChecked: true,
    };
    const asking = parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options);
    void asking.then(({ response, checkboxChecked }) => {
      const allow = response === 0;
      if (checkboxChecked) {
        for (const type of types) {
          try {
            database?.setSiteSetting(origin, keyOf(type), allow ? "allow" : "block");
          } catch {
            // Vale só agora.
          }
        }
      }
      answerPermission(contents, types, allow, callback, parent);
    });
  });
  ses.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => {
    const types = checkTypesOf(permission, details);
    if (!types) return true;
    const origin = requestOrigin({ ...details, requestingOrigin });
    return !origin || !types.some((type) => saved(origin, type) === "block");
  });
}

/** Abre um endereço numa guia do navegador (abre uma janela se só houver apps). */
function openInBrowser(url) {
  if (pwaHost) {
    openInBrowserFromHost(url);
    return;
  }
  const ctx = lastFocused ?? [...contexts.values()][0] ?? null;
  if (ctx) {
    send(ctx, "agzos:open-request", { url });
    ctx.window.show();
    ctx.window.focus();
    return;
  }
  const created = openSavedWindows() ? [...contexts.values()][0] : createWindow();
  created?.window.webContents.once("did-finish-load", () =>
    setTimeout(() => send(created, "agzos:open-request", { url }), 800),
  );
}

/**
 * Põe a janela do PWA na frente. No macOS o atalho roda o Agzos de novo (open -n), essa
 * segunda instância sai na hora e o sistema devolve o foco ao app que estava na frente: sem
 * ativar o Agzos, a janela do PWA nascia atrás e o que se via era o navegador. focus() de
 * janela não ativa o app no macOS; app.focus({ steal: true }) ativa.
 */
function bringPwaForward(win) {
  if (win.isDestroyed()) return;
  if (process.platform === "darwin") app.focus({ steal: true });
  win.show();
  win.moveTop();
  win.focus();
}

/** Página (WebContents do site) da janela de um PWA. */
function pwaPageOf(win) {
  const page = win && !win.isDestroyed() ? pwaPageOfWindow.get(win) : null;
  return page && !page.isDestroyed() ? page : null;
}

/** Valores salvos das permissões do app para uma origem (ask quando não há decisão). */
function pwaPermissionValues(id, origin) {
  const values = {};
  for (const [type] of pwaChrome.PERMISSION_TYPES) {
    let value = null;
    try {
      value = origin
        ? (database?.getSiteSetting(origin, `pwa:${id}:permission:${type}`) ?? null)
        : null;
    } catch {
      value = null;
    }
    values[type] = value === "allow" || value === "block" ? value : "ask";
  }
  return values;
}

// Barra do app → main. Só aceita a barra de uma janela de PWA aberta.
ipcMain.on("pwa-bar:ready", (event) => pwaBars.get(event.sender.id)?.push());
ipcMain.on("pwa-bar:action", (event, payload) => {
  const bar = pwaBars.get(event.sender.id);
  const action = pwaChrome.barAction(payload);
  if (bar && action) bar.run(action);
});

function openPwaWindow(id, url = null) {
  const record = pwaStore?.get(id);
  if (!record) return false;
  const bundle = macPwaBundle(record);
  if (bundle) {
    launchMacPwa(bundle);
    return true;
  }
  // Mac sem o clone (montagem falhou ou o .app foi apagado): monta agora e abre como app;
  // só se não der, abre aqui no navegador e avisa o motivo.
  if (macPwaAppsOn() && !macPwaFallback.has(id)) {
    void ensureMacPwaApp(record).then(
      (built) => (built ? launchMacPwa(built) : openPwaWindowHere(id, url)),
      (error) => {
        warnMacPwa(record, error);
        macPwaFallback.add(id);
        openPwaWindowHere(id, url);
      },
    );
    return true;
  }
  return openPwaWindowHere(id, url);
}

// Apps cuja montagem falhou nesta sessão: abrem no navegador sem tentar de novo a cada clique.
const macPwaFallback = new Set();

/**
 * Windows: PWA instalado antes de existir o .ico (ou com a instalação incompleta) ganha o
 * arquivo ao abrir, a partir do .png que ficou na pasta do app.
 */
function ensurePwaIco(id) {
  if (process.platform !== "win32") return;
  const dir = pwaDir(id);
  const ico = path.join(dir, "icon.ico");
  if (fs.existsSync(ico) || !fs.existsSync(path.join(dir, "icon.png"))) return;
  try {
    const image = nativeImage.createFromPath(path.join(dir, "icon.png"));
    if (image.isEmpty()) return;
    fs.writeFileSync(
      ico,
      icoFromPngs([16, 24, 32, 48, 64, 256].map((size) => ({ size, png: pngOf(image, size) }))),
    );
  } catch (error) {
    console.error(`Agzos: ícone .ico do PWA ${id} não gerado.`, error?.message);
  }
}

function openPwaWindowHere(id, url = null) {
  const record = pwaStore?.get(id);
  if (!record) return false;
  const current = pwaWindows.get(id);
  if (current && !current.isDestroyed()) {
    if (url)
      void pwaPageOf(current)
        ?.loadURL(url)
        .catch(() => {});
    if (current.isMinimized()) current.restore();
    bringPwaForward(current);
    return true;
  }
  const ses = session.fromPartition(`persist:pwa-${id}`);
  wirePwaSession(ses, id);
  let bounds = null;
  try {
    bounds = fitBounds(
      record.bounds,
      screen.getAllDisplays().map((display) => display.workArea),
    );
  } catch {
    bounds = null;
  }
  ensurePwaIco(id);
  const icon = pwaIconFile(process.platform, pwaDir(id));
  // 4.8.5: o webContents da janela é a barra do app (funções do navegador, como no Chrome);
  // o site fica num WebContentsView logo abaixo, na partição do app.
  const frame = pwaChrome.windowFrame(
    process.platform,
    pwaChrome.barColors(record.themeColor, nativeTheme.shouldUseDarkColors),
  );
  const win = new BrowserWindow({
    title: record.name,
    ...frame.options,
    width: 1100,
    height: 760,
    ...(bounds ?? {}),
    minWidth: 320,
    minHeight: 240,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: record.backgroundColor ?? "#FFFFFF",
    ...(process.platform !== "darwin" && icon ? { icon } : {}),
    webPreferences: {
      partition: "agzos-pwa-bar",
      preload: path.join(__dirname, "pwa-bar-preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.setMenuBarVisibility(false);
  if (process.platform === "win32") {
    try {
      win.setAppDetails({
        appId: `br.agzos.browser.pwa.${id}`,
        ...(icon?.endsWith(".ico") ? { appIconPath: icon } : {}),
        relaunchCommand: [process.execPath, ...pwaLaunchArgs(id)]
          .map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))
          .join(" "),
        relaunchDisplayName: record.name,
      });
    } catch {
      // Versões sem a API.
    }
  }
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      plugins: true,
      // 5.4.0: o preload das páginas só pelos gestos (deslizar, pinça, botões laterais).
      // Sem ele o trackpad não fazia nada no app: o Chromium não tem voltar por
      // deslizar nem zoom por pinça no Electron, quem detecta é o page-preload.
      preload: PAGE_PRELOAD,
      additionalArguments: ["--agzos-surface=pwa"],
      // 5.5.0: o preload também nos iframes. Apps cuja tela é um iframe (HTML do Apps
      // Script, apps embrulhados) recebem a roda e a pinça no documento do iframe; só com
      // o quadro de cima, o deslizar e a pinça nunca disparavam nesses apps.
      nodeIntegrationInSubFrames: true,
    },
  });
  if (record.backgroundColor) view.setBackgroundColor(record.backgroundColor);
  win.contentView.addChildView(view);
  const contents = view.webContents;
  const barContents = win.webContents;
  pwaWindows.set(id, win);
  pwaPageOfWindow.set(win, contents);
  pwaWindowOfPage.set(contents, win);
  applyChromeIdentity(contents);
  wireAdblockPage(contents);
  // 5.5: volume da página do app (lista do painel de volume do navegador).
  wireVolume(contents);

  // --- Estado da barra ---
  let pageThemeColor = null;
  let pipActive = false;
  const find = { open: false, text: "", matches: 0, active: 0 };
  const layout = () => {
    // 4.9.1: a página está na janela de vídeo; o tamanho dela é o daquela janela.
    if (win.isDestroyed() || videoWindow?.view === view) return;
    const [width, height] = win.getContentSize();
    const top = win.isFullScreen() ? 0 : pwaChrome.BAR_HEIGHT;
    view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  };
  const pageOrigin = () =>
    pwaChrome.webOrigin(contents.getURL()) ?? pwaChrome.webOrigin(record.startUrl);
  const barState = () => {
    const pageUrl = contents.getURL();
    const live = pwaStore?.get(id) ?? record;
    const dark = nativeTheme.shouldUseDarkColors;
    return {
      name: live.name,
      title: contents.getTitle() || live.name,
      host: pwaChrome.hostLabel(pageUrl),
      offScope: Boolean(pwaChrome.webOrigin(pageUrl)) && !scopeContains(live.scope, pageUrl),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward(),
      loading: contents.isLoading(),
      zoom: pwaChrome.zoomPercent(contents.getZoomLevel()),
      pip: pipActive,
      colors: pwaChrome.barColors(pageThemeColor ?? live.themeColor, dark),
      insetLeft: frame.insetLeft,
      insetRight: frame.insetRight,
      fullScreen: win.isFullScreen(),
      find: { open: find.open, matches: find.matches, active: find.active },
    };
  };
  let pushTimer = null;
  let overlayColors = "";
  const push = () => {
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      if (win.isDestroyed() || barContents.isDestroyed() || contents.isDestroyed()) return;
      const state = barState();
      barContents.send("pwa-bar:state", state);
      // Windows/Linux: os botões nativos por cima da barra acompanham a cor dela.
      const overlayKey = `${state.colors.background}${state.colors.foreground}`;
      if (frame.options.titleBarOverlay && overlayKey !== overlayColors) {
        overlayColors = overlayKey;
        try {
          win.setTitleBarOverlay(pwaChrome.titleBarOverlay(state.colors));
        } catch {
          // Sistema sem overlay: os botões ficam com a cor padrão.
        }
      }
    }, 16);
  };

  // 4.9.1: a janela de vídeo também serve aos apps; a barra fica com o botão PiP ligado.
  pwaVideoOwners.set(contents, {
    view,
    window: win,
    alive: () => !win.isDestroyed() && !contents.isDestroyed(),
    detach: () => win.contentView.removeChildView(view),
    active: (on) => {
      pipActive = on;
      push();
    },
    restore: ({ focus }) => {
      if (win.isDestroyed()) return;
      win.contentView.addChildView(view);
      // A janela de vídeo é alwaysOnTop: a página volta para uma janela que nunca fica por cima.
      win.setAlwaysOnTop(false);
      layout();
      if (focus) {
        if (win.isMinimized()) win.restore();
        win.focus();
      }
    },
  });

  // --- Ações (barra, menu ⋮, atalhos) ---
  const setZoom = (level) => {
    contents.setZoomLevel(level);
    pwaStore?.update(id, { zoom: level });
    push();
  };
  const togglePip = async () => {
    const result = await togglePictureInPicture(contents);
    pipActive = Boolean(result?.active);
    push();
    return result;
  };
  const openFind = () => {
    find.open = true;
    push();
    barContents.focus();
  };
  const closeFind = () => {
    find.open = false;
    find.text = "";
    find.matches = 0;
    find.active = 0;
    if (!contents.isDestroyed()) contents.stopFindInPage("keepSelection");
    push();
    contents.focus();
  };
  const toggleDevTools = () => {
    if (!featureFlags().devtools) return;
    if (contents.isDevToolsOpened()) contents.closeDevTools();
    else contents.openDevTools({ mode: "detach" });
  };
  const setPermission = (type, value) => {
    const origin = pageOrigin();
    if (!origin || !database) return;
    try {
      database.setSiteSetting(
        origin,
        `pwa:${id}:permission:${type}`,
        value === "ask" ? null : value,
      );
    } catch {
      // Sem banco: nada a gravar.
    }
  };
  const menuAction = (action) => {
    const permission = pwaChrome.permissionAction(action);
    if (permission) return setPermission(permission.type, permission.value);
    switch (action) {
      case "copy-url":
        clipboard.writeText(contents.getURL());
        break;
      case "open-browser":
        openInBrowser(contents.getURL());
        break;
      case "pip":
        void togglePip();
        break;
      case "auto-pip":
        pwaStore?.update(id, { autoPip: pwaStore?.get(id)?.autoPip !== true });
        break;
      case "zoom-in":
        setZoom(Math.min(8, contents.getZoomLevel() + 0.5));
        break;
      case "zoom-out":
        setZoom(Math.max(-8, contents.getZoomLevel() - 0.5));
        break;
      case "zoom-reset":
        setZoom(0);
        break;
      case "find":
        openFind();
        break;
      case "print":
        contents.print({}, () => {});
        break;
      case "fullscreen":
        win.setFullScreen(!win.isFullScreen());
        break;
      case "devtools":
        toggleDevTools();
        break;
      case "uninstall":
        void uninstallPwa(id, { parent: win });
        break;
      default:
        break;
    }
    return undefined;
  };
  const toTemplate = (items) =>
    items.map((item) => {
      if (item.type === "separator") return { type: "separator" };
      const entry = { label: item.label };
      if (item.type) entry.type = item.type;
      if (item.type === "checkbox" || item.type === "radio") entry.checked = Boolean(item.checked);
      if (item.accelerator) {
        entry.accelerator = item.accelerator;
        entry.registerAccelerator = false;
      }
      if (item.submenu) entry.submenu = toTemplate(item.submenu);
      if (item.action) entry.click = () => menuAction(item.action);
      return entry;
    });
  const showAppMenu = (x, y) => {
    const live = pwaStore?.get(id) ?? record;
    const origin = pageOrigin();
    const spec = pwaChrome.appMenuSpec({
      name: live.name,
      pip: pipActive,
      autoPip: live.autoPip,
      zoom: contents.getZoomLevel(),
      fullScreen: win.isFullScreen(),
      origin,
      permissions: pwaPermissionValues(id, origin),
      devtools: featureFlags().devtools,
      // No modo app quem desinstala é o navegador (ele tem o registro e o atalho).
      canUninstall: !pwaHost,
    });
    Menu.buildFromTemplate(toTemplate(spec)).popup({ window: win, x, y });
  };
  const barRun = (action) => {
    switch (action.action) {
      case "back":
        contents.navigationHistory.goBack();
        break;
      case "forward":
        contents.navigationHistory.goForward();
        break;
      case "reload":
        contents.reload();
        break;
      case "stop":
        contents.stop();
        break;
      case "menu":
        showAppMenu(action.x, action.y);
        break;
      case "pip":
        void togglePip();
        break;
      case "zoom-reset":
        setZoom(0);
        break;
      case "open-browser":
        openInBrowser(contents.getURL());
        break;
      case "find": {
        if (!action.text) {
          find.text = "";
          find.matches = 0;
          find.active = 0;
          contents.stopFindInPage("clearSelection");
          push();
          break;
        }
        const next = action.next && action.text === find.text;
        find.text = action.text;
        contents.findInPage(action.text, { forward: action.forward, findNext: !next });
        break;
      }
      case "find-close":
        closeFind();
        break;
      default:
        break;
    }
  };
  const barId = barContents.id;
  pwaBars.set(barId, { push, run: barRun });

  // A barra tem título próprio ("Agzos"): a janela mostra o da página, como antes.
  const keepPageTitle = () => {
    if (win.isDestroyed()) return;
    // Sem <title> o Chromium devolve a URL: aí vale o nome do app.
    const title = contents.getTitle();
    win.setTitle(title && title !== contents.getURL() ? title : record.name);
  };
  barContents.on("page-title-updated", (event) => {
    event.preventDefault();
    keepPageTitle();
  });
  barContents.on("did-finish-load", keepPageTitle);
  barContents.setWindowOpenHandler(() => ({ action: "deny" }));
  barContents.on("will-navigate", (event) => event.preventDefault());
  barContents.on("context-menu", (event) => event.preventDefault());
  contents.on("page-title-updated", (_event, title) => {
    if (!win.isDestroyed()) win.setTitle(title || record.name);
    push();
  });
  contents.on("did-change-theme-color", (_event, color) => {
    pageThemeColor = typeof color === "string" ? color : null;
    push();
  });
  for (const name of [
    "did-navigate",
    "did-navigate-in-page",
    "did-start-loading",
    "did-stop-loading",
  ]) {
    contents.on(name, push);
  }
  contents.on("found-in-page", (_event, result) => {
    find.matches = result.matches ?? 0;
    find.active = result.activeMatchOrdinal ?? 0;
    push();
  });
  contents.on("enter-html-full-screen", () => layout());
  contents.on("leave-html-full-screen", () => layout());
  win.on("enter-full-screen", () => {
    layout();
    push();
  });
  win.on("leave-full-screen", () => {
    layout();
    push();
  });
  win.on("focus", () => {
    if (!find.open && !contents.isDestroyed()) contents.focus();
  });
  nativeTheme.on("updated", push);
  // Picture-in-Picture ao minimizar (desligado por padrão; ⋮ liga): só com som e vídeo tocando.
  win.on("minimize", () => {
    if (pwaStore?.get(id)?.autoPip !== true || pipActive) return;
    if (contents.isDestroyed() || !contents.isCurrentlyAudible()) return;
    void (async () => {
      const playing = await Promise.all(
        liveFrames(contents).map((frame) =>
          frame
            .executeJavaScript(
              "[...document.querySelectorAll('video')].some((v) => !v.paused && !v.ended && v.readyState > 2 && !v.muted && v.volume > 0)",
            )
            .catch(() => false),
        ),
      );
      if (playing.some(Boolean)) await togglePip();
    })();
  });
  win.on("restore", () => {
    // Janela de vídeo aberta ao minimizar: o app voltou, o vídeo volta com ele.
    if (videoWindow?.contents === contents) {
      closeVideoWindow();
      return;
    }
    if (!pipActive) return;
    void (async () => {
      const inPip = await Promise.all(
        liveFrames(contents).map((frame) =>
          frame.executeJavaScript("Boolean(document.pictureInPictureElement)").catch(() => false),
        ),
      );
      // O usuário pode ter fechado a janela flutuante: só sai se ainda estiver em PiP.
      if (inPip.some(Boolean)) await togglePip();
      else {
        pipActive = false;
        push();
      }
    })();
  });

  // Nunca por cima das outras janelas: o PWA só sobe quando é aberto (bringPwaForward).
  win.once("ready-to-show", () => {
    if (!win.isDestroyed()) win.setAlwaysOnTop(false);
    bringPwaForward(win);
  });
  // Sem tela em branco se a página demorar.
  setTimeout(() => !win.isDestroyed() && !win.isVisible() && bringPwaForward(win), 3000).unref?.();
  let timer = null;
  const saveBounds = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!win.isDestroyed() && !win.isMinimized() && !win.isFullScreen()) {
        pwaStore?.update(id, { bounds: win.getNormalBounds() });
      }
    }, 400);
  };
  win.on("resize", () => {
    layout();
    saveBounds();
  });
  win.on("move", saveBounds);
  win.on("closed", () => {
    clearTimeout(timer);
    clearTimeout(pushTimer);
    nativeTheme.removeListener("updated", push);
    pwaBars.delete(barId);
    if (pwaWindows.get(id) === win) pwaWindows.delete(id);
    if (videoWindow?.contents === contents) closeVideoWindow({ restore: false });
    if (!contents.isDestroyed()) contents.close();
  });
  // Zoom do app (isolado das guias do mesmo site).
  contents.on("did-navigate", () => {
    contents.setZoomLevel(pwaStore?.get(id)?.zoom ?? 0);
    pipActive = false;
  });
  // Gestos (5.4.0): o page-preload detecta; aqui só se aplica, na página do app.
  // 5.5.0: o mesmo gesto pode chegar por dois caminhos (o botão lateral vem da página e do
  // sistema, app-command); a trava deixa passar uma navegação por gesto.
  const gestureGate = pwaChrome.createGestureGate();
  const runPageGesture = (result, source = "page") => {
    if (!result || contents.isDestroyed() || !gestureGate(result, source)) return;
    const history = contents.navigationHistory;
    if (result.action === "back" && history.canGoBack()) history.goBack();
    else if (result.action === "forward" && history.canGoForward()) history.goForward();
    else if (result.action === "zoom")
      setZoom(Math.min(8, Math.max(-8, contents.getZoomLevel() + result.delta)));
  };
  pwaPageGestures.set(contents, runPageGesture);
  // Caminhos do sistema, além do detector da página (5.5.0): o deslizar de três dedos do
  // macOS (ou de dois, com "Deslizar com dois ou três dedos") chega na janela como swipe;
  // no Windows, botões laterais e drivers de touchpad que mapeiam o deslizar para
  // voltar/avançar chegam como app-command (WM_APPCOMMAND), que a janela do app não ouvia.
  const systemGesture = (kind, value) =>
    runPageGesture(
      pwaChrome.pageGesture(pwaChrome.systemGesture(kind, value), gestureConfig),
      kind,
    );
  win.on("swipe", (_event, direction) => systemGesture("swipe", direction));
  win.on("app-command", (_event, command) => systemGesture("app-command", command));
  // Ctrl+roda do mouse: o mesmo passo de Ctrl +/− (0,5 nível). A pinça vem do preload.
  const wheelZoom = createWheelZoomGate();
  contents.on("zoom-changed", (_event, direction) => {
    if (!wheelZoom(direction)) return;
    if (direction === "in") setZoom(Math.min(8, contents.getZoomLevel() + 0.5));
    else setZoom(Math.max(-8, contents.getZoomLevel() - 0.5));
  });
  const onKey = (event, input) => {
    if (input.type !== "keyDown") return;
    const mod = process.platform === "darwin" ? input.meta : input.control;
    const key = input.key.toLowerCase();
    const run = (work) => {
      event.preventDefault();
      work();
    };
    if ((mod && key === "r") || key === "f5") run(() => contents.reload());
    else if (input.alt && key === "arrowleft") run(() => contents.navigationHistory.goBack());
    else if (input.alt && key === "arrowright") run(() => contents.navigationHistory.goForward());
    // Teclas Voltar/Avançar (VK_BROWSER_BACK/FORWARD): teclados e gestos de touchpad
    // configurados como "Navegar para trás/para a frente" no Windows.
    else if (key === "browserback") run(() => runPageGesture({ action: "back" }, "key"));
    else if (key === "browserforward") run(() => runPageGesture({ action: "forward" }, "key"));
    else if (mod && (key === "=" || key === "+"))
      run(() => setZoom(Math.min(8, contents.getZoomLevel() + 0.5)));
    else if (mod && key === "-") run(() => setZoom(Math.max(-8, contents.getZoomLevel() - 0.5)));
    else if (mod && key === "0") run(() => setZoom(0));
    else if (key === "f11") run(() => win.setFullScreen(!win.isFullScreen()));
    else if (mod && input.shift && key === "p") run(() => void togglePip());
    else if (mod && !input.shift && key === "f") run(openFind);
    else if (mod && !input.shift && key === "p") run(() => contents.print({}, () => {}));
    else if (key === "escape" && find.open) run(closeFind);
    else if (input.alt && !mod && key === "f")
      run(() => showAppMenu(win.getContentSize()[0] - 8, pwaChrome.BAR_HEIGHT));
    else if (key === "f12" || (mod && input.shift && key === "i")) run(toggleDevTools);
  };
  contents.on("before-input-event", onKey);
  barContents.on("before-input-event", (event, input) => {
    // Na busca, letras e Enter/Esc são da barra; os atalhos do app continuam valendo.
    const mod = process.platform === "darwin" ? input.meta : input.control;
    if (find.open && !mod && !input.alt && !/^f\d+$/i.test(input.key)) return;
    onKey(event, input);
  });
  // Links para fora do app vão para o navegador; popups (login OAuth) abrem como popup.
  contents.setWindowOpenHandler(({ url, features, disposition }) => {
    if (!/^https?:/i.test(url)) return { action: "deny" };
    if (features || disposition === "new-window") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { session: ses } },
      };
    }
    if (scopeContains(record.scope, url)) void contents.loadURL(url).catch(() => {});
    else openInBrowser(url);
    return { action: "deny" };
  });
  contents.on("context-menu", (_event, params) => {
    const items = [];
    if (params.linkURL && /^https?:/i.test(params.linkURL)) {
      items.push(
        { label: "Abrir link no Agzos Browser", click: () => openInBrowser(params.linkURL) },
        { label: "Copiar endereço do link", click: () => clipboard.writeText(params.linkURL) },
        { type: "separator" },
      );
    }
    if (params.isEditable) {
      items.push(
        { role: "cut", label: "Recortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { type: "separator" },
      );
    } else if (params.selectionText) {
      items.push({ role: "copy", label: "Copiar" }, { type: "separator" });
    }
    if (params.mediaType === "video") {
      items.push(
        {
          label: pipActive ? "Sair do Picture-in-Picture" : "Picture-in-Picture",
          accelerator: "CmdOrCtrl+Shift+P",
          registerAccelerator: false,
          click: () => void togglePip(),
        },
        { type: "separator" },
      );
    }
    items.push(
      {
        label: "Voltar",
        enabled: contents.navigationHistory.canGoBack(),
        click: () => contents.navigationHistory.goBack(),
      },
      {
        label: "Avançar",
        enabled: contents.navigationHistory.canGoForward(),
        click: () => contents.navigationHistory.goForward(),
      },
      { label: "Recarregar", click: () => contents.reload() },
      { type: "separator" },
      { label: "Copiar endereço da página", click: () => clipboard.writeText(contents.getURL()) },
      { label: "Abrir no Agzos Browser", click: () => openInBrowser(contents.getURL()) },
      { type: "separator" },
      {
        label: "Funções do navegador…",
        click: () => showAppMenu(params.x, params.y + pwaChrome.BAR_HEIGHT),
      },
    );
    // No modo app quem desinstala é o navegador (ele tem o registro e o atalho).
    if (!pwaHost) {
      items.push(
        { type: "separator" },
        {
          label: `Desinstalar ${record.name}…`,
          click: () => void uninstallPwa(id, { parent: win }),
        },
      );
    }
    Menu.buildFromTemplate(items).popup({ window: win });
  });
  layout();
  void barContents
    .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(pwaChrome.barHtml())}`)
    .catch(() => {});
  // Scriptlets registrados antes da primeira carga (YouTube é SPA: depois seria tarde).
  void loadWithScriptlets(contents, url ?? record.startUrl);
  return true;
}

// --- 4.8.4: instalação formal no Windows (win-install.cjs) ---

/**
 * App instalado pelo instalador: "Programas e Recursos" mostra a versão do OTA e os
 * atalhos levam o AppUserModelID do app. Cópia portátil: nada muda.
 */
function syncWindowsInstall() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  if (!winInstall.isInstalled(process.execPath, fs.existsSync)) return;
  const args = winInstall.versionRegArgs(app.getVersion());
  if (args) {
    require("node:child_process").execFile("reg.exe", args, { windowsHide: true }, (error) => {
      if (error) console.error("Agzos: versão do instalador não atualizada.", error.message);
    });
  }
  // 5.0.1: "Abrir com" e Programas padrão apontam para este executável (só caminho; HKCU).
  for (const regArgs of winInstall.handlerRegArgs(process.execPath) ?? []) {
    require("node:child_process").execFile("reg.exe", regArgs, { windowsHide: true }, (error) => {
      if (error) console.error("Agzos: associação de arquivos não atualizada.", error.message);
    });
  }
  const startMenu = path.join(
    app.getPath("appData"),
    "Microsoft",
    "Windows",
    "Start Menu",
    "Programs",
  );
  for (const link of winInstall.shortcutPaths({ desktop: app.getPath("desktop"), startMenu })) {
    try {
      if (fs.existsSync(link)) {
        shell.writeShortcutLink(link, "update", {
          target: process.execPath,
          appUserModelId: winInstall.APP_USER_MODEL_ID,
        });
      }
    } catch {
      // Atalho movido ou sem permissão: segue sem ele.
    }
  }
}

/**
 * Linux instalado (5.0.1): o navegador entra no "Abrir com" do gerenciador de arquivos
 * (páginas, PDF, SVG e links http/https). Grava ~/.local/share/applications/agzos-browser.desktop
 * só quando o conteúdo muda (também acerta o caminho depois de mover a pasta). Só no app
 * empacotado: sem o desktop file do navegador, o tar não aparecia como opção.
 */
function syncLinuxDesktopEntry() {
  if (process.platform !== "linux" || !canRegisterDefaultBrowser()) return false;
  const dataHome = process.env.XDG_DATA_HOME || path.join(integrationHome(), ".local", "share");
  const file = path.join(dataHome, "applications", "agzos-browser.desktop");
  const text = linuxBrowserDesktopEntry({
    exec: process.execPath,
    icon: path.join(__dirname, "icons", "icon.png"),
  });
  try {
    if (fs.existsSync(file) && fs.readFileSync(file, "utf8") === text) return true;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    return true;
  } catch (error) {
    console.error("Agzos: atalho do Linux não gravado.", error?.message);
    return false;
  }
}

/**
 * 5.3: pode gravar registro (Windows) ou .desktop (Linux): só o app empacotado (em dev o
 * executável é o electron sem o app) ou o e2e (AGZOS_TEST_DEFAULT_BROWSER, nunca no pacote).
 */
function canRegisterDefaultBrowser() {
  return app.isPackaged || process.env.AGZOS_TEST_DEFAULT_BROWSER === "1";
}

let defaultBrowserService = null;
function defaultBrowser() {
  defaultBrowserService ??= defaultBrowserRules.createDefaultBrowser({
    platform: process.platform,
    canRegister: canRegisterDefaultBrowser(),
    execPath: process.execPath,
    appUserModelId: winInstall.APP_USER_MODEL_ID,
    execFile: require("node:child_process").execFile,
    openExternal: (url) => shell.openExternal(url),
    app,
    ensureDesktopEntry: () => syncLinuxDesktopEntry(),
    powershellArgs,
  });
  return defaultBrowserService;
}

/**
 * 5.3: o registro completo de navegador (Capabilities, StartMenu, Application dos ProgIDs)
 * é regravado uma vez por versão/caminho no app instalado (conserta instalações feitas
 * pelo instalador antigo, que não tinham esses valores) e na cópia portátil que o usuário
 * já registrou por "Tornar padrão" (acerta o caminho se a pasta mudou).
 */
function syncWindowsDefaultBrowser() {
  if (process.platform !== "win32" || !app.isPackaged || !featureFlags().default_browser) return;
  const saved = database?.getMeta("defaultBrowserRegistered");
  const installed = winInstall.isInstalled(process.execPath, fs.existsSync);
  if (!installed && !saved) return;
  const mark = defaultBrowserRules.registrationMark({
    version: app.getVersion(),
    execPath: process.execPath,
  });
  if (saved === mark) return;
  void defaultBrowser()
    .registerWindows()
    .then((ok) => {
      if (ok) database?.setMeta("defaultBrowserRegistered", mark);
      else console.error("Agzos: registro de navegador do Windows incompleto.");
    });
}

// --- 4.8.3: PWA como app próprio no macOS (pwa-mac.cjs) ---

/** O Agzos Browser.app deste processo (só no pacote: em dev não há bundle para clonar). */
const agzosAppBundle =
  process.platform === "darwin" && app.isPackaged ? appBundleOf(process.execPath) : null;

function runFile(file, args) {
  return new Promise((resolve, reject) => {
    require("node:child_process").execFile(file, args, { timeout: 120_000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    );
  });
}

/** Mac com a flag ligada e no navegador (não no app de um PWA). */
function macPwaAppsOn() {
  return Boolean(agzosAppBundle && !pwaHost && featureFlags().pwa_mac_apps);
}

/** O .app próprio do PWA, se já foi montado como clone (senão, janela no navegador). */
function macPwaBundle(record) {
  if (!macPwaAppsOn()) return null;
  const bundle = record.shortcuts?.bundle;
  return bundle && readMarker(markerPathOf(bundle), fs)?.id === record.id ? bundle : null;
}

const macPwaBuilds = new Map();
const macPwaWarned = new Set();

/**
 * 4.8.6: garante o .app próprio do PWA. Antes, se a montagem falhava na instalação, o erro
 * ia só para o console e o app ficava sem clone para sempre (o refresh pulava quem não
 * tinha bundle): abria como janela do navegador sem ninguém saber por quê.
 */
function ensureMacPwaApp(record) {
  if (!macPwaAppsOn()) return Promise.resolve(null);
  const current = macPwaBundle(record);
  if (current) return Promise.resolve(current);
  const pending = macPwaBuilds.get(record.id);
  if (pending) return pending;
  const work = (async () => {
    const image = nativeImage.createFromPath(path.join(pwaDir(record.id), "icon.png"));
    if (image.isEmpty()) throw new Error("o ícone do app sumiu; reinstale o app");
    const built = await writeMacPwaApp(record, image, record.shortcuts?.bundle ?? null);
    pwaStore?.update(record.id, { shortcuts: { bundle: built.bundle } });
    // Montou depois de uma falha: os próximos cliques já abrem o app próprio.
    macPwaFallback.delete(record.id);
    return built.bundle;
  })().finally(() => macPwaBuilds.delete(record.id));
  macPwaBuilds.set(record.id, work);
  return work;
}

/** Montagem do clone falhou: diz o motivo uma vez por sessão (o app abre no navegador). */
function warnMacPwa(record, error) {
  console.error(`Agzos: app próprio do PWA ${record.id} não montado.`, error?.message);
  if (macPwaWarned.has(record.id)) return;
  macPwaWarned.add(record.id);
  void dialog.showMessageBox({
    type: "warning",
    message: `Não deu para criar o app próprio de ${record.name}.`,
    detail:
      `${String(error?.message ?? error).slice(0, 400)}\n\nPor enquanto ele abre numa janela ` +
      "do Agzos. O Agzos tenta de novo na próxima vez que você abrir o app.",
  });
}

/** Abre (ou traz para a frente, se já aberto) o app do PWA pelo LaunchServices. */
function launchMacPwa(bundle) {
  require("node:child_process").execFile("/usr/bin/open", ["-a", bundle], (error) => {
    if (error) console.error("Agzos: o app do PWA não abriu.", error.message);
  });
}

/** Monta o .app do PWA (clone do Agzos) e devolve os atalhos gravados. */
async function writeMacPwaApp(record, image, target = null) {
  const dir = pwaDir(record.id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "icon.png"), pngOf(image, 256));
  const bundle =
    target ??
    shortcutPaths({
      platform: "darwin",
      home: integrationHome(),
      env: process.env,
      name: record.name,
      id: record.id,
    }).bundle;
  await buildMacPwaApp({
    source: agzosAppBundle,
    target: bundle,
    marker: pwaMarker(record, {
      version: app.getVersion(),
      agzosApp: agzosAppBundle,
      userData: app.getPath("userData"),
    }),
    icns: icnsFromPngs([32, 64, 128, 256, 512].map((size) => ({ size, png: pngOf(image, size) }))),
    run: runFile,
    fs,
    // 4.8.7: sempre ad-hoc. Com o certificado do Agzos, o codesign do Mac pedia a senha do
    // chaveiro onde ele estivesse (um chaveiro trancado travava a montagem do app).
    identity: null,
  });
  return { bundle };
}

/**
 * Ao abrir o navegador: refaz os apps montados por outra versão (o clone leva o Electron
 * daquela versão) e converte os lançadores antigos (script que abria o navegador).
 */
async function refreshMacPwaApps() {
  for (const record of pwaStore?.list() ?? []) {
    if (!macPwaAppsOn()) return;
    const target = record.shortcuts?.bundle;
    if (!target) {
      // Instalado sem clone (montagem falhou antes): tenta de novo a cada abertura.
      await ensureMacPwaApp(record).catch((error) =>
        console.error(`Agzos: app do PWA ${record.id} ainda sem clone.`, error?.message),
      );
      continue;
    }
    const marker = readMarker(markerPathOf(target), fs);
    if (
      !needsRebuild(marker, {
        version: app.getVersion(),
        agzosApp: agzosAppBundle,
        name: record.name,
      })
    ) {
      continue;
    }
    const image = nativeImage.createFromPath(path.join(pwaDir(record.id), "icon.png"));
    if (image.isEmpty()) continue;
    try {
      await writeMacPwaApp(record, image, target);
    } catch (error) {
      console.error(`Agzos: app do PWA ${record.id} não remontado.`, error?.message);
    }
  }
}

/** Fecha o app de um PWA que vai ser desinstalado (processos do executável do clone). */
async function quitMacPwa(record) {
  const bundle = record.shortcuts?.bundle;
  if (process.platform !== "darwin" || !bundle) return;
  const pattern = `${bundle}/Contents/MacOS/`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let pids = [];
  try {
    pids = String(await runFile("/usr/bin/pgrep", ["-f", pattern]))
      .split(/\s+/)
      .map(Number)
      .filter((pid) => Number.isSafeInteger(pid) && pid > 1 && pid !== process.pid);
  } catch {
    return; // Nenhum processo (pgrep sai com 1).
  }
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGTERM");
    } catch {
      // Já saiu.
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 1500));
}

/** No app de um PWA: entrega o link ao navegador (abre o Agzos se estiver fechado). */
function openInBrowserFromHost(url) {
  if (!/^https?:/i.test(url)) return;
  if (process.platform === "darwin" && pwaHost.agzosApp) {
    const args = ["-n", "-a", pwaHost.agzosApp, "--args", `--agzos-open=${url}`];
    require("node:child_process").execFile("/usr/bin/open", args, (error) => {
      if (error) void shell.openExternal(url);
    });
    return;
  }
  void shell.openExternal(url);
}

/** Barra de menus do app de um PWA: Editar (⌘C/⌘V), Ver (zoom, recarregar) e Janela. */
function pwaHostMenu(name) {
  return [
    {
      label: name,
      submenu: [
        { role: "hide", label: `Ocultar ${name}` },
        { role: "hideOthers", label: "Ocultar outros" },
        { role: "unhide", label: "Mostrar tudo" },
        { type: "separator" },
        { role: "quit", label: `Encerrar ${name}` },
      ],
    },
    {
      label: "Editar",
      submenu: [
        { role: "undo", label: "Desfazer" },
        { role: "redo", label: "Refazer" },
        { type: "separator" },
        { role: "cut", label: "Recortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { role: "selectAll", label: "Selecionar tudo" },
      ],
    },
    {
      label: "Ver",
      submenu: [
        { role: "reload", label: "Recarregar" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Tela cheia" },
      ],
    },
    {
      label: "Janela",
      role: "window",
      submenu: [
        { role: "minimize", label: "Minimizar" },
        { role: "zoom", label: "Zoom" },
        { role: "close", label: "Fechar" },
      ],
    },
  ];
}

/**
 * Bloqueador no app host (o mesmo do navegador, escudo ligado). As listas compiladas do
 * navegador servem de ponto de partida: o app já abre bloqueando, sem esperar o download.
 * Depois o cache é do perfil do app (o navegador pode estar gravando o dele).
 */
function startPwaHostAdblock(host) {
  const own = path.join(app.getPath("userData"), "adblock");
  const browser = path.join(host.userData, "adblock");
  try {
    if (!fs.existsSync(own) && fs.existsSync(browser)) fs.cpSync(browser, own, { recursive: true });
  } catch {
    // Sem cópia: o app baixa e compila as listas.
  }
  adblock = createAdblock({
    userDataDir: app.getPath("userData"),
    database,
    fetchText,
    lists: listsFromEnv(process.env.AGZOS_FILTER_LISTS),
    emitPage: () => {},
    emitStats: () => {},
    onEnginesChanged: resetScriptlets,
  });
  adblock.start();
}

/** Modo app: perfil próprio, só a janela do PWA; o registro vem do marcador. */
function startPwaHost() {
  const host = pwaHost;
  Menu.setApplicationMenu(
    process.platform === "darwin" ? Menu.buildFromTemplate(pwaHostMenu(host.name)) : null,
  );
  openStateDatabase();
  startPwaHostAdblock(host);
  registerGestureIpc();
  // Sem banco, o app abre do mesmo jeito (posição e zoom valem só nesta execução).
  const memory = new Map();
  pwaStore = createPwaStore({
    database: database ?? {
      getMeta: (key) => memory.get(key),
      setMeta: (key, value) => memory.set(key, value),
    },
  });
  const saved = pwaStore.get(host.id);
  pwaStore.put({
    installedAt: Date.now(),
    shortcuts: {},
    bounds: null,
    zoom: 0,
    ...saved,
    id: host.id,
    name: host.name,
    startUrl: host.startUrl,
    scope: host.scope,
    origin: host.origin,
    themeColor: host.themeColor,
    backgroundColor: host.backgroundColor,
    display: host.display,
  });
  // Clique no ícone com o app aberto: a janela vem para a frente (sem outra janela).
  handleSecondInstance = () => openPwaWindow(host.id);
  pendingSecondInstances.length = 0;
  app.on("activate", () => openPwaWindow(host.id));
  if (!openPwaWindow(host.id)) app.quit();
}

function pwaIconDataUrl(id) {
  try {
    const image = nativeImage.createFromPath(path.join(pwaDir(id), "icon.png"));
    return image.isEmpty() ? null : image.resize({ width: 48, height: 48 }).toDataURL();
  } catch {
    return null;
  }
}

let ai = null;
/** Serviço da IA, criado na primeira chamada (depois do ready: safeStorage e banco). */
// --- 4.7: PDF Tools (electron/pdf-tools.cjs) ---
let pdfTools = null;
function pdfService() {
  allowTestKeyring();
  if (!pdfTools) {
    pdfTools = createPdfTools({
      userDataDir: app.getPath("userData"),
      distDir: path.join(__dirname, "..", "dist"),
      safeStorage,
      fetchBuffer: async (url) => {
        const response = await net.fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return Buffer.from(await response.arrayBuffer());
      },
    });
    pdfTools.cleanupStale();
  }
  return pdfTools;
}
const PDF_MAX_BYTES = 500 * 1024 * 1024;
const pickedDirs = new Set();
const pdfMaxBytes = (maxMb) =>
  Math.min(PDF_MAX_BYTES, Math.max(1, Number(maxMb) || 50) * 1024 * 1024);
// Resumos em andamento (Cancelar entre um trecho e outro).
const pdfSummaries = new Set();

function aiService() {
  // A API de teste (servidor local dos e2e) só vale fora do app empacotado.
  const testUrl = app.isPackaged ? null : process.env.AGZOS_GROQ_BASE_URL;
  allowTestKeyring();
  ai ??= createAi({
    userDataDir: app.getPath("userData"),
    safeStorage,
    // Mesmo plano B do updater (4.8.8): no Windows o net.fetch pode lançar
    // net::ERR_FAILED; o modo voz e o chat seguem pelo fetch do Node.
    fetch: async (url, init) => {
      try {
        return await net.fetch(url, init);
      } catch (error) {
        if (init?.signal?.aborted) throw error;
        console.log("Agzos: IA: net.fetch falhou; usando o fetch do Node.");
        return fetch(url, init);
      }
    },
    database,
    allowTestKeyring: !app.isPackaged && process.env.AGZOS_TEST_BASIC_KEYRING === "1",
    ...(testUrl ? { baseUrl: testUrl } : {}),
  });
  return ai;
}

// --- Tradução (electron/translate-service.cjs): a Groq só pelo aiService. ---
let translator = null;
function translateService() {
  translator ??= createTranslateService({
    getAi: aiService,
    database: {
      getMeta: (key) => database?.getMeta(key),
      setMeta: (key, value) => database?.setMeta(key, value),
    },
    isPrivate: (contents) => isPrivateContents(contents),
    emit: emitTab,
  });
  return translator;
}

app.on("web-contents-created", (_event, contents) => {
  // Antes da primeira navegação de qualquer guia ou popup (inclusive OAuth).
  applyChromeIdentity(contents);
  if (!app.isPackaged) return;
  // 4.8: o DevTools é do navegador para dev (flag devtools, ligada por padrão). Desligada,
  // volta o bloqueio do pacote: F12 e Ctrl+Shift+I/J/C não abrem e ele fecha se abrir.
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown" || featureFlags().devtools) return;
    const key = input.key.toLowerCase();
    if (
      key === "f12" ||
      ((input.control || input.meta) && input.shift && ["i", "j", "c"].includes(key))
    ) {
      event.preventDefault();
    }
  });
  contents.on("devtools-opened", () => {
    if (!featureFlags().devtools) contents.closeDevTools();
  });
});

/** Pasta de downloads do sistema (ou a dos testes). */
function baseDownloadsDir() {
  return process.env.AGZOS_DOWNLOADS_DIR || app.getPath("downloads");
}

/** Pasta padrão: a escolhida em Configurações > Downloads ou a do sistema. */
function downloadsDir() {
  return downloadsConfig().dir || baseDownloadsDir();
}

function systemDirs() {
  const safe = (name, fallback) => {
    try {
      return app.getPath(name);
    } catch {
      return fallback;
    }
  };
  const base = baseDownloadsDir();
  const home = safe("home", base);
  return {
    downloads: base,
    documents: safe("documents", path.join(home, "Documents")),
    pictures: safe("pictures", path.join(home, "Pictures")),
    videos: safe("videos", path.join(home, "Videos")),
    music: safe("music", path.join(home, "Music")),
  };
}

let downloadsConfigCache = null;
function downloadsConfig() {
  if (!downloadsConfigCache) {
    let saved = null;
    try {
      saved = database?.getMeta("downloadsConfig") ?? null;
    } catch {
      saved = null;
    }
    downloadsConfigCache = parseDownloadsConfig(saved, systemDirs());
  }
  return downloadsConfigCache;
}

function shieldConfigOf(prefs) {
  return {
    enabled: prefs?.shield !== false,
    pausedHosts: Array.isArray(prefs?.pausedHosts) ? prefs.pausedHosts : [],
    // 5.4.0: avisos de cookies (flag `cookie_notices` e a opção do usuário).
    cookies: cookieConfigOf(prefs, featureFlags().cookie_notices),
  };
}

async function fetchText(url) {
  const response = await net.fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.text();
}

function startServices() {
  downloads = createDownloadManager({
    database,
    downloadsDir,
    emit: (record) => {
      broadcast("agzos:download", record);
      imageActions()?.onDownload(record);
    },
    isPrivateSession: (ses) => ses === privateSession(),
    config: downloadsConfig,
    defaultSession: () => session.defaultSession,
  });
  adblock = createAdblock({
    userDataDir: app.getPath("userData"),
    database,
    fetchText,
    lists: listsFromEnv(process.env.AGZOS_FILTER_LISTS),
    // O adblock conta por webContents.id; a casca conhece o id da guia.
    emitPage: (contentsId, info) => {
      const where = tabOfContents.get(contentsId);
      if (where) send(where.ctx, "agzos:tab-event", { type: "blocked", id: where.id, ...info });
    },
    emitStats: (stats) => broadcast("agzos:adblock-stats", stats),
    onEnginesChanged: resetScriptlets,
  });
  try {
    // Escudo e hibernação já nascem com a configuração salva, antes da primeira aba.
    applyPrefs(database?.loadState().prefs);
  } catch {
    // Sem estado salvo: escudo ligado, nenhum site pausado.
  }
  adblock.start();
  permissions = createPermissions({ database });

  // AGZOS_UPDATE_URL troca o feed (testes); "off" desliga. Fora do pacote (dev, e2e) só
  // verifica com o feed definido, e nunca sozinho.
  const feed = process.env.AGZOS_UPDATE_URL;
  if (feed !== "off" && (app.isPackaged || feed)) {
    updater = createUpdater({
      feedUrl: feed || DEFAULT_FEED,
      currentVersion: app.getVersion(),
      installDir: process.env.AGZOS_UPDATE_INSTALL_DIR || null,
      // Testes: o pacote falso não tem Electron; o instalador roda no Electron atual.
      runner: process.env.AGZOS_UPDATE_INSTALL_DIR ? process.execPath : null,
      workDir: path.join(app.getPath("userData"), "atualizacoes"),
      // Num Windows sem proxy, com as guias navegando, o net.fetch do processo principal
      // devolvia net::ERR_FAILED no latest.json. O fetch do Node é a segunda tentativa; o
      // SHA-256 do manifesto continua conferindo o pacote.
      fetchImpl: async (url, init) => {
        try {
          return await net.fetch(url, init);
        } catch (error) {
          console.log(
            `Agzos: update: net.fetch falhou (${error?.message}); usando o fetch do Node.`,
          );
          return fetch(url, init);
        }
      },
      emit: (state) => broadcast("agzos:update", state),
      quit: () => app.quit(),
      log: (message) => console.log(`Agzos: ${message}`),
    });
    updater.start({ auto: app.isPackaged });
  }
  // 5.0.3: o Electron como runtime de JS do yt-dlp só vale depois da prova (sem bloquear o start).
  if (featureFlags().ytdlp) {
    void ytdlpService.probeRuntime().catch(() => {});
    // 5.1: a fila volta como estava (o que baixava vem pausado) e os "na fila" recomeçam.
    ytdlpQueue.restore();
    void ytdlpQueue.pump();
  }
}

/**
 * A versão em execução fica em meta:appVersion. Se ela subiu desde o último início, o app
 * foi atualizado (automática ou manualmente). Até a 1.5.0 a versão não era gravada: um
 * perfil que já tinha estado conta como atualização vinda de uma versão desconhecida.
 */
function detectUpdate() {
  if (!database) return null;
  const current = app.getVersion();
  let previous = null;
  let hadState = false;
  try {
    previous = database.getMeta("appVersion");
    hadState = "version" in database.loadState();
    if (previous !== current) database.setMeta("appVersion", current);
  } catch (error) {
    console.error("Agzos: não foi possível conferir a versão anterior.", error);
    return null;
  }
  if (typeof previous === "string") {
    return compareVersions(current, previous) > 0 ? { from: previous, to: current } : null;
  }
  return hadState ? { from: null, to: current } : null;
}

function applyPrefs(prefs) {
  applyShieldConfig(prefs);
  hibernateConfig = hibernateConfigOf(prefs, HIBERNATE_OVERRIDE);
  gxControl.configure(prefs);
  castOrigins = castProto.cleanOrigins(prefs?.castOrigins);
  setPasskeyMode(prefs?.passkeys);
}

function openStateDatabase() {
  try {
    database = openDatabase(path.join(app.getPath("userData"), "agzos.db"));
  } catch (error) {
    // Sem banco a casca cai no localStorage (ver persistence/store.ts).
    console.error("Agzos: não foi possível abrir o banco local.", error);
    database = null;
  }
}

// --- 4.8 (Fase 0): flags por bloco e capacidades medidas do runtime. ---

// A sonda roda alguns segundos depois de abrir, para não disputar o início com as janelas.
const CAPABILITY_DELAY_MS = 5000;
// Partição em memória: a sonda nunca toca os cookies nem o cache da sessão padrão.
const CAPABILITY_PARTITION = "agzos-capabilities";
let capabilitiesRun = null;
let buildFlags = null;

function capabilitiesFile() {
  return path.join(app.getPath("userData"), "capabilities.json");
}

/** As capacidades gravadas, se foram medidas neste mesmo Electron/Chromium. */
function savedCapabilities() {
  try {
    const saved = JSON.parse(fs.readFileSync(capabilitiesFile(), "utf8"));
    return saved?.key === versionKey(process.versions) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * WebContents solta, sem janela e sem offscreen: printToPDF e CDP não precisam pintar.
 * Offscreen derrubou o main (SIGSEGV) com a camada dos menus aberta; não voltar a usar.
 */
async function openCapabilityProbe(url) {
  const view = new WebContentsView({
    webPreferences: {
      partition: CAPABILITY_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  view.setBounds({ x: 0, y: 0, width: 800, height: 600 });
  const contents = view.webContents;
  const dispose = () => {
    if (!contents.isDestroyed()) contents.close();
  };
  try {
    await contents.loadURL(url);
  } catch (error) {
    dispose();
    throw error;
  }
  return { contents, dispose };
}

/** Capacidades do runtime: as gravadas se nada mudou; senão mede uma vez e grava. */
function runtimeCapabilities() {
  capabilitiesRun ??= (async () => {
    const saved = savedCapabilities();
    if (saved) return saved;
    const measured = await probeCapabilities({
      open: openCapabilityProbe,
      versions: process.versions,
    });
    fs.writeFileSync(capabilitiesFile(), `${JSON.stringify(measured, null, 2)}\n`);
    return measured;
  })().catch((error) => {
    console.error("Agzos: não foi possível medir as capacidades do runtime.", error?.message);
    capabilitiesRun = null;
    return null;
  });
  return capabilitiesRun;
}

/** Flags do build: `agzosFlags` no package.json que o build-all.sh grava no pacote. */
function packageFlags() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), "package.json"), "utf8"));
    return buildFlagsOf(pkg.agzosFlags);
  } catch {
    return {};
  }
}

function featureFlags() {
  buildFlags ??= packageFlags();
  return resolveFlags({
    build: buildFlags,
    // 5.5.8: camada do CMS (catálogo da conta); a escolha do usuário vence.
    remote: agzosServicesClient?.remoteFlags() ?? {},
    user: database?.getMeta("featureFlags") ?? {},
    // AGZOS_FLAGS só vale fora do pacote (testes e desenvolvimento).
    env: app.isPackaged ? {} : parseFlagList(process.env.AGZOS_FLAGS),
  });
}

// --- Barra de menus do Mac: o lugar de "Preferências…" (⌘,) e de Editar (⌘C/⌘V). ---

/** Comando da casca (commands.ts) na janela em foco; abre uma janela se não houver. */
function runInFocusedWindow(command) {
  const ctx = contexts.get(BrowserWindow.getFocusedWindow()?.webContents.id ?? -1) ?? lastFocused;
  if (!ctx) {
    if (!openSavedWindows()) createWindow();
    return;
  }
  send(ctx, "agzos:tabmenu-action", { action: command, tabId: null });
}

/** Página da guia ativa da janela em foco (Salvar como, Imprimir). */
function focusedPageContents() {
  const ctx = contexts.get(BrowserWindow.getFocusedWindow()?.webContents.id ?? -1) ?? lastFocused;
  return activeViewEntry(ctx)?.view.webContents ?? null;
}

function macMenuTemplate() {
  const command = (label, id, accelerator, extra = {}) => ({
    label,
    ...(accelerator ? { accelerator } : {}),
    ...extra,
    click: () => runInFocusedWindow(id),
  });
  const pageAction = (label, accelerator, work) => ({
    label,
    accelerator,
    click: () => {
      const contents = focusedPageContents();
      if (contents && !contents.isDestroyed()) work(contents);
    },
  });
  return [
    {
      label: "Agzos Browser",
      submenu: [
        { role: "about", label: "Sobre o Agzos Browser" },
        command("Novidades desta versão", "help.whats-new"),
        { type: "separator" },
        command("Configurações…", "settings.open", "Cmd+,"),
        { type: "separator" },
        { role: "services", label: "Serviços" },
        { type: "separator" },
        { role: "hide", label: "Ocultar Agzos Browser" },
        { role: "hideOthers", label: "Ocultar outros" },
        { role: "unhide", label: "Mostrar tudo" },
        { type: "separator" },
        { role: "quit", label: "Sair do Agzos Browser" },
      ],
    },
    {
      label: "Arquivo",
      submenu: [
        command("Nova guia", "tab.new", "Cmd+T"),
        command("Abrir arquivo…", "file.open", "Cmd+O"),
        {
          label: "Nova janela",
          accelerator: "Cmd+N",
          click: () => {
            const ctx = lastFocused;
            if (ctx) send(ctx, "agzos:tabmenu-action", { action: "window.new", tabId: null });
            else createWindow();
          },
        },
        command("Nova guia anônima", "tab.new-private", "Shift+Cmd+N"),
        command("Nova Session Tab", "tab.new-session", "Alt+Cmd+N"),
        command("Reabrir guia fechada", "tab.reopen-closed", "Shift+Cmd+T"),
        { type: "separator" },
        command("Abrir endereço…", "omnibox.focus", "Cmd+L"),
        { type: "separator" },
        command("Fechar guia", "tab.close", "Cmd+W"),
        { role: "close", label: "Fechar janela", accelerator: "Shift+Cmd+W" },
        { type: "separator" },
        pageAction("Salvar página como…", "Cmd+S", (contents) =>
          saveAs(contents, contents.getURL()),
        ),
        pageAction("Imprimir…", "Cmd+P", (contents) => contents.print()),
      ],
    },
    {
      label: "Editar",
      submenu: [
        { role: "undo", label: "Desfazer" },
        { role: "redo", label: "Refazer" },
        { type: "separator" },
        { role: "cut", label: "Recortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Colar" },
        { role: "pasteAndMatchStyle", label: "Colar sem formatação" },
        { role: "delete", label: "Apagar" },
        { role: "selectAll", label: "Selecionar tudo" },
        { type: "separator" },
        command("Buscar na página…", "page.find", "Cmd+F"),
      ],
    },
    {
      label: "Visualizar",
      submenu: [
        command("Recarregar", "tab.reload", "Cmd+R"),
        command("Recarregar ignorando o cache", "tab.reload-hard", "Shift+Cmd+R"),
        { type: "separator" },
        command("Tamanho padrão", "zoom.reset", "Cmd+0"),
        command("Aumentar zoom", "zoom.in", "Cmd+Plus"),
        command("Diminuir zoom", "zoom.out", "Cmd+-"),
        { type: "separator" },
        command("Picture-in-picture", "page.pip", "Shift+Cmd+P"),
        command("Agzos AI", "ai.toggle", "Shift+Cmd+A"),
        command("Terminal", "terminal.toggle", "Alt+Cmd+T"),
        command("Modo leitura", "page.reader", "Alt+Cmd+R"),
        command("Traduzir página", "page.translate"),
        command("Baixar vídeo com yt-dlp", "ytdlp.download"),
        command("Baixar agora (yt-dlp)", "ytdlp.downloadNow"),
        command("Adicionar à fila de downloads", "ytdlp.enqueue"),
        command("Enviar página ao Flix", "flix.sendPage"),
        command("Notas desta página", "notes.toggle", "Shift+Cmd+M"),
        command("Editor de texto", "editor.open"),
        command("Mira de elemento", "page.inspect", "Shift+Cmd+C"),
        command("Ferramentas do desenvolvedor", "devtools.toggle", "Alt+Cmd+I"),
        command("Console JavaScript", "devtools.console", "Alt+Cmd+J"),
        command("Capturar tela…", "page.capture", "Shift+Cmd+S"),
        command("Capturar a página inteira", "page.capture-full", "Alt+Shift+Cmd+F"),
        command("Portas em uso", "ports.open"),
        command("API Scratchpad", "scratchpad.open"),
        command("Mostrar/ocultar barra de favoritos", "bookmarks.toggle-bar", "Shift+Cmd+B"),
        command("Guias na vertical", "tabs.vertical"),
        command("Guias na horizontal", "tabs.horizontal"),
        ...shellUiItems((id, label) => command(label, id)),
        { type: "separator" },
        { role: "togglefullscreen", label: "Tela cheia" },
      ],
    },
    {
      label: "Histórico",
      submenu: [
        command("Voltar", "nav.back", "Cmd+["),
        command("Avançar", "nav.forward", "Cmd+]"),
        { type: "separator" },
        command("Mostrar todo o histórico", "history.open", "Cmd+Y"),
        command("Reabrir guia fechada", "tab.reopen-closed"),
        { type: "separator" },
        // 5.3.0: os mesmos itens do ⋯ › Senhas e preenchimento automático.
        {
          label: "Senhas e preenchimento automático",
          submenu: [
            command("Agzos Key", "key.manager"),
            { type: "separator" },
            command("Métodos de pagamento", "key.cards"),
            command("Endereços e contatos", "key.addresses"),
            command("Documentos de identificação", "key.documents"),
            { type: "separator" },
            command("Configurações de preenchimento", "autofill.settings"),
          ],
        },
      ],
    },
    {
      label: "Favoritos",
      submenu: [
        command("Adicionar aos favoritos", "page.favorite", "Cmd+D"),
        command("Adicionar todas as guias…", "tabs.bookmark-all", "Shift+Cmd+D"),
        { type: "separator" },
        command("Gerenciar favoritos", "bookmarks.manager", "Shift+Cmd+O"),
      ],
    },
    {
      label: "Janela",
      submenu: [
        { role: "minimize", label: "Minimizar" },
        { role: "zoom", label: "Zoom" },
        { type: "separator" },
        command("Próxima guia", "tab.next", "Cmd+Alt+Right"),
        command("Guia anterior", "tab.previous", "Cmd+Alt+Left"),
        command("Mover guia para nova janela", "tab.move-to-window"),
        command("Hibernar outras guias", "tabs.hibernate-others"),
        { type: "separator" },
        command("Downloads", "downloads.toggle", "Cmd+J"),
        { type: "separator" },
        { role: "front", label: "Trazer tudo para a frente" },
      ],
    },
    {
      role: "help",
      label: "Ajuda",
      submenu: [
        command("Novidades desta versão", "help.whats-new"),
        command("Atalhos de teclado", "settings.open"),
        command("Conta Agzos", "account.open"),
        {
          label: "Site do Agzos",
          click: () => void shell.openExternal("https://agzosagency.com.br/"),
        },
      ],
    },
  ];
}

// --- Conta Agzos e contas Google (electron/agzos-account.cjs, google-profiles.cjs) ---
// O token da conta fica só aqui (cifrado); a casca recebe nome, e-mail, plano e a lista
// de perfis. Cada perfil Google é uma partição persistente própria aberta numa janela
// própria (ctx.profile); as guias dela herdam o perfil (tabPartition) e passam pelo
// mesmo pipeline de rede, identidade do Chrome e permissões das outras sessões.
const GOOGLE_SIGNIN_URL =
  "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmyaccount.google.com%2F";
const GOOGLE_LIST_ACCOUNTS_URL =
  "https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard";
// "Trocar conta" com a sessão do Google ativa: o seletor de contas, como no Chrome.
const GOOGLE_ACCOUNT_CHOOSER_URL =
  "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fmyaccount.google.com%2F";
const GOOGLE_ACCOUNT_COOKIE_URL = "https://accounts.google.com";
// O ListAccounts do Chrome é POST com esta Origin (sem ela o Google não manda a lista).
const LIST_ACCOUNTS_ORIGIN = "https://www.google.com";
const NEW_PROFILE_LABEL = "Nova conta Google";
let accountClient = null;
// 5.5.8: catálogo dos Serviços Agzos (electron/agzos-services.cjs); nasce em startAccounts.
let agzosServicesClient = null;
let agzosSyncClient = null;
let profileStore = null;
let accountReady = Promise.resolve();
let splashDone = Promise.resolve();
let pickerOffered = false;
let accountWasLoggedIn = false;
const profileDetectTimers = new Map();
const profileDetectedAt = new Map();
const profileCookieWatch = new Set();
// Motivo da última leitura por perfil ("signed-out" | "read-failed" | null = conta ok).
const profileReadReasons = new Map();
// Contas (e-mails) que a última leitura viu: referência para escolher a conta nova.
const profileAccountsSeen = new Map();
// "Trocar conta" pedido: a próxima leitura forçada (o login novo) escolhe a conta nova.
const profileSwitching = new Set();

/** Página de login do Google falsa dos testes (só fora do pacote, só em 127.0.0.1). */
function testGoogleBase() {
  const base = app.isPackaged ? null : process.env.AGZOS_TEST_GOOGLE_URL;
  return typeof base === "string" && /^http:\/\/127\.0\.0\.1:\d+$/.test(base) ? base : null;
}

function accountService() {
  allowTestKeyring();
  if (accountClient) return accountClient;
  const testUrl = app.isPackaged ? null : process.env.AGZOS_ACCOUNT_URL;
  accountClient = createAgzosAccount({
    userDataDir: app.getPath("userData"),
    safeStorage,
    // Mesmo plano B do updater (4.8.8): net.fetch pode lançar net::ERR_FAILED no Windows.
    fetch: async (url, init) => {
      try {
        return await net.fetch(url, init);
      } catch (error) {
        if (init?.signal?.aborted) throw error;
        console.log(`Agzos: conta: net.fetch falhou (${error?.message}); usando o fetch do Node.`);
        return fetch(url, init);
      }
    },
    baseUrl:
      typeof testUrl === "string" && /^https?:\/\//.test(testUrl) ? testUrl : ACCOUNT_BASE_URL,
    device: `Agzos Browser em ${os.hostname()} (${process.platform})`.slice(0, 120),
    clientVersion: app.getVersion(),
    onChange: () => queueMicrotask(onAccountChanged),
  });
  return accountClient;
}

function agzosSyncService() {
  allowTestKeyring();
  agzosSyncClient ??= createAgzosSync({
    userDataDir: app.getPath("userData"),
    safeStorage,
    account: accountService(),
    getAi: aiService,
    clipboard,
    allowTestKeyring: !app.isPackaged && process.env.AGZOS_TEST_BASIC_KEYRING === "1",
    deviceLabel: `Agzos Browser em ${os.hostname()} (${process.platform})`.slice(0, 120),
  });
  return agzosSyncClient;
}

function accountSnapshot() {
  const state = accountService().state();
  const all = profileStore?.list() ?? [];
  return {
    ...state,
    profiles: state.loggedIn ? all : [],
    lockedProfiles: state.loggedIn ? 0 : all.length,
    profileStatus: profileStatusOf(all),
    pickerOnStart: googleProfiles.pickerPrefOf(database?.getMeta("profilePicker")).showOnStart,
    sync: agzosSyncService().state(),
  };
}

/** Por perfil: se a janela dele está aberta e o motivo da última leitura da conta. */
function profileStatusOf(list) {
  const open = new Set([...contexts.values()].map((ctx) => ctx.profile).filter(Boolean));
  return Object.fromEntries(
    list.map((profile) => [
      profile.id,
      { open: open.has(profile.id), reason: profileReadReasons.get(profile.id) ?? null },
    ]),
  );
}

function broadcastAccount() {
  syncProfileTitles();
  broadcast("agzos:account", accountSnapshot());
}

/** Título da janela de cada perfil segue o nome dele (renomear troca na hora). */
function syncProfileTitles() {
  for (const ctx of contexts.values()) {
    if (!ctx.profile || ctx.window.isDestroyed()) continue;
    const title = googleProfiles.profileWindowTitle(profileStore?.get(ctx.profile)?.label);
    if (ctx.window.getTitle() !== title) ctx.window.setTitle(title);
  }
}

/** Sem login, os perfis travam: as janelas deles fecham (os dados ficam no disco). */
function onAccountChanged() {
  const loggedIn = accountService().isLoggedIn();
  if (accountWasLoggedIn && !loggedIn) closeProfileWindows(() => true);
  accountWasLoggedIn = loggedIn;
  broadcastAccount();
  if (!pwaHost && agzosServicesClient) {
    // Entrar/sair/trocar de conta: a lista muda na hora; o catálogo novo vem em seguida.
    broadcast("agzos:services", agzosServicesClient.list());
    broadcast("agzos:flags", featureFlags());
    if (loggedIn) void agzosServicesClient.refresh();
  }
  if (loggedIn && !pwaHost) {
    void agzosSyncService()
      .accountChanged(accountService().state().email)
      .then(() => agzosSyncService().onAppOpen());
  }
}

function closeProfileWindows(match) {
  const closing = [...contexts.values()].filter((ctx) => ctx.profile && match(ctx.profile));
  if (!closing.length) return;
  // Fechar todas as janelas sairia do app: sobra (ou abre) uma janela do navegador.
  if (closing.length === contexts.size) createWindow({ profile: null });
  for (const ctx of closing) if (!ctx.window.isDestroyed()) ctx.window.close();
}

function openProfileWindow(id, { url = null } = {}) {
  const profile = profileStore?.get(id);
  if (!profile || !accountService().isLoggedIn()) return false;
  profileStore.update(id, { lastUsed: Date.now() });
  const open = [...contexts.values()].find((ctx) => ctx.profile === id);
  if (open) {
    // Uma janela por perfil: a página vira uma guia nova nela, e a janela ganha o foco.
    if (url) send(open, "agzos:open-request", { url });
    if (open.window.isMinimized()) open.window.restore();
    open.window.show();
    open.window.focus();
  } else {
    // Perfil sem conta detectada ainda: abre no login do Google.
    const page = url ?? (profile.email ? null : signInUrl());
    createWindow({
      profile: id,
      session: page
        ? tabSession({ history: [{ title: "Google", url: page, kind: "page" }], index: 0 })
        : null,
    });
  }
  broadcastAccount();
  return true;
}

function signInUrl() {
  const base = testGoogleBase();
  return base ? `${base}/signin` : GOOGLE_SIGNIN_URL;
}

function accountChooserUrl() {
  const base = testGoogleBase();
  return base ? `${base}/AccountChooser` : GOOGLE_ACCOUNT_CHOOSER_URL;
}

/** Depois de navegar no Google (ou mudar um cookie dele), tenta descobrir a conta do perfil. */
function watchProfileTab(ctx, contents) {
  const id = ctx?.profile;
  if (!id) return;
  const base = testGoogleBase();
  contents.on("did-navigate", (_event, url) => {
    if (base ? !url.startsWith(`${base}/`) : !googleProfiles.isGoogleUrl(url)) return;
    scheduleProfileDetect(id, base ? 300 : 2500);
  });
  watchProfileCookies(id, contents.session);
}

/**
 * Login no Google muda os cookies da partição do perfil, também quando o fim do fluxo
 * não é uma navegação que o did-navigate pegue (SPA, redirect por JS). Só os cookies que
 * dizem a conta (SID, __Secure-1PSID, __Secure-3PSID, SAPISID), adição ou remoção,
 * reiniciam a espera de 1,5 s; então lê a conta à força (sem o cache de 60 s). Uma vez
 * por perfil e por execução.
 */
function watchProfileCookies(id, ses) {
  if (profileCookieWatch.has(id) || !ses?.cookies) return;
  profileCookieWatch.add(id);
  ses.cookies.on("changed", (_event, cookie) => {
    if (!googleProfiles.isWatchedCookie(cookie)) return;
    scheduleProfileDetect(id, 1500, { force: true });
  });
}

/** Debounce da leitura da conta do perfil: cada pedido novo reinicia a espera. */
function scheduleProfileDetect(id, delay, options = {}) {
  clearTimeout(profileDetectTimers.get(id));
  const timer = setTimeout(() => {
    profileDetectTimers.delete(id);
    void detectGoogleAccount(id, options);
  }, delay);
  timer.unref?.();
  profileDetectTimers.set(id, timer);
}

/**
 * ListAccounts como o Chrome: POST com Origin (o GET sem ela pode vir vazio). O GET
 * antigo fica de reserva. Devolve as contas e o último status HTTP.
 */
async function listGoogleAccounts(ses, url) {
  let status = 0;
  for (const init of [
    { method: "POST", body: " ", headers: { Origin: LIST_ACCOUNTS_ORIGIN } },
    { method: "GET" },
  ]) {
    // Sem checagem de CORS, como o Chrome (que faz a leitura no processo principal): sem
    // ela, a resposta sem Access-Control-Allow-Origin some com ERR_FAILED.
    const response = await ses.fetch(url, {
      ...init,
      mode: "no-cors",
      credentials: "include",
      cache: "no-store",
    });
    status = response.status;
    if (!response.ok) continue;
    const accounts = googleProfiles.parseListAccounts((await response.text()).slice(0, 200_000));
    if (accounts.length) return { accounts, status };
  }
  return { accounts: [], status };
}

/**
 * Lê (só leitura) a conta logada no perfil pelo ListAccounts do Google, com os cookies
 * da partição do perfil. Sem SID/1PSID o perfil está "signed-out" (e perde e-mail, nome e
 * foto); com sessão e sem conta lida, "read-failed" (um aviso no console, sem corpo nem
 * cookies). Achou: grava e-mail, nome e a foto (recodificada aqui).
 */
async function detectGoogleAccount(id, { force = false } = {}) {
  const profile = profileStore?.get(id);
  const partition = googleProfiles.partitionOf(id);
  if (!profile || !partition) return null;
  const now = Date.now();
  const wait = googleProfiles.readWaitMs({
    force,
    hasEmail: Boolean(profile.email),
    now,
    lastReadAt: profileDetectedAt.get(id) ?? 0,
  });
  if (wait > 0) {
    // Forçada cedo demais: a leitura sai quando o intervalo passar (a troca não se perde).
    if (force) scheduleProfileDetect(id, wait, { force: true });
    return profile;
  }
  profileDetectedAt.set(id, now);
  const ses = session.fromPartition(partition);
  const base = testGoogleBase();
  const cookies = await ses.cookies.get({ url: base ?? GOOGLE_ACCOUNT_COOKIE_URL }).catch(() => []);
  const signedIn = googleProfiles.hasSignedInCookie(cookies);
  let accounts = [];
  let status = null;
  if (signedIn) {
    try {
      ({ accounts, status } = await listGoogleAccounts(
        ses,
        base ? `${base}/ListAccounts` : GOOGLE_LIST_ACCOUNTS_URL,
      ));
    } catch {
      status = "erro";
    }
  }
  const outcome = googleProfiles.readOutcome({ signedIn, accounts });
  if (outcome === "read-failed") {
    console.warn(`Agzos: leitura da conta Google falhou (HTTP ${status}, ${outcome}).`);
  }
  const reason = outcome === "ok" ? null : outcome;
  const reasonChanged = (profileReadReasons.get(id) ?? null) !== reason;
  profileReadReasons.set(id, reason);
  let updated = profile;
  if (outcome === "signed-out") {
    // Saiu da conta Google: o perfil deixa de mostrar e-mail, nome e foto.
    profileAccountsSeen.delete(id);
    if (profile.email || profile.name || profile.avatar) {
      updated = profileStore.update(id, { email: "", name: "", avatar: null });
    }
  } else if (outcome === "ok") {
    // Trocar conta: a leitura forçada (o login novo) escolhe a conta nova, não a atual.
    const switching = force && profileSwitching.has(id);
    const chosen = googleProfiles.chooseAccount({
      accounts,
      current: switching ? "" : profile.email,
      previous: profileAccountsSeen.get(id) ?? [],
    });
    if (switching) profileSwitching.delete(id);
    profileAccountsSeen.set(
      id,
      accounts.map((account) => account.email),
    );
    // Igual ao que já está gravado: nada a gravar (a leitura é repetida).
    const changed = chosen.email !== profile.email || chosen.name !== profile.name;
    const needAvatar = Boolean(chosen.photo) && (changed || !profile.avatar);
    const patch = {};
    if (changed) {
      patch.email = chosen.email;
      patch.name = chosen.name;
      if (
        !profile.label ||
        profile.label === NEW_PROFILE_LABEL ||
        profile.label === profile.email
      ) {
        patch.label = chosen.name || chosen.email;
      }
    }
    if (needAvatar) {
      const avatar = await profileAvatar(ses, chosen.photo);
      if (avatar) patch.avatar = avatar;
    }
    if (Object.keys(patch).length) updated = profileStore.update(id, patch);
  }
  if (updated !== profile || reasonChanged) broadcastAccount();
  return updated;
}

/** Foto da conta: baixada pelo perfil, recodificada em PNG 64×64 (nada remoto na casca). */
async function profileAvatar(ses, url) {
  try {
    const response = await ses.fetch(url.replace(/=s\d+(-c)?$/, "=s96-c"), { cache: "no-store" });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !/^image\//.test(type)) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 512 * 1024) return null;
    const image = nativeImage.createFromBuffer(buffer);
    return image.isEmpty() ? null : image.resize({ width: 64, height: 64 }).toDataURL();
  } catch {
    return null;
  }
}

async function removeProfile(id) {
  const partition = googleProfiles.partitionOf(id);
  if (!partition || !profileStore?.get(id)) return false;
  closeProfileWindows((profile) => profile === id);
  profileStore.remove(id);
  for (const map of [profileReadReasons, profileAccountsSeen, profileDetectedAt]) map.delete(id);
  profileSwitching.delete(id);
  const ses = session.fromPartition(partition);
  await ses.clearStorageData().catch(() => {});
  await ses.clearCache().catch(() => {});
  await ses.clearAuthCache().catch(() => {});
  broadcastAccount();
  return true;
}

/** Pastas de perfis removidos (antes de qualquer sessão deles existir neste início). */
function purgeRemovedProfiles() {
  const pending = profileStore?.pendingPurge() ?? [];
  if (!pending.length) return;
  const dir = path.join(app.getPath("userData"), "Partitions");
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    names = [];
  }
  const done = [...pending];
  for (const name of googleProfiles.purgeDirs(names, pending)) {
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch {
      done.splice(done.indexOf(name.slice(googleProfiles.DIR_PREFIX.length)), 1);
    }
  }
  profileStore.clearPurge(done);
}

/** PNG/JPEG/WebP por assinatura (o servidor já confere; aqui de novo, sem confiar). */
function iconTypeOk(bytes) {
  const b = Buffer.from(bytes);
  return (
    b.length >= 12 &&
    ((b[0] === 0x89 && b.toString("latin1", 1, 4) === "PNG") ||
      (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) ||
      (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP"))
  );
}

/** App instalado do serviço: marcado na instalação ou casado pelo catálogo (manifesto próprio). */
function installedOf(slug) {
  const items = agzosServicesClient?.rawItems() ?? [];
  return pwaStore
    ?.list()
    .find((entry) => entry.agzosService === slug || serviceForApp(items, entry) === slug);
}

function agzosServicesService() {
  if (agzosServicesClient) return agzosServicesClient;
  const ICON_MAX = 256 * 1024;
  agzosServicesClient = createAgzosServices({
    account: accountService(),
    database,
    installed: (slug) => Boolean(installedOf(slug)),
    enabled: () => database?.getMeta("featureFlags")?.agzos_services !== false,
    fetchIcon: async ({ slug, etag }) => {
      const route = `/catalog/icon/${encodeURIComponent(slug)}?v=${encodeURIComponent(etag)}`;
      const result = await accountService().authedRequest("GET", route, {
        reply: "bytes",
        maxBytes: ICON_MAX,
      });
      if (!result?.ok || !result.bytes || result.bytes.length > ICON_MAX) return null;
      if (!iconTypeOk(result.bytes)) return null;
      // Recodifica no main: a casca só recebe o PNG que o nativeImage produziu.
      const image = nativeImage.createFromBuffer(Buffer.from(result.bytes));
      if (image.isEmpty()) return null;
      const { width, height } = image.getSize();
      const resized =
        Math.max(width, height) > 256
          ? image.resize(width >= height ? { width: 256 } : { height: 256 })
          : image;
      return `data:image/png;base64,${resized.toPNG().toString("base64")}`;
    },
    onChange: ({ flags } = {}) => {
      broadcast("agzos:services", agzosServicesClient.list());
      if (flags) broadcast("agzos:flags", featureFlags());
    },
  });
  return agzosServicesClient;
}

/** No início (antes das janelas): lista de perfis, limpeza e conferência da sessão. */
function startAccounts() {
  if (!pwaHost) agzosServicesService();
  profileStore = googleProfiles.createProfileStore({ database });
  purgeRemovedProfiles();
  accountWasLoggedIn = accountService().isLoggedIn();
  const verify = accountService()
    .verify()
    .catch(() => null)
    .then(() => onAccountChanged());
  // Offline o modal do início não espera mais que isso.
  accountReady = Promise.race([verify, new Promise((resolve) => setTimeout(resolve, 5000))]);
}

/** 5.5.8: Serviços Agzos. Só a casca da janela (quadro principal) fala com o catálogo. */
function registerServicesIpc() {
  const shell = (event) =>
    Boolean(
      ctxOfEvent(event) &&
      isAppInterface(event.sender) &&
      event.senderFrame === event.sender.mainFrame,
    );
  const empty = { items: [], notices: [], fetchedAt: null, loggedIn: false };
  // No máximo uma busca de rede a cada 30 s por conta; antes disso devolve a lista atual.
  const throttle = createRefreshThrottle();
  ipcMain.handle("services:list", (event) =>
    shell(event) && agzosServicesClient && featureFlags().agzos_services
      ? agzosServicesClient.list()
      : empty,
  );
  ipcMain.handle("services:refresh", async (event) => {
    if (!shell(event) || !agzosServicesClient || !featureFlags().agzos_services) {
      return { ok: false, error: "unsupported" };
    }
    if (!throttle.allow(accountService().state().email)) {
      return { ok: true, ...agzosServicesClient.list() };
    }
    const result = await agzosServicesClient.refresh();
    return { ...result, ...agzosServicesClient.list() };
  });
  const usable = (event, slug) => {
    if (!shell(event) || !agzosServicesClient || !featureFlags().agzos_services) {
      return { error: "unsupported" };
    }
    if (typeof slug !== "string") return { error: "missing" };
    const item = agzosServicesClient.item(slug);
    if (!item) return { error: "missing" };
    if (item.locked || !item.url) return { error: "locked" };
    return { item };
  };
  ipcMain.handle("services:open", (event, { slug, mode } = {}) => {
    const found = usable(event, slug);
    if (found.error) return { ok: false, error: found.error };
    const { item } = found;
    const ctx = ctxOfEvent(event);
    const how = ["tab", "panel", "pwa"].includes(mode) ? mode : item.openMode;
    if (how === "panel") {
      if (!item.allowPanel) return { ok: false, error: "no-panel" };
      return {
        ok: true,
        panel: { id: `svc-${item.slug}`, name: item.name, url: item.url, icon: item.icon ?? null },
      };
    }
    if (how === "pwa") {
      const record = installedOf(item.slug);
      if (record && openPwaWindow(record.id)) return { ok: true, opened: "pwa" };
      send(ctx, "agzos:open-request", { url: item.url });
      return { ok: true, opened: "tab", installable: true };
    }
    send(ctx, "agzos:open-request", { url: item.url });
    return { ok: true, opened: "tab" };
  });

  ipcMain.handle("services:install", async (event, { slug } = {}) => {
    const found = usable(event, slug);
    if (found.error) return { ok: false, error: found.error };
    const { item } = found;
    const ctx = ctxOfEvent(event);
    try {
      const record = recordFromCatalog(item);
      if (!record) return { ok: false, error: "invalid" };
      const existing = installedOf(item.slug) ?? pwaStore?.get(record.id);
      if (existing && openPwaWindow(existing.id))
        return { ok: true, id: existing.id, opened: true };
      // Site com manifesto próprio segue o caminho da guia (pwa:check / pwa:install).
      if (await pageHasManifest(item.url)) {
        send(ctx, "agzos:open-request", { url: item.url });
        return { ok: true, viaTab: true };
      }
      let image = nativeImage.createFromDataURL(
        typeof item.icon === "string" && item.icon.startsWith("data:image/png") ? item.icon : "",
      );
      if (image.isEmpty()) {
        image = nativeImage.createFromPath(path.join(__dirname, "icons", "icon.png"));
      }
      return await installPwaRecord(ctx, record, image, { agzosService: item.slug });
    } catch (error) {
      console.error("Agzos: serviços: instalar falhou.", error?.message ?? error);
      return { ok: false, error: "failed" };
    }
  });

  ipcMain.handle("services:install-extension", async (event, { slug } = {}) => {
    const found = usable(event, slug);
    if (found.error) return { ok: false, error: found.error };
    if (!extensions) return { ok: false, error: "unsupported" };
    const { item } = found;
    if (item.extensionStoreId) {
      return extensionsChanged(extensions.installFromStore(item.extensionStoreId));
    }
    if (item.extensionCrxUrl) {
      return extensionsChanged(extensions.installFromCrxUrl(item.extensionCrxUrl));
    }
    return { ok: false, error: "no-extension" };
  });
}

/** O HTML inicial do site declara `<link rel="manifest">`? Sem rede ou com erro: não. */
async function pageHasManifest(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 6000);
  try {
    const response = await net.fetch(url, { signal: ac.signal, credentials: "omit" });
    if (!response.ok) return false;
    // Redirecionou para outra origem: o que vale é a do item, então não conta.
    if (response.url && new URL(response.url).origin !== new URL(url).origin) return false;
    const body = await readBodyLimited(response, 256 * 1024, { truncate: true });
    return hasManifestLink(body.toString("utf8"));
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

function registerAccountIpc() {
  const call = (fn) =>
    Promise.resolve()
      .then(fn)
      .catch((error) => {
        console.error("Agzos: conta: erro inesperado.", error?.message ?? error);
        return { ok: false, error: "Algo deu errado. Tente de novo." };
      });
  const withSnapshot = (result) => ({ ...result, account: accountSnapshot() });
  // Secret-bearing sync actions accept messages only from the top frame of a shell window.
  // Page WebContentsViews, side panels, extension popups and other windows do not pass this.
  const syncShell = (event) =>
    Boolean(
      ctxOfEvent(event) &&
      isAppInterface(event.sender) &&
      event.senderFrame === event.sender.mainFrame,
    );
  ipcMain.handle("account:state", () => accountSnapshot());
  ipcMain.handle("account:signup", (_event, payload = {}) =>
    call(async () =>
      withSnapshot(
        await agzosSyncService().runAccountMutation(() => accountService().signup(payload)),
      ),
    ),
  );
  ipcMain.handle("account:login", (_event, payload = {}) =>
    call(async () =>
      withSnapshot(
        await agzosSyncService().runAccountMutation(() => accountService().login(payload)),
      ),
    ),
  );
  ipcMain.handle("account:logout", (_event, { keepKeys = true } = {}) =>
    call(async () =>
      withSnapshot(
        await agzosSyncService().logout(() => accountService().logout(), keepKeys !== false),
      ),
    ),
  );
  ipcMain.handle("account:me", () => call(async () => withSnapshot(await accountService().me())));
  ipcMain.handle("account:recover", (_event, payload = {}) =>
    call(() => accountService().recover(payload)),
  );
  ipcMain.handle("account:change-password", (_event, payload = {}) =>
    call(() => accountService().changePassword(payload)),
  );
  ipcMain.handle("account:regenerate-codes", (_event, payload = {}) =>
    call(() => accountService().regenerateCodes(payload)),
  );
  ipcMain.handle("account:delete", (_event, payload = {}) =>
    call(async () =>
      withSnapshot(
        await agzosSyncService().forgetAfterDelete(() => accountService().deleteAccount(payload)),
      ),
    ),
  );
  ipcMain.handle("account:sync-state", (event) =>
    syncShell(event) ? agzosSyncService().state() : null,
  );
  ipcMain.handle("account:sync-generate", (event) =>
    syncShell(event)
      ? agzosSyncService().generateCode()
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-activate", (event, payload = {}) =>
    syncShell(event)
      ? agzosSyncService().activate(payload.code, { joining: payload.joining === true })
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-now", (event) =>
    syncShell(event) ? agzosSyncService().syncNow() : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-copy-code", (event) =>
    syncShell(event) ? agzosSyncService().copyCode() : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-clear-code-clipboard", (event) => {
    if (!syncShell(event)) return { ok: false };
    agzosSyncService().clearCopiedCode();
    return { ok: true };
  });
  ipcMain.handle("account:sync-display-code", async (event, { password } = {}) => {
    if (!syncShell(event)) return { ok: false, error: "Ação indisponível." };
    const bio = createKeyBiometrics({
      userDataDir: app.getPath("userData"),
      safeStorage,
      systemPreferences,
    });
    const availability = await bio.availability(true);
    if (availability.available) {
      try {
        await bio.verify();
      } catch (error) {
        return {
          ok: false,
          code: error?.code === "bio_cancelled" ? "cancelled" : "authentication",
          error:
            error?.code === "bio_cancelled"
              ? "Autenticação cancelada."
              : "Não foi possível confirmar sua identidade.",
        };
      }
      return agzosSyncService().displayCode();
    }
    if (typeof password !== "string" || !password) return { ok: false, code: "password-required" };
    return agzosSyncService().displayCode(password);
  });
  ipcMain.handle("account:sync-regenerate", (event) =>
    syncShell(event)
      ? agzosSyncService().regenerateCode()
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-lost-code", (event, { password } = {}) =>
    syncShell(event)
      ? agzosSyncService().lostCode(password)
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-devices", (event) =>
    syncShell(event) ? agzosSyncService().devices() : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-revoke-device", (event, { id } = {}) =>
    syncShell(event)
      ? agzosSyncService().revokeDevice(id)
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:sync-account-change", (event, { keepKeys } = {}) =>
    syncShell(event)
      ? agzosSyncService().resolveAccountChange(keepKeys !== false)
      : { ok: false, error: "Ação indisponível." },
  );
  ipcMain.handle("account:services", () => call(() => accountService().services()));
  // Foto de perfil: o arquivo é escolhido aqui, no diálogo; a casca não manda caminho nem bytes.
  ipcMain.handle("account:avatar-change", (event) =>
    call(async () => {
      if (!accountService().isLoggedIn())
        return withSnapshot({ ok: false, error: "Entre na sua conta Agzos primeiro." });
      const ctx = ctxOfEvent(event);
      const picked = await dialog.showOpenDialog(ctx?.window ?? undefined, {
        title: "Escolher a foto de perfil",
        properties: ["openFile"],
        filters: [{ name: "Imagens", extensions: ["png", "jpg", "jpeg"] }],
      });
      const file = picked.canceled ? null : picked.filePaths[0];
      if (!file) return withSnapshot({ ok: false, canceled: true });
      const info = fs.statSync(file);
      if (!info.isFile() || info.size > AVATAR_INPUT_MAX_BYTES) {
        return withSnapshot({ ok: false, error: "Escolha uma imagem de até 10 MB." });
      }
      const image = nativeImage.createFromBuffer(fs.readFileSync(file));
      return withSnapshot(await accountService().changeAvatar(image));
    }),
  );
  ipcMain.handle("account:avatar-remove", () =>
    call(async () => withSnapshot(await accountService().removeAvatar())),
  );
  ipcMain.handle("account:picker-pref", (_event, { showOnStart } = {}) => {
    database?.setMeta("profilePicker", { showOnStart: showOnStart !== false });
    broadcastAccount();
    return accountSnapshot();
  });
  // Perfil desta janela (a casca mostra a cor e o nome no botão da conta).
  ipcMain.handle("account:window-profile", (event) => {
    const id = ctxOfEvent(event)?.profile;
    return id && accountService().isLoggedIn() ? (profileStore?.get(id) ?? null) : null;
  });
  // Modal "Escolha uma conta": uma vez por execução, para a primeira janela que pedir,
  // depois da vinheta e da conferência da sessão.
  ipcMain.handle("account:startup-picker", async (event) => {
    const ctx = ctxOfEvent(event);
    if (!ctx || ctx.profile || pickerOffered) return null;
    pickerOffered = true;
    await Promise.all([splashDone, accountReady]);
    const profiles = profileStore?.list() ?? [];
    const show = googleProfiles.shouldShowPicker({
      loggedIn: accountService().isLoggedIn(),
      profiles,
      pref: database?.getMeta("profilePicker"),
      pwaHost: Boolean(pwaHost),
      env: process.env,
      packaged: app.isPackaged,
    });
    return show ? { profiles } : null;
  });
  ipcMain.handle("profiles:add", (_event, { label } = {}) =>
    call(() => {
      if (!accountService().isLoggedIn())
        return { ok: false, error: "Entre na sua conta Agzos primeiro." };
      const profile = profileStore?.add({ label });
      if (!profile) return { ok: false, error: "Limite de contas Google atingido." };
      openProfileWindow(profile.id, { url: signInUrl() });
      return { ok: true, profile, account: accountSnapshot() };
    }),
  );
  ipcMain.handle("profiles:open", (_event, { id } = {}) =>
    call(() => ({ ok: openProfileWindow(String(id ?? "")) })),
  );
  // Com conta, "Trocar conta" abre o seletor do Google (sessão ativa não pula para o login).
  ipcMain.handle("profiles:signin", (_event, { id } = {}) =>
    call(() => {
      const key = String(id ?? "");
      const switching = Boolean(profileStore?.get(key)?.email);
      const ok = openProfileWindow(key, { url: switching ? accountChooserUrl() : signInUrl() });
      if (ok && switching) profileSwitching.add(key);
      return { ok };
    }),
  );
  ipcMain.handle("profiles:update", (_event, { id, label, color } = {}) =>
    call(() => {
      if (!accountService().isLoggedIn()) return { ok: false };
      const patch = {};
      if (typeof label === "string") patch.label = label;
      if (typeof color === "string") patch.color = color;
      const profile = profileStore?.update(String(id ?? ""), patch);
      broadcastAccount();
      return { ok: Boolean(profile), profile };
    }),
  );
  ipcMain.handle("profiles:remove", (_event, { id } = {}) =>
    call(async () => {
      if (!accountService().isLoggedIn()) return { ok: false };
      return { ok: await removeProfile(String(id ?? "")), account: accountSnapshot() };
    }),
  );
  // "Tentar de novo" do cartão: o motivo (signed-out / read-failed) mostra o texto certo.
  ipcMain.handle("profiles:detect", (_event, { id } = {}) =>
    call(async () => {
      if (!accountService().isLoggedIn()) return { ok: false };
      const key = String(id ?? "");
      const profile = await detectGoogleAccount(key, { force: true });
      return {
        ok: Boolean(profile?.email),
        profile,
        reason: profileReadReasons.get(key) ?? null,
      };
    }),
  );
}

/** Abre as janelas salvas que ainda não estão abertas (início do app, Dock do Mac). */
function openSavedWindows({ safe = false } = {}) {
  const open = new Set([...contexts.values()].map((ctx) => ctx.key));
  const records = (windowStore?.list() ?? []).filter((record) => !open.has(record.key));
  for (const record of records) {
    createWindow({ record: safe ? { ...record, session: safeSession(record.session) } : record });
  }
  return records.length;
}

app.whenReady().then(() => {
  if (pwaHost) {
    startPwaHost();
    return;
  }
  // Abertura (vinheta do logo): só no início normal do navegador; nunca segura a janela.
  const splashScreen = splash.shouldShowSplash({ env: process.env, argv: process.argv, pwaHost })
    ? splash.openSplash({
        BrowserWindow,
        icon: process.platform === "darwin" ? undefined : path.join(__dirname, "icons", "icon.png"),
      })
    : null;
  // Mac: barra de menus completa (Editar é o que faz ⌘C/⌘V funcionarem nos campos).
  // Windows e Linux: sem barra; o "⋯" da casca faz esse papel.
  if (process.platform === "darwin") {
    Menu.setApplicationMenu(Menu.buildFromTemplate(macMenuTemplate()));
    app.setAboutPanelOptions({
      applicationName: "Agzos Browser",
      applicationVersion: app.getVersion(),
      copyright: "Agzos",
    });
  } else if (!isDevelopment) Menu.setApplicationMenu(null);

  openStateDatabase();
  updatedFrom = detectUpdate();
  // Saída dos painéis: a anterior explica um login pedido de novo; esta começa "suja" até
  // os painéis descarregarem ao sair.
  previousPanelExit = database?.getMeta("sidePanelExit") ?? null;
  database?.setMeta("sidePanelExit", { clean: false, at: Date.now(), apps: [] });
  // Cookies e storage em disco de tempos em tempos (uma queda não leva a sessão junto).
  setInterval(() => {
    if (![...contexts.values()].some((ctx) => ctx.sidePanels.size)) return;
    try {
      session.defaultSession.flushStorageData();
    } catch {
      // Sessão ainda não pronta.
    }
  }, 60_000).unref();
  if (database) {
    windowStore = createWindowStore({ database });
    const previous = windowStore.beginRun();
    // 5.3: as Session Tabs guardadas em "Sessões salvas" também ficam.
    let savedSessions = [];
    try {
      savedSessions = focusTools.savedSessionRecords(database.loadState().savedSessions);
    } catch {
      savedSessions = [];
    }
    removeOrphanSessionPartitions([...windowStore.load(), ...savedSessions]);
    startup = { ...previous, restoredWindows: 0 };
    // Passado um minuto aberto, um crash não é mais "logo ao abrir".
    setTimeout(
      () => windowStore?.markStable(),
      Number(process.env.AGZOS_STABLE_AFTER_MS) || STABLE_AFTER_MS,
    ).unref();
  }
  // Conta Agzos e perfis Google antes das janelas (pastas de perfis removidos somem aqui).
  startAccounts();
  startServices();
  registerIpc();
  registerAccountIpc();
  registerServicesIpc();
  // 4.7: tema "Auto" das páginas segue o claro/escuro do sistema.
  nativeTheme.on("updated", () => reapplyPageTheme());
  startExtensions();
  startWidevine();
  pwaStore = createPwaStore({ database });
  // Atalho de um PWA instalado: só a janela do app (as janelas do navegador continuam
  // salvas para a próxima vez que o navegador abrir).
  const launchPwa = pwaArgOf(process.argv);
  if (launchPwa && openPwaWindow(launchPwa)) {
    startup.restoredWindows = 0;
  } else {
    // Modo seguro vale só para a restauração do início (não para o Dock do Mac depois).
    startup.restoredWindows = openSavedWindows({ safe: startup.early });
    if (!contexts.size) createWindow();
  }
  startup = { ...startup, early: startup.early && startup.restoredWindows > 0 };
  splashScreen?.follow([...contexts.values()][0]?.window ?? null);
  // O modal "Escolha uma conta" só aparece depois que a vinheta some.
  if (splashScreen?.closed) splashDone = splashScreen.closed;
  setTimeout(
    () => void runtimeCapabilities(),
    Number(process.env.AGZOS_CAPABILITY_DELAY_MS) || CAPABILITY_DELAY_MS,
  ).unref();
  if (!launchPwa) {
    openSystemFiles([...pendingSystemFiles, ...filesOfArgv(process.argv)]);
    pendingSystemFiles.length = 0;
    // 5.0.1: links http(s) do "Abrir com" (Windows e Linux) e os guardados do open-url (Mac).
    openSystemLinks([...pendingSystemUrls, ...urlsOfArgv(process.argv)]);
    pendingSystemUrls.length = 0;
  }
  // Navegador aberto por um link do app de um PWA (4.8.3): vai para uma guia quando a
  // casca carregar.
  const startLink = launchPwa ? null : openArgOf(process.argv);
  const firstCtx = [...contexts.values()][0];
  if (startLink && firstCtx) {
    firstCtx.window.webContents.once("did-finish-load", () =>
      setTimeout(() => send(firstCtx, "agzos:open-request", { url: startLink }), 800),
    );
  }
  // Windows instalado: versão em "Programas e Recursos" depois do OTA.
  setTimeout(() => syncWindowsInstall(), 5000).unref();
  // 5.3: registro completo de navegador (lista "Selecione um aplicativo" e Apps padrão).
  setTimeout(() => syncWindowsDefaultBrowser(), 7000).unref();
  // Linux instalado: "Abrir com" do gerenciador de arquivos (5.0.1).
  setTimeout(() => syncLinuxDesktopEntry(), 5000).unref();
  // Apps de PWA no Mac montados por outra versão: refeitos depois do início.
  if (agzosAppBundle) setTimeout(() => void refreshMacPwaApps(), 4000).unref();
  setInterval(
    () => void checkHibernation(),
    Number(process.env.AGZOS_HIBERNATE_CHECK_MS) || CHECK_INTERVAL_MS,
  ).unref();
  // Segunda execução (atalho de PWA, ícone do app clicado de novo): vem para esta.
  handleSecondInstance = (argv, workingDirectory) => {
    // Link que o app de um PWA mandou para o navegador (4.8.3).
    const link = openArgOf(argv);
    if (link) {
      openInBrowser(link);
      return;
    }
    const id = pwaArgOf(argv);
    // O id veio do atalho: o usuário quer o app do PWA. Se não der para abrir, avisamos
    // em vez de cair no navegador — cair ali é indistinguível de "o PWA abriu numa aba".
    if (id) {
      if (openPwaWindow(id)) return;
      console.error(`Agzos: atalho de PWA ${id} sem app salvo; a janela do app não abriu.`);
    }
    // "Abrir com" de um link ou arquivo (5.0.1): cada um numa guia da janela em foco.
    const urls = urlsOfArgv(argv);
    const files = filesOfArgv(argv, { cwd: workingDirectory });
    if (urls.length || files.length) {
      openSystemLinks(urls);
      openSystemFiles(files);
      return;
    }
    const ctx = lastFocused ?? [...contexts.values()][0] ?? null;
    if (ctx && !ctx.window.isDestroyed()) {
      if (ctx.window.isMinimized()) ctx.window.restore();
      ctx.window.show();
      ctx.window.focus();
    } else if (!openSavedWindows()) createWindow();
  };
  for (const [pendingArgv, pendingCwd] of pendingSecondInstances.splice(0)) {
    handleSecondInstance(pendingArgv, pendingCwd);
  }
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0 && !openSavedWindows()) createWindow();
  });
});

// Certificado inválido: a página falha com a tela de erro da casca, que oferece continuar.
app.on("certificate-error", (event, contents, url, error, certificate, callback, isMainFrame) => {
  const key = certificateKey(url, certificate?.fingerprint);
  if (key && allowedCertificates.has(key)) {
    event.preventDefault();
    callback(true);
    return;
  }
  if (isMainFrame && key && contents && tabOfContents.has(contents.id)) {
    lastCertificateError.set(contents.id, key);
  }
  callback(false);
});

// 5.6.2: login HTTP (401/407). Sem preventDefault o Electron cancela o pedido.
const answerHttpLogin = httpAuth.createHttpAuth({ ask: askHttpLogin });
app.on("login", (event, contents, details, authInfo, callback) => {
  if (isWatchContents(contents)) return;
  answerHttpLogin(event, contents, details, authInfo, callback);
});

let releasingPanels = null;
app.on("before-quit", (event) => {
  // Primeiro os painéis descarregam e o storage grava; depois a saída segue de novo.
  if (anyUnreleasedPanels()) {
    event.preventDefault();
    releasingPanels ??= releaseSidePanels([...contexts.values()]).finally(() => app.quit());
    return;
  }
  quitting = true;
  terminals?.killAll();
  pageWatchService?.stop();
  destroyWatchView();
  // 5.1: a fila do yt-dlp grava o estado (o que baixava volta pausado) antes de cancelar o resto.
  ytdlpQueue.flush();
  ytdlpService.prepareQuit();
  downloads?.cancelAll();
  updater?.stop();
  // Atualização já baixada entra ao fechar (como no Chrome); abre na versão nova.
  try {
    updater?.installOnQuit();
  } catch (error) {
    console.error("Agzos: não foi possível instalar a atualização.", error);
  }
});

app.on("will-quit", () => {
  agzosServicesClient?.stop();
  // 4.5: nenhum túnel sobrevive ao app.
  tunnels.stopAll();
  // 6.0: some o controle; o que já toca no aparelho continua.
  castService.shutdown();
  // 5.0: nenhum yt-dlp sobrevive ao app (cancela os downloads em andamento).
  ytdlpService.stopAll();
  // 4.7: temporários do PDF Tools não sobrevivem ao app.
  pdfTools?.cleanupStale();
  // Saída normal: janelas gravadas e o marcador de execução sai.
  try {
    windowStore?.endRun();
  } catch (error) {
    console.error("Agzos: não foi possível gravar as janelas.", error);
  }
  adblock?.close();
  database?.close();
  database = null;
});

app.on("window-all-closed", () => {
  // O app de um PWA fecha junto com a janela dele (como os apps do Chrome).
  if (pwaHost || process.platform !== "darwin") app.quit();
});
