// 5.5 (bloco V, flag volume_boost): volume por guia de 0 % a 600 %, como o Volume Master.
// O nível é da guia (chave dada pelo main: janela + id da guia, ou a página do PWA), então
// sobrevive a navegar, recarregar e voltar da hibernação (o webContents novo pega a mesma
// chave). "Lembrar neste site" grava o nível na meta `volumeSites` (nunca de guia anônima).
// O script roda só no mundo isolado 4141 (electron/volume-page.cjs); as regras puras ficam
// em electron/volume-rules.cjs.

const { VOLUME_REPORT_SOURCE, VOLUME_WORLD, volumeSource } = require("./volume-page.cjs");
const rules = require("./volume-rules.cjs");

const RUN_TIMEOUT_MS = 3000;
const SITES_META = "volumeSites";

/**
 * - `enabled()`: flag volume_boost;
 * - `keyOf(contents)`: chave do estado (null = não é guia nem PWA);
 * - `isPrivate(contents)`: guia anônima (não grava site);
 * - `getMeta(key)` / `setMeta(key, value)`: meta do banco;
 * - `notify(contents)`: o nível, o som ou o relatório mudou (a casca atualiza);
 * - `run(contents, code, gesture)`: executa no mundo isolado (troca nos testes).
 */
function createVolumeService({
  enabled,
  keyOf,
  isPrivate = () => false,
  getMeta = () => null,
  setMeta = () => {},
  notify = () => {},
  run = (contents, code, gesture) =>
    contents.executeJavaScriptInIsolatedWorld(VOLUME_WORLD, [{ code }], gesture),
}) {
  // chave → { level, site }
  const states = new Map();
  // webContents.id → { contents, playing, report, installed }
  const live = new Map();
  let sitesCache = null;

  const sites = () => {
    if (sitesCache === null) {
      try {
        sitesCache = rules.parseSites(getMeta(SITES_META));
      } catch {
        sitesCache = {};
      }
    }
    return sitesCache;
  };
  const saveSites = (next) => {
    sitesCache = next;
    try {
      setMeta(SITES_META, next);
    } catch {
      // Sem banco: fica só nesta sessão.
    }
  };

  const alive = (contents) => Boolean(contents) && !contents.isDestroyed();
  const stateOf = (contents) => {
    const key = alive(contents) ? keyOf(contents) : null;
    if (key === null || key === undefined) return null;
    let state = states.get(key);
    if (!state) {
      state = rules.stateAfterNavigate(null, rules.siteOfUrl(contents.getURL()), sites());
      states.set(key, state);
    }
    return state;
  };
  const liveOf = (contents) => {
    let entry = live.get(contents.id);
    if (!entry) {
      entry = { contents, playing: false, report: null, installed: false };
      live.set(contents.id, entry);
    }
    return entry;
  };

  async function runIn(contents, code, gesture) {
    let timer = null;
    try {
      return await Promise.race([
        run(contents, code, gesture),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), RUN_TIMEOUT_MS);
        }),
      ]);
    } catch {
      // Página carregando, fechada ou sem documento: aplica de novo no próximo dom-ready.
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Aplica o nível da guia na página. Em 100 % sem script instalado, não injeta nada. */
  async function apply(contents, { gesture = false } = {}) {
    if (!enabled() || !alive(contents)) return null;
    const state = stateOf(contents);
    if (!state) return null;
    const entry = liveOf(contents);
    if (state.level === rules.DEFAULT_LEVEL && !entry.installed) return null;
    const result = await runIn(contents, volumeSource(state.level), gesture);
    if (!alive(contents)) return null;
    const report = rules.cleanReport(result);
    if (report) {
      entry.installed = true;
      entry.report = report;
    }
    notify(contents);
    return report;
  }

  async function refresh(contents) {
    if (!enabled() || !alive(contents)) return null;
    const entry = liveOf(contents);
    if (!entry.installed) return null;
    const report = rules.cleanReport(await runIn(contents, VOLUME_REPORT_SOURCE, false));
    if (report && alive(contents)) entry.report = report;
    return entry.report;
  }

  /** Liga os eventos de um webContents (guia ou página de PWA). */
  function attach(contents) {
    if (!alive(contents)) return;
    liveOf(contents);
    contents.on("did-navigate", (_event, url) => {
      const entry = liveOf(contents);
      entry.installed = false;
      entry.report = null;
      const key = keyOf(contents);
      if (key === null || key === undefined) return;
      states.set(key, rules.stateAfterNavigate(states.get(key), rules.siteOfUrl(url), sites()));
      notify(contents);
    });
    // Documento novo: o script do documento anterior foi junto.
    contents.on("dom-ready", () => void apply(contents));
    contents.on("media-started-playing", () => {
      liveOf(contents).playing = true;
      // Mídia nova (iframe, elemento criado depois): o controlador confere de novo.
      if (stateOf(contents)?.level !== rules.DEFAULT_LEVEL) void apply(contents);
      else notify(contents);
    });
    contents.on("media-paused", () => {
      liveOf(contents).playing = contents.isCurrentlyAudible();
      notify(contents);
    });
    contents.on("audio-state-changed", () => notify(contents));
    contents.once("destroyed", () => live.delete(contents.id));
  }

  /** Muda o nível da guia (do painel ou do atalho). */
  async function setLevel(contents, value) {
    const level = rules.cleanLevel(value);
    const state = stateOf(contents);
    if (level === null || !state || !enabled()) return null;
    state.level = level;
    if (state.site && !isPrivate(contents)) saveSites(rules.withSite(sites(), state.site, level));
    if (level === rules.DEFAULT_LEVEL && state.site) state.site = null;
    // Gesto do usuário: o AudioContext pode começar a tocar.
    const report = await apply(contents, { gesture: true });
    notify(contents);
    return report;
  }

  /** Lembra o nível no site da guia (ou esquece). Guia anônima não grava. */
  function remember(contents, on) {
    const state = stateOf(contents);
    if (!state || !enabled() || isPrivate(contents)) return false;
    const host = rules.siteOfUrl(contents.getURL());
    if (!host) return false;
    if (on && state.level !== rules.DEFAULT_LEVEL) {
      saveSites(rules.withSite(sites(), host, state.level));
      state.site = host;
    } else {
      saveSites(rules.withSite(sites(), host, null));
      state.site = null;
    }
    notify(contents);
    return true;
  }

  /** Resumo para a casca (só números, texto curto e booleanos). */
  function info(contents) {
    if (!alive(contents)) return null;
    const state = stateOf(contents);
    if (!state) return null;
    const entry = liveOf(contents);
    const host = rules.siteOfUrl(contents.getURL());
    return {
      contentsId: contents.id,
      level: state.level,
      remembered: Boolean(state.site),
      canRemember: Boolean(host) && !isPrivate(contents),
      host: host ?? "",
      muted: contents.isAudioMuted(),
      audible: entry.playing || contents.isCurrentlyAudible(),
      media: entry.report?.media ?? 0,
      boosted: entry.report?.boosted ?? 0,
      limited: entry.report?.limited ?? 0,
    };
  }

  /** webContents tocando som (ou com mídia tocando e o som desligado). */
  function playingContents() {
    const out = [];
    for (const entry of live.values()) {
      const { contents } = entry;
      if (!alive(contents)) continue;
      if (entry.playing || contents.isCurrentlyAudible()) out.push(contents);
    }
    return out;
  }

  return {
    attach,
    apply,
    refresh,
    setLevel,
    remember,
    info,
    playingContents,
    levelOfKey: (key) => states.get(key)?.level ?? rules.DEFAULT_LEVEL,
    forget: (key) => states.delete(key),
    /** Esquece as guias de uma janela fechada (chaves que começam com `prefix`). */
    forgetPrefix: (prefix) => {
      for (const key of [...states.keys()]) if (key.startsWith(prefix)) states.delete(key);
    },
    /** Guia movida entre janelas: tira o estado da chave antiga e põe na nova. */
    take: (key) => {
      const state = states.get(key) ?? null;
      states.delete(key);
      return state;
    },
    put: (key, state) => {
      const level = rules.cleanLevel(state?.level);
      if (level === null) return;
      states.set(key, { level, site: typeof state.site === "string" ? state.site : null });
    },
  };
}

module.exports = { createVolumeService, SITES_META };
