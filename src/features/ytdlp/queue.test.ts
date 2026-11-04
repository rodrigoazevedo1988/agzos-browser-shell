import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

import {
  durationText,
  groupSummaryText,
  labErrorText,
  parseLinks,
  playlistHint,
  progressOfItem,
  rowsOf,
  speedText,
} from "./logic";
import type { QueueItem } from "./queue-bridge";

const require = createRequire(import.meta.url);
/* eslint-disable @typescript-eslint/no-explicit-any */
const tools = require("../../../electron/ytdlp-tools.cjs") as any;
const queueMod = require("../../../electron/ytdlp-queue.cjs") as any;
const ytdlp = require("../../../electron/ytdlp.cjs") as any;
/* eslint-enable @typescript-eslint/no-explicit-any */

const helpers = {
  cleanUrl: ytdlp.cleanUrl,
  cleanText: tools.textOf,
  qualities: ytdlp.QUALITY_KEYS,
  friendlyError: ytdlp.friendlyError,
};

type Item = Record<string, unknown> & { id: string; state: string; order: number };
const item = (id: string, extra: Record<string, unknown> = {}): Item =>
  ({
    id,
    url: `https://example.com/${id}`,
    title: id,
    quality: "best",
    state: "queued",
    priority: 0,
    group: "",
    groupId: "",
    order: Number(id.slice(1)),
    received: 0,
    total: 0,
    now: false,
    private: false,
    ...extra,
  }) as Item;

describe("yt-dlp 5.1: configuração", () => {
  it("padrões e limites", () => {
    const cfg = tools.parseYtdlpConfig(null);
    expect(cfg).toMatchObject({ maxConcurrent: 2, playlistPage: 50, playlistCap: 300, dir: "" });
    const wild = tools.parseYtdlpConfig({
      maxConcurrent: 99,
      playlistPage: 1,
      playlistCap: 99999,
      dir: "relativa",
      quality: "4k",
      notify: false,
    });
    expect(wild).toMatchObject({
      maxConcurrent: 4,
      playlistPage: 10,
      playlistCap: 2000,
      dir: "",
      quality: "best",
      notify: false,
    });
  });

  it("mescla só campos conhecidos", () => {
    const cfg = tools.parseYtdlpConfig(null);
    const next = tools.mergeYtdlpConfig(cfg, { maxConcurrent: 3, evil: 1 });
    expect(next.maxConcurrent).toBe(3);
    expect(next.evil).toBeUndefined();
  });
});

describe("yt-dlp 5.1: agendador da fila (puro)", () => {
  it("respeita o máximo de simultâneos, a prioridade e a ordem", () => {
    const items = [
      item("q1", { state: "downloading" }),
      item("q2"),
      item("q3", { priority: 1 }),
      item("q4"),
    ];
    expect(queueMod.pickToStart(items, { maxConcurrent: 2 })).toEqual(["q3"]);
    expect(queueMod.pickToStart(items, { maxConcurrent: 3 })).toEqual(["q3", "q2"]);
    expect(queueMod.pickToStart(items, { maxConcurrent: 1 })).toEqual([]);
  });

  it("'agora' passa do limite mas não do teto de processos; pausado não volta sozinho", () => {
    const items = [
      item("q1", { state: "downloading" }),
      item("q2", { state: "downloading" }),
      item("q3", { now: true }),
      item("q4", { state: "paused" }),
    ];
    expect(queueMod.pickToStart(items, { maxConcurrent: 2, jobsLimit: 4 })).toEqual(["q3"]);
    expect(queueMod.pickToStart(items, { maxConcurrent: 2, jobsLimit: 2 })).toEqual([]);
  });

  it("reordena: topo, sobe e desce só entre quem espera", () => {
    const items = [item("q1"), item("q2", { state: "downloading" }), item("q3"), item("q4")];
    const top = queueMod.moveItem(items, "q4", "top").map((i: Item) => i.id);
    expect(top).toEqual(["q4", "q1", "q2", "q3"]);
    const up = queueMod.moveItem(items, "q3", "up").map((i: Item) => i.id);
    expect(up).toEqual(["q3", "q1", "q2", "q4"]);
    const down = queueMod.moveItem(items, "q1", "down").map((i: Item) => i.id);
    expect(down).toEqual(["q2", "q3", "q1", "q4"]);
    expect(queueMod.moveItem(items, "q1", "up")).toBeNull();
    expect(queueMod.moveItem(items, "q2", "up")).toBeNull();
    expect(queueMod.moveItem(items, "zz", "up")).toBeNull();
  });

  it("restaura: baixando vira pausado, na fila continua, lixo cai", () => {
    const stored = [
      { ...item("q1", { state: "downloading", received: 10 }) },
      { ...item("q2") },
      { id: "x", url: "https://a.com" },
      { ...item("q3", { url: "javascript:alert(1)" }) },
      { ...item("q4", { state: "done", path: "/v/a.mp4" }) },
    ];
    const items = queueMod.restoreQueue(stored, helpers);
    expect(items.map((i: Item) => [i.id, i.state])).toEqual([
      ["q1", "paused"],
      ["q2", "queued"],
      ["q4", "done"],
    ]);
  });

  it("grava sem anônimos nem campos de execução", () => {
    const stored = queueMod.storedItems([
      item("q1", { speed: 5, downloadId: 7 }),
      item("q2", { private: true }),
    ]);
    expect(stored).toHaveLength(1);
    expect(stored[0].speed).toBeUndefined();
    expect(stored[0].downloadId).toBeUndefined();
  });

  it("resume o grupo só quando todos terminaram", () => {
    const items = [
      item("q1", { groupId: "g1", group: "L", state: "done" }),
      item("q2", { groupId: "g1", group: "L", state: "error" }),
    ];
    expect(queueMod.groupSummary(items, "g1")).toEqual({
      total: 2,
      done: 1,
      failed: 1,
      label: "L",
    });
    items.push(item("q3", { groupId: "g1", group: "L" }));
    expect(queueMod.groupSummary(items, "g1")).toBeNull();
    expect(queueMod.groupSummary(items, "")).toBeNull();
  });
});

type Starts = {
  options: Record<string, unknown>;
  resolve: (value: { ok: boolean; id?: number; error?: string }) => void;
}[];

function fakeService() {
  const starts: Starts = [];
  let nextId = 100;
  const service = {
    start: vi.fn(
      (options: Record<string, unknown>): Promise<{ ok: boolean; id?: number; error?: string }> => {
        const id = nextId++;
        starts.push({ options, resolve: () => {} });
        return Promise.resolve({ ok: true, id });
      },
    ),
    pause: vi.fn(() => true),
    cancel: vi.fn(() => true),
  };
  return { service, starts };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function makeQueue(cfg: Record<string, unknown> = {}, stored: unknown = null) {
  const { service, starts } = fakeService();
  const meta = new Map<string, unknown>([["ytdlpQueue", stored]]);
  const emit = vi.fn();
  const queue = queueMod.createQueue({
    service,
    helpers,
    config: () => ({ maxConcurrent: 2, notify: true, dir: "", ...cfg }),
    getMeta: (key: string) => meta.get(key) ?? null,
    setMeta: (key: string, value: unknown) => meta.set(key, value),
    emit,
    jobsLimit: 4,
  });
  return { queue, service, starts, meta, emit };
}

const entries = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ url: `https://example.com/v${i}`, title: `V${i}` }));

describe("yt-dlp 5.1: fila em execução", () => {
  it("começa só 2 por vez e puxa o próximo quando um termina", async () => {
    const { queue, service, starts } = makeQueue();
    queue.add({ entries: entries(3) });
    await flush();
    expect(service.start).toHaveBeenCalledTimes(2);
    expect(queue.list().map((i: QueueItem) => i.state)).toEqual([
      "downloading",
      "downloading",
      "queued",
    ]);
    (starts[0]!.options["onEnd"] as (end: unknown) => void)({
      state: "completed",
      path: "/v/a.mp4",
    });
    await flush();
    expect(service.start).toHaveBeenCalledTimes(3);
    expect(queue.list()[0]).toMatchObject({ state: "done", path: "/v/a.mp4" });
  });

  it("pausa mata o processo mantendo o .part e a retomada usa resume", async () => {
    const { queue, service, starts } = makeQueue();
    const { ids } = queue.add({ entries: entries(1) });
    await flush();
    expect(queue.pause(ids[0])).toBe(true);
    expect(service.pause).toHaveBeenCalledWith(100);
    (starts[0]!.options["onEnd"] as (end: unknown) => void)({ state: "paused" });
    expect(queue.list()[0].state).toBe("paused");
    expect(queue.resume(ids[0])).toBe(true);
    await flush();
    expect(service.start).toHaveBeenCalledTimes(2);
    expect(starts[1]!.options["resume"]).toBe(true);
  });

  it("pausa pedida antes do processo existir é aplicada depois", async () => {
    const { queue, service } = makeQueue();
    const { ids } = queue.add({ entries: entries(1) });
    expect(queue.pause(ids[0])).toBe(true);
    await flush();
    expect(service.pause).toHaveBeenCalledTimes(1);
  });

  it("cancelar e remover; clear só leva os terminados", async () => {
    const { queue, service, starts } = makeQueue({ maxConcurrent: 1 });
    const { ids } = queue.add({ entries: entries(3) });
    await flush();
    expect(queue.cancel(ids[1])).toBe(true);
    expect(queue.list()[1].state).toBe("canceled");
    queue.cancel(ids[0]);
    expect(service.cancel).toHaveBeenCalledWith(100);
    (starts[0]!.options["onEnd"] as (end: unknown) => void)({ state: "cancelled" });
    await flush();
    expect(queue.list()[0].state).toBe("canceled");
    expect(queue.clearFinished()).toBe(2);
    expect(queue.list().map((i: QueueItem) => i.id)).toEqual([ids[2]]);
    expect(queue.remove(ids[2])).toBe(true);
    expect(queue.list()).toEqual([]);
  });

  it("erro vira 'error' com texto amigável e retry troca a qualidade", async () => {
    const { queue, starts } = makeQueue();
    const { ids } = queue.add({ entries: entries(1) });
    await flush();
    (starts[0]!.options["onEnd"] as (end: unknown) => void)({
      state: "interrupted",
      message: "Unsupported URL: x",
    });
    expect(queue.list()[0]).toMatchObject({
      state: "error",
      error: "O yt-dlp não reconhece vídeo neste link.",
    });
    expect(queue.retry(ids[0], { quality: "720" })).toBe(true);
    await flush();
    expect(queue.list()[0]).toMatchObject({ quality: "720", state: "downloading" });
    expect(queue.retry(ids[0], { quality: "nope" })).toBe(false);
  });

  it("'busy' do serviço devolve o item para a fila sem erro", async () => {
    const { queue, service } = makeQueue();
    service.start.mockResolvedValueOnce({ ok: false, error: "busy" });
    queue.add({ entries: entries(1) });
    await flush();
    expect(queue.list()[0].state).toBe("queued");
  });

  it("yt-dlp ausente é erro do item, não trava a fila", async () => {
    const { queue, service } = makeQueue();
    service.start.mockResolvedValue({ ok: false, error: "missing" });
    queue.add({ entries: entries(2) });
    await flush();
    const states = queue.list().map((i: QueueItem) => i.state);
    expect(states).toEqual(["error", "error"]);
    expect(queue.list()[0].error).toMatch(/não está instalado/);
  });

  it("rejeita duplicados, links inválidos e qualidade inexistente", () => {
    const { queue } = makeQueue({ maxConcurrent: 0 });
    expect(queue.add({ entries: [{ url: "ftp://x" }] })).toMatchObject({ ok: false });
    expect(queue.add({ entries: entries(1), quality: "8k" })).toEqual({
      ok: false,
      error: "quality",
    });
    expect(queue.add({ entries: entries(1) }).ok).toBe(true);
    expect(queue.add({ entries: entries(1) })).toMatchObject({ ok: false, error: "duplicate" });
  });

  it("persiste, reordena e avisa todas as janelas; reinício mantém a fila", async () => {
    const { queue, meta, emit } = makeQueue({ maxConcurrent: 1 });
    queue.add({ entries: entries(3), group: "Minha lista" });
    await flush();
    expect(queue.move(queue.list()[2].id, "top")).toBe(true);
    expect(queue.setPriority(queue.list()[1].id, 1)).toBe(true);
    queue.flush();
    const saved = meta.get("ytdlpQueue") as { state: string; group: string }[];
    expect(saved.map((i) => i.state)).toEqual(["paused", "queued", "queued"]);
    expect(saved.every((i) => i.group === "Minha lista")).toBe(true);
    expect(emit).toHaveBeenCalledWith("agzos:ytdlp-queue", expect.anything());
    const again = makeQueue({ maxConcurrent: 0 }, saved);
    expect(again.queue.restore()).toBe(3);
    expect(again.queue.list().filter((i: QueueItem) => i.state === "paused")).toHaveLength(1);
    expect(again.queue.list().filter((i: QueueItem) => i.state === "queued")).toHaveLength(2);
  });

  it("avisa uma vez por playlist e respeita notify=false", async () => {
    const { queue, starts, emit } = makeQueue({ maxConcurrent: 4 });
    queue.add({ entries: entries(2), group: "Lista" });
    await flush();
    const notices = () =>
      emit.mock.calls.filter((call: unknown[]) => call[0] === "agzos:ytdlp-notify");
    (starts[0]!.options["onEnd"] as (end: unknown) => void)({ state: "completed", path: "/a" });
    expect(notices()).toHaveLength(0);
    (starts[1]!.options["onEnd"] as (end: unknown) => void)({ state: "completed", path: "/b" });
    expect(notices()).toHaveLength(1);
    expect(notices()[0]![1]).toMatchObject({ kind: "done", title: "Lista" });

    const quiet = makeQueue({ notify: false });
    quiet.queue.add({ entries: entries(1) });
    await flush();
    (quiet.starts[0]!.options["onEnd"] as (end: unknown) => void)({ state: "completed" });
    expect(
      quiet.emit.mock.calls.filter((call: unknown[]) => call[0] === "agzos:ytdlp-notify"),
    ).toHaveLength(0);
  });

  it("anônimos não são gravados; cookies seguem a guia que pediu", async () => {
    const { queue, meta, service } = makeQueue();
    const owner = { name: "janela" };
    queue.add({ entries: entries(1), private: true, owner, tabId: 7 });
    await flush();
    expect(service.start).toHaveBeenCalledWith(
      expect.objectContaining({ owner, tabId: 7, private: true }),
    );
    expect(meta.get("ytdlpQueue")).toEqual([]);
  });
});

describe("yt-dlp 5.1: playlists (puro)", () => {
  it("detecta playlist do YouTube e mix", () => {
    expect(
      tools.playlistHintOf("https://www.youtube.com/watch?v=abc&list=PLabcdefghij123"),
    ).toEqual({
      playlist: true,
      mix: false,
    });
    expect(tools.playlistHintOf("https://youtube.com/watch?v=a&list=RDabcdefghij12")).toEqual({
      playlist: true,
      mix: true,
    });
    expect(tools.playlistHintOf("https://www.youtube.com/@canal/videos").playlist).toBe(true);
    expect(tools.playlistHintOf("https://www.youtube.com/watch?v=abc").playlist).toBe(false);
    expect(tools.playlistHintOf("https://vimeo.com/1").playlist).toBe(false);
    expect(playlistHint("https://www.youtube.com/playlist?list=PLabcdefghij123").playlist).toBe(
      true,
    );
  });

  it("argv: --flat-playlist -J, faixa de itens, URL depois de --", () => {
    const args = tools.buildPlaylistArgs({
      url: "https://www.youtube.com/playlist?list=PLx",
      from: 51,
      count: 50,
      cookies: "/tmp/c.txt",
    });
    expect(args).toContain("--flat-playlist");
    expect(args).toContain("-J");
    expect(args[args.indexOf("--playlist-items") + 1]).toBe("51:100");
    expect(args.slice(-2)).toEqual(["--", "https://www.youtube.com/playlist?list=PLx"]);
    expect(args).not.toContain("--cookies-from-browser");
    expect(args).not.toContain("--no-playlist");
    expect(tools.itemsRange(1, 50)).toBe("1:50");
    expect(tools.itemsRange(0, 9999)).toBe("1:200");
  });

  it("parseia entradas, tira repetidas/sem link e monta URL pelo id do YouTube", () => {
    const json = JSON.stringify({
      _type: "playlist",
      title: "Minha  lista\n",
      playlist_count: 5,
      entries: [
        { id: "aaaaaaaaaaa", ie_key: "Youtube", title: "Um", duration: 61.4 },
        { url: "https://vimeo.com/2", title: "Dois" },
        { url: "https://vimeo.com/2", title: "Repetido" },
        { title: "Sem link", id: "x" },
        null,
        { url: "javascript:alert(1)" },
      ],
    });
    const parsed = tools.parsePlaylistJson(json, { from: 51 });
    expect(parsed.kind).toBe("playlist");
    expect(parsed.title).toBe("Minha lista");
    expect(parsed.total).toBe(5);
    expect(parsed.entries.map((e: { url: string }) => e.url)).toEqual([
      "https://www.youtube.com/watch?v=aaaaaaaaaaa",
      "https://vimeo.com/2",
    ]);
    expect(parsed.entries[0]).toMatchObject({ index: 51, duration: 61 });
    expect(tools.parsePlaylistJson("{lixo")).toBeNull();
    expect(tools.parsePlaylistJson(JSON.stringify({ title: "Vídeo", id: "a" })).kind).toBe("video");
  });

  it("paginação respeita página, total e teto", () => {
    expect(tools.nextPlaylistPage({ loaded: 0, total: null, page: 50, cap: 300 })).toBe(50);
    expect(tools.nextPlaylistPage({ loaded: 280, total: null, page: 50, cap: 300 })).toBe(20);
    expect(tools.nextPlaylistPage({ loaded: 300, total: 900, page: 50, cap: 300 })).toBe(0);
    expect(tools.nextPlaylistPage({ loaded: 90, total: 100, page: 50, cap: 300 })).toBe(10);
  });
});

describe("yt-dlp 5.1: testador (puro)", () => {
  it("argv do teste: --simulate -J, sem lista, sem cookies do navegador", () => {
    const args = tools.buildInfoArgs({
      url: "https://x.com/a",
      userAgent: "UA",
      referer: "https://x.com/",
    });
    expect(args).toEqual(expect.arrayContaining(["--simulate", "-J", "--no-playlist"]));
    expect(args[args.indexOf("--user-agent") + 1]).toBe("UA");
    expect(args[args.indexOf("--add-headers") + 1]).toBe("Referer:https://x.com/");
    expect(args.slice(-2)).toEqual(["--", "https://x.com/a"]);
    expect(args.join(" ")).not.toContain("cookies-from-browser");
  });

  it("argv do trecho: com ffmpeg usa --download-sections, sem ffmpeg corta por bytes", () => {
    const withFfmpeg = tools.buildChunkArgs({
      url: "https://x.com/a",
      outDir: "/tmp/t",
      ffmpeg: "/usr/bin/ffmpeg",
      progressTemplate: "download:T",
    });
    expect(withFfmpeg.args).toContain("--download-sections");
    expect(withFfmpeg.args[withFfmpeg.args.indexOf("--download-sections") + 1]).toBe("*0-5");
    expect(withFfmpeg.plan).toMatchObject({ mode: "sections", limitBytes: 0 });
    expect(withFfmpeg.args.slice(-2)).toEqual(["--", "https://x.com/a"]);
    const without = tools.buildChunkArgs({
      url: "https://x.com/a",
      outDir: "/tmp/t",
      ffmpeg: null,
      progressTemplate: "download:T",
    });
    expect(without.args).not.toContain("--download-sections");
    expect(without.plan.mode).toBe("limit");
    expect(without.plan.limitBytes).toBeGreaterThan(0);
  });

  it("resume formatos, marca DRM e tira storyboard", () => {
    const info = tools.parseInfoJson(
      JSON.stringify({
        extractor_key: "Youtube",
        title: "T",
        id: "a",
        duration: 90,
        age_limit: 18,
        formats: [
          { format_id: "sb0", ext: "mhtml", vcodec: "none", acodec: "none" },
          {
            format_id: "18",
            ext: "mp4",
            height: 360,
            width: 640,
            vcodec: "avc1",
            acodec: "mp4a",
            filesize: 1000,
          },
          { format_id: "137", ext: "mp4", height: 1080, vcodec: "avc1", acodec: "none", tbr: 2500 },
          { format_id: "140", ext: "m4a", vcodec: "none", acodec: "mp4a", tbr: 128 },
        ],
      }),
    );
    expect(info.extractor).toBe("Youtube");
    expect(info.formats.map((f: { id: string }) => f.id)).toEqual(["137", "18", "140"]);
    expect(info.formats[0].kind).toBe("vídeo");
    expect(info.formats[2].kind).toBe("áudio");
    expect(info.ageLimit).toBe(18);
    expect(info.drm).toBe(false);
    const drm = tools.parseInfoJson(
      JSON.stringify({ formats: [{ format_id: "1", has_drm: true, vcodec: "x", acodec: "y" }] }),
    );
    expect(drm.drm).toBe(true);
    expect(tools.parseInfoJson("nada")).toBeNull();
  });

  it("classifica erros: DRM, geo, desatualizado, rede, offline, login, bot", () => {
    const kind = (text: string) => tools.errorKindOf(text, ytdlp.classifyError);
    expect(kind("ERROR: This video is DRM protected")).toBe("drm");
    expect(kind("ERROR: The uploader has not made this video available in your country")).toBe(
      "geo",
    );
    expect(kind("ERROR: [youtube] x: nsig extraction failed")).toBe("outdated");
    expect(kind("ERROR: Requested format is not available")).toBe("outdated");
    expect(
      kind(
        "ERROR: Unable to download webpage: <urlopen error [Errno -2] Name or service not known>",
      ),
    ).toBe("offline");
    expect(kind("ERROR: Unable to download webpage: The read operation timed out")).toBe("network");
    expect(kind("ERROR: [youtube] x: Sign in to confirm you’re not a bot")).toBe("bot");
    expect(kind("ERROR: This video is age-restricted")).toBe("login");
    expect(kind("ERROR: Private video. Sign in if you've been granted access")).toBe("private");
    expect(kind("ERROR: Unsupported URL: https://a.com")).toBe("unsupported");
    expect(kind("ERROR: coisa estranha")).toBe("other");
    expect(tools.errorKindText("drm")).toMatch(/DRM/);
  });

  it("valida UA e Referer do teste", () => {
    const opts = (raw: unknown) =>
      tools.cleanLabOptions(raw, { cleanUrl: ytdlp.cleanUrl, cleanHeader: ytdlp.cleanHeaderValue });
    expect(
      opts({ userAgent: "Mozilla/5.0", referer: "https://a.com/x", cookies: true }),
    ).toMatchObject({
      cookies: true,
      userAgent: "Mozilla/5.0",
      referer: "https://a.com/x",
      badReferer: false,
      badUserAgent: false,
    });
    expect(opts({ referer: "javascript:1" }).badReferer).toBe(true);
    expect(opts({ userAgent: "x".repeat(301) }).badUserAgent).toBe(true);
    expect(opts({ userAgent: "a\nb" }).userAgent).toBe("ab");
    expect(opts(null)).toMatchObject({ cookies: false, userAgent: null, referer: null });
  });

  it("velocidade média só com dado confiável", () => {
    expect(tools.averageSpeed(2000, 1000)).toBe(2000);
    expect(tools.averageSpeed(0, 1000)).toBeNull();
    expect(tools.averageSpeed(100, 50)).toBeNull();
  });
});

describe("yt-dlp 5.1: helpers da casca", () => {
  const q = (id: string, extra: Partial<QueueItem> = {}) =>
    ({
      id,
      state: "queued",
      order: Number(id.slice(1)),
      group: "",
      groupId: "",
      received: 0,
      total: 0,
      ...extra,
    }) as QueueItem;

  it("agrupa playlist na posição do primeiro item", () => {
    const rows = rowsOf([
      q("q1"),
      q("q2", { groupId: "g1", group: "L" }),
      q("q3"),
      q("q4", { groupId: "g1", group: "L", state: "done" }),
    ]);
    expect(rows.map((r) => r.kind)).toEqual(["item", "group", "item"]);
    const group = rows[1]!;
    expect(group.kind === "group" && group.items).toHaveLength(2);
    expect(groupSummaryText([q("q1", { state: "done" }), q("q2", { state: "error" })])).toBe(
      "1 de 2 baixados · 1 com erro",
    );
  });

  it("formata tempo, velocidade e progresso", () => {
    expect(durationText(65)).toBe("1:05");
    expect(durationText(3723)).toBe("1:02:03");
    expect(durationText(null)).toBe("—");
    expect(speedText(1536)).toBe("1.5 KB/s");
    expect(speedText(0)).toBe("—");
    expect(progressOfItem({ received: 50, total: 200, state: "downloading" })).toBe(0.25);
    expect(progressOfItem({ received: 0, total: 0, state: "downloading" })).toBeNull();
  });

  it("lê links colados", () => {
    expect(
      parseLinks("https://a.com/1\nhttps://a.com/1 lixo ftp://x https://b.com/2, https://c.com"),
    ).toEqual(["https://a.com/1", "https://b.com/2", "https://c.com/"]);
    expect(labErrorText("referer")).toMatch(/Referer/);
  });
});

/* ---------- Serviço: consultas, teste e pausa com processo falso ---------- */

function fakeChild() {
  const child = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    pid: number | undefined;
    kill: ReturnType<typeof vi.fn>;
  };
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  child.pid = undefined;
  child.kill = vi.fn();
  return child;
}

function setupService(extra: Record<string, unknown> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agzos-ytdlp-q-"));
  const bin = path.join(dir, "fake-yt-dlp");
  fs.writeFileSync(bin, "");
  const kids: ReturnType<typeof fakeChild>[] = [];
  const spawn = vi.fn((_bin: string, _args: string[]) => {
    const child = fakeChild();
    kids.push(child);
    return child;
  });
  const handles: {
    id: number;
    update: ReturnType<typeof vi.fn>;
    finish: ReturnType<typeof vi.fn>;
    discard: ReturnType<typeof vi.fn>;
  }[] = [];
  const downloads = {
    startExternal: vi.fn(() => {
      const handle = {
        id: handles.length + 1,
        update: vi.fn(),
        finish: vi.fn(),
        discard: vi.fn(),
      };
      handles.push(handle);
      return handle;
    }),
  };
  const videos = path.join(dir, "Videos");
  const service = ytdlp.createYtdlpService({
    spawn,
    execFile: vi.fn(),
    userDataDir: () => dir,
    platform: "linux",
    arch: "x64",
    env: { PATH: "" },
    getMeta: (key: string) => (key === "ytdlpPath" ? bin : null),
    setMeta: () => {},
    downloads,
    routeFor: () => ({ dir: videos, tags: [] }),
    emit: vi.fn(),
    isExecutable: (file: string) => file === bin,
    tempDir: () => dir,
    ...extra,
  });
  return { dir, videos, spawn, kids, handles, downloads, service };
}

describe("yt-dlp 5.1: serviço (processo falso)", () => {
  it("playlist: roda --flat-playlist e devolve entradas", async () => {
    const { service, spawn, kids } = setupService();
    const promise = service.playlist({
      url: "https://www.youtube.com/playlist?list=PLabcdefghij123",
      from: 1,
      count: 50,
    });
    await flush();
    const args = spawn.mock.calls[0]![1] as string[];
    expect(args).toContain("--flat-playlist");
    expect(args.slice(-2)[0]).toBe("--");
    kids[0]!.stdout.emit(
      "data",
      Buffer.from(
        JSON.stringify({
          _type: "playlist",
          title: "L",
          playlist_count: 2,
          entries: [{ id: "aaaaaaaaaaa", title: "A" }],
        }),
      ),
    );
    kids[0]!.emit("close", 0);
    const result = await promise;
    expect(result).toMatchObject({ ok: true, kind: "playlist", title: "L", total: 2 });
    expect(result.entries).toHaveLength(1);
    expect(result.hint.playlist).toBe(true);
  });

  it("playlist: link ruim e yt-dlp ausente", async () => {
    const { service } = setupService();
    expect(await service.playlist({ url: "file:///etc/passwd" })).toEqual({
      ok: false,
      error: "url",
    });
    const none = ytdlp.createYtdlpService({
      spawn: vi.fn(),
      userDataDir: () => os.tmpdir(),
      env: { PATH: "" },
      platform: "linux",
      isExecutable: () => false,
    });
    expect(await none.test({ url: "https://a.com/x" })).toEqual({ ok: false, error: "missing" });
    expect(await none.testChunk({ url: "https://a.com/x" })).toEqual({
      ok: false,
      error: "missing",
    });
  });

  it("teste: falha classificada, log sem segredos e cookies apagados", async () => {
    const cookiesFor = vi.fn(async () => [
      { domain: ".youtube.com", name: "SID", value: "segredo", path: "/", secure: true },
    ]);
    const { service, spawn, kids, dir } = setupService({ cookiesFor });
    const promise = service.test({
      url: "https://www.youtube.com/watch?v=abc",
      cookies: true,
      userAgent: "Meu UA",
      referer: "https://www.youtube.com/",
    });
    await flush();
    const args = spawn.mock.calls[0]![1] as string[];
    expect(args).toContain("--cookies");
    const cookieFile = args[args.indexOf("--cookies") + 1]!;
    expect(fs.statSync(cookieFile).mode & 0o777).toBe(0o600);
    expect(args[args.indexOf("--user-agent") + 1]).toBe("Meu UA");
    kids[0]!.stderr.emit(
      "data",
      Buffer.from(
        "ERROR: [youtube] abc: Sign in to confirm you’re not a bot\nGET https://x.com/v?token=SECRETO&a=1\n",
      ),
    );
    kids[0]!.emit("close", 1);
    const result = await promise;
    expect(result).toMatchObject({ ok: false, errorKind: "bot", needsCookies: true });
    expect(result.log.join("\n")).not.toContain("SECRETO");
    expect(fs.existsSync(cookieFile)).toBe(false);
    expect(fs.readdirSync(dir).filter((name) => name.startsWith("agzos-ytdlp-"))).toEqual([]);
  });

  it("teste: sucesso devolve extrator e formatos; UA/Referer inválidos são recusados", async () => {
    const { service, kids } = setupService();
    const promise = service.test({ url: "https://vimeo.com/1" });
    await flush();
    kids[0]!.stdout.emit(
      "data",
      Buffer.from(
        JSON.stringify({
          extractor_key: "Vimeo",
          title: "V",
          id: "1",
          formats: [{ format_id: "a", ext: "mp4", height: 720, vcodec: "h264", acodec: "aac" }],
        }),
      ),
    );
    kids[0]!.emit("close", 0);
    const result = await promise;
    expect(result.ok).toBe(true);
    expect(result.info).toMatchObject({ extractor: "Vimeo", formatCount: 1 });
    expect(await service.test({ url: "https://a.com/x", referer: "javascript:1" })).toEqual({
      ok: false,
      error: "referer",
    });
    expect(await service.test({ url: "https://a.com/x", userAgent: "x".repeat(400) })).toEqual({
      ok: false,
      error: "user-agent",
    });
  });

  it("trecho sem ffmpeg: corta ao passar do limite e apaga a pasta temporária", async () => {
    const { service, kids, dir } = setupService();
    const promise = service.testChunk({ url: "https://vimeo.com/1" });
    await flush();
    const tmp = fs.readdirSync(dir).find((name) => name.startsWith("agzos-ytdlp-trecho-"))!;
    fs.writeFileSync(path.join(dir, tmp, "trecho.mp4.part"), "x".repeat(10));
    kids[0]!.stdout.emit("data", Buffer.from("AGZOSYTDLP|3000000|9000000|NA|500000|3\n"));
    kids[0]!.emit("close", 1);
    const result = await promise;
    expect(result).toMatchObject({ ok: true, mode: "limit" });
    expect(result.bytes).toBeGreaterThanOrEqual(2 * 1024 * 1024);
    expect(fs.existsSync(path.join(dir, tmp))).toBe(false);
  });

  it("pausa: o .part fica, a linha do gerenciador sai e a fila é avisada", async () => {
    const { service, kids, handles, videos } = setupService();
    const onEnd = vi.fn();
    const result = await service.start({
      url: "https://vimeo.com/1",
      quality: "720",
      onEnd,
      title: "Meu vídeo",
    });
    expect(result.ok).toBe(true);
    fs.mkdirSync(videos, { recursive: true });
    const part = path.join(videos, "V [1].mp4.part");
    fs.writeFileSync(part, "dados");
    kids[0]!.stdout.emit(
      "data",
      Buffer.from(`[download] Destination: ${path.join(videos, "V [1].mp4")}\n`),
    );
    expect(service.pause(result.id)).toBe(true);
    kids[0]!.emit("close", 143);
    await flush();
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ state: "paused" }));
    expect(handles[0]!.discard).toHaveBeenCalled();
    expect(handles[0]!.finish).not.toHaveBeenCalled();
    expect(fs.existsSync(part)).toBe(true);
  });

  it("cancelar apaga os parciais e a retomada passa --continue", async () => {
    const { service, kids, spawn, videos } = setupService();
    const onEnd = vi.fn();
    const first = await service.start({ url: "https://vimeo.com/1", quality: "best", onEnd });
    fs.mkdirSync(videos, { recursive: true });
    const file = path.join(videos, "V [1].mp4");
    fs.writeFileSync(`${file}.part`, "x");
    kids[0]!.stdout.emit("data", Buffer.from(`[download] Destination: ${file}\n`));
    service.cancel(first.id);
    kids[0]!.emit("close", 143);
    await flush();
    expect(onEnd).toHaveBeenCalledWith(expect.objectContaining({ state: "cancelled" }));
    expect(fs.existsSync(`${file}.part`)).toBe(false);
    expect(spawn.mock.calls[0]![1]).not.toContain("--continue");
    await service.start({ url: "https://vimeo.com/1", quality: "best", resume: true });
    expect(spawn.mock.calls[1]![1]).toContain("--continue");
  });

  it("pasta escolhida vale mais que a regra; sem cookies quando pedido", async () => {
    const cookiesFor = vi.fn(async () => [
      { domain: ".vimeo.com", name: "a", value: "b", path: "/", secure: true },
    ]);
    const { service, spawn, dir } = setupService({ cookiesFor });
    const mine = path.join(dir, "Meus");
    await service.start({ url: "https://vimeo.com/1", outDir: mine, noCookies: true });
    expect(fs.existsSync(mine)).toBe(true);
    expect(cookiesFor).not.toHaveBeenCalled();
    expect((spawn.mock.calls[0]![1] as string[]).join("\n")).toContain(mine);
    expect(spawn.mock.calls[0]![1]).not.toContain("--cookies");
  });

  it("falha ao abrir o processo vira erro do teste", async () => {
    const { service } = setupService({
      spawn: vi.fn(() => {
        throw new Error("EACCES");
      }),
    });
    expect(await service.test({ url: "https://a.com/x" })).toMatchObject({
      ok: false,
      errorKind: "spawn",
    });
  });
});
