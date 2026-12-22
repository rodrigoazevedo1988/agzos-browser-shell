// Login HTTP (5.6.2): sites que respondem 401 com WWW-Authenticate (roteadores, NAS,
// Sunshine, servidores locais) e proxies pedem usuário e senha ao navegador. Sem ouvir o
// evento `login` do app o Electron cancela o pedido e a página só mostra o erro. Aqui ficam
// as regras puras, a página do diálogo e a fila de pedidos; a janela é aberta pelo main. A
// senha só passa do diálogo para o Chromium: nunca é gravada, logada nem vai para a casca.

const MAX_FIELD = 1024;

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * O pedido merece um diálogo? Página, proxy e recursos do próprio host da página, sim.
 * Imagem ou quadro de outro host, não: seria um jeito de pescar a senha do site aberto.
 */
function shouldAsk({ details, authInfo, pageUrl }) {
  if (!authInfo?.host) return false;
  if (authInfo.isProxy || details?.isMainFrame) return true;
  const host = hostOf(details?.url);
  return Boolean(host) && host === hostOf(pageUrl);
}

/** Textos do diálogo; o host vem do pedido de rede, nunca do que a página escreve. */
function dialogPayload({ details, authInfo }) {
  const secure = /^(https|wss):/i.test(details?.url ?? "");
  const standard = authInfo.port === (secure ? 443 : 80);
  const host = authInfo.port && !standard ? `${authInfo.host}:${authInfo.port}` : authInfo.host;
  return {
    where: authInfo.isProxy ? `O proxy ${host}` : `${secure ? "https" : "http"}://${host}`,
    realm: String(authInfo.realm ?? "").slice(0, 200),
    retry: details?.firstAuthAttempt === false,
    // Basic sem TLS manda a senha legível pela rede.
    insecure: !secure && !authInfo.isProxy,
  };
}

/** Resposta do diálogo → { username, password } ou null (cancelado ou inválido). */
function parseAnswer(value) {
  if (!value || typeof value.username !== "string" || typeof value.password !== "string")
    return null;
  if (value.username.length > MAX_FIELD || value.password.length > MAX_FIELD) return null;
  return { username: value.username, password: value.password };
}

/**
 * Responde ao evento `login`. Pedidos iguais da mesma página dividem um diálogo, e um
 * recurso cancelado não volta a perguntar até a página navegar.
 * `ask(contents, payload)` abre o diálogo e resolve com a resposta crua ou null.
 */
function createHttpAuth({ ask }) {
  const states = new WeakMap(); // webContents → { pending, refused }
  const stateOf = (contents) => {
    let state = states.get(contents);
    if (!state) {
      state = { pending: new Map(), refused: new Set() };
      states.set(contents, state);
      const { refused } = state;
      contents.on("did-navigate", () => refused.clear());
    }
    return state;
  };
  return function onLogin(event, contents, details, authInfo, callback) {
    if (!contents || contents.isDestroyed()) return;
    if (!shouldAsk({ details, authInfo, pageUrl: contents.getURL() })) return;
    const { pending, refused } = stateOf(contents);
    const key = JSON.stringify([
      Boolean(authInfo.isProxy),
      authInfo.host,
      authInfo.port,
      authInfo.realm,
    ]);
    if (!details?.isMainFrame && refused.has(key)) return;
    event.preventDefault();
    let answer = pending.get(key);
    if (!answer) {
      answer = Promise.resolve()
        .then(() => ask(contents, dialogPayload({ details, authInfo })))
        .then(parseAnswer, () => null)
        .then((result) => {
          pending.delete(key);
          if (!result) refused.add(key);
          return result;
        });
      pending.set(key, answer);
    }
    void answer.then((result) => {
      if (result) callback(result.username, result.password);
      else callback();
    });
  };
}

/** Página do diálogo; os dados chegam por ask(payload) e viram texto, nunca HTML. */
function dialogHtml() {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Fazer login</title>
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#202124;--muted:#5f6368;--field:#f1f3f4;--accent:#b3141f;--on:#fff;--line:#80868b;--warn:#b3141f}
@media (prefers-color-scheme:dark){:root{--bg:#1b1b1d;--fg:#e8eaed;--muted:#a5a9ae;--field:#2a2a2d;--accent:#c81e2b;--line:#76797e;--warn:#ff8a8f}}
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:var(--bg);color:var(--fg);font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
form{display:flex;flex-direction:column;height:100%;padding:18px 22px;overflow:auto}
h1{margin:0;font-size:17px;font-weight:600}
p{margin:4px 0 0;color:var(--muted);overflow-wrap:anywhere}
#where{color:var(--fg);font-weight:500}
.warn{color:var(--warn)}
label{display:block;margin-top:12px;font-size:13px}
input{display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:var(--field);color:var(--fg);font:inherit}
input:focus-visible,button:focus-visible{outline:2px solid var(--fg);outline-offset:1px}
footer{display:flex;justify-content:flex-end;gap:8px;margin-top:auto;padding-top:16px}
button{padding:8px 16px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--fg);font:inherit;font-weight:500}
button[type=submit]{border-color:var(--accent);background:var(--accent);color:var(--on)}
[hidden]{display:none}
</style></head><body>
<form id="form">
<h1>Fazer login</h1>
<p><span id="where"></span> pede usuário e senha.</p>
<p id="realm" hidden></p>
<p id="retry" class="warn" role="alert" hidden>Usuário ou senha incorretos. Tente de novo.</p>
<p id="insecure" class="warn" hidden>Sua conexão com este site não é segura.</p>
<label>Usuário<input id="username" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="${MAX_FIELD}"></label>
<label>Senha<input id="password" type="password" autocomplete="off" maxlength="${MAX_FIELD}"></label>
<footer><button type="button" id="cancel">Cancelar</button><button type="submit">Fazer login</button></footer>
</form>
<script>
(() => {
  const el = (id) => document.getElementById(id);
  window.ask = (payload) => new Promise((resolve) => {
    el("where").textContent = payload.where;
    el("realm").textContent = "Mensagem do site: " + payload.realm;
    el("realm").hidden = !payload.realm;
    el("retry").hidden = !payload.retry;
    el("insecure").hidden = !payload.insecure;
    el("form").onsubmit = (event) => {
      event.preventDefault();
      resolve({ username: el("username").value, password: el("password").value });
    };
    el("cancel").onclick = () => resolve(null);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") resolve(null);
    });
    el("username").focus();
  });
})();
</script></body></html>`;
}

module.exports = { shouldAsk, dialogPayload, parseAnswer, createHttpAuth, dialogHtml };
