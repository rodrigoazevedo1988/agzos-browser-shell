// 5.3 Foco e Sessões salvas, lado do main:
// - aviso do sistema no fim de uma fase do Pomodoro, uma vez só por fim de fase (cada janela
//   roda o timer na própria casca e todas pediriam o mesmo aviso);
// - "Modo pausa": pausa <video>/<audio> das guias pelo mundo isolado 4138 (o DOM é o mesmo
//   da página, nenhum script entra no mundo da página);
// - sessões das outras janelas para "Salvar todas as janelas" e as Session Tabs que as
//   sessões salvas ainda usam (o main não apaga essas partições ao abrir).

const PAUSE_WORLD = 4138;
const NOTIFY_KEYS_LIMIT = 50;
const TEXT_LIMIT = 160;

// Só lê e pausa: não cria nem tira nada da página. Devolve quantos estavam tocando.
const PAUSE_MEDIA_SCRIPT = `(() => {
  let paused = 0;
  for (const media of document.querySelectorAll("video, audio")) {
    try {
      if (!media.paused) { media.pause(); paused += 1; }
    } catch {}
  }
  return paused;
})()`;

const cleanText = (value) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, TEXT_LIMIT) : "";

/**
 * Fim de fase do Pomodoro. `key` é o fim de fase (fase + horário): só a primeira janela
 * que pede recebe `first: true` (e toca o som); o aviso do sistema sai uma vez, se `show`.
 */
function createFocusNotifier({ show }) {
  const seen = [];
  return function notify(payload) {
    const key = cleanText(payload?.key);
    const title = cleanText(payload?.title);
    if (!key || !title || seen.includes(key)) return { first: false };
    seen.push(key);
    if (seen.length > NOTIFY_KEYS_LIMIT) seen.shift();
    if (payload.show !== false) {
      try {
        show({ title, body: cleanText(payload.body) });
      } catch {
        // Sem suporte a notificações (Linux sem servidor): a casca ainda toca o som.
      }
    }
    return { first: true };
  };
}

/** Pausa a mídia de cada página (falhas por página são ignoradas). */
async function pauseMediaIn(contentsList) {
  let paused = 0;
  await Promise.all(
    contentsList.map(async (contents) => {
      if (!contents || contents.isDestroyed()) return;
      try {
        const count = await contents.executeJavaScriptInIsolatedWorld(PAUSE_WORLD, [
          { code: PAUSE_MEDIA_SCRIPT },
        ]);
        if (Number.isFinite(count)) paused += count;
      } catch {
        // Página carregando ou fechada: nada a pausar.
      }
    }),
  );
  return paused;
}

/** Janelas de cada sessão salva, no formato dos registros de windows.cjs. */
function savedSessionRecords(section) {
  const items = section && Array.isArray(section.items) ? section.items : [];
  const records = [];
  for (const item of items) {
    const windows = item && Array.isArray(item.windows) ? item.windows : [];
    for (const window of windows) {
      if (window && Array.isArray(window.tabs)) records.push({ session: { tabs: window.tabs } });
    }
  }
  return records;
}

module.exports = {
  PAUSE_WORLD,
  PAUSE_MEDIA_SCRIPT,
  createFocusNotifier,
  pauseMediaIn,
  savedSessionRecords,
};
