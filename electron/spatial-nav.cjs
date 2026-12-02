// Navegação espacial (5.4.0, flag `spatial_nav`), como no Vivaldi: Shift+setas (ou o combo
// de prefs.features.shortcuts) leva o foco ao link/controle visível mais próximo naquela
// direção; Enter abre, Shift+Enter abre o link numa guia nova, Esc sai.
//
// - O page-preload (quadro de cima das guias) só detecta a tecla: ele vê o campo editável
//   na hora e deixa Shift+setas com o campo (seleção de texto). Manda `agzos:spatial`.
// - Aqui o main confere quem pediu e roda o script no mundo isolado 4139: DOM da página,
//   mas sem nada no mundo da página. O destaque é montado com createElement e estilos
//   CSSOM (`!important`), nunca HTML em texto, e some ao sair.
// - A escolha do vizinho é pura (`pickNeighbor`, electron/spatial-geometry.cjs), testada em
//   src/features/browser/spatial-nav.test.ts e levada ao script como fonte.

const { pickNeighbor, entryIndex } = require("./spatial-geometry.cjs");

const SPATIAL_WORLD = 4139;

const DIRECTIONS = ["left", "right", "up", "down"];
const DEFAULT_COMBOS = Object.freeze({
  left: "shift+arrowleft",
  right: "shift+arrowright",
  up: "shift+arrowup",
  down: "shift+arrowdown",
});
const COMBO_RE =
  /^(?:(?:mod|alt|shift)\+){1,3}(?:[a-z0-9]|f(?:[1-9]|1[0-2])|arrow(?:left|right|up|down)|[[\];',./`=-])$/;

/** Combos das quatro direções vindos da casca; inválido volta ao padrão, "" desliga. */
function cleanSpatialCombos(value) {
  const raw = value && typeof value === "object" ? value : {};
  const combos = {};
  for (const dir of DIRECTIONS) {
    const combo = raw[dir];
    if (combo === "") combos[dir] = "";
    else if (typeof combo === "string" && combo.length <= 40 && COMBO_RE.test(combo))
      combos[dir] = combo;
    else combos[dir] = DEFAULT_COMBOS[dir];
  }
  return combos;
}

const ACTIONS = new Set(["move", "activate", "open", "exit"]);

/** Pedido do page-preload: ação conhecida e, para mover, uma direção. */
function cleanRequest(payload) {
  if (!payload || typeof payload !== "object" || !ACTIONS.has(payload.action)) return null;
  if (payload.action === "move") {
    return DIRECTIONS.includes(payload.dir) ? { action: "move", dir: payload.dir } : null;
  }
  return { action: payload.action };
}

/**
 * Script do mundo isolado. O estado (elemento atual e destaque) fica numa global deste
 * mundo, que a página não enxerga. Devolve só dados simples ({ moved, active, url }).
 */
function pageScript(request) {
  const args = JSON.stringify(request);
  return `(${worldMain.toString()})(${args}, ${pickNeighbor.toString()}, ${entryIndex.toString()});`;
}

/* Roda na página (mundo 4139). Só createElement; estilos só por CSSOM com !important. */
function worldMain(request, pick, entry) {
  const KEY = "__agzosSpatialNav";
  let state = window[KEY];
  if (!state) {
    state = { current: null, box: null, listening: false };
    Object.defineProperty(window, KEY, { value: state, configurable: true });
  }
  const SELECTOR = [
    "a[href]",
    "area[href]",
    "button",
    "input:not([type=hidden])",
    "select",
    "textarea",
    "summary",
    "[tabindex]:not([tabindex='-1'])",
    "[contenteditable='']",
    "[contenteditable='true']",
    "[role=button]",
    "[role=link]",
    "[role=tab]",
    "[role=menuitem]",
    "[role=checkbox]",
    "[role=option]",
  ].join(",");
  const width = window.innerWidth;
  const height = window.innerHeight;

  const rectOf = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
  };
  const shown = (el) => {
    if (el.disabled || el.closest("[inert]")) return null;
    const r = rectOf(el);
    if (r.right - r.left < 2 || r.bottom - r.top < 2) return null;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= height || r.left >= width) return null;
    if (
      typeof el.checkVisibility === "function" &&
      !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    ) {
      return null;
    }
    // Coberto por outra coisa (modal, cabeçalho fixo): fica de fora.
    const x = Math.min(width - 1, Math.max(0, (r.left + r.right) / 2));
    const y = Math.min(height - 1, Math.max(0, (r.top + r.bottom) / 2));
    const hit = document.elementFromPoint(x, y);
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) return null;
    return r;
  };

  const place = () => {
    const box = state.box;
    const el = state.current;
    if (!box) return;
    if (!el || !el.isConnected) {
      box.style.setProperty("display", "none", "important");
      return;
    }
    const r = rectOf(el);
    box.style.setProperty("display", "block", "important");
    box.style.setProperty("left", `${r.left - 3}px`, "important");
    box.style.setProperty("top", `${r.top - 3}px`, "important");
    box.style.setProperty("width", `${r.right - r.left + 6}px`, "important");
    box.style.setProperty("height", `${r.bottom - r.top + 6}px`, "important");
  };
  const stop = () => {
    if (state.box) state.box.remove();
    state.box = null;
    state.current = null;
    if (state.listening) {
      window.removeEventListener("scroll", onScrollRef, true);
      window.removeEventListener("resize", onScrollRef, true);
      state.listening = false;
    }
  };
  // O mesmo listener entre execuções (cada execução traz funções novas).
  if (!state.onScroll) state.onScroll = () => state.place && state.place();
  const onScrollRef = state.onScroll;
  state.place = place;

  const draw = () => {
    if (!state.box || !state.box.isConnected) {
      const box = document.createElement("div");
      box.setAttribute("aria-hidden", "true");
      box.setAttribute("data-agzos-spatial", "");
      const styles = {
        position: "fixed",
        "z-index": "2147483647",
        "pointer-events": "none",
        "box-sizing": "border-box",
        border: "2px solid #ff6a3d",
        "border-radius": "6px",
        "box-shadow": "0 0 0 3px rgba(255,106,61,.28)",
        background: "transparent",
        margin: "0",
        padding: "0",
        transition: "none",
      };
      for (const [name, value] of Object.entries(styles)) {
        box.style.setProperty(name, value, "important");
      }
      document.documentElement.appendChild(box);
      state.box = box;
    }
    if (!state.listening) {
      window.addEventListener("scroll", onScrollRef, { capture: true, passive: true });
      window.addEventListener("resize", onScrollRef, { capture: true, passive: true });
      state.listening = true;
    }
    place();
  };

  if (request.action === "exit") {
    stop();
    return { active: false };
  }
  const current = state.current && state.current.isConnected ? state.current : null;
  if (request.action === "activate" || request.action === "open") {
    if (!current) return { active: false };
    if (request.action === "open") {
      const link = current.closest("a[href], area[href]");
      const url = link ? link.href : "";
      if (/^https?:\/\//i.test(url)) return { active: true, url };
    }
    stop();
    if (typeof current.focus === "function") current.focus({ preventScroll: true });
    current.click();
    return { active: false, activated: true };
  }

  // Mover.
  let from = current;
  if (!from) {
    const focused = document.activeElement;
    if (focused && focused !== document.body && focused.matches && focused.matches(SELECTOR))
      from = focused;
  }
  const list = [];
  const rects = [];
  for (const el of document.querySelectorAll(SELECTOR)) {
    if (el === from || el === state.box) continue;
    const r = shown(el);
    if (!r) continue;
    list.push(el);
    rects.push(r);
  }
  const index = from ? pick(rectOf(from), rects, request.dir) : entry(rects, request.dir);
  if (index < 0) {
    // Nada visível naquele lado: rola a página como as setas fariam.
    const step = Math.round(
      (request.dir === "up" || request.dir === "down" ? height : width) * 0.6,
    );
    const sign = request.dir === "down" || request.dir === "right" ? 1 : -1;
    if (request.dir === "up" || request.dir === "down") window.scrollBy(0, step * sign);
    else window.scrollBy(step * sign, 0);
    if (current) draw();
    return { moved: false, active: Boolean(current) };
  }
  const next = list[index];
  state.current = next;
  next.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (typeof next.focus === "function") next.focus({ preventScroll: true });
  draw();
  return { moved: true, active: true };
}

/**
 * Liga o IPC. `flagOn()` lê a flag; `tabOf(contents)` diz se é uma guia ({ ctx, id }) ou
 * null; `openTab(where, url)` abre a guia nova; `targets()` são as páginas que recebem a
 * config quando ela muda.
 */
function installSpatialNav({ ipcMain, flagOn, tabOf, openTab, targets, log = () => {} }) {
  let combos = { ...DEFAULT_COMBOS };
  const config = () => ({ on: Boolean(flagOn()), combos });
  const broadcast = () => {
    const value = config();
    for (const contents of targets()) {
      if (contents && !contents.isDestroyed()) contents.send("agzos:spatial-config", value);
    }
  };
  ipcMain.handle("spatial:get", (event) => (tabOf(event.sender) ? config() : { on: false }));
  // Só a casca manda os combos (prefs.features.shortcuts).
  ipcMain.handle("spatial:config", (_event, value) => {
    combos = cleanSpatialCombos(value && value.combos);
    broadcast();
    return config();
  });
  ipcMain.on("agzos:spatial", (event, payload) => {
    const contents = event.sender;
    const where = tabOf(contents);
    const request = cleanRequest(payload);
    if (!where || !request || !flagOn()) return;
    // Só o quadro de cima (o preload só escuta lá).
    if (event.senderFrame && event.senderFrame !== contents.mainFrame) return;
    contents
      .executeJavaScriptInIsolatedWorld(SPATIAL_WORLD, [{ code: pageScript(request) }], true)
      .then((result) => {
        if (request.action === "open" && result && typeof result.url === "string") {
          if (/^https?:\/\//i.test(result.url) && result.url.length <= 8192)
            openTab(where, result.url);
        }
      })
      .catch((error) => log(error));
  });
  return { broadcast, config };
}

module.exports = {
  SPATIAL_WORLD,
  DEFAULT_COMBOS,
  cleanSpatialCombos,
  cleanRequest,
  pageScript,
  installSpatialNav,
};
