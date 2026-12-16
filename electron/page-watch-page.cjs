"use strict";

// Monitor de páginas (5.5.6): código que roda no mundo isolado 4142 da guia. Dois usos:
// (1) devolver o HTML já renderizado (depois de rolar até o fim) para o main extrair os itens;
// (2) o modo "Escolher itens na página": o usuário passa o mouse, clica num item e a barra
// mostra quantos itens iguais existem. Nada é injetado no mundo da página; o DOM da mira é
// montado sem innerHTML, dentro de um host com shadow root fechado.

const { PAGE_WATCH_WORLD, rulesSource } = require("./page-watch-rules.cjs");

const MAX_HTML = 5 * 1024 * 1024;

/**
 * Extração renderizada. Rola até o fim (para listas com carregamento preguiçoso), espera
 * ~1 s e devolve `{ html }` (até 5 MB). `selector` só serve de espera curta: se informado e
 * ainda não existir, espera até 3 s por ele; a extração em si roda no main (`extractItems`).
 */
function extractSource(selector) {
  const wanted = typeof selector === "string" ? selector.slice(0, 500) : "";
  return `(async () => {
    const MAX = ${MAX_HTML};
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));
    const x0 = window.scrollX;
    const y0 = window.scrollY;
    try {
      const root = document.scrollingElement || document.documentElement;
      window.scrollTo(0, root.scrollHeight);
    } catch {}
    await wait(1000);
    const wanted = ${JSON.stringify(wanted)};
    if (wanted) {
      for (let i = 0; i < 6; i++) {
        let found = false;
        try { found = !!document.querySelector(wanted); } catch { found = true; }
        if (found) break;
        await wait(500);
      }
    }
    let html = document.documentElement.outerHTML;
    if (html.length > MAX) html = html.slice(0, MAX);
    try { window.scrollTo(x0, y0); } catch {}
    return { html };
  })()`;
}

/** Corpo do modo ensinar. Recebe as regras (`rulesSource`) e o token da ligação. */
function teachPage(rules, token) {
  const KEY = "__agzosPageWatchTeach";
  try {
    if (window[KEY]) window[KEY]();
  } catch {}
  const prefix = "agzos-page-watch:" + token + ":";
  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "closed" });
  const box = document.createElement("div");
  box.style.cssText =
    "position:fixed;display:none;pointer-events:none;border:2px solid #6d5efc;background:rgba(109,94,252,.15);border-radius:4px;box-sizing:border-box;";
  const bar = document.createElement("div");
  bar.style.cssText =
    "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);pointer-events:auto;display:flex;gap:10px;align-items:center;padding:8px 12px;border-radius:10px;background:#16161d;color:#fff;font:13px system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.4);";
  const label = document.createElement("span");
  label.textContent = "Clique num item da lista";
  const save = document.createElement("button");
  save.textContent = "Salvar";
  save.disabled = true;
  const cancel = document.createElement("button");
  cancel.textContent = "Cancelar";
  for (const button of [save, cancel]) {
    button.style.cssText =
      "font:inherit;padding:4px 10px;border-radius:6px;border:1px solid #444;background:#2a2a36;color:#fff;cursor:pointer;";
  }
  bar.append(label, " · ", save, " · ", cancel);
  root.append(box, bar);
  (document.body || document.documentElement).appendChild(host);

  let chosen = null;
  const signature = (el) => {
    let sig = el.tagName.toLowerCase();
    for (const cls of el.classList) if (rules.stableClass(cls)) sig += "." + cls;
    return sig;
  };
  const sameSigCount = (el) => {
    const parent = el.parentElement;
    if (!parent) return 0;
    const sig = signature(el);
    let count = 0;
    for (const sib of parent.children) if (sib !== el && signature(sib) === sig) count++;
    return count;
  };
  const isOurs = (event) => event.composedPath().includes(host);
  const itemOf = (target) => {
    for (let el = target; el && el !== document.body && el !== document.documentElement;) {
      if (el.nodeType === 1 && sameSigCount(el) >= 1) return el;
      el = el.parentElement;
    }
    return null;
  };
  const pathOf = (item) => {
    const path = [];
    for (let el = item; el && el.nodeType === 1; el = el.parentElement) {
      const parent = el.parentElement;
      const sig = signature(el);
      let index = 0;
      let same = 0;
      if (parent) {
        let i = 0;
        for (const sib of parent.children) {
          if (sib === el) index = i;
          if (sib !== el && signature(sib) === sig) same++;
          i++;
        }
      }
      path.push({
        tag: el.tagName.toLowerCase(),
        id: el.id || undefined,
        classes: Array.from(el.classList),
        index,
        // o item escolhido é sempre a âncora do seletor (selectorFromPath exige >= 2)
        sameSigSiblings: el === item ? Math.max(same, 2) : same,
      });
      if (el === document.body) break;
    }
    return path;
  };
  const http = (value) => (typeof value === "string" && /^https?:\/\//i.test(value) ? value : "");
  const sampleOf = (item) => {
    const head = item.querySelector("h1,h2,h3,h4,h5,h6,a");
    const title = ((head && head.textContent) || item.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 120);
    const img = item.querySelector("img");
    return { title, image: img ? http(img.currentSrc || img.src) : "" };
  };

  const cleanup = () => {
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("mousedown", onSwallow, true);
    document.removeEventListener("pointerdown", onSwallow, true);
    document.removeEventListener("keydown", onKey, true);
    host.remove();
    try {
      delete window[KEY];
    } catch {}
  };
  const reply = (payload) => {
    cleanup();
    console.log(prefix + JSON.stringify(payload));
  };
  function onMove(event) {
    if (isOurs(event)) return;
    const item = itemOf(event.target);
    if (!item) {
      box.style.display = "none";
      return;
    }
    const rect = item.getBoundingClientRect();
    box.style.display = "block";
    box.style.left = rect.left + "px";
    box.style.top = rect.top + "px";
    box.style.width = rect.width + "px";
    box.style.height = rect.height + "px";
  }
  function onClick(event) {
    if (isOurs(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const item = itemOf(event.target);
    if (!item) return;
    const selector = rules.selectorFromPath(pathOf(item));
    let count = 0;
    try {
      count = selector ? document.querySelectorAll(selector).length : 0;
    } catch {}
    chosen = { selector, count, sample: sampleOf(item) };
    label.textContent = count + (count === 1 ? " item encontrado" : " itens encontrados");
    save.disabled = !selector || count < 1;
  }
  function onSwallow(event) {
    if (isOurs(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function onKey(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      reply({ cancel: true });
    }
  }
  save.addEventListener("click", () => {
    if (chosen) reply(chosen);
  });
  cancel.addEventListener("click", () => reply({ cancel: true }));
  document.addEventListener("mousemove", onMove, true);
  document.addEventListener("click", onClick, true);
  document.addEventListener("mousedown", onSwallow, true);
  document.addEventListener("pointerdown", onSwallow, true);
  document.addEventListener("keydown", onKey, true);
  window[KEY] = cleanup;
}

/** Liga o modo ensinar; o token entra como literal JSON (aspas escapadas). */
function teachSource(token) {
  return `(${teachPage.toString()})(${rulesSource()}, ${JSON.stringify(String(token))})`;
}

/** Remove tudo do modo ensinar, sem responder. */
function teachOffSource() {
  return `(() => { try { if (window.__agzosPageWatchTeach) window.__agzosPageWatchTeach(); } catch {} return true; })()`;
}

module.exports = { PAGE_WATCH_WORLD, extractSource, teachSource, teachOffSource };
