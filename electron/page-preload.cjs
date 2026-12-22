// Preload das PÁGINAS (não da casca): roda no mundo isolado de cada guia, com acesso só a
// um canal de IPC. Faz duas coisas para o Agzos Key:
// - avisa o main quando a página tem um formulário de login (campo de senha, de usuário
//   ou de código MFA) e, principalmente, quando o usuário clica/foca num desses campos:
//   a casca busca no cofre e sugere o preenchimento na hora (como os navegadores
//   Chromium). Funciona em SPAs (campos que surgem depois) e em logins em etapas;
// - observa o envio do login (submit, Enter, botão "Entrar") e manda usuário/senha para
//   o main, que repassa para a casca oferecer "salvar no Agzos Key".
// Nenhuma senha fica guardada aqui: só é enviada uma vez, no envio, pelo IPC interno.
// E os gestos (4.0): deslizar com dois dedos, pinça, botões laterais do mouse e gestos
// desenhados com o botão direito (regras iguais às de src/features/gestures/gestures.ts).
// 5.3.0: rocker (um botão segurado + clique no outro), roda com o direito segurado e
// Alt + arrastar no lugar do botão direito.

const { contextBridge, ipcRenderer } = require("electron");

const ARGV = Array.isArray(process.argv) ? process.argv : [];
// 5.4.0: a página de um PWA instalado também carrega este preload, só pelos gestos de
// trackpad (deslizar e pinça) e pelos botões laterais. Como no painel, sem Agzos Key,
// Chromecast nem avisos de manifesto; e sem gestos desenhados (o menu de contexto do app
// não fica segurado).
const PWA = ARGV.includes("--agzos-surface=pwa");
const PANEL = PWA || ARGV.includes("--agzos-surface=panel");

// Só o quadro de cima cuida de gestos, PiP, tela cheia, PWA e visualizador de imagem. O
// Agzos Key (login e formulários) roda em todo frame (nodeIntegrationInSubFrames nas
// guias): logins em iframes, inclusive de outra origem como o HTML do Google Apps Script
// (script.google.com → *.script.googleusercontent.com → userHtmlFrame). O main só aceita
// o que vem de frame do mesmo site da guia ou de um embutido confiável (form-intel.cjs).
const TOP = window === window.top;

// Motor semântico (electron/form-intel.cjs). O preload em sandbox não dá require em
// arquivo local: pede o fonte ao main uma vez por frame e monta aqui, no mundo isolado.
let intel = null;
function engine() {
  if (intel !== null) return intel;
  try {
    const source = ipcRenderer.sendSync("agzos:form-intel-source");
    intel =
      typeof source === "string" && source.startsWith("function formIntelFactory")
        ? new Function(`return (${source})();`)()
        : false;
  } catch {
    intel = false;
  }
  return intel;
}

const TEXT_TYPES = new Set(["text", "email", "tel", "number", ""]);

function send(channel, payload) {
  try {
    ipcRenderer.send(channel, payload);
  } catch {
    /* o main pode não estar ouvindo nesta janela: ignora */
  }
}

// --- Chromecast (6.0): window.agzosCast ---------------------------------------------------
// Ponte pequena para sites da lista (prefs.castOrigins, só https, só o quadro de cima). O
// main confere tudo de novo a cada chamada (origem, permissão, limite, entradas); aqui só
// se repassa. A página nunca recebe endereço de rede nem socket: só id, nome e modelo.
// Contrato completo em docs/cast-bridge.md.
(function installCastBridge() {
  if (!TOP || PANEL || location.protocol !== "https:") return;
  let allowed = false;
  try {
    allowed = ipcRenderer.sendSync("agzos:cast-allowed") === true;
  } catch {
    allowed = false;
  }
  if (!allowed) return;

  const call = async (op, args) => {
    const reply = await ipcRenderer.invoke("agzos:cast", { op, args });
    if (!reply || reply.ok !== true) {
      const error = new Error(
        reply && typeof reply.error === "string" ? reply.error : "cast_error",
      );
      error.code = error.message;
      throw error;
    }
    return reply.value;
  };
  const deviceCallbacks = new Set();
  const statusCallbacks = new Set();
  const fire = (set, value) => {
    for (const callback of [...set]) {
      try {
        callback(value);
      } catch {
        /* callback da página quebrou: não derruba os outros */
      }
    }
  };
  ipcRenderer.on("agzos:cast-devices", (_event, list) => fire(deviceCallbacks, list));
  ipcRenderer.on("agzos:cast-status", (_event, status) => fire(statusCallbacks, status));

  contextBridge.exposeInMainWorld("agzosCast", {
    version: 1,
    getDevices: () => call("devices"),
    onDevices: (callback) => {
      if (typeof callback !== "function") throw new TypeError("callback");
      deviceCallbacks.add(callback);
      call("subscribe")
        .then((list) => {
          if (deviceCallbacks.has(callback)) callback(list);
        })
        .catch(() => {});
      return () => {
        deviceCallbacks.delete(callback);
        if (deviceCallbacks.size === 0) call("unsubscribe").catch(() => {});
      };
    },
    load: (request) => call("load", request),
    control: (sessionId, command) => call("control", { sessionId, command }),
    onStatus: (callback) => {
      if (typeof callback !== "function") throw new TypeError("callback");
      statusCallbacks.add(callback);
      return () => {
        statusCallbacks.delete(callback);
      };
    },
    stop: (sessionId) => call("stop", { sessionId }),
    getSessions: () => call("sessions"),
  });
})();

// --- Vídeo em Picture-in-Picture (avisa o main por evento, nunca por sondagem) ---

// O main precisa saber se a guia está em PiP para não hiberná-la (a janela flutuante
// fecharia). Antes isso era conferido sondando a página com executeJavaScript a cada
// verificação de hibernação: um round-trip por frame, a cada minuto, segurando o
// processo principal — o que travava a barra lateral e a navegação. O preload escuta os
// eventos do próprio navegador e avisa na hora, o que também cobre o PiP iniciado pelo
// player da página (o botão do site), e não só pelo nosso atalho.
for (const type of TOP ? ["enterpictureinpicture", "leavepictureinpicture"] : []) {
  document.addEventListener(type, (event) => {
    const video = event.target;
    if (!video || video.tagName !== "VIDEO") return;
    send("agzos:pip", { active: type === "enterpictureinpicture", url: location.href });
    // O vídeo saindo da tela cheia direto para o PiP (macOS) nem sempre gera o
    // leave-html-full-screen; o main confere e só age se tinha ficado preso.
    if (window === window.top && !document.fullscreenElement) {
      send("agzos:page-fullscreen", { active: false });
    }
  });
}

// --- Tela cheia da página (rede de segurança do leave-html-full-screen) ---

// Só o quadro de cima fala pela guia: um iframe sem elemento em tela cheia não diz nada
// sobre a página toda.
if (window === window.top) {
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) send("agzos:page-fullscreen", { active: false });
  });
}

// --- Agzos Key: formulários de login e de dados (todo frame) ---------------------------

// Cada documento observado: o deste frame e os filhos do mesmo site sem preload próprio
// (iframe about:blank escrito por document.write, como o userHtmlFrame do Apps Script).
// A marca (não enumerável, no mundo isolado) diz quem já cuida de um documento.
const WATCH_MARK = "__agzosFormWatch";
const WATCH_TOKEN = Math.random().toString(36).slice(2);
const watched = new Map();

/** Código MFA dividido em caixinhas de 1 dígito (comum em bancos e SaaS). */
function splitOtpBoxes(doc) {
  const boxes = Array.from(doc.querySelectorAll("input")).filter(
    (input) =>
      input.maxLength === 1 && TEXT_TYPES.has(input.type) && engine() && engine().isVisible(input),
  );
  return boxes.length >= 4 && boxes.length <= 8 ? boxes : [];
}

/** Campo de verdade por trás do evento (web components chegam com o host como alvo). */
function fieldOf(event) {
  const path = typeof event.composedPath === "function" ? event.composedPath() : [];
  const first = path[0] && path[0].nodeType === 1 ? path[0] : event.target;
  return first && first.nodeType === 1 ? first : null;
}

/** Papel do campo para o Agzos Key: { role: password|username|otp|form, type, kind }. */
function inspect(el) {
  const intel = engine();
  if (!intel || !el || !intel.isFieldElement(el) || !intel.isVisible(el)) return null;
  const doc = el.ownerDocument;
  if (el.tagName === "INPUT" && el.maxLength === 1 && splitOtpBoxes(doc).includes(el)) {
    return { role: "otp", type: "otp", kind: "otp" };
  }
  try {
    const groups = intel.analyze(doc, { focus: el });
    const found = intel.fieldRole(el, groups);
    return found
      ? { role: found.role, type: found.type, kind: found.kind, fillable: found.fillable || 0 }
      : null;
  } catch {
    return null;
  }
}

function frameUrl() {
  return location.href;
}

// --- Aviso passivo: formulário de login à vista ---

function scanDoc(doc, state) {
  const intel = engine();
  if (!intel || !doc.documentElement) return;
  const count = doc.querySelectorAll("input").length;
  let field = null;
  if (count > 0) {
    try {
      // Páginas enormes (planilhas, feeds): só o campo de senha conta, sem análise.
      if (count > 150) {
        const pass = Array.from(doc.querySelectorAll('input[type="password"]')).some(
          intel.isVisible,
        );
        field = pass ? "password" : null;
      } else {
        const groups = intel.analyze(doc, { shallow: true });
        if (groups.some((group) => group.fields.some((item) => item.password))) field = "password";
        else if (groups.some((group) => group.form.kind === "otp") || splitOtpBoxes(doc).length > 0)
          field = "otp";
        else if (groups.some((group) => group.form.kind === "login-step")) field = "username";
      }
    } catch {
      field = null;
    }
  }
  checkPending();
  const key = `${frameUrl()}|${field}`;
  if (key === state.lastScan) return;
  state.lastScan = key;
  if (!field) return;
  send("agzos:login-form", { url: frameUrl(), focused: false, field });
}

let scanTimer = null;
function scanSoon() {
  if (scanTimer || document.hidden) return;
  scanTimer = setTimeout(() => {
    scanTimer = null;
    for (const [doc, state] of watched) scanDoc(doc, state);
  }, 600);
}

// --- Foco num campo (aviso explícito) ---

// Foco que vale como "o usuário clicou no campo": logo depois de um clique, toque ou Tab.
// Foco por script (autofocus, o próprio preenchimento do Agzos Key) não abre a sugestão.
let lastUserAt = 0;
function userActed(event) {
  if (event.type !== "keydown" || event.key === "Tab") lastUserAt = Date.now();
}

let lastFocus = { el: null, at: 0 };
function onFocus(event) {
  if (Date.now() - lastUserAt > 1000) return;
  const target = fieldOf(event);
  const found = inspect(target);
  if (!found) return;
  // O mesmo campo focado de novo em seguida (clique depois do foco): um aviso só.
  const now = Date.now();
  if (lastFocus.el === target && now - lastFocus.at < 400) return;
  lastFocus = { el: target, at: now };
  if (found.role === "form") {
    send("agzos:form-field", {
      url: frameUrl(),
      focused: true,
      kind: found.kind,
      type: found.type,
      fillable: found.fillable,
    });
    return;
  }
  send("agzos:login-form", { url: frameUrl(), focused: true, field: found.role });
}

/** Clique num campo que já tinha o foco (o usuário fechou a sugestão e clicou de novo). */
function onPointerDown(event) {
  userActed(event);
  const doc = event.target && event.target.ownerDocument;
  if (!doc || !engine()) return;
  const active = engine().activeIn(doc);
  if (fieldOf(event) === active) onFocus(event);
}

// --- Envio do login (salvar no Agzos Key) ---

// Login em etapas (e-mail numa tela, senha na outra, na mesma página): guarda o último
// usuário digitado para juntar com a senha no envio.
let lastUsername = "";
// Senha digitada ainda não enviada: se o campo some (login por JS, google.script.run,
// troca de tela sem submit) ou a página sai, o login vale como enviado.
let pending = null;
let pendingTimer = null;

function onTyping(event) {
  const target = fieldOf(event);
  if (!target || target.tagName !== "INPUT" || !engine()) return;
  watchCorrection(target, event);
  const found = inspect(target);
  if (!found) return;
  if (found.role === "username" && target.value) lastUsername = target.value;
  if (found.role === "password" && target.value) {
    const doc = target.ownerDocument;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(() => {
      const login = engine().readLogin(doc);
      if (login.password) {
        pending = {
          el: target,
          username: login.username || lastUsername,
          password: login.password,
          at: Date.now(),
        };
      }
    }, 300);
  }
}

/** O campo de senha com valor sumiu da tela: o login foi enviado por script. */
function checkPending() {
  if (!pending || Date.now() - pending.at > 120_000) {
    pending = null;
    return;
  }
  const intel = engine();
  if (!pending.el.isConnected || !(intel && intel.isVisible(pending.el))) {
    const { username, password } = pending;
    pending = null;
    report(username, password);
  }
}

let lastSent = "";
function report(username, password) {
  if (!password) return;
  // Submit + clique no botão disparam juntos: um aviso só.
  const key = `${username}\u0000${password}`;
  if (key === lastSent) return;
  lastSent = key;
  setTimeout(() => {
    if (lastSent === key) lastSent = "";
  }, 4000);
  pending = null;
  send("agzos:page-login", { url: frameUrl(), username, password });
}

function capture(doc) {
  const intel = engine();
  if (!intel || !doc) return;
  let login = { username: "", password: "" };
  try {
    login = intel.readLogin(doc);
  } catch {
    return;
  }
  if (!login.password) return;
  report(login.username || lastUsername, login.password);
}

/** Elemento clicável com cara de "enviar": botão, link, role=button, onclick, cursor de mão. */
function clickable(target) {
  if (!target || target.nodeType !== 1) return null;
  const el = target.closest(
    "button, input[type=submit], input[type=button], input[type=image], [role=button], a, [onclick]",
  );
  if (el) return el;
  // Div/span com listener de clique (Apps Script, apps sem <form>): cursor de mão por perto.
  let node = target;
  for (let depth = 0; node && depth < 3; depth++, node = node.parentElement) {
    const view = node.ownerDocument && node.ownerDocument.defaultView;
    if (view && view.getComputedStyle(node).cursor === "pointer") return node;
  }
  return null;
}

function labelOf(el) {
  return `${el.innerText || el.value || ""} ${el.getAttribute("aria-label") || ""} ${el.id || ""} ${el.getAttribute("title") || ""}`;
}

function onSubmit(event) {
  const target = event.target;
  if (target && target.tagName === "FORM") capture(target.ownerDocument);
}

function onKeyDown(event) {
  userActed(event);
  if (event.key !== "Enter") return;
  const target = fieldOf(event);
  if (target && target.tagName === "INPUT") capture(target.ownerDocument);
}

function onClick(event) {
  const el = clickable(fieldOf(event));
  if (!el || !engine()) return;
  if (engine().isFieldElement(el)) return;
  const doc = el.ownerDocument;
  // Botão de entrar/continuar, ou o único botão de um formulário com senha preenchida.
  if (engine().isSubmitLabel(labelOf(el))) {
    capture(doc);
    return;
  }
  const scope = el.closest("form") || doc;
  if (engine().buttonsOf(scope).length === 1) capture(doc);
}

function onPageHide() {
  if (!pending) return;
  const { username, password } = pending;
  report(username, password);
}

// --- Preencher (pedido do main, só a frames permitidos) ---

// Preenchido com perfil: se o usuário trocar o valor, o Agzos aprende (se ligado).
let filledByProfile = null;

function watchCorrection(target, event) {
  if (!filledByProfile || event.type !== "change" || !event.isTrusted) return;
  if (Date.now() > filledByProfile.until) {
    filledByProfile = null;
    return;
  }
  const item = filledByProfile.elements.find((entry) => entry.el === target);
  if (!item || target.value === item.value) return;
  const value = String(target.value || "").trim();
  const to = value ? engine().typeForValue(filledByProfile.values, value) : "ignore";
  if (!to || to === item.type) return;
  item.value = target.value;
  send("agzos:form-correction", {
    signature: item.signature,
    label: item.label || "",
    from: item.type,
    to,
  });
}

/** Documentos na ordem de preferência: o que tem o foco primeiro. */
function docsByFocus() {
  const docs = [...watched.keys()].filter((doc) => doc.defaultView);
  return docs.sort((a, b) => Number(b.hasFocus()) - Number(a.hasFocus()));
}

function fillRequest(request) {
  const intel = engine();
  if (!intel || !request || typeof request !== "object") return { filled: false };
  const docs = docsByFocus();
  if (request.mode === "login") {
    const data = {
      username: typeof request.username === "string" ? request.username : "",
      password: typeof request.password === "string" ? request.password : "",
    };
    for (const doc of docs) {
      const result = intel.fillLogin(doc, data);
      if (result.filled) return { filled: true, focused: doc.hasFocus() };
    }
    return { filled: false };
  }
  if (request.mode === "profile") {
    const values = request.values && typeof request.values === "object" ? request.values : {};
    const mappings =
      request.mappings && typeof request.mappings === "object" ? request.mappings : {};
    // 5.3.0: cartão do Agzos Key (o main só manda com o cartão escolhido pelo usuário).
    const card = request.card === true;
    for (const doc of docs) {
      const result = intel.fillProfile(doc, { values, mappings, card });
      if (result.filled > 0) {
        filledByProfile =
          request.learn && !card
            ? {
                values,
                elements: result.elements.map((item, index) => ({
                  ...item,
                  label: (result.fields[index] && result.fields[index].label) || "",
                })),
                until: Date.now() + 180_000,
              }
            : null;
        return { filled: true, count: result.filled, focused: doc.hasFocus() };
      }
    }
    return { filled: false };
  }
  if (request.mode === "read") {
    for (const doc of docs) {
      const login = intel.readLogin(doc);
      if (login.password)
        return { username: login.username || lastUsername, password: login.password };
    }
    return { username: "", password: "" };
  }
  return { filled: false };
}

// --- Observação dos documentos (este frame e filhos sem preload) ---

function arm(doc) {
  if (!doc || !doc.defaultView) return;
  let state = watched.get(doc);
  if (state && state.root === doc.documentElement) return;
  if (!state) {
    if (doc[WATCH_MARK] && doc[WATCH_MARK] !== WATCH_TOKEN) return;
    try {
      Object.defineProperty(doc, WATCH_MARK, { value: WATCH_TOKEN, configurable: true });
    } catch {
      return;
    }
    state = { root: null, observer: null, lastScan: "" };
    watched.set(doc, state);
  }
  // document.open() (o Apps Script escreve o HTML do usuário assim) apaga os listeners da
  // janela e troca o <html>: arma de novo. As mesmas funções não duplicam o listener.
  const win = doc.defaultView;
  win.addEventListener("submit", onSubmit, true);
  win.addEventListener("keydown", onKeyDown, true);
  win.addEventListener("click", onClick, true);
  win.addEventListener("pointerdown", onPointerDown, true);
  win.addEventListener("focusin", onFocus, true);
  win.addEventListener("input", onTyping, true);
  win.addEventListener("change", onTyping, true);
  win.addEventListener("pagehide", onPageHide, true);
  if (state.observer) state.observer.disconnect();
  state.root = doc.documentElement;
  if (state.root) {
    // SPAs montam o formulário depois (e trocam de etapa sem navegar): reavalia em lote.
    state.observer = new win.MutationObserver(scanSoon);
    state.observer.observe(state.root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["type", "hidden", "style", "class"],
    });
  }
  scanSoon();
}

/** Filhos do mesmo site sem preload próprio (about:blank) e documentos reescritos. */
function rearm() {
  // Guia em segundo plano: ninguém digita nela e o timer só gastaria CPU; ao voltar, a
  // visibilitychange reavalia na hora.
  if (document.hidden) return;
  for (const [doc, state] of watched) {
    if (!doc.defaultView) {
      watched.delete(doc);
      continue;
    }
    if (state.root !== doc.documentElement) arm(doc);
    for (const frame of doc.querySelectorAll("iframe, frame")) {
      let child = null;
      try {
        child = frame.contentDocument;
      } catch {
        child = null;
      }
      if (child && child.defaultView) arm(child);
    }
  }
}

function installLoginWatch() {
  ipcRenderer.on("agzos:fill", (_event, request) => {
    let result = { filled: false };
    try {
      result = fillRequest(request);
    } catch {
      result = { filled: false };
    }
    send("agzos:fill-result", { nonce: request && request.nonce, result });
  });
  const start = () => {
    arm(document);
    window.addEventListener("popstate", scanSoon);
    window.addEventListener("hashchange", scanSoon);
    document.addEventListener("visibilitychange", () => {
      rearm();
      scanSoon();
    });
    setInterval(rearm, 1000);
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}

// Painéis laterais (WhatsApp, Discord…) carregam este preload só pelos gestos: o Agzos Key
// não observa login neles.
if (!PANEL) installLoginWatch();
// 5.5.0: em todo quadro que tem o preload (guias e PWAs com nodeIntegrationInSubFrames).
installGestures(TOP);
if (TOP && !PANEL) installSpatialNav();

// --- Navegação espacial (5.4.0, flag spatial_nav) -----------------------------------
// Aqui só a tecla: o campo editável é visto na hora (Shift+setas continua selecionando
// texto). Mover, destacar e abrir rodam no mundo isolado 4139 (electron/spatial-nav.cjs).

function installSpatialNav() {
  let config = { on: false, combos: {} };
  let active = false;
  const apply = (value) => {
    if (!value || typeof value !== "object") return;
    config = {
      on: value.on === true,
      combos: value.combos && typeof value.combos === "object" ? value.combos : {},
    };
    if (!config.on) active = false;
  };
  ipcRenderer
    .invoke("spatial:get")
    .then(apply)
    .catch(() => {});
  ipcRenderer.on("agzos:spatial-config", (_event, value) => apply(value));

  const editableNow = () => {
    let el = document.activeElement;
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el) return false;
    if (el.isContentEditable) return true;
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
    return (
      el instanceof HTMLInputElement &&
      !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/.test(el.type)
    );
  };
  const comboOf = (event) => {
    const code = /^(?:Key([A-Z])|Digit(\d))$/.exec(event.code || "");
    const key = code ? (code[1] || code[2]).toLowerCase() : String(event.key || "").toLowerCase();
    const parts = [];
    if (event.ctrlKey || event.metaKey) parts.push("mod");
    if (event.altKey) parts.push("alt");
    if (event.shiftKey) parts.push("shift");
    parts.push(key);
    return parts.join("+");
  };
  const stop = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener(
    "keydown",
    (event) => {
      if (!config.on || event.isComposing || !event.isTrusted) return;
      if (active && event.key === "Escape") {
        stop(event);
        active = false;
        send("agzos:spatial", { action: "exit" });
        return;
      }
      if (editableNow()) return;
      const combo = comboOf(event);
      const dir = ["left", "right", "up", "down"].find((name) => config.combos[name] === combo);
      if (dir) {
        stop(event);
        active = true;
        send("agzos:spatial", { action: "move", dir });
        return;
      }
      if (!active || event.key !== "Enter" || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      stop(event);
      if (event.shiftKey) send("agzos:spatial", { action: "open" });
      else {
        active = false;
        send("agzos:spatial", { action: "activate" });
      }
    },
    true,
  );
  // Clique do usuário: sai do modo (o destaque some).
  window.addEventListener(
    "mousedown",
    (event) => {
      if (!active || !event.isTrusted) return;
      active = false;
      send("agzos:spatial", { action: "exit" });
    },
    true,
  );
}

// --- Gestos (4.0) ---------------------------------------------------------------

/** `top`: quadro de cima (todos os gestos); nos iframes, só roda, pinça e botões laterais. */
function installGestures(top) {
  // Mesmos limites de src/features/gestures/gestures.ts.
  const SWIPE_DISTANCE = 160;
  const SWIPE_GAP_MS = 220;
  const SWIPE_RATIO = 1.5;
  const SWIPE_VERTICAL = 4;
  const ROOT_SLACK = 24;
  const PINCH_STEP = 45;
  const STROKE_SEGMENT = 36;
  const WHEEL_TAB_STEP = 50;
  const WHEEL_TAB_GAP_MS = 90;
  const STROKES = {
    L: "draw-left",
    R: "draw-right",
    UD: "draw-up-down",
    D: "draw-down",
    DR: "draw-down-right",
  };
  // No PWA só deslizar, pinça e botões laterais: os demais ficam desligados sempre.
  const PWA_OFF = {
    draw: false,
    rockerLeft: false,
    rockerRight: false,
    wheel: false,
    altDraw: false,
  };
  const merge = (value) => {
    if (!value || typeof value !== "object") return;
    config = { ...config, ...value, ...(PWA ? PWA_OFF : {}) };
  };
  let config = {
    swipe: true,
    pinch: true,
    draw: !PWA,
    mouse: true,
    rockerLeft: false,
    rockerRight: false,
    wheel: false,
    altDraw: false,
    keySound: false,
  };
  ipcRenderer
    .invoke("gestures:get")
    .then(merge)
    .catch(() => {});
  ipcRenderer.on("agzos:gestures-config", (_event, value) => merge(value));

  const gesture = (name, extra) => {
    log("gesto", name, extra || "");
    send("agzos:gesture", { gesture: name, ...extra });
  };

  // Diagnóstico (5.5.0): no DevTools da página, `localStorage.agzosGestureDebug = "1"` e
  // recarregar mostra no console o que o detector viu (roda, motivo de não disparar).
  // Só no quadro de cima em http(s): o preload roda em todo quadro, inclusive nos do
  // visualizador de PDF (chrome-extension:// e o quadro do documento, com a origem do
  // site, no processo da extensão). Ler localStorage ali faz o Chromium matar o renderer
  // (bad Mojo message) e o PDF fica cinza; o try/catch não pega, a morte vem do browser.
  let debug = false;
  try {
    debug =
      top &&
      /^https?:$/.test(location.protocol) &&
      window.localStorage.getItem("agzosGestureDebug") === "1";
  } catch {
    debug = false;
  }
  function log(...args) {
    if (debug) console.info("[agzos gestos]", ...args);
  }

  // Digitando num campo (tecla há pouco) ou selecionando texto: nada de gesto. Sem
  // instanceof: o listener também roda em documentos de iframes (outro realm).
  let lastKeyAt = 0;
  function onKeyAny(event) {
    lastKeyAt = Date.now();
    // Som de digitação: mesma regra de isTypingKey e isTextTarget (src/features/sounds/
    // sounds.ts). Só avisa que uma tecla desceu; qual tecla nunca sai da página.
    if (!config.keySound || !event.isTrusted) return;
    const altGraph = event.getModifierState("AltGraph");
    if (!altGraph && (event.ctrlKey || event.metaKey || event.altKey)) return;
    const key = String(event.key);
    if (key.length !== 1 && !/^(Backspace|Delete|Enter|Dead|Process)$/.test(key)) return;
    const target = event.composedPath()[0];
    if (!target || target.tagName === "SELECT") return;
    if (editable(target) || target.editContext) send("agzos:key-tick");
  }
  function editable(el) {
    while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
    if (!el || el.nodeType !== 1) return false;
    if (el.isContentEditable) return true;
    const tag = String(el.tagName || "").toUpperCase();
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    return (
      tag === "INPUT" &&
      !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/.test(
        String(el.type || "").toLowerCase(),
      )
    );
  }
  const typing = (doc = document) =>
    Date.now() - lastKeyAt < 1500 && editable(doc && doc.activeElement);
  const selecting = () => {
    const selection = window.getSelection ? window.getSelection() : null;
    return Boolean(selection && !selection.isCollapsed && String(selection).trim());
  };

  // Deslizar: só quando ninguém no caminho do cursor ainda rola para aquele lado. A raiz
  // com sobra de até ROOT_SLACK px não conta: no Windows a barra de rolagem clássica faz
  // `100vw` passar da largura e travava o deslizar para a frente em muitos sites.
  function scrollsHorizontally(target, deltaX) {
    for (let el = target && target.nodeType === 1 ? target : null; el; el = el.parentElement) {
      if (el.scrollWidth <= el.clientWidth + 1) continue;
      const doc = el.ownerDocument;
      const root = el === doc.scrollingElement || el === doc.documentElement;
      if (root && el.scrollWidth - el.clientWidth <= ROOT_SLACK) continue;
      const view = doc.defaultView || window;
      const overflow = view.getComputedStyle(el).overflowX;
      if (!root && overflow !== "auto" && overflow !== "scroll") continue;
      if (deltaX < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) {
        return true;
      }
    }
    return false;
  }

  // Mesma regra de createSwipeTracker (src/features/gestures/gestures.ts): soma o deltaX
  // dos eventos horizontais; evento diagonal (ruído do trackpad no começo e no fim do
  // movimento) é ignorado; só rolagem vertical de verdade zera a soma.
  let swipeTotal = 0;
  let swipeLast = 0;
  let swipeFired = false;
  let pinchTotal = 0;
  function onWheel(event) {
    if (event.ctrlKey) {
      if (!config.pinch || event.deltaMode !== 0) return;
      // Ctrl+roda de mouse (passos inteiros, de qualquer tamanho) é do Chromium, que avisa
      // zoom-changed; pinça vem em deltas fracionários. Assim cada passo sai de um lugar só.
      if (Number.isInteger(event.deltaY)) return;
      // Página que trata a pinça (mapas, editores) fica com ela.
      setTimeout(() => {
        if (event.defaultPrevented) return log("pinça: a página tratou");
        pinchTotal += event.deltaY;
        if (Math.abs(pinchTotal) < PINCH_STEP) return;
        gesture("pinch", { direction: pinchTotal < 0 ? 1 : -1 });
        pinchTotal = 0;
      }, 0);
      return;
    }
    if (!config.swipe) return;
    const now = Date.now();
    if (now - swipeLast > SWIPE_GAP_MS) {
      swipeTotal = 0;
      swipeFired = false;
    }
    swipeLast = now;
    if (swipeFired) return;
    const dx = Math.abs(event.deltaX);
    const dy = Math.abs(event.deltaY);
    if (dx <= dy * SWIPE_RATIO) {
      if (dy >= SWIPE_VERTICAL && dy > dx) swipeTotal = 0;
      return;
    }
    const doc = event.target && event.target.ownerDocument;
    if (typing(doc) || scrollsHorizontally(event.target, event.deltaX)) {
      log("deslizar: rolagem horizontal ou digitando", event.deltaX);
      swipeTotal = 0;
      return;
    }
    setTimeout(() => {
      if (event.defaultPrevented) return log("deslizar: a página tratou a roda");
      if (swipeFired) return;
      swipeTotal += event.deltaX;
      log("roda", event.deltaX, event.deltaY, "soma", Math.round(swipeTotal));
      if (Math.abs(swipeTotal) < SWIPE_DISTANCE) return;
      swipeFired = true;
      gesture(swipeTotal < 0 ? "swipe-right" : "swipe-left");
    }, 0);
  }

  // Botões laterais (XButton1/XButton2 = button 3/4).
  function onSideButton(event) {
    if (event.button !== 3 && event.button !== 4) return;
    if (!config.mouse) return;
    event.preventDefault();
    if (typing(event.target && event.target.ownerDocument)) return;
    gesture(event.button === 3 ? "mouse-back" : "mouse-forward");
  }

  // Roda, pinça e botões laterais valem em todo quadro (5.5.0): um app cuja tela é um
  // iframe (o HTML do Apps Script, apps "embrulhados") manda a roda para o documento do
  // iframe, e o quadro de cima nunca via nada. Cada documento tem um dono (marca no
  // mundo isolado, como no Agzos Key): o preload do próprio quadro ou, nos iframes
  // about:blank sem preload, o quadro que os contém. document.open() apaga os listeners:
  // o dono arma de novo a cada segundo (o mesmo listener não duplica).
  const GESTURE_MARK = "__agzosGestureWatch";
  const GESTURE_TOKEN = Math.random().toString(36).slice(2);
  function own(doc) {
    if (!doc) return false;
    if (doc[GESTURE_MARK]) return doc[GESTURE_MARK] === GESTURE_TOKEN;
    try {
      Object.defineProperty(doc, GESTURE_MARK, { value: GESTURE_TOKEN, configurable: true });
      return true;
    } catch {
      return false;
    }
  }
  function armDocument(doc) {
    const win = doc && doc.defaultView;
    if (!win || !own(doc)) return;
    win.addEventListener("wheel", onWheel, { capture: true, passive: true });
    win.addEventListener("mouseup", onSideButton, true);
    win.addEventListener("keydown", onKeyAny, true);
  }
  function armFrames(doc, depth) {
    if (!doc || depth > 4) return;
    for (const frame of doc.querySelectorAll("iframe, frame")) {
      let child = null;
      try {
        child = frame.contentDocument;
      } catch {
        child = null;
      }
      if (!child || !child.defaultView) continue;
      armDocument(child);
      armFrames(child, depth + 1);
    }
  }
  armDocument(document);
  setInterval(() => {
    if (document.hidden) return;
    try {
      armDocument(document);
      armFrames(document, 0);
    } catch {
      // Quadro saindo: na próxima volta.
    }
  }, 1000);

  // Daqui para baixo, só o quadro de cima: gestos desenhados, rocker e roda com o botão
  // direito precisam das coordenadas da página inteira e seguram o menu de contexto.
  if (!top) return;

  // Gesto desenhado com o botão direito. O menu de contexto espera o botão subir: no
  // macOS e no Linux ele abriria no mousedown; sem gesto, o main repete o clique direito.
  // `stroke.button` diz qual botão desenha (2 direito; 0 esquerdo com Alt, 5.3.0) e
  // `stroke.used` marca que o botão direito segurado já serviu de rocker ou de roda: aí
  // nem traço nem menu.
  let stroke = null;
  let suppressMenuUntil = 0;
  let swallowClickUntil = 0;
  let swallowLeftUp = false;
  let replaying = false;
  const holding = () => config.draw || config.rockerLeft || config.wheel;
  const modified = (event) => event.ctrlKey || event.metaKey || event.shiftKey;

  // Roda com o direito segurado: troca de guia, um disparo por passo. O listener que pode
  // cancelar a rolagem só existe enquanto o botão está segurado (rolagem normal fica passiva).
  let wheelTotal = 0;
  let wheelLast = -Infinity;
  function onHoldWheel(event) {
    if (!stroke || stroke.button !== 2 || !config.wheel) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    stroke.used = true;
    const delta = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaY;
    if ((wheelTotal < 0 && delta > 0) || (wheelTotal > 0 && delta < 0)) wheelTotal = 0;
    wheelTotal += delta;
    if (Math.abs(wheelTotal) < WHEEL_TAB_STEP) return;
    const up = wheelTotal < 0;
    wheelTotal = 0;
    const now = Date.now();
    if (now - wheelLast < WHEEL_TAB_GAP_MS) return;
    wheelLast = now;
    gesture(up ? "wheel-up" : "wheel-down");
  }
  let wheelHooked = false;
  function hookWheel(on) {
    if (on === wheelHooked) return;
    wheelHooked = on;
    wheelTotal = 0;
    if (on) window.addEventListener("wheel", onHoldWheel, { capture: true, passive: false });
    else window.removeEventListener("wheel", onHoldWheel, { capture: true });
  }
  function endStroke() {
    stroke = null;
    hookWheel(false);
  }
  const swallow = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  window.addEventListener(
    "mousedown",
    (event) => {
      if (event.button === 2) {
        endStroke();
        if (replaying) return;
        // Rocker: esquerdo segurado + clique direito (sem selecionar texto arrastando).
        if (event.buttons & 1 && config.rockerRight && !selecting() && !modified(event)) {
          swallow(event);
          suppressMenuUntil = Date.now() + 1000;
          swallowLeftUp = true;
          gesture("rocker-right");
          return;
        }
        if (!holding() || selecting() || typing()) return;
        stroke = { button: 2, points: [{ x: event.clientX, y: event.clientY }], menu: null };
        if (config.wheel) hookWheel(true);
        return;
      }
      if (event.button !== 0) return;
      // Rocker: direito segurado + clique esquerdo. O clique não chega à página.
      if (stroke && stroke.button === 2 && event.buttons & 2) {
        if (!config.rockerLeft) return;
        swallow(event);
        stroke.used = true;
        swallowLeftUp = true;
        gesture("rocker-left");
        return;
      }
      // Alt + arrastar desenha como o botão direito (campos de texto ficam de fora).
      if (
        config.altDraw &&
        event.altKey &&
        !modified(event) &&
        !typing() &&
        !editable(event.target)
      ) {
        endStroke();
        // Sem seleção de texto nem arrastar link enquanto desenha; o clique continua valendo.
        event.preventDefault();
        stroke = { button: 0, points: [{ x: event.clientX, y: event.clientY }], menu: null };
      }
    },
    true,
  );
  window.addEventListener(
    "mousemove",
    (event) => {
      if (!stroke) return;
      if (!(event.buttons & (stroke.button === 2 ? 2 : 1))) {
        endStroke();
        return;
      }
      stroke.points.push({ x: event.clientX, y: event.clientY });
    },
    true,
  );
  window.addEventListener(
    "contextmenu",
    (event) => {
      if (replaying) {
        replaying = false;
        return;
      }
      if (stroke && stroke.button === 2) {
        swallow(event);
        stroke.menu = { x: event.clientX, y: event.clientY };
      } else if (Date.now() < suppressMenuUntil) {
        swallow(event);
        suppressMenuUntil = 0;
      }
    },
    true,
  );
  window.addEventListener(
    "mouseup",
    (event) => {
      if (event.button === 0) {
        if (swallowLeftUp) {
          // O botão esquerdo do rocker: nem mouseup nem click chegam à página.
          swallowLeftUp = false;
          swallowClickUntil = Date.now() + 500;
          swallow(event);
          return;
        }
        if (!stroke || stroke.button !== 0) return;
        const current = stroke;
        endStroke();
        const name = STROKES[directionsOf(current.points, STROKE_SEGMENT)];
        if (!name || !config.draw) return;
        swallowClickUntil = Date.now() + 500;
        swallow(event);
        gesture(name);
        return;
      }
      if (event.button !== 2 || !stroke || stroke.button !== 2) return;
      const current = stroke;
      endStroke();
      if (current.used) {
        // Serviu de rocker ou de roda: o menu não abre (Windows manda depois do mouseup).
        suppressMenuUntil = Date.now() + 400;
        return;
      }
      const name = config.draw ? STROKES[directionsOf(current.points, STROKE_SEGMENT)] : null;
      if (name) {
        // Windows: o menu vem depois do mouseup; não deixa abrir.
        suppressMenuUntil = Date.now() + 400;
        gesture(name);
        return;
      }
      if (current.menu) {
        replaying = true;
        setTimeout(() => (replaying = false), 1000);
        send("agzos:context-menu-replay", current.menu);
      }
    },
    true,
  );
  window.addEventListener(
    "click",
    (event) => {
      if (event.button !== 0 || Date.now() > swallowClickUntil) return;
      swallowClickUntil = 0;
      swallow(event);
    },
    true,
  );
  // Janela perdeu o foco no meio do gesto (Alt+Tab, menu do sistema): esquece o traço.
  window.addEventListener("blur", () => {
    endStroke();
    swallowLeftUp = false;
  });
}

/** Pontos do traço → direções ("UD", "DR"…), juntando repetidas. */
function directionsOf(points, segment) {
  let result = "";
  let anchor = points[0];
  if (!anchor) return result;
  for (const point of points.slice(1)) {
    const dx = point.x - anchor.x;
    const dy = point.y - anchor.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < segment) continue;
    const direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "R" : "L") : dy > 0 ? "D" : "U";
    if (!result.endsWith(direction)) result += direction;
    anchor = point;
  }
  return result;
}

// --- 4.1.1: PWA, arquivos locais e visualizador de imagem -------------------------

if (!PANEL && TOP) {
  installPwaWatch();
  installFeedWatch();
  installFileActions();
  installImageViewer();
}

/**
 * Avisa o main quando a página tem manifesto (e se há service worker). Apps de página única
 * (Gemini, Grok, Canva) põem ou trocam o <link rel=manifest> depois da carga: um observador
 * do <head> e novas checagens pegam isso (4.1.3).
 */
function installPwaWatch() {
  if (!/^https?:$/.test(location.protocol)) return;
  let last = "";
  const check = async () => {
    const link = document.querySelector('link[rel~="manifest"]');
    if (!link || !link.href) return;
    let serviceWorker = false;
    try {
      const container = navigator.serviceWorker;
      serviceWorker = Boolean(
        container && (container.controller || (await container.getRegistration())),
      );
    } catch {
      serviceWorker = false;
    }
    const key = `${link.href}|${serviceWorker}`;
    if (key === last) return;
    last = key;
    send("agzos:pwa-detect", { manifestUrl: link.href, serviceWorker });
  };
  let timer = 0;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 400);
  };
  const soon = () => {
    setTimeout(check, 600);
    setTimeout(check, 4000);
    setTimeout(check, 12000);
    try {
      // Só o <head> (e filhos diretos): mudanças no corpo da página não custam nada aqui.
      new MutationObserver((records) => {
        if (
          records.some((record) =>
            [...record.addedNodes, record.target].some(
              (node) => node instanceof Element && node.matches?.('link[rel~="manifest"]'),
            ),
          )
        ) {
          later();
        }
      }).observe(document.head ?? document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "rel"],
      });
    } catch {
      // Sem <head>: as checagens com tempo bastam.
    }
  };
  if (document.readyState === "complete") soon();
  else window.addEventListener("load", soon, { once: true });
  try {
    navigator.serviceWorker?.addEventListener("controllerchange", () => void check());
  } catch {
    // Sem service worker nesta página.
  }
}

/**
 * 5.4: feeds que a página anuncia no <head> (<link rel=alternate type=rss/atom>). Só lê o
 * DOM daqui (mundo isolado da preload); o main decide se mostra o ícone na barra. Sites de
 * página única (YouTube) trocam o <link> ao navegar: o mesmo observador do <head> do PWA.
 */
function installFeedWatch() {
  if (!/^https?:$/.test(location.protocol)) return;
  const SELECTOR =
    'link[rel~="alternate"][type="application/rss+xml"], link[rel~="alternate"][type="application/atom+xml"], link[rel~="alternate"][type="application/rdf+xml"]';
  let last = "";
  const check = () => {
    const feeds = [...document.querySelectorAll(SELECTOR)]
      .slice(0, 8)
      .map((link) => ({ url: link.href, title: (link.getAttribute("title") || "").slice(0, 160) }))
      .filter((feed) => /^https?:/.test(feed.url));
    const key = `${location.href}|${feeds.map((feed) => feed.url).join(" ")}`;
    if (key === last) return;
    last = key;
    send("agzos:feed-detect", { feeds });
  };
  let timer = 0;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(check, 500);
  };
  const start = () => {
    check();
    setTimeout(check, 3000);
    try {
      new MutationObserver((records) => {
        if (
          records.some((record) =>
            [...record.addedNodes, ...record.removedNodes, record.target].some(
              (node) => node instanceof Element && node.matches?.('link[rel~="alternate"]'),
            ),
          )
        ) {
          later();
        }
      }).observe(document.head ?? document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "rel", "type"],
      });
    } catch {
      // Sem <head>: a checagem com tempo basta.
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else start();
}

/** Botão "Abrir no app do sistema" das páginas de arquivo (agzos-file). */
function installFileActions() {
  if (location.protocol !== "agzos-file:") return;
  document.addEventListener(
    "click",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.isTrusted && target?.closest("[data-agzos-open-external]")) {
        send("agzos:file-open-external", {});
      }
    },
    true,
  );
}

/**
 * Visualizador de imagem (4.1.1): imagem aberta direto numa guia (http ou arquivo local)
 * ganha zoom no cursor, arrastar, girar, espelhar, ajustes de cor, fundo, informações,
 * tela cheia e o modo de anotação (caneta, retângulo, seta, texto, desfazer, exportar PNG).
 * 5.5: copiar, salvar e editar com aviso; dicas próprias (não o title nativo).
 */
function installImageViewer() {
  const start = () => {
    const type = document.contentType || "";
    if (!type.startsWith("image/") || type === "image/svg+xml") return;
    const original = document.querySelector("body > img");
    if (!original) return;
    const image = new Image();
    image.onload = () => buildImageViewer(image, original, type);
    image.src = original.currentSrc || original.src;
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else start();
}

// --- 5.5 (bloco I): aviso curto na página e bytes de imagens blob: -------------------

/**
 * Aviso curto no rodapé da guia ("Imagem salva em Downloads", "Imagem copiada"), num
 * shadow root fechado. O main manda só o texto e, para "Mostrar na pasta", um id; o caminho
 * nunca chega à página.
 */
let toastHost = null;
function pageToast({ text, tone, id, action } = {}) {
  if (typeof text !== "string" || !text) return;
  if (!toastHost || !toastHost.host.isConnected) {
    const host = document.createElement("div");
    host.style.cssText =
      "position:fixed;left:0;right:0;bottom:24px;z-index:2147483647;display:flex;justify-content:center;pointer-events:none";
    const root = host.attachShadow({ mode: "closed" });
    root.innerHTML = `
<style>
:host { all: initial; }
.toast { pointer-events: auto; display: flex; align-items: center; gap: 12px; max-width: min(560px, calc(100vw - 32px)); padding: 10px 12px 10px 16px; border-radius: 12px; background: rgba(24,23,22,.94); color: #f4f2ef; font: 13px/1.35 system-ui, sans-serif; box-shadow: 0 8px 28px rgba(0,0,0,.35); opacity: 0; transform: translateY(8px); transition: opacity .18s, transform .18s; }
.toast.show { opacity: 1; transform: none; }
.toast.error { background: rgba(120,24,20,.96); }
.text { overflow-wrap: anywhere; }
button { flex: none; font: 600 13px/1 system-ui, sans-serif; color: #ff8a73; background: rgba(255,255,255,.1); border: 0; border-radius: 8px; padding: 7px 10px; cursor: pointer; }
button:hover { background: rgba(255,255,255,.18); }
button[hidden] { display: none; }
</style>
<div class="toast" role="status" aria-live="polite"><span class="text"></span><button type="button" hidden></button></div>`;
    toastHost = {
      host,
      box: root.querySelector(".toast"),
      text: root.querySelector(".text"),
      button: root.querySelector("button"),
      id: "",
      timer: 0,
    };
    toastHost.button.addEventListener("click", (event) => {
      if (!event.isTrusted || !toastHost.id) return;
      send("agzos:page-toast-action", { id: toastHost.id });
      toastHost.box.classList.remove("show");
    });
    toastHost.box.addEventListener("pointerenter", () => clearTimeout(toastHost.timer));
    toastHost.box.addEventListener("pointerleave", () => hideToastLater(2500));
    (document.body ?? document.documentElement).appendChild(host);
  }
  toastHost.text.textContent = text.slice(0, 300);
  toastHost.id = typeof id === "string" ? id : "";
  toastHost.button.hidden = !toastHost.id || !action;
  toastHost.button.textContent = typeof action === "string" ? action.slice(0, 40) : "";
  toastHost.box.classList.toggle("error", tone === "error");
  // No visualizador, acima da barra de anotações.
  toastHost.host.style.bottom = document.querySelector("[data-agzos-viewer]") ? "96px" : "24px";
  toastHost.host.dataset.agzosToast = tone === "error" ? "error" : "ok";
  requestAnimationFrame(() => toastHost.box.classList.add("show"));
  hideToastLater(tone === "error" ? 7000 : 5000);
}
function hideToastLater(ms) {
  clearTimeout(toastHost.timer);
  toastHost.timer = setTimeout(() => toastHost.box.classList.remove("show"), ms);
}

if (!PANEL && TOP) {
  ipcRenderer.on("agzos:page-toast", (_event, payload) => {
    try {
      pageToast(payload);
    } catch {
      // Página sem DOM (descarregando): o aviso some.
    }
  });
  // O blob só existe na origem da página: lido aqui e devolvido ao main, com limite.
  ipcRenderer.on("agzos:image-blob", async (_event, { id, url } = {}) => {
    let bytes = null;
    try {
      if (typeof url === "string" && url.startsWith("blob:")) {
        const blob = await (await fetch(url)).blob();
        if (blob.size > 0 && blob.size <= 60 * 1024 * 1024) {
          bytes = new Uint8Array(await blob.arrayBuffer());
        }
      }
    } catch {
      bytes = null;
    }
    send("agzos:image-blob-reply", { id, bytes });
  });
}

const VIEWER_BACKGROUNDS = [
  ["dark", "Escuro"],
  ["light", "Claro"],
  ["checker", "Xadrez"],
];

function buildImageViewer(image, original, type) {
  const rawName = location.protocol === "data:" ? "" : location.pathname.split("/").pop() || "";
  let name = "imagem";
  try {
    name = decodeURIComponent(rawName) || "imagem";
  } catch {
    name = rawName || "imagem";
  }
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;z-index:2147483646";
  host.dataset.agzosViewer = "";
  const root = host.attachShadow({ mode: "closed" });
  original.style.display = "none";
  document.body.style.margin = "0";
  document.body.style.overflow = "hidden";
  document.body.appendChild(host);

  root.innerHTML = `
<style>
:host { all: initial; }
* { box-sizing: border-box; font: 13px/1.3 system-ui, sans-serif; }
.stage { position: absolute; inset: 0; cursor: grab; background: #111; }
.stage[data-bg="light"] { background: #f4f2ef; }
.stage[data-bg="checker"] { background: repeating-conic-gradient(#3a3a3a 0% 25%, #2a2a2a 0% 50%) 0 0 / 24px 24px; }
.stage.drag { cursor: grabbing; }
.stage.draw { cursor: crosshair; }
.stage.draw[data-tool="text"] { cursor: text; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.bar { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; align-items: center; padding: 4px; border-radius: 12px; background: rgba(24,23,22,.9); color: #eee; box-shadow: 0 6px 24px rgba(0,0,0,.35); transition: opacity .2s; width: max-content; max-width: calc(100% - 24px); }
.bar.idle { opacity: 0; pointer-events: none; }
.bar[hidden] { display: none; }
.bar.canvas-bar { top: auto; bottom: 12px; }
button, select { color: inherit; background: transparent; border: 0; border-radius: 8px; padding: 6px 8px; cursor: pointer; white-space: nowrap; }
button:hover:not(:disabled), button.on { background: rgba(255,255,255,.14); }
button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid #ff8a73; outline-offset: 1px; }
button.on { color: #ff8a73; }
button:disabled { opacity: .4; cursor: default; }
button.busy { opacity: .6; cursor: progress; }
select { background: rgba(255,255,255,.06); }
select option { background: #222; color: #eee; }
.sep { flex: none; width: 1px; height: 20px; background: rgba(255,255,255,.18); margin: 0 4px; }
.zoom { min-width: 52px; text-align: center; font-variant-numeric: tabular-nums; }
.hint { padding: 0 8px; color: #bbb; white-space: nowrap; }
.panel { position: absolute; right: 12px; top: 64px; width: 260px; padding: 12px; border-radius: 12px; background: rgba(24,23,22,.94); color: #eee; display: grid; gap: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.35); }
.panel[hidden] { display: none; }
.panel h2 { margin: 0; font-weight: 600; }
.panel label { display: grid; grid-template-columns: 1fr auto; gap: 4px; }
.panel label input { grid-column: 1 / -1; }
.panel output { color: #aaa; font-variant-numeric: tabular-nums; }
.panel input[type=range] { width: 100%; accent-color: #ff8a73; }
.panel .reset-filters { justify-self: start; background: rgba(255,255,255,.08); }
.panel dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; margin: 0; }
.panel dt { color: #aaa; }
.panel dd { margin: 0; word-break: break-all; }
input[type=color] { width: 28px; height: 28px; border: 0; background: none; padding: 0; cursor: pointer; }
.tip { position: absolute; z-index: 3; max-width: 280px; padding: 6px 9px; border-radius: 8px; background: #f4f2ef; color: #1b1a19; font-size: 12px; pointer-events: none; box-shadow: 0 4px 14px rgba(0,0,0,.3); opacity: 0; transition: opacity .12s; }
.tip.show { opacity: 1; }
.text-entry { position: absolute; z-index: 2; min-width: 160px; padding: 4px 6px; border-radius: 6px; border: 1px dashed rgba(255,255,255,.7); background: rgba(0,0,0,.35); outline: none; }
</style>
<div class="stage" data-bg="dark"><canvas></canvas></div>
<div class="bar main-bar" role="toolbar" aria-label="Visualizador de imagem">
  <button data-act="out" data-tip="Diminuir o zoom (−)">−</button>
  <button data-act="fit" class="zoom" data-tip="Ajustar à tela (0). O número é o zoom atual">100%</button>
  <button data-act="in" data-tip="Aumentar o zoom (+)">+</button>
  <button data-act="actual" data-tip="Tamanho real, 100 % (1)">1:1</button>
  <span class="sep"></span>
  <button data-act="rotl" data-tip="Girar à esquerda (Shift+R)">⟲</button>
  <button data-act="rotr" data-tip="Girar à direita (R)">⟳</button>
  <button data-act="fliph" data-tip="Espelhar na horizontal (H)">⇋</button>
  <button data-act="flipv" data-tip="Espelhar na vertical (V)">⇵</button>
  <span class="sep"></span>
  <button data-act="adjust" data-tip="Brilho, contraste, saturação e cores (J)">Ajustes</button>
  <button data-act="bg" class="bg" data-tip="Trocar o fundo: escuro, claro ou xadrez (B)">Fundo: Escuro</button>
  <button data-act="info" data-tip="Nome, dimensões, tipo e endereço da imagem (I)">Info</button>
  <button data-act="canvas" data-tip="Anotar: caneta, marca-texto, retângulo, seta e texto (C)">Anotar</button>
  <span class="sep"></span>
  <button data-act="copy" data-tip="Copiar a imagem como está na tela, com giros, cores e anotações">Copiar</button>
  <button data-act="save" data-tip="Salvar o arquivo original no computador (S)">Salvar</button>
  <button data-act="edit" data-tip="Abrir no Agzos Imagem: camadas, recorte e filtros (E)">Editar</button>
  <button data-act="full" data-tip="Tela cheia (F)">⛶</button>
  <button data-act="reset" data-tip="Voltar ao zoom, giro, espelho e cores originais (as anotações ficam)">Restaurar</button>
</div>
<div class="bar canvas-bar" role="toolbar" aria-label="Anotações" hidden>
  <button data-tool="pen" class="on" data-tip="Caneta: desenho livre (P)">Caneta</button>
  <button data-tool="marker" data-tip="Marca-texto: traço largo e transparente (M)">Marca-texto</button>
  <button data-tool="rect" data-tip="Retângulo: arraste para desenhar (Q)">Retângulo</button>
  <button data-tool="arrow" data-tip="Seta: arraste do início até a ponta (A)">Seta</button>
  <button data-tool="text" data-tip="Texto: clique na imagem e escreva; Enter confirma (T)">Texto</button>
  <span class="sep"></span>
  <input type="color" value="#ff3b30" aria-label="Cor" data-tip="Cor da anotação" />
  <select aria-label="Espessura" data-tip="Espessura do traço e tamanho do texto"><option value="2">Fina</option><option value="5" selected>Média</option><option value="10">Grossa</option></select>
  <span class="sep"></span>
  <button data-act="undo" data-tip="Desfazer a última anotação (Ctrl+Z)" disabled>Desfazer</button>
  <button data-act="clear" data-tip="Apagar todas as anotações (dá para desfazer)" disabled>Limpar</button>
  <button data-act="export" data-tip="Salvar uma cópia em PNG com giros, cores e anotações">Exportar PNG</button>
  <button data-act="canvas" data-tip="Concluir as anotações (Esc); elas continuam na imagem">Concluir</button>
</div>
<div class="panel" data-panel="adjust" role="dialog" aria-label="Ajustes de cor" hidden>
  <h2>Ajustes de cor</h2>
  <label>Brilho <output data-out="brightness">100%</output><input type="range" data-filter="brightness" min="0" max="200" value="100" /></label>
  <label>Contraste <output data-out="contrast">100%</output><input type="range" data-filter="contrast" min="0" max="200" value="100" /></label>
  <label>Saturação <output data-out="saturate">100%</output><input type="range" data-filter="saturate" min="0" max="200" value="100" /></label>
  <label>Tons de cinza <output data-out="grayscale">0%</output><input type="range" data-filter="grayscale" min="0" max="100" value="0" /></label>
  <label>Inverter cores <output data-out="invert">0%</output><input type="range" data-filter="invert" min="0" max="100" value="0" /></label>
  <button class="reset-filters" data-act="resetFilters" data-tip="Volta todos os ajustes de cor ao original">Zerar ajustes</button>
</div>
<div class="panel" data-panel="info" role="dialog" aria-label="Informações da imagem" hidden><h2>Informações</h2><dl></dl></div>
<div class="tip" role="tooltip"></div>`;

  const stage = root.querySelector(".stage");
  const canvas = root.querySelector("canvas");
  const bar = root.querySelector(".main-bar");
  const canvasBar = root.querySelector(".canvas-bar");
  const zoomLabel = root.querySelector(".zoom");
  const color = root.querySelector("input[type=color]");
  const width = root.querySelector("select");
  const tip = root.querySelector(".tip");
  const g = canvas.getContext("2d");
  const W = image.naturalWidth;
  const H = image.naturalHeight;
  const DEFAULT_FILTERS = {
    brightness: 100,
    contrast: 100,
    saturate: 100,
    grayscale: 0,
    invert: 0,
  };
  const filters = { ...DEFAULT_FILTERS };
  const view = { scale: 1, x: 0, y: 0, rot: 0, fx: 1, fy: 1 };
  const shapes = [];
  // Desfazer: cada passo é "add" (uma anotação) ou "clear" (com as que foram apagadas).
  const history = [];
  let mode = "view";
  let tool = "pen";
  let background = 0;
  let textEntry = null;

  const filterText = () =>
    `brightness(${filters.brightness}%) contrast(${filters.contrast}%) saturate(${filters.saturate}%) grayscale(${filters.grayscale}%) invert(${filters.invert}%)`;
  const rotated = () => view.rot % 180 !== 0;
  const size = () => ({ w: stage.clientWidth, h: stage.clientHeight });
  const button = (act) => root.querySelector(`.main-bar [data-act="${act}"]`);

  function fitScale(upscale) {
    const { w, h } = size();
    const iw = rotated() ? H : W;
    const ih = rotated() ? W : H;
    const scale = Math.min((w - 32) / iw, (h - 32) / ih);
    return upscale ? scale : Math.min(1, scale);
  }
  function center(scale) {
    const { w, h } = size();
    view.scale = scale;
    view.x = w / 2;
    view.y = h / 2;
    draw();
  }
  const matrix = () =>
    new DOMMatrix()
      .translate(view.x, view.y)
      .rotate(view.rot)
      .scale(view.scale * view.fx, view.scale * view.fy);
  function toImage(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const point = matrix()
      .inverse()
      .transformPoint(new DOMPoint(clientX - rect.left, clientY - rect.top));
    return { x: point.x + W / 2, y: point.y + H / 2 };
  }
  const textSize = (strokeWidth) => Math.max(14, strokeWidth * 6);

  function drawShapes(context) {
    for (const shape of shapes) {
      context.save();
      context.strokeStyle = shape.color;
      context.fillStyle = shape.color;
      context.lineWidth = shape.width;
      context.lineCap = "round";
      context.lineJoin = "round";
      if (shape.tool === "marker") {
        context.globalAlpha = 0.35;
        context.lineWidth = shape.width * 4;
      }
      if (shape.tool === "pen" || shape.tool === "marker") {
        context.beginPath();
        shape.points.forEach((p, i) => (i ? context.lineTo(p.x, p.y) : context.moveTo(p.x, p.y)));
        if (shape.points.length === 1) context.lineTo(shape.points[0].x + 0.1, shape.points[0].y);
        context.stroke();
      } else if (shape.tool === "rect") {
        const [a, b] = shape.points;
        context.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      } else if (shape.tool === "arrow") {
        const [a, b] = shape.points;
        const angle = Math.atan2(b.y - a.y, b.x - a.x);
        const head = Math.max(10, shape.width * 4);
        context.beginPath();
        context.moveTo(a.x, a.y);
        context.lineTo(b.x, b.y);
        context.moveTo(b.x, b.y);
        context.lineTo(b.x - head * Math.cos(angle - 0.45), b.y - head * Math.sin(angle - 0.45));
        context.moveTo(b.x, b.y);
        context.lineTo(b.x - head * Math.cos(angle + 0.45), b.y - head * Math.sin(angle + 0.45));
        context.stroke();
      } else if (shape.tool === "text") {
        // Texto escrito com a imagem girada/espelhada fica legível como foi escrito.
        const [origin] = shape.points;
        context.translate(origin.x, origin.y);
        context.scale(shape.fx ?? 1, shape.fy ?? 1);
        context.rotate((-(shape.rot ?? 0) * Math.PI) / 180);
        context.translate(-origin.x, -origin.y);
        context.font = `${textSize(shape.width)}px system-ui, sans-serif`;
        context.textBaseline = "top";
        String(shape.text)
          .split("\n")
          .forEach((line, index) =>
            context.fillText(
              line,
              shape.points[0].x,
              shape.points[0].y + index * textSize(shape.width) * 1.2,
            ),
          );
      }
      context.restore();
    }
  }

  function syncButtons() {
    zoomLabel.textContent = `${Math.round(view.scale * 100)}%`;
    button("actual").classList.toggle("on", Math.abs(view.scale - 1) < 0.001);
    button("fliph").classList.toggle("on", view.fx < 0);
    button("flipv").classList.toggle("on", view.fy < 0);
    button("canvas").classList.toggle("on", mode === "canvas");
    button("adjust").classList.toggle("on", !root.querySelector('[data-panel="adjust"]').hidden);
    button("info").classList.toggle("on", !root.querySelector('[data-panel="info"]').hidden);
    button("full").classList.toggle("on", Boolean(document.fullscreenElement));
    button("bg").textContent = `Fundo: ${VIEWER_BACKGROUNDS[background][1]}`;
    root.querySelector('[data-act="undo"]').disabled = history.length === 0;
    root.querySelector('[data-act="clear"]').disabled = shapes.length === 0;
    for (const item of root.querySelectorAll("[data-tool]"))
      item.classList.toggle("on", item.dataset.tool === tool);
    stage.dataset.tool = tool;
    host.dataset.state = JSON.stringify({
      mode,
      tool,
      zoom: Math.round(view.scale * 100),
      rot: view.rot,
      fx: view.fx,
      fy: view.fy,
      bg: VIEWER_BACKGROUNDS[background][0],
      shapes: shapes.length,
      filters: { ...filters },
    });
  }

  function draw() {
    const ratio = window.devicePixelRatio || 1;
    const { w, h } = size();
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    const m = matrix();
    g.setTransform(new DOMMatrix().scale(ratio, ratio).multiply(m));
    g.imageSmoothingQuality = "high";
    g.imageSmoothingEnabled = view.scale < 3;
    g.filter = filterText();
    g.drawImage(image, -W / 2, -H / 2);
    g.filter = "none";
    g.translate(-W / 2, -H / 2);
    drawShapes(g);
    syncButtons();
  }

  function zoomAt(factor, clientX, clientY) {
    const next = Math.min(40, Math.max(0.02, view.scale * factor));
    const rect = canvas.getBoundingClientRect();
    const px = (clientX ?? rect.left + rect.width / 2) - rect.left;
    const py = (clientY ?? rect.top + rect.height / 2) - rect.top;
    view.x = px - ((px - view.x) * next) / view.scale;
    view.y = py - ((py - view.y) * next) / view.scale;
    view.scale = next;
    draw();
  }

  function showInfo() {
    const dl = root.querySelector('[data-panel="info"] dl');
    const address = location.protocol === "data:" ? "imagem embutida (data:)" : location.href;
    const rows = [
      ["Nome", name],
      ["Dimensões", `${W} × ${H} px`],
      ["Tipo", type.replace("image/", "").toUpperCase()],
      ["Endereço", address.split("?")[0].slice(0, 300)],
    ];
    dl.textContent = "";
    for (const [term, value] of rows) {
      const dt = document.createElement("dt");
      dt.textContent = term;
      const dd = document.createElement("dd");
      dd.textContent = value;
      dl.append(dt, dd);
    }
  }

  /** PNG da imagem como está (giros, espelhos, cores e anotações), em bytes. */
  async function renderPng() {
    const out = document.createElement("canvas");
    out.width = rotated() ? H : W;
    out.height = rotated() ? W : H;
    const context = out.getContext("2d");
    const paint = (source) => {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, out.width, out.height);
      context.translate(out.width / 2, out.height / 2);
      context.rotate((view.rot * Math.PI) / 180);
      context.scale(view.fx, view.fy);
      context.filter = filterText();
      context.drawImage(source, -W / 2, -H / 2);
      context.filter = "none";
      context.translate(-W / 2, -H / 2);
      drawShapes(context);
    };
    const toBlob = () =>
      new Promise((resolve) => {
        try {
          out.toBlob(resolve, "image/png");
        } catch {
          resolve(null);
        }
      });
    paint(image);
    let blob = await toBlob();
    if (!blob) {
      // Imagem de outra origem (file://): o main entrega os bytes desta própria página.
      const bytes = await ipcRenderer.invoke("agzos:image-bytes").catch(() => null);
      if (!bytes) return null;
      paint(await createImageBitmap(new Blob([bytes])));
      blob = await toBlob();
    }
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  }

  /** Botão ocupado enquanto o main trabalha; o aviso do resultado vem do main. */
  async function busy(act, job) {
    const target = button(act) ?? root.querySelector(`[data-act="${act}"]`);
    if (target?.classList.contains("busy")) return;
    target?.classList.add("busy");
    try {
      await job();
    } catch {
      pageToast({ text: "Não foi possível concluir a ação.", tone: "error" });
    } finally {
      target?.classList.remove("busy");
    }
  }
  const viewer = (payload) => ipcRenderer.invoke("agzos:image-viewer", payload);
  async function withPng(action) {
    const bytes = await renderPng();
    if (!bytes) {
      pageToast({ text: "Não foi possível gerar o PNG desta imagem.", tone: "error" });
      return;
    }
    await viewer({ action, bytes, name });
  }

  function setMode(next) {
    commitText();
    mode = next;
    canvasBar.hidden = mode !== "canvas";
    stage.classList.toggle("draw", mode === "canvas");
    if (mode === "canvas") bar.classList.remove("idle");
    else wake();
    draw();
  }
  const toggleCanvas = () => setMode(mode === "canvas" ? "view" : "canvas");

  function togglePanel(nameOf) {
    for (const panel of root.querySelectorAll(".panel")) {
      panel.hidden = panel.dataset.panel !== nameOf || !panel.hidden;
    }
    if (nameOf === "info") showInfo();
    placePanels();
    syncButtons();
  }

  /** Painéis logo abaixo da barra de cima (que quebra em duas linhas em janela estreita). */
  function placePanels() {
    const top = `${Math.round(bar.getBoundingClientRect().bottom + 8)}px`;
    for (const panel of root.querySelectorAll(".panel")) panel.style.top = top;
  }

  function setFilters(values) {
    Object.assign(filters, values);
    for (const input of root.querySelectorAll("[data-filter]")) {
      input.value = filters[input.dataset.filter];
      root.querySelector(`[data-out="${input.dataset.filter}"]`).textContent =
        `${filters[input.dataset.filter]}%`;
    }
  }

  function addShape(shape) {
    shapes.push(shape);
    history.push({ type: "add", shape });
  }

  /** Texto: campo na posição do clique; Enter confirma, Shift+Enter quebra, Esc cancela. */
  function openTextEntry(clientX, clientY) {
    commitText();
    const point = toImage(clientX, clientY);
    const field = document.createElement("textarea");
    field.className = "text-entry";
    field.rows = 1;
    field.setAttribute("aria-label", "Texto da anotação");
    field.placeholder = "Escreva e tecle Enter";
    const rect = stage.getBoundingClientRect();
    field.style.left = `${clientX - rect.left}px`;
    field.style.top = `${clientY - rect.top}px`;
    field.style.color = color.value;
    field.style.font = `${Math.max(13, textSize(Number(width.value)) * view.scale)}px system-ui, sans-serif`;
    textEntry = {
      field,
      point,
      color: color.value,
      width: Number(width.value),
      rot: view.rot,
      fx: view.fx,
      fy: view.fy,
    };
    field.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        commitText();
      } else if (event.key === "Escape") {
        event.preventDefault();
        cancelText();
      }
    });
    field.addEventListener("blur", () => commitText());
    root.appendChild(field);
    setTimeout(() => field.focus(), 0);
  }
  function commitText() {
    if (!textEntry) return;
    const { field, point } = textEntry;
    const text = field.value.trim();
    const entry = textEntry;
    textEntry = null;
    field.remove();
    if (text) {
      addShape({
        tool: "text",
        color: entry.color,
        width: entry.width,
        points: [point],
        text,
        rot: entry.rot,
        fx: entry.fx,
        fy: entry.fy,
      });
    }
    draw();
  }
  function cancelText() {
    if (!textEntry) return;
    textEntry.field.remove();
    textEntry = null;
  }

  const actions = {
    in: () => zoomAt(1.25),
    out: () => zoomAt(0.8),
    fit: () => center(fitScale(true)),
    actual: () => center(1),
    rotl: () => {
      view.rot = (view.rot + 270) % 360;
      center(fitScale(false));
    },
    rotr: () => {
      view.rot = (view.rot + 90) % 360;
      center(fitScale(false));
    },
    fliph: () => {
      view.fx *= -1;
      draw();
    },
    flipv: () => {
      view.fy *= -1;
      draw();
    },
    adjust: () => togglePanel("adjust"),
    info: () => togglePanel("info"),
    bg: () => {
      background = (background + 1) % VIEWER_BACKGROUNDS.length;
      stage.dataset.bg = VIEWER_BACKGROUNDS[background][0];
      syncButtons();
    },
    canvas: toggleCanvas,
    full: () =>
      document.fullscreenElement ? void document.exitFullscreen() : void host.requestFullscreen(),
    resetFilters: () => {
      setFilters(DEFAULT_FILTERS);
      draw();
    },
    reset: () => {
      setFilters(DEFAULT_FILTERS);
      view.rot = 0;
      view.fx = 1;
      view.fy = 1;
      center(fitScale(false));
    },
    undo: () => {
      const step = history.pop();
      if (!step) return;
      if (step.type === "add") {
        const index = shapes.lastIndexOf(step.shape);
        if (index >= 0) shapes.splice(index, 1);
      } else if (step.type === "clear") {
        shapes.push(...step.shapes);
      }
      draw();
    },
    clear: () => {
      if (!shapes.length) return;
      history.push({ type: "clear", shapes: shapes.splice(0) });
      draw();
    },
    export: () => void busy("export", () => withPng("export")),
    copy: () => void busy("copy", () => withPng("copy")),
    save: () => void busy("save", () => viewer({ action: "save" })),
    // 5.5: site ou arquivo; o main baixa pela session da guia e avisa se não der.
    edit: () => void busy("edit", () => viewer({ action: "edit" })),
  };

  const chooseTool = (next) => {
    commitText();
    tool = next;
    syncButtons();
  };

  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target.closest("button") : null;
    if (!target || target.disabled) return;
    hideTip();
    if (target.dataset.act) actions[target.dataset.act]?.();
    if (target.dataset.tool) chooseTool(target.dataset.tool);
  });
  root.addEventListener("input", (event) => {
    const input = event.target;
    if (input?.dataset?.filter) {
      setFilters({ [input.dataset.filter]: Number(input.value) });
      draw();
    }
  });

  // Dicas do app (não o title nativo): aparecem depois de um instante, abaixo da barra de
  // cima e acima da de anotações.
  let tipTimer = 0;
  let tipFor = null;
  function hideTip() {
    clearTimeout(tipTimer);
    tipFor = null;
    tip.classList.remove("show");
    delete host.dataset.tip;
  }
  function showTip(target) {
    const text = target.dataset.tip;
    if (!text) return;
    tipFor = target;
    tip.textContent = text;
    const rect = target.getBoundingClientRect();
    const box = tip.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, rect.left + rect.width / 2 - box.width / 2),
      window.innerWidth - box.width - 8,
    );
    // Abaixo da barra de cima inteira (ela pode ter duas linhas) e acima da de anotações.
    const owner = (target.closest(".bar, .panel") ?? target).getBoundingClientRect();
    const below = !target.closest(".canvas-bar");
    tip.style.left = `${left}px`;
    tip.style.top = below ? `${owner.bottom + 6}px` : `${owner.top - box.height - 6}px`;
    tip.classList.add("show");
    host.dataset.tip = text;
  }
  root.addEventListener("pointerover", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-tip]") : null;
    if (!target || target === tipFor) return;
    hideTip();
    tipFor = target;
    tipTimer = setTimeout(() => showTip(target), 450);
  });
  root.addEventListener("pointerout", (event) => {
    const next = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (tipFor && next && tipFor.contains(next)) return;
    hideTip();
  });
  root.addEventListener("focusin", (event) => {
    const target = event.target instanceof Element ? event.target.closest("[data-tip]") : null;
    if (target && target.matches(":focus-visible")) showTip(target);
  });
  root.addEventListener("focusout", hideTip);

  let drag = null;
  stage.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    if (mode === "canvas" && tool === "text") {
      event.preventDefault();
      openTextEntry(event.clientX, event.clientY);
      return;
    }
    commitText();
    stage.setPointerCapture(event.pointerId);
    if (mode === "canvas") {
      const point = toImage(event.clientX, event.clientY);
      const shape = {
        tool,
        color: color.value,
        width: Number(width.value),
        points: tool === "pen" || tool === "marker" ? [point] : [point, point],
      };
      drag = { shape };
      addShape(shape);
      draw();
      return;
    }
    drag = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
    stage.classList.add("drag");
  });
  stage.addEventListener("pointermove", (event) => {
    wake();
    if (!drag) return;
    if (drag.shape) {
      const point = toImage(event.clientX, event.clientY);
      if (drag.shape.tool === "pen" || drag.shape.tool === "marker") drag.shape.points.push(point);
      else drag.shape.points[1] = point;
    } else {
      view.x = drag.vx + event.clientX - drag.x;
      view.y = drag.vy + event.clientY - drag.y;
    }
    draw();
  });
  const end = () => {
    drag = null;
    stage.classList.remove("drag");
  };
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);
  stage.addEventListener("dblclick", () => {
    if (mode !== "view") return;
    const fit = fitScale(false);
    center(Math.abs(view.scale - fit) < 0.01 ? 1 : fit);
  });
  stage.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || event.metaKey) return; // Zoom da página continua do navegador.
      event.preventDefault();
      zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
    },
    { passive: false },
  );

  let idleTimer = null;
  function wake() {
    bar.classList.remove("idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (mode === "view" && !bar.matches(":hover") && !root.querySelector(".panel:not([hidden])"))
        bar.classList.add("idle");
    }, 2500);
  }

  document.addEventListener("fullscreenchange", () => syncButtons());

  window.addEventListener("keydown", (event) => {
    if (textEntry) return;
    // Foco num campo da barra (cor, espessura): as letras não viram atalho.
    if (root.activeElement?.matches("input, select, textarea")) return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "z" &&
        mode === "canvas"
      ) {
        event.preventDefault();
        actions.undo();
      }
      return;
    }
    const keys = {
      "+": "in",
      "=": "in",
      "-": "out",
      0: "fit",
      1: "actual",
      r: "rotr",
      R: "rotl",
      h: "fliph",
      v: "flipv",
      j: "adjust",
      b: "bg",
      i: "info",
      c: "canvas",
      s: "save",
      e: "edit",
      f: "full",
    };
    const tools = { p: "pen", m: "marker", q: "rect", a: "arrow", t: "text" };
    if (event.key === "Escape") {
      if (mode === "canvas") {
        setMode("view");
        return;
      }
      if (root.querySelector(".panel:not([hidden])")) {
        togglePanel("");
        return;
      }
    }
    if (mode === "canvas" && tools[event.key]) {
      event.preventDefault();
      chooseTool(tools[event.key]);
      return;
    }
    const act = keys[event.key];
    if (act) {
      event.preventDefault();
      wake();
      actions[act]();
    }
  });
  new ResizeObserver(() => {
    draw();
    placePanels();
  }).observe(stage);
  document.title = `${name} (${W}×${H})`;
  center(fitScale(false));
  wake();
}
