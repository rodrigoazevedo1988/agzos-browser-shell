"use strict";

// Monitor de páginas (5.5.6): serviço do main, sem Electron. Checa as páginas monitoradas
// (assinaturas da seção `feeds` com `watch`): rota leve (fetch) e, quando a página não rende
// itens ou está bloqueada, o navegador escondido (`render`, injetado). Os itens vão para o
// mesmo cache dos feeds (`cacheEntry`/`putEntry`) e um aviso sai por site e por check.
// O HTML do site nunca é guardado, só texto e URLs.

const {
  fetchLimited,
  mergeItems,
  ITEMS_PER_FEED,
  itemId,
  watchedSubscriptions,
  absoluteHttp,
  decodeEntities,
} = require("./feeds.cjs");
const { extractItems, isBlocked, needsRender, dueAt } = require("./page-watch-rules.cjs");

const TICK_MS = 5 * 60 * 1000;
const FIRST_TICK_MS = 30 * 1000;
const LIGHT_CONCURRENCY = 3;
const RENDER_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;
// Render que saiu pobre: não tenta de novo para a mesma assinatura por 6 h.
const RENDER_POOR_BACKOFF_MS = 6 * HOUR_MS;
const SEEN_LIMIT = 500;
const PREVIEW_LIMIT = 5;
const TITLE_LIMIT = 160;
const DEFAULT_WATCH = { mode: "auto", every: 60 };

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** `<title>` da página (texto curto) ou o host. */
function pageTitle(html, url) {
  const match = /<title[^>]*>([\s\S]{0,600}?)<\/title>/i.exec(String(html ?? ""));
  const text = match ? decodeEntities(match[1]).replace(/\s+/g, " ").trim() : "";
  return (text || hostOf(url)).slice(0, TITLE_LIMIT);
}

/** Erro de rede/HTTP do fetchLimited no vocabulário do monitor. */
function lightError(error) {
  return /^http-/.test(String(error)) ? "http" : String(error || "network");
}

function createPageWatchService({
  fetchImpl,
  render,
  loadSection,
  cacheEntry,
  putEntry,
  notify = () => {},
  enabled = () => true,
  now = () => Date.now(),
  log = () => {},
}) {
  let timer = null;
  let first = null;
  let running = null;
  // Renderizações uma por vez (cadeia) e até 20 por hora (rotação de instantes).
  let renderChain = Promise.resolve();
  const renderTimes = [];

  function renderSlot() {
    const at = now();
    while (renderTimes.length && at - renderTimes[0] >= HOUR_MS) renderTimes.shift();
    if (renderTimes.length >= RENDER_PER_HOUR) return false;
    renderTimes.push(at);
    return true;
  }

  function renderSerial(url) {
    const job = renderChain.then(async () => {
      if (!renderSlot()) return { ok: false, error: "rate" };
      try {
        return await render(url);
      } catch {
        return { ok: false, error: "render" };
      }
    });
    renderChain = job.catch(() => {});
    return job;
  }

  /** Busca e extrai. Devolve `{ ok, items, route, html?, url, error? }`; nunca lança. */
  async function fetchPage(url, watch, previous) {
    const selector = watch.selector;
    let route = "light";
    let html = "";
    let blocked = false;
    let items = [];
    let poor = false;
    let lightFailed = "";
    if (watch.mode !== "render") {
      const light = await fetchLimited(fetchImpl, url, {
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      });
      if (light.ok && !light.notModified) {
        html = light.text ?? "";
        blocked = isBlocked(html);
        if (!blocked) {
          const found = extractItems(html, light.url || url, selector);
          items = found.items;
          poor = found.poor === true;
        }
      } else {
        lightFailed = lightError(light.error);
      }
    }
    // Erro leve (403/429/503, rede) conta como 0 itens: o modo auto tenta o navegador escondido.
    const lightOk = !lightFailed && !needsRender(watch.mode, items.length, blocked);
    // 5.5.7: a rota leve achou itens, mas quase sem título nem imagem (a página desenha no
    // navegador): no modo auto tenta o navegador e só o usa se ele render algo melhor.
    const lightPoor = lightOk && poor && watch.mode === "auto" && items.length > 0;
    if (lightOk && !lightPoor) return { ok: true, items, route, html };
    if (lightPoor) {
      const backoff =
        typeof previous?.renderPoorAt === "number" &&
        now() - previous.renderPoorAt < RENDER_POOR_BACKOFF_MS;
      if (!backoff) {
        const drawnPoor = await renderSerial(url);
        let renderUp = false;
        if (drawnPoor && drawnPoor.ok && !isBlocked(String(drawnPoor.html ?? ""))) {
          renderUp = true;
          const found = extractItems(String(drawnPoor.html ?? ""), url, selector);
          const withImage = (list) => list.filter((item) => item.image).length;
          if (found.items.length && (!found.poor || withImage(found.items) > withImage(items))) {
            return {
              ok: true,
              items: found.items,
              route: "render",
              html: String(drawnPoor.html),
              renderPoor: false,
            };
          }
        }
        // Render fora do ar (limite, falha, bloqueio) depois de uma checagem rica: os itens
        // ricos ficam como estão; os leves pobres têm outros ids e apagariam imagem e leitura.
        if (!renderUp && previous?.lastRoute === "render" && previous.items?.length) {
          return { ok: true, keep: true, items: [], route: "render", html: "" };
        }
        if (renderUp) return { ok: true, items, route, html, renderPoor: true };
      }
      return { ok: true, items, route, html };
    }
    route = "render";
    const drawn = await renderSerial(url);
    if (!drawn || !drawn.ok) return { ok: false, route, error: (drawn && drawn.error) || "render" };
    html = String(drawn.html ?? "");
    if (isBlocked(html)) return { ok: false, route, error: "blocked" };
    items = extractItems(html, url, selector).items;
    return { ok: true, items, route, html };
  }

  function toItem(url, raw) {
    return {
      id: itemId(url, raw.key),
      title: raw.title || raw.text || "",
      url: raw.url,
      image: raw.image,
      snippet: raw.text,
      published: raw.published,
      rank: raw.rank,
      content: "",
    };
  }

  function failEntry(url, previous, error, route, count = true) {
    const at = now();
    const entry = previous
      ? { ...previous }
      : { title: hostOf(url), siteUrl: url, watch: true, items: [], seen: [], failures: 0 };
    if (route) entry.lastRoute = route;
    entry.error = error;
    // "rate" não gasta tentativa: a página volta a vencer no próximo tick.
    if (count) {
      entry.checkedAt = at;
      entry.failures = (entry.failures || 0) + 1;
    }
    putEntry(url, entry);
  }

  async function runCheck(url, watch) {
    const previous = cacheEntry(url);
    const result = await fetchPage(url, watch, previous);
    if (!result.ok) {
      if (result.error === "rate") {
        failEntry(url, previous, "rate", undefined, false);
      } else {
        failEntry(url, previous, result.error, result.route);
      }
      return { ok: false, added: 0, route: result.route, error: result.error };
    }
    if (result.keep) {
      putEntry(url, { ...previous, checkedAt: now() });
      return { ok: true, added: 0, route: "render" };
    }
    if (!result.items.length) {
      failEntry(url, previous, "empty", result.route);
      return { ok: false, added: 0, route: result.route, error: "empty" };
    }
    const at = now();
    // Só os mais novos cabem no cache; os outros não ganham `seenAt` novo a cada check e
    // passam na frente dos que já estavam (a lista do cache é cortada em ITEMS_PER_FEED).
    const everyId = result.items.map((raw) => itemId(url, raw.key));
    const fresh = result.items.slice(0, ITEMS_PER_FEED).map((raw) => toItem(url, raw));
    const seenBefore = Array.isArray(previous?.seen) ? previous.seen : [];
    const oldById = new Map((previous?.items ?? []).map((item) => [item.id, item]));
    const known = new Set(seenBefore);
    // Re-baseline silencioso: (a) cache anterior à 5.5.7 (nenhum item com `rank`; o `seen` da
    // 5.5.6 guardava os ids mais antigos) ou (b) outra rota sem nenhum id em comum (ids do DOM
    // não são os do JSON). Sem aviso, itens baseline.
    const legacy = !(previous?.items ?? []).some((item) => typeof item.rank === "number");
    const disjoint =
      seenBefore.length > 0 &&
      previous?.lastRoute !== result.route &&
      !everyId.some((id) => known.has(id));
    const baseline = !previous || !seenBefore.length || legacy || disjoint;
    // Mais de ITEMS_PER_FEED novos entre duas checagens: o aviso conta só os 60 mais novos;
    // os demais (até SEEN_LIMIT) entram em `seen` sem aparecer na lista nem avisar.
    const added = baseline ? [] : fresh.filter((item) => !known.has(item.id));
    for (const item of fresh) {
      // Uma leitura sem imagem/título/data não apaga o que o item já tinha.
      const old = oldById.get(item.id);
      if (old) {
        for (const field of ["title", "image", "published", "snippet"]) {
          if (!item[field] && old[field]) item[field] = old[field];
        }
      }
      if ((baseline && !old) || old?.baseline) item.baseline = true;
    }
    const seen = [...new Set([...everyId, ...seenBefore])].slice(0, SEEN_LIMIT);
    const entry = {
      ...(previous ?? {}),
      title: previous?.title || pageTitle(result.html, url),
      siteUrl: url,
      watch: true,
      lastRoute: result.route,
      failures: 0,
      checkedAt: at,
      fetchedAt: at,
      items: mergeItems(previous?.items, fresh, at),
      seen,
    };
    delete entry.error;
    if (result.renderPoor === true) entry.renderPoorAt = at;
    else if (result.route === "render") delete entry.renderPoorAt;
    putEntry(url, entry);
    if (added.length) {
      try {
        notify({
          // Chave curta e estável: o notificador corta chaves em 160 caracteres e URLs longas colidiriam.
          key: `pw:${itemId(url, added[0].id)}`,
          title: entry.title,
          body: added.length > 1 ? `${added.length} novos` : added[0].title || "Item novo",
          url,
        });
      } catch (error) {
        log("page-watch: notify falhou", error);
      }
    }
    return { ok: true, added: added.length, route: result.route };
  }

  function watchOf(url) {
    const key = absoluteHttp(url);
    if (!key) return null;
    const found = watchedSubscriptions(loadSection()).find((item) => item.url === key);
    return found ? { url: key, watch: found.watch } : null;
  }

  async function check(url) {
    const target = watchOf(url);
    if (!target) return { ok: false, added: 0, route: "light", error: "not-watched" };
    try {
      return await runCheck(target.url, target.watch);
    } catch (error) {
      log("page-watch: check falhou", error);
      return { ok: false, added: 0, route: "light", error: "internal" };
    }
  }

  /** Mostra o que a página rende, sem gravar nada (assistente de adicionar). */
  async function preview(url, watch = {}) {
    const key = absoluteHttp(url);
    if (!key) return { ok: false, items: [], route: "light", error: "url" };
    try {
      const result = await fetchPage(key, { ...DEFAULT_WATCH, ...watch });
      if (!result.ok) return { ok: false, items: [], route: result.route, error: result.error };
      if (!result.items.length) {
        return { ok: false, items: [], route: result.route, error: "empty" };
      }
      return { ok: true, items: result.items.slice(0, PREVIEW_LIMIT), route: result.route };
    } catch (error) {
      log("page-watch: preview falhou", error);
      return { ok: false, items: [], route: "light", error: "internal" };
    }
  }

  async function tick() {
    if (!enabled()) return;
    if (running) return running;
    running = (async () => {
      const at = now();
      const due = watchedSubscriptions(loadSection()).filter((item) => {
        const entry = cacheEntry(item.url);
        return !entry || dueAt(entry, item.watch.every) <= at;
      });
      let next = 0;
      const worker = async () => {
        while (next < due.length) {
          const item = due[next++];
          try {
            await runCheck(item.url, item.watch);
          } catch (error) {
            log("page-watch: check falhou", error);
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(LIGHT_CONCURRENCY, due.length) }, worker));
    })().finally(() => {
      running = null;
    });
    return running;
  }

  function start() {
    stop();
    first = setTimeout(() => {
      tick().catch(() => {});
      timer = setInterval(() => tick().catch(() => {}), TICK_MS);
      if (timer.unref) timer.unref();
    }, FIRST_TICK_MS);
    if (first.unref) first.unref();
  }

  function stop() {
    if (first) clearTimeout(first);
    if (timer) clearInterval(timer);
    first = null;
    timer = null;
  }

  return { preview, check, tick, start, stop };
}

module.exports = { createPageWatchService, pageTitle };
