// Fila de downloads do yt-dlp (5.1). As regras (agendador, ordem, prioridade, restauração) são
// funções puras no topo; `createQueue` só liga essas regras ao serviço (ytdlp.cjs), ao banco
// (meta ytdlpQueue) e ao aviso para todas as janelas. A fila nunca abre processo sozinha: quem
// baixa é `service.start`, com os mesmos cookies da guia, a mesma cadeia de tentativas e o mesmo
// limite de 4 tentativas de sempre.

const STATES = ["queued", "downloading", "paused", "done", "error", "canceled"];
// Estados de quem espera ou pode voltar: a ordem manual vale entre eles.
const WAITING = ["queued", "paused"];
const FINISHED = ["done", "error", "canceled"];
const MAX_ITEMS = 500;
const MAX_FINISHED = 200;
const PROGRESS_EMIT_MS = 500;
const META_KEY = "ytdlpQueue";

const isState = (value) => STATES.includes(value);
const isWaiting = (item) => WAITING.includes(item.state);
const isFinished = (item) => FINISHED.includes(item.state);

/** Item gravado → item válido, ou null. `cleanUrl` e `cleanText` vêm do ytdlp.cjs. */
function cleanItem(raw, { cleanUrl, cleanText, qualities }) {
  if (!raw || typeof raw !== "object") return null;
  const url = cleanUrl(raw.url);
  if (!url || typeof raw.id !== "string" || !/^q\d{1,10}$/.test(raw.id)) return null;
  const number = (value) => (Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
  return {
    id: raw.id,
    url,
    title: cleanText(raw.title, 200) || url,
    quality: qualities.includes(raw.quality) ? raw.quality : "best",
    state: isState(raw.state) ? raw.state : "queued",
    priority: raw.priority === 1 ? 1 : 0,
    group: cleanText(raw.group, 80),
    groupId: typeof raw.groupId === "string" ? cleanText(raw.groupId, 40) : "",
    order: number(raw.order),
    createdAt: number(raw.createdAt),
    received: number(raw.received),
    total: number(raw.total),
    speed: 0,
    eta: null,
    error: cleanText(raw.error, 300),
    outDir: typeof raw.outDir === "string" ? raw.outDir : "",
    path: typeof raw.path === "string" ? raw.path : "",
    downloadId: null,
    noCookies: raw.noCookies === true,
    attempts: number(raw.attempts),
    now: false,
    private: false,
  };
}

/**
 * Fila gravada → fila da nova execução. O que baixava quando o app fechou fica pausado (o
 * .part continua na pasta e retoma); o que esperava continua esperando.
 */
function restoreQueue(list, helpers) {
  const items = [];
  for (const raw of Array.isArray(list) ? list.slice(0, MAX_ITEMS * 2) : []) {
    const item = cleanItem(raw, helpers);
    if (!item) continue;
    if (item.state === "downloading") item.state = "paused";
    items.push(item);
  }
  items.sort((a, b) => a.order - b.order);
  return renumber(trimFinished(items).slice(0, MAX_ITEMS));
}

/** Só o que é gravado (anônimos nunca vão ao banco) e sem campos de execução. */
function storedItems(items) {
  return items
    .filter((item) => !item.private)
    .map((item) => ({
      id: item.id,
      url: item.url,
      title: item.title,
      quality: item.quality,
      state: item.state,
      priority: item.priority,
      group: item.group,
      groupId: item.groupId,
      order: item.order,
      createdAt: item.createdAt,
      received: item.received,
      total: item.total,
      error: item.error,
      outDir: item.outDir,
      path: item.path,
      noCookies: item.noCookies,
      attempts: item.attempts,
    }));
}

function renumber(items) {
  items.forEach((item, index) => {
    item.order = index;
  });
  return items;
}

/** Mantém só os últimos MAX_FINISHED itens terminados (a ordem da lista é preservada). */
function trimFinished(items) {
  const finished = items.filter(isFinished);
  if (finished.length <= MAX_FINISHED) return items;
  const drop = new Set(finished.slice(0, finished.length - MAX_FINISHED));
  return items.filter((item) => !drop.has(item));
}

/**
 * Quais itens começam agora. Os "agora" ignoram o limite de simultâneos (só o teto de
 * processos do serviço vale); o resto entra por prioridade e depois por ordem, até completar
 * `maxConcurrent` baixando. Pausados nunca voltam sozinhos.
 */
function pickToStart(items, { maxConcurrent = 2, jobsLimit = 4 } = {}) {
  const running = items.filter((item) => item.state === "downloading").length;
  const queued = items
    .filter((item) => item.state === "queued")
    .sort((a, b) => Number(b.now) - Number(a.now) || b.priority - a.priority || a.order - b.order);
  const picked = [];
  let active = running;
  let regular = running;
  for (const item of queued) {
    if (active >= jobsLimit) break;
    if (!item.now && regular >= maxConcurrent) continue;
    picked.push(item.id);
    active += 1;
    if (!item.now) regular += 1;
  }
  return picked;
}

/** Move um item na fila de espera: "up", "down" ou "top". Devolve a lista (nova ordem) ou null. */
function moveItem(items, id, direction) {
  const index = items.findIndex((item) => item.id === id);
  if (index < 0 || !isWaiting(items[index])) return null;
  const next = items.slice();
  const [item] = next.splice(index, 1);
  if (direction === "top") {
    const first = next.findIndex(isWaiting);
    next.splice(first < 0 ? next.length : first, 0, item);
  } else if (direction === "up") {
    let target = index - 1;
    while (target >= 0 && !isWaiting(next[target])) target -= 1;
    if (target < 0) return null;
    next.splice(target, 0, item);
  } else if (direction === "down") {
    let target = index;
    while (target < next.length && !isWaiting(next[target])) target += 1;
    if (target >= next.length) return null;
    next.splice(target + 1, 0, item);
  } else {
    return null;
  }
  return renumber(next);
}

/** Todos os itens de um grupo terminaram? Devolve o resumo ({ done, failed, total }) ou null. */
function groupSummary(items, groupId) {
  if (!groupId) return null;
  const group = items.filter((item) => item.groupId === groupId);
  if (!group.length || group.some((item) => !isFinished(item))) return null;
  return {
    total: group.length,
    done: group.filter((item) => item.state === "done").length,
    failed: group.filter((item) => item.state === "error").length,
    label: group[0].group,
  };
}

/** Contagem por estado, para o cabeçalho da fila. */
function countStates(items) {
  const counts = Object.fromEntries(STATES.map((state) => [state, 0]));
  for (const item of items) counts[item.state] += 1;
  return counts;
}

/** Item como a casca vê (sem nada de execução interna). */
function publicItem(item) {
  return {
    id: item.id,
    url: item.url,
    title: item.title,
    quality: item.quality,
    state: item.state,
    priority: item.priority,
    group: item.group,
    groupId: item.groupId,
    order: item.order,
    received: item.received,
    total: item.total,
    speed: item.speed,
    eta: item.eta,
    error: item.error,
    path: item.path,
    downloadId: item.downloadId,
    private: item.private,
    now: item.now,
  };
}

/**
 * Fila em memória + gravação + agendamento.
 *  service        start/pause/cancel do ytdlp.cjs
 *  helpers        { cleanUrl, cleanText, qualities, friendlyError }
 *  config()       configuração do yt-dlp (maxConcurrent, notify…)
 *  getMeta/setMeta, emit(channel, payload), now()
 */
function createQueue({
  service,
  helpers,
  config = () => ({ maxConcurrent: 2, notify: true, dir: "" }),
  getMeta = () => null,
  setMeta = () => {},
  emit = () => {},
  now = Date.now,
  jobsLimit = 4,
}) {
  let items = [];
  let seq = 0;
  let pumping = false;
  let lastProgressEmit = 0;
  let progressTimer = null;
  // Dono (janela/guia) de cada item vivo: o cookie é sempre o da guia que pediu.
  const owners = new Map();
  // Pausa pedida antes de o processo existir.
  const wantPause = new Set();

  const find = (id) => items.find((item) => item.id === id) ?? null;

  function save() {
    try {
      setMeta(META_KEY, storedItems(items));
    } catch {
      // Banco fechado (saída do app): a fila da próxima execução vem da última gravação.
    }
  }

  function broadcast() {
    lastProgressEmit = now();
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }
    emit("agzos:ytdlp-queue", { items: items.map(publicItem) });
  }

  /** Progresso: no máximo duas vezes por segundo. */
  function broadcastProgress() {
    if (now() - lastProgressEmit >= PROGRESS_EMIT_MS) {
      broadcast();
      return;
    }
    if (progressTimer) return;
    progressTimer = setTimeout(broadcast, PROGRESS_EMIT_MS);
    progressTimer.unref?.();
  }

  function changed({ persist = true } = {}) {
    if (persist) save();
    broadcast();
  }

  function notify(kind, title, message) {
    if (config().notify === false) return;
    emit("agzos:ytdlp-notify", { kind, title, message });
  }

  function settleNotice(item) {
    if (item.groupId) {
      const summary = groupSummary(items, item.groupId);
      if (summary) {
        const text = `${summary.done} de ${summary.total} baixados${summary.failed ? `, ${summary.failed} com erro` : ""}.`;
        notify(summary.failed && !summary.done ? "error" : "done", summary.label, text);
      }
      return;
    }
    if (item.state === "done") notify("done", item.title, "Download concluído.");
    else if (item.state === "error") notify("error", item.title, item.error);
  }

  async function launch(item) {
    item.state = "downloading";
    item.error = "";
    item.speed = 0;
    item.eta = null;
    const owner = owners.get(item.id) ?? null;
    const result = await service.start({
      url: item.url,
      quality: item.quality,
      private: item.private,
      owner: owner?.owner ?? null,
      tabId: owner?.tabId ?? null,
      outDir: item.outDir || null,
      resume: item.received > 0 || item.attempts > 0,
      noCookies: item.noCookies,
      title: item.title,
      onProgress: (progress) => {
        item.received = progress.received;
        item.total = progress.total;
        item.speed = progress.speed ?? 0;
        item.eta = progress.eta ?? null;
        if (progress.filename && item.title === item.url) item.title = progress.filename;
        broadcastProgress();
      },
      onEnd: (end) => finish(item, end),
    });
    if (!result.ok) {
      // Cheio: espera a vez (não é erro do item). O resto é erro do próprio item.
      if (result.error === "busy") {
        item.state = "queued";
        return false;
      }
      item.state = "error";
      item.error = describeStartError(result.error);
      settleNotice(item);
      return true;
    }
    item.downloadId = result.id;
    item.attempts += 1;
    if (wantPause.delete(item.id)) service.pause(result.id);
    return true;
  }

  function describeStartError(error) {
    switch (error) {
      case "missing":
        return "O yt-dlp não está instalado. Instale em Downloads ou no menu do vídeo.";
      case "off":
        return "O download com yt-dlp está desligado em Configurações > Recursos.";
      case "url":
        return "Este endereço não pode ser baixado (só links http e https).";
      case "dir":
        return "Não foi possível usar a pasta de destino.";
      case "spawn":
        return "Não foi possível abrir o yt-dlp.";
      case "quality":
        return "Essa qualidade não existe.";
      default:
        return "Não foi possível iniciar o download.";
    }
  }

  function finish(item, end) {
    item.downloadId = null;
    item.speed = 0;
    item.eta = null;
    if (end.state === "completed") {
      item.state = "done";
      item.path = end.path || item.path;
      if (item.total) item.received = item.total;
    } else if (end.state === "paused") {
      item.state = "paused";
    } else if (end.state === "cancelled") {
      item.state = "canceled";
      item.received = 0;
      item.total = 0;
    } else {
      item.state = "error";
      item.error =
        helpers.cleanText(helpers.friendlyError(end.message || ""), 300) ||
        "O yt-dlp não conseguiu baixar este link.";
    }
    owners.delete(item.id);
    items = trimFinished(items);
    changed();
    settleNotice(item);
    void pump();
  }

  /** Começa o que cabe agora. Uma passada por vez; cada início pode acordar a próxima. */
  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      for (let guard = 0; guard < MAX_ITEMS; guard += 1) {
        const cfg = config();
        const ids = pickToStart(items, { maxConcurrent: cfg.maxConcurrent, jobsLimit });
        if (!ids.length) break;
        const item = find(ids[0]);
        if (!item) break;
        const started = await launch(item);
        changed();
        if (!started) break;
      }
    } finally {
      pumping = false;
    }
  }

  const queue = {
    /** Itens para a casca. */
    list: () => items.map(publicItem),

    /** Lê a fila gravada (início do app): o que baixava fica pausado. */
    restore() {
      let stored = null;
      try {
        stored = getMeta(META_KEY);
      } catch {
        stored = null;
      }
      items = restoreQueue(stored, helpers);
      for (const item of items) seq = Math.max(seq, Number(item.id.slice(1)) || 0);
      broadcast();
      return items.length;
    },

    /**
     * Adiciona links à fila. entries: [{ url, title? }]. `now` pula o limite de simultâneos.
     * Devolve { ok, ids, rejected }.
     */
    add({
      entries,
      quality = "best",
      owner = null,
      tabId = null,
      private: isPrivate = false,
      now: startNow = false,
      group = "",
      outDir = "",
      priority = 0,
      noCookies = false,
    } = {}) {
      if (!helpers.qualities.includes(quality)) return { ok: false, error: "quality" };
      const list = Array.isArray(entries) ? entries : [];
      if (!list.length) return { ok: false, error: "url" };
      const waiting = items.filter((item) => !isFinished(item)).length;
      if (waiting + list.length > MAX_ITEMS) return { ok: false, error: "full" };
      const groupId = group ? `g${++seq}` : "";
      const ids = [];
      let rejected = 0;
      for (const entry of list) {
        const url = helpers.cleanUrl(entry?.url);
        // Mesmo link já esperando ou baixando: não duplica.
        if (!url || items.some((item) => item.url === url && !isFinished(item))) {
          rejected += 1;
          continue;
        }
        const id = `q${++seq}`;
        items.push({
          id,
          url,
          title: helpers.cleanText(entry.title, 200) || url,
          quality,
          state: "queued",
          priority: priority === 1 ? 1 : 0,
          group: helpers.cleanText(group, 80),
          groupId,
          order: items.length,
          createdAt: now(),
          received: 0,
          total: 0,
          speed: 0,
          eta: null,
          error: "",
          outDir: typeof outDir === "string" ? outDir : "",
          path: "",
          downloadId: null,
          noCookies,
          attempts: 0,
          now: startNow === true,
          private: isPrivate,
        });
        owners.set(id, { owner, tabId });
        ids.push(id);
      }
      if (!ids.length) return { ok: false, error: "duplicate", rejected };
      renumber(items);
      changed();
      void pump();
      return { ok: true, ids, rejected };
    },

    pause(id) {
      const item = find(id);
      if (!item) return false;
      if (item.state === "queued") {
        item.state = "paused";
        changed();
        return true;
      }
      if (item.state !== "downloading") return false;
      if (item.downloadId === null) {
        wantPause.add(id);
        return true;
      }
      return service.pause(item.downloadId);
    },

    resume(id) {
      const item = find(id);
      if (!item || item.state !== "paused") return false;
      item.state = "queued";
      changed();
      void pump();
      return true;
    },

    /** Cancela: o que baixa é morto (e os parciais saem); o que espera vira "cancelado". */
    cancel(id) {
      const item = find(id);
      if (!item) return false;
      if (item.state === "downloading") {
        if (item.downloadId === null) return false;
        return service.cancel(item.downloadId);
      }
      if (!isWaiting(item)) return false;
      item.state = "canceled";
      item.received = 0;
      item.total = 0;
      owners.delete(id);
      changed();
      void pump();
      return true;
    },

    /** Tira da fila. O que baixa é cancelado antes. */
    remove(id) {
      const item = find(id);
      if (!item) return false;
      if (item.state === "downloading" && item.downloadId !== null) service.cancel(item.downloadId);
      items = renumber(items.filter((entry) => entry !== item));
      owners.delete(id);
      wantPause.delete(id);
      changed();
      void pump();
      return true;
    },

    /** Tenta de novo um terminado, com outra qualidade se pedida (a ordem vai para o fim). */
    retry(id, { quality } = {}) {
      const item = find(id);
      if (!item || !isFinished(item)) return false;
      if (quality !== undefined) {
        if (!helpers.qualities.includes(quality)) return false;
        item.quality = quality;
        // Outra qualidade é outro arquivo: o parcial antigo não serve.
        item.received = 0;
        item.total = 0;
      }
      item.state = "queued";
      item.error = "";
      item.path = "";
      item.attempts = 0;
      item.now = false;
      items = renumber([...items.filter((entry) => entry !== item), item]);
      changed();
      void pump();
      return true;
    },

    move(id, direction) {
      const next = moveItem(items, id, direction);
      if (!next) return false;
      items = next;
      changed();
      return true;
    },

    setPriority(id, priority) {
      const item = find(id);
      if (!item || !isWaiting(item)) return false;
      item.priority = priority === 1 ? 1 : 0;
      changed();
      return true;
    },

    clearFinished() {
      const before = items.length;
      items = renumber(items.filter((item) => !isFinished(item)));
      if (items.length !== before) changed();
      return before - items.length;
    },

    /** Caminho ou pasta de um item (para "abrir a pasta"), só o que a própria fila conhece. */
    locationOf(id) {
      const item = find(id);
      if (!item) return null;
      return { path: item.path, dir: item.outDir };
    },

    /** O limite de simultâneos mudou (ou um download acabou): reavalia. */
    pump,

    /** Saída do app: grava; o serviço mata os processos e os baixando voltam pausados. */
    flush() {
      for (const item of items) {
        if (item.state === "downloading") item.state = "paused";
      }
      save();
    },
  };
  return queue;
}

module.exports = {
  STATES,
  MAX_ITEMS,
  META_KEY,
  cleanItem,
  countStates,
  createQueue,
  groupSummary,
  moveItem,
  pickToStart,
  publicItem,
  restoreQueue,
  storedItems,
};
