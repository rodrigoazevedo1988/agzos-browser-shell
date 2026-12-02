import { describe, expect, it } from "vitest";

import type { HistoryVisit } from "@/features/browser/types";

import {
  computeHistoryStats,
  formatDuration,
  loadVisitsSince,
  statsHostOf,
  statsWindowStart,
} from "./stats";

// Datas no fuso local: as regras seguem o calendário de quem usa o navegador.
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 10, day, hour, minute).getTime();
const NOW = at(30, 18);
const MIN = 60_000;

const visit = (url: string, visitedAt: number) => ({ url, visitedAt });

describe("estatísticas do histórico", () => {
  it("janela de 30 dias do calendário local, hoje incluído", () => {
    expect(statsWindowStart(NOW)).toBe(new Date(2026, 10, 1).getTime());
    const stats = computeHistoryStats([], NOW);
    expect(stats.days).toHaveLength(30);
    expect(stats.days[0]!.day).toBe(new Date(2026, 10, 1).getTime());
    expect(stats.days[29]!.day).toBe(new Date(2026, 10, 30).getTime());
    expect(stats.hours).toEqual(Array.from({ length: 24 }, () => 0));
    expect(stats).toMatchObject({
      totalVisits: 0,
      distinctSites: 0,
      activeDays: 0,
      averagePerActiveDay: 0,
      sessions: 0,
      estimatedMs: 0,
      busiestDay: null,
      busiestHour: null,
      topDomains: [],
    });
  });

  it("conta por dia, por hora e por site (sem www, só http(s))", () => {
    const stats = computeHistoryStats(
      [
        visit("https://www.g1.globo.com/a", at(30, 9)),
        visit("https://g1.globo.com/b", at(30, 9, 30)),
        visit("https://github.com/x", at(29, 22)),
        visit("agzos://historico", at(29, 22, 5)),
        visit("https://github.com/y", at(1, 9)),
        // Fora da janela (31 dias atrás) e "no futuro" (conta como agora).
        visit("https://velho.test/", at(30, 9) - 31 * 24 * 60 * MIN),
        visit("https://futuro.test/", NOW + 5 * MIN),
      ],
      NOW,
    );
    expect(stats.totalVisits).toBe(6);
    expect(stats.days[29]!.count).toBe(3);
    expect(stats.days[28]!.count).toBe(2);
    expect(stats.days[0]!.count).toBe(1);
    expect(stats.days[1]!.count).toBe(0);
    expect(stats.hours[9]).toBe(3);
    expect(stats.hours[22]).toBe(2);
    expect(stats.hours[18]).toBe(1);
    expect(stats.busiestHour).toBe(9);
    expect(stats.busiestDay).toEqual({ day: new Date(2026, 10, 30).getTime(), count: 3 });
    expect(stats.activeDays).toBe(3);
    expect(stats.averagePerActiveDay).toBe(2);
    expect(stats.distinctSites).toBe(3);
    expect(stats.topDomains).toEqual([
      { host: "g1.globo.com", visits: 2, share: 0.4 },
      { host: "github.com", visits: 2, share: 0.4 },
      { host: "futuro.test", visits: 1, share: 0.2 },
    ]);
  });

  it("limita os sites do topo", () => {
    const visits = ["a", "b", "c", "d"].map((name, index) =>
      visit(`https://${name}.test/`, at(30, 10, index)),
    );
    expect(computeHistoryStats(visits, NOW, { top: 2 }).topDomains.map((d) => d.host)).toEqual([
      "a.test",
      "b.test",
    ]);
  });

  it("estima o tempo por sessões (intervalo longo fecha a sessão)", () => {
    const stats = computeHistoryStats(
      [
        visit("https://a.test/", at(30, 9)),
        visit("https://a.test/2", at(30, 9, 4)),
        visit("https://a.test/3", at(30, 9, 10)),
        // 50 min depois: sessão nova.
        visit("https://b.test/", at(30, 10)),
      ],
      NOW,
    );
    expect(stats.sessions).toBe(2);
    // 4 + 6 min entre visitas + 1 min de cada última página.
    expect(stats.estimatedMs).toBe(12 * MIN);
  });

  it("formata a duração", () => {
    expect(formatDuration(20_000)).toBe("menos de 1 min");
    expect(formatDuration(45 * MIN)).toBe("45 min");
    expect(formatDuration(120 * MIN)).toBe("2 h");
    expect(formatDuration(135 * MIN)).toBe("2 h 15 min");
  });

  it("host das estatísticas", () => {
    expect(statsHostOf("https://WWW.Exemplo.com/x")).toBe("exemplo.com");
    expect(statsHostOf("file:///tmp/a.txt")).toBeNull();
    expect(statsHostOf("nada")).toBeNull();
  });
});

describe("loadVisitsSince", () => {
  const all: HistoryVisit[] = Array.from({ length: 450 }, (_, index) => ({
    id: index,
    url: `https://s${index % 7}.test/`,
    title: "",
    visitedAt: NOW - index * MIN,
  }));
  const store = {
    calls: 0,
    async list({ before = null, limit = 100 }: { before?: number | null; limit?: number } = {}) {
      this.calls += 1;
      return all.filter((item) => before === null || item.visitedAt < before).slice(0, limit);
    },
  };

  it("pagina da mais nova para trás e para no início da janela", async () => {
    store.calls = 0;
    const { visits, capped } = await loadVisitsSince(store, NOW - 250 * MIN, { pageSize: 100 });
    expect(visits).toHaveLength(251);
    expect(capped).toBe(false);
    expect(store.calls).toBe(3);
  });

  it("avisa quando o limite de páginas corta o histórico", async () => {
    const result = await loadVisitsSince(store, 0, { pageSize: 100, maxPages: 2 });
    expect(result.visits).toHaveLength(200);
    expect(result.capped).toBe(true);
  });

  it("store com erro vira lista vazia", async () => {
    const broken = { list: () => Promise.reject(new Error("x")) };
    expect(await loadVisitsSince(broken, 0)).toEqual({ visits: [], capped: false });
  });
});
