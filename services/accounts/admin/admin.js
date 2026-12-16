// CMS do Agzos Browser. Sem framework; todo o DOM nasce de createElement/textContent.
"use strict";

const API = "/browser-admin/api";
const root = document.getElementById("root");
const state = { csrf: "", email: "", tab: "items" };

const h = (tag, props, ...children) => {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") el.className = value;
    else if (key.startsWith("on")) el.addEventListener(key.slice(2), value);
    else if (key === "value" || key === "checked" || key === "disabled") el[key] = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
};

async function call(method, path, body, raw) {
  const headers = {};
  if (method !== "GET") headers["X-Agzos-CSRF"] = state.csrf;
  if (body !== undefined && !raw) headers["Content-Type"] = "application/json";
  const response = await fetch(API + path, {
    method,
    headers,
    credentials: "same-origin",
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== "/login") {
    showLogin("Sessão expirada. Entre de novo.");
    throw new Error("sessão expirada");
  }
  if (!response.ok) throw new Error((data.error && data.error.message) || "Erro no servidor.");
  return data;
}

const message = () => h("p", { class: "msg", role: "status" });
const say = (el, text, kind) => {
  el.textContent = text;
  el.className = "msg " + (kind || "");
};

// Botão que desabilita enquanto o envio roda e mostra o erro ao lado.
function action(label, run, out, opts) {
  const button = h(
    "button",
    { type: "button", class: "btn " + ((opts && opts.kind) || "") },
    label,
  );
  button.addEventListener("click", async () => {
    if (opts && opts.confirm && !window.confirm(opts.confirm)) return;
    button.disabled = true;
    say(out, "Enviando…");
    try {
      await run();
      say(out, (opts && opts.done) || "Salvo.", "ok");
    } catch (error) {
      say(out, error.message, "error");
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

const field = (label, input) => h("label", { class: "field" }, label, input);
const check = (label, checked) => {
  const input = h("input", { type: "checkbox", checked });
  return { input, el: h("label", { class: "check" }, input, label) };
};
const select = (options, value) => {
  const el = h(
    "select",
    {},
    options.map(([v, text]) => h("option", { value: v }, text)),
  );
  el.value = value;
  return el;
};

const ACCESS = [
  ["free", "Gratuito"],
  ["premium", "Premium (gratuitos veem trancado)"],
  ["emails", "Só os e-mails da lista"],
];
const emailsOf = (text) => text.split(/[\s,;]+/).filter(Boolean);
const dateOf = (ms) => (ms ? new Date(ms).toLocaleString("pt-BR") : "—");
const inputDate = (ms) => {
  if (!ms) return "";
  const d = new Date(ms);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
const msOf = (text) => (text ? new Date(text).getTime() : null);

// --- Login ---

function showLogin(note) {
  const email = h("input", { type: "email", autocomplete: "username", required: true });
  const password = h("input", {
    type: "password",
    autocomplete: "current-password",
    required: true,
  });
  const out = message();
  if (note) say(out, note, "error");
  const submit = h("button", { type: "submit", class: "btn primary" }, "Entrar");
  const form = h(
    "form",
    { class: "card login" },
    h("h1", {}, "CMS do Agzos Browser"),
    field("E-mail da conta Agzos", email),
    field("Senha", password),
    submit,
    out,
  );
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    say(out, "Entrando…");
    try {
      const data = await call("POST", "/login", { email: email.value, password: password.value });
      state.csrf = data.csrf;
      state.email = data.email;
      showApp();
    } catch (error) {
      say(out, error.message, "error");
      submit.disabled = false;
    }
  });
  root.replaceChildren(form);
  email.focus();
}

// --- Estrutura ---

const TABS = [
  ["items", "Serviços", renderItems],
  ["flags", "Flags", renderFlags],
  ["notices", "Avisos", renderNotices],
  ["audit", "Auditoria", renderAudit],
];

function showApp() {
  const body = h("section");
  const nav = h("nav", { "aria-label": "Seções" });
  const open = (id) => {
    state.tab = id;
    for (const button of nav.children) {
      if (button.dataset.tab === id) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
    body.replaceChildren(h("p", { class: "muted" }, "Carregando…"));
    const tab = TABS.find((entry) => entry[0] === id);
    tab[2](body).catch((error) =>
      body.replaceChildren(h("p", { class: "msg error" }, error.message)),
    );
  };
  for (const [id, label] of TABS) {
    nav.append(h("button", { type: "button", "data-tab": id, onclick: () => open(id) }, label));
  }
  const logout = h("button", { type: "button", class: "btn" }, "Sair");
  logout.addEventListener("click", async () => {
    try {
      await call("POST", "/logout", {});
    } finally {
      showLogin();
    }
  });
  root.replaceChildren(
    h(
      "header",
      { class: "top" },
      h("h1", {}, "CMS do Agzos Browser"),
      h("span", { class: "muted" }, state.email),
      logout,
    ),
    nav,
    body,
  );
  open(state.tab);
}

// --- Serviços ---

async function renderItems(body) {
  const { items } = await call("GET", "/items");
  const list = h("div");
  const out = message();
  const refresh = () => renderItems(body);

  const order = items.map((item) => item.slug);
  const move = async (slug, delta) => {
    const index = order.indexOf(slug);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    order.splice(target, 0, order.splice(index, 1)[0]);
    await call("POST", "/items/order", { slugs: order });
    await refresh();
  };

  for (const item of items) list.append(itemCard(item, move, refresh));
  body.replaceChildren(
    h(
      "div",
      { class: "row" },
      h("h2", { class: "grow" }, "Serviços"),
      h(
        "button",
        {
          type: "button",
          class: "btn primary",
          onclick: () => list.prepend(itemForm(null, refresh)),
        },
        "Novo serviço",
      ),
    ),
    out,
    list,
  );
}

function itemCard(item, move, refresh) {
  const out = message();
  const icon = item.hasIcon
    ? h("img", { class: "icon", alt: "", src: `${API}/items/${item.slug}/icon?v=${item.iconEtag}` })
    : h("span", { class: "icon", "aria-hidden": "true" }, item.name.slice(0, 1).toUpperCase());
  const wrap = h("div", { class: "card" });
  const head = h(
    "div",
    { class: "row" },
    icon,
    h(
      "div",
      { class: "grow" },
      h("strong", {}, item.name),
      " ",
      h(
        "span",
        { class: "muted" },
        `${item.slug} · ${item.access} · ${item.openMode}${item.enabled ? "" : " · desativado"}`,
      ),
      h("div", { class: "muted" }, item.url),
    ),
    h(
      "button",
      {
        type: "button",
        class: "btn",
        "aria-label": `Subir ${item.name}`,
        onclick: () => move(item.slug, -1).catch((e) => say(out, e.message, "error")),
      },
      "↑",
    ),
    h(
      "button",
      {
        type: "button",
        class: "btn",
        "aria-label": `Descer ${item.name}`,
        onclick: () => move(item.slug, 1).catch((e) => say(out, e.message, "error")),
      },
      "↓",
    ),
    h(
      "button",
      {
        type: "button",
        class: "btn",
        onclick: () => wrap.replaceChildren(itemForm(item, refresh)),
      },
      "Editar",
    ),
    action(
      "Excluir",
      async () => {
        await call("DELETE", `/items/${item.slug}`);
        await refresh();
      },
      out,
      { kind: "danger", confirm: `Excluir ${item.name}?` },
    ),
  );
  wrap.append(head, out);
  return wrap;
}

function itemForm(item, refresh) {
  const isNew = item === null;
  const v = item || {
    slug: "",
    name: "",
    description: "",
    url: "https://",
    scope: "",
    openMode: "pwa",
    allowPanel: true,
    enabled: true,
    access: "free",
    emails: [],
    extensionStoreId: "",
    extensionCrxUrl: "",
  };
  const slug = h("input", { value: v.slug, disabled: !isNew, maxlength: "26" });
  const name = h("input", { value: v.name, maxlength: "60" });
  const description = h("input", { value: v.description, maxlength: "200" });
  const url = h("input", { type: "url", value: v.url });
  const scope = h("input", { type: "url", value: v.scope || "" });
  const openMode = select(
    [
      ["pwa", "App (PWA)"],
      ["tab", "Guia"],
      ["panel", "Painel lateral"],
    ],
    v.openMode,
  );
  const access = select(ACCESS, v.access);
  const emails = h("textarea", { rows: "3" });
  emails.value = (v.emails || []).join("\n");
  const store = h("input", { value: v.extensionStoreId || "", maxlength: "32" });
  const crx = h("input", { type: "url", value: v.extensionCrxUrl || "" });
  const panel = check("Permitir abrir no painel lateral", v.allowPanel);
  const enabled = check("Ativo", v.enabled);
  const icon = h("input", { type: "file", accept: "image/png,image/jpeg,image/webp" });
  const out = message();

  const payload = () => ({
    slug: slug.value.trim(),
    name: name.value,
    description: description.value,
    url: url.value.trim(),
    scope: scope.value.trim(),
    openMode: openMode.value,
    allowPanel: panel.input.checked,
    enabled: enabled.input.checked,
    access: access.value,
    emails: emailsOf(emails.value),
    extensionStoreId: store.value.trim(),
    extensionCrxUrl: crx.value.trim(),
  });
  const save = action(
    "Salvar",
    async () => {
      const data = payload();
      if (isNew) await call("POST", "/items", data);
      else await call("PUT", `/items/${v.slug}`, data);
      const file = icon.files && icon.files[0];
      if (file) {
        if (file.size > 256 * 1024) throw new Error("O ícone passa de 256 KB.");
        await call(
          "PUT",
          `/items/${isNew ? data.slug : v.slug}/icon`,
          await file.arrayBuffer(),
          true,
        );
      }
      await refresh();
    },
    out,
  );

  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "grid" },
      field("Identificador", slug),
      field("Nome", name),
      field("Descrição", description),
      field("Endereço (https)", url),
      field("Escopo (https, opcional)", scope),
      field("Abrir como", openMode),
      field("Acesso", access),
      field("E-mails (um por linha, só no acesso por e-mail)", emails),
      field("Id da extensão na Chrome Web Store (opcional)", store),
      field("Endereço do .crx (https, opcional)", crx),
      field("Ícone (PNG, JPEG ou WebP, até 256 KB)", icon),
    ),
    panel.el,
    enabled.el,
    h(
      "div",
      { class: "row" },
      save,
      h("button", { type: "button", class: "btn", onclick: refresh }, "Cancelar"),
    ),
    out,
  );
}

// --- Flags ---

async function renderFlags(body) {
  const { flags } = await call("GET", "/flags");
  const out = message();
  const table = h(
    "table",
    {},
    h(
      "thead",
      {},
      h("tr", {}, h("th", {}, "Flag"), h("th", {}, "Valor remoto"), h("th", {}, "Atualizada")),
    ),
  );
  const rows = h("tbody");
  for (const flag of flags) {
    const control = select(
      [
        ["", "Padrão do navegador"],
        ["1", "Ligada"],
        ["0", "Desligada"],
      ],
      flag.value === null ? "" : flag.value ? "1" : "0",
    );
    control.setAttribute("aria-label", `Valor de ${flag.name}`);
    control.addEventListener("change", async () => {
      control.disabled = true;
      say(out, "Enviando…");
      try {
        await call("PUT", "/flags", {
          name: flag.name,
          value: control.value === "" ? null : control.value === "1",
        });
        say(out, `${flag.name} salva.`, "ok");
      } catch (error) {
        say(out, error.message, "error");
      } finally {
        control.disabled = false;
      }
    });
    rows.append(
      h(
        "tr",
        {},
        h("td", {}, h("code", {}, flag.name)),
        h("td", {}, control),
        h("td", { class: "muted" }, dateOf(flag.updatedAt)),
      ),
    );
  }
  table.append(rows);
  body.replaceChildren(
    h("h2", {}, "Flags remotas"),
    h(
      "p",
      { class: "muted" },
      "A escolha manual do usuário no navegador sempre vence a flag remota.",
    ),
    out,
    table,
  );
}

// --- Avisos ---

async function renderNotices(body) {
  const { notices } = await call("GET", "/notices");
  const list = h("div");
  const refresh = () => renderNotices(body);
  for (const notice of notices) {
    const out = message();
    const wrap = h("div", { class: "card" });
    wrap.append(
      h(
        "div",
        { class: "row" },
        h(
          "div",
          { class: "grow" },
          h("strong", {}, notice.text),
          h(
            "div",
            { class: "muted" },
            `${notice.placement} · ${notice.access} · ${dateOf(notice.startsAt)} até ${dateOf(notice.endsAt)}`,
          ),
        ),
        h(
          "button",
          {
            type: "button",
            class: "btn",
            onclick: () => wrap.replaceChildren(noticeForm(notice, refresh)),
          },
          "Editar",
        ),
        action(
          "Excluir",
          async () => {
            await call("DELETE", `/notices/${notice.id}`);
            await refresh();
          },
          out,
          { kind: "danger", confirm: "Excluir este aviso?" },
        ),
      ),
      out,
    );
    list.append(wrap);
  }
  body.replaceChildren(
    h(
      "div",
      { class: "row" },
      h("h2", { class: "grow" }, "Avisos e destaques"),
      h(
        "button",
        {
          type: "button",
          class: "btn primary",
          onclick: () => list.prepend(noticeForm(null, refresh)),
        },
        "Novo aviso",
      ),
    ),
    list,
  );
}

function noticeForm(notice, refresh) {
  const v = notice || {
    text: "",
    link: "",
    startsAt: null,
    endsAt: null,
    placement: "conta",
    access: "free",
    emails: [],
  };
  const text = h("textarea", { rows: "2", maxlength: "280" });
  text.value = v.text;
  const link = h("input", { type: "url", value: v.link || "" });
  const starts = h("input", { type: "datetime-local", value: inputDate(v.startsAt) });
  const ends = h("input", { type: "datetime-local", value: inputDate(v.endsAt) });
  const placement = select(
    [
      ["conta", "Página da conta"],
      ["newtab", "Nova guia"],
    ],
    v.placement,
  );
  const access = select(ACCESS, v.access);
  const emails = h("textarea", { rows: "3" });
  emails.value = (v.emails || []).join("\n");
  const out = message();
  const save = action(
    "Salvar",
    async () => {
      const data = {
        text: text.value,
        link: link.value.trim(),
        startsAt: msOf(starts.value),
        endsAt: msOf(ends.value),
        placement: placement.value,
        access: access.value,
        emails: emailsOf(emails.value),
      };
      if (notice) await call("PUT", `/notices/${notice.id}`, data);
      else await call("POST", "/notices", data);
      await refresh();
    },
    out,
  );
  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "grid" },
      field("Texto", text),
      field("Link (https, opcional)", link),
      field("Começa em", starts),
      field("Termina em", ends),
      field("Onde aparece", placement),
      field("Quem vê", access),
      field("E-mails (só no acesso por e-mail)", emails),
    ),
    h(
      "div",
      { class: "row" },
      save,
      h("button", { type: "button", class: "btn", onclick: refresh }, "Cancelar"),
    ),
    out,
  );
}

// --- Auditoria ---

async function renderAudit(body) {
  const rows = h("tbody");
  const more = h("button", { type: "button", class: "btn" }, "Carregar mais");
  const out = message();
  let next = null;
  const load = async () => {
    more.disabled = true;
    try {
      const data = await call("GET", "/audit" + (next ? `?before=${next}` : ""));
      for (const e of data.entries) {
        rows.append(
          h(
            "tr",
            {},
            h("td", {}, dateOf(e.at)),
            h("td", {}, e.email),
            h("td", {}, e.action),
            h("td", {}, e.target),
            h("td", {}, e.summary),
          ),
        );
      }
      next = data.next;
      more.hidden = next === null;
    } catch (error) {
      say(out, error.message, "error");
    } finally {
      more.disabled = false;
    }
  };
  more.addEventListener("click", load);
  body.replaceChildren(
    h("h2", {}, "Auditoria"),
    out,
    h(
      "table",
      {},
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          ["Quando", "Quem", "Ação", "Alvo", "Resumo"].map((t) => h("th", {}, t)),
        ),
      ),
      rows,
    ),
    more,
  );
  await load();
}

// --- Início: já tem sessão? ---

fetch(API + "/session", { credentials: "same-origin" })
  .then((response) => (response.ok ? response.json() : null))
  .then((data) => {
    if (data) {
      state.csrf = data.csrf;
      state.email = data.email;
      showApp();
    } else showLogin();
  })
  .catch(() => showLogin());
