// 5.5 (bloco V): volume por guia de 0 % a 600 %, lado da página. Roda só no mundo isolado
// 4141 (o DOM é o mesmo da página; nenhum script entra no mundo dela). O controlador fica
// guardado no `window` do mundo isolado, que a página não enxerga, e dura o documento.
//
// Como aplica:
// - acima de 100 % (ou abaixo, quando dá) o <video>/<audio> passa por um AudioContext com
//   GainNode (createMediaElementSource), um contexto por documento;
// - só entra no grafo com o contexto já tocando ("running"): num contexto suspenso a mídia
//   ficaria muda;
// - mídia de outra origem sem CORS sai muda do createMediaElementSource (o Chromium zera as
//   amostras): essa não entra no grafo, fica no `element.volume` (até 100 %) e o relatório
//   conta como "limitada" para a casca avisar;
// - elementos novos (MutationObserver), iframes da mesma origem e shadow roots abertos
//   também entram; iframes de outra origem (outro processo) ficam de fora.

const VOLUME_WORLD = 4141;
const VOLUME_KEY = "__agzosVolume4141";

/**
 * Controlador da página. Não pode usar nada de fora da função: vai para a página como texto
 * (`volumeController.toString()`). Devolve o controlador já instalado, se houver.
 */
function volumeController(win, key) {
  if (win[key]) return win[key];
  const SHADOW_SCAN_LIMIT = 20000;
  const FIGHT_LIMIT = 6;
  const FIGHT_WINDOW_MS = 2000;
  const RESUME_TIMEOUT_MS = 800;
  // Elemento → estado; documento → estado do documento (contexto de áudio e observador).
  const entries = new Map();
  const docs = new Map();
  let level = 100;

  const isMedia = (node) =>
    Boolean(node) &&
    node.nodeType === 1 &&
    (node.localName === "video" || node.localName === "audio");
  const clamp01 = (value) => Math.max(0, Math.min(1, value));
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function docState(doc) {
    let state = docs.get(doc);
    if (state) return state;
    state = { doc, audio: null, failed: false, roots: new Set() };
    docs.set(doc, state);
    const view = doc.defaultView;
    try {
      const Observer = (view && view.MutationObserver) || win.MutationObserver;
      state.observer = new Observer((records) => {
        if (level === 100 && !hasRouted()) return;
        for (const record of records) {
          for (const node of record.addedNodes) found(node);
        }
      });
      observe(state, doc);
    } catch {
      state.observer = null;
    }
    // Mídia que começa a tocar ou troca de fonte: confere de novo (a fonte pode ser nova).
    const recheck = (event) => {
      const target = event.target;
      if (!isMedia(target)) return;
      if (level === 100 && !entries.get(target)?.routed) return;
      track(target);
    };
    for (const type of ["play", "loadedmetadata", "loadstart"]) {
      try {
        doc.addEventListener(type, recheck, true);
      } catch {
        // Documento sem eventos (já descarregado).
      }
    }
    return state;
  }

  function observe(state, root) {
    if (!state.observer || state.roots.has(root)) return;
    state.roots.add(root);
    try {
      state.observer.observe(root, { childList: true, subtree: true });
    } catch {
      // Raiz que não aceita observador.
    }
  }

  const hasRouted = () => {
    for (const entry of entries.values()) if (entry.routed) return true;
    return false;
  };

  function found(node) {
    if (!node || node.nodeType !== 1) return;
    if (isMedia(node)) track(node);
    if (node.localName === "iframe" || node.localName === "frame") hookFrame(node);
    if (typeof node.querySelectorAll !== "function") return;
    for (const media of node.querySelectorAll("video, audio")) track(media);
    for (const frame of node.querySelectorAll("iframe, frame")) hookFrame(frame);
  }

  /** iframe da mesma origem: o documento dele entra (agora e a cada carga). */
  function hookFrame(frame) {
    if (!frame.__agzosVolumeHooked) {
      try {
        Object.defineProperty(frame, "__agzosVolumeHooked", { value: true });
        frame.addEventListener("load", () => {
          if (level !== 100 || hasRouted()) scanFrame(frame);
        });
      } catch {
        // Elemento congelado: só a varredura de agora.
      }
    }
    scanFrame(frame);
  }

  function scanFrame(frame) {
    let doc = null;
    try {
      doc = frame.contentDocument;
    } catch {
      doc = null;
    }
    if (doc) scanDoc(doc);
  }

  function scanDoc(doc) {
    const state = docState(doc);
    found(doc.documentElement);
    // Shadow roots abertos (players em componentes): varredura limitada.
    let seen = 0;
    const walk = (root) => {
      for (const element of root.querySelectorAll("*")) {
        if (++seen > SHADOW_SCAN_LIMIT) return;
        const shadow = element.shadowRoot;
        if (!shadow) continue;
        observe(state, shadow);
        for (const media of shadow.querySelectorAll("video, audio")) track(media);
        for (const frame of shadow.querySelectorAll("iframe, frame")) hookFrame(frame);
        walk(shadow);
      }
    };
    try {
      walk(doc);
    } catch {
      // DOM mudou no meio: a próxima varredura pega.
    }
  }

  /**
   * A mídia toca mudo se passar pelo grafo? true = outra origem sem CORS; false = pode;
   * null = fonte ainda desconhecida (confere de novo no loadstart/loadedmetadata/play).
   */
  function tainted(element) {
    if (element.srcObject) return false;
    let src = element.currentSrc || element.getAttribute("src") || "";
    if (!src) {
      const source = element.querySelector("source[src]");
      if (!source) return null;
      src = source.getAttribute("src") || "";
      if (!src) return null;
    }
    const doc = element.ownerDocument;
    let url;
    try {
      url = new URL(src, doc.baseURI);
    } catch {
      return true;
    }
    if (url.protocol === "data:") return false;
    let origin = "";
    try {
      origin = doc.defaultView.location.origin;
    } catch {
      origin = "";
    }
    if (url.protocol === "blob:") {
      try {
        return new URL(url.pathname).origin !== origin;
      } catch {
        return false;
      }
    }
    if (origin && origin !== "null" && url.origin === origin) return false;
    // Outra origem: só com CORS (atributo crossorigin; sem CORS a mídia nem carrega).
    return element.crossOrigin === null || element.crossOrigin === undefined;
  }

  function track(element) {
    let entry = entries.get(element);
    if (!entry) {
      entry = {
        element,
        base: clamp01(Number(element.volume) || 0),
        ours: 0,
        touched: false,
        routed: false,
        gain: null,
        blocked: false,
        failed: false,
        noContext: false,
        fights: [],
        gaveUp: false,
        routing: null,
      };
      entries.set(element, entry);
      element.addEventListener("volumechange", () => onVolumeChange(entry));
    }
    applyEntry(entry);
    return entry;
  }

  function setVolume(entry, value) {
    const target = clamp01(value);
    entry.touched = Math.abs(target - entry.base) > 0.0005;
    if (Math.abs(Number(entry.element.volume) - target) <= 0.0005) return;
    entry.ours += 1;
    try {
      entry.element.volume = target;
    } catch {
      entry.ours -= 1;
    }
  }

  /** Volume da própria mídia, até 100 % (sem grafo ou enquanto o grafo não está pronto). */
  function fallback(entry) {
    if (entry.gaveUp) return;
    setVolume(entry, entry.base * Math.min(1, level / 100));
  }

  function restoreVolume(entry) {
    if (entry.touched) setVolume(entry, entry.base);
    entry.touched = false;
  }

  /** O site mudou o volume: vira a nova base. Se ele brigar com o nosso, a gente cede. */
  function onVolumeChange(entry) {
    if (entry.ours > 0) {
      entry.ours -= 1;
      return;
    }
    const current = clamp01(Number(entry.element.volume) || 0);
    if (!entry.touched || entry.routed) {
      entry.base = current;
      return;
    }
    // O valor que o site pôs é o volume que ele quer; a guia aplica o nível por cima.
    entry.base = current;
    const now = Date.now();
    entry.fights = entry.fights.filter((at) => now - at < FIGHT_WINDOW_MS);
    entry.fights.push(now);
    if (entry.fights.length > FIGHT_LIMIT) {
      entry.gaveUp = true;
      entry.touched = false;
      return;
    }
    fallback(entry);
  }

  async function audioOf(state) {
    if (state.failed) return null;
    const view = state.doc.defaultView;
    const Context = view && (view.AudioContext || view.webkitAudioContext);
    if (!Context) {
      state.failed = true;
      return null;
    }
    if (!state.audio) {
      try {
        state.audio = new Context();
      } catch {
        state.failed = true;
        return null;
      }
    }
    if (state.audio.state !== "running") {
      try {
        await Promise.race([state.audio.resume(), wait(RESUME_TIMEOUT_MS)]);
      } catch {
        // Sem ativação: tenta de novo na próxima mudança.
      }
    }
    return state.audio.state === "running" ? state.audio : null;
  }

  async function route(entry) {
    const state = docState(entry.element.ownerDocument);
    const audio = await audioOf(state);
    // Confere de novo: a fonte pode ter mudado enquanto o contexto ligava.
    if (entry.routed) return true;
    entry.noContext = !audio;
    if (!audio || tainted(entry.element) !== false) return false;
    try {
      const source = audio.createMediaElementSource(entry.element);
      const gain = audio.createGain();
      gain.gain.value = level / 100;
      source.connect(gain);
      gain.connect(audio.destination);
      entry.gain = gain;
      entry.routed = true;
      restoreVolume(entry);
      return true;
    } catch {
      // O próprio site já ligou o elemento a um grafo dele: fica no volume da mídia.
      entry.failed = true;
      return false;
    }
  }

  function applyEntry(entry) {
    if (entry.routed) {
      try {
        entry.gain.gain.value = level / 100;
      } catch {
        // Contexto fechado.
      }
      restoreVolume(entry);
      return null;
    }
    if (level === 100) {
      restoreVolume(entry);
      return null;
    }
    const taint = tainted(entry.element);
    entry.blocked = taint === true;
    if (taint !== false || entry.failed) {
      fallback(entry);
      return null;
    }
    // Enquanto o contexto liga, a mídia já segue o volume possível (até 100 %).
    fallback(entry);
    if (!entry.routing) {
      entry.routing = route(entry)
        .then((ok) => {
          if (!ok) fallback(entry);
          else applyEntry(entry);
        })
        .finally(() => {
          entry.routing = null;
        });
    }
    return entry.routing;
  }

  function report() {
    let media = 0;
    let boosted = 0;
    let limited = 0;
    let playing = 0;
    for (const [element, entry] of entries) {
      if (!element.isConnected) continue;
      media += 1;
      if (!element.paused) playing += 1;
      if (entry.routed) boosted += 1;
      else if (level > 100 && (entry.blocked || entry.failed || entry.noContext)) {
        limited += 1;
      }
    }
    return { level, media, boosted, limited, playing };
  }

  async function set(next) {
    const value = Number(next);
    level = Number.isFinite(value) ? Math.max(0, Math.min(600, Math.round(value))) : 100;
    scanDoc(win.document);
    const pending = [];
    for (const entry of entries.values()) {
      const routing = applyEntry(entry);
      if (routing) pending.push(routing);
    }
    if (pending.length) await Promise.race([Promise.all(pending), wait(RESUME_TIMEOUT_MS + 400)]);
    return report();
  }

  const api = Object.freeze({ set, report });
  Object.defineProperty(win, key, { value: api });
  return api;
}

/** Texto que aplica o nível (0 a 600) na página e devolve o relatório. */
function volumeSource(level) {
  const value = Number.isFinite(level) ? Math.max(0, Math.min(600, Math.round(level))) : 100;
  return `(${volumeController.toString()})(window, ${JSON.stringify(VOLUME_KEY)}).set(${value})`;
}

/** Relatório sem mexer em nada (null quando o controlador não está na página). */
const VOLUME_REPORT_SOURCE = `(window[${JSON.stringify(VOLUME_KEY)}] ? window[${JSON.stringify(VOLUME_KEY)}].report() : null)`;

module.exports = {
  VOLUME_WORLD,
  VOLUME_KEY,
  VOLUME_REPORT_SOURCE,
  volumeController,
  volumeSource,
};
