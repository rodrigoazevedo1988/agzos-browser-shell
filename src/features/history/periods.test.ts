import { afterEach, describe, expect, it } from "vitest";

import type { HistoryVisit } from "@/features/browser/types";

import { groupHistoryByPeriod, periodOf, startOfLocalDay } from "./periods";

let nextId = 1;
const visit = (url: string, at: Date, title = "", icon?: string): HistoryVisit => ({
  id: nextId++,
  url,
  title,
  visitedAt: at.getTime(),
  ...(icon ? { icon } : {}),
});

describe("5.3.0: histórico por período (fuso local)", () => {
  const originalTz = process.env["TZ"];
  afterEach(() => {
    if (originalTz === undefined) delete process.env["TZ"];
    else process.env["TZ"] = originalTz;
  });

  it("separa Hoje, Ontem, Últimos 7 dias e Mais antigo pela meia-noite local", () => {
    const now = new Date(2026, 11, 10, 9, 30).getTime();
    expect(periodOf(new Date(2026, 11, 10, 0, 0).getTime(), now)).toBe("today");
    expect(periodOf(new Date(2026, 11, 9, 23, 59, 59).getTime(), now)).toBe("yesterday");
    expect(periodOf(new Date(2026, 11, 9, 0, 0).getTime(), now)).toBe("yesterday");
    expect(periodOf(new Date(2026, 11, 8, 23, 0).getTime(), now)).toBe("week");
    expect(periodOf(new Date(2026, 11, 4, 0, 0).getTime(), now)).toBe("week");
    expect(periodOf(new Date(2026, 11, 3, 23, 59).getTime(), now)).toBe("older");
    // Relógio adiantado: não some, conta como hoje.
    expect(periodOf(now + 60_000, now)).toBe("today");
  });

  it("a virada do dia move a visita de Hoje para Ontem", () => {
    const at = new Date(2026, 11, 10, 23, 50).getTime();
    expect(periodOf(at, new Date(2026, 11, 10, 23, 59).getTime())).toBe("today");
    expect(periodOf(at, new Date(2026, 11, 11, 0, 1).getTime())).toBe("yesterday");
    // Virada de mês e de ano.
    const lastOfYear = new Date(2026, 11, 31, 22, 0).getTime();
    expect(periodOf(lastOfYear, new Date(2027, 0, 1, 8, 0).getTime())).toBe("yesterday");
  });

  it("usa o fuso local, não UTC (São Paulo, 22h é ainda hoje)", () => {
    process.env["TZ"] = "America/Sao_Paulo";
    // 2026-12-10 22:00 em São Paulo = 2026-12-11 01:00 UTC.
    const now = Date.parse("2026-12-11T01:30:00Z");
    expect(periodOf(Date.parse("2026-12-11T01:00:00Z"), now)).toBe("today");
    // 2026-12-10 02:00 UTC = dia 9 às 23:00 em São Paulo: ontem, embora seja "dia 10" em UTC.
    expect(periodOf(Date.parse("2026-12-10T02:00:00Z"), now)).toBe("yesterday");
    expect(new Date(startOfLocalDay(now)).toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("dia com horário de verão (23 h) não desloca os limites", () => {
    process.env["TZ"] = "America/New_York";
    // 2026-03-08: os relógios adiantam 1 h; o dia tem 23 h.
    const now = new Date(2026, 2, 9, 10, 0).getTime();
    expect(periodOf(new Date(2026, 2, 8, 0, 30).getTime(), now)).toBe("yesterday");
    expect(periodOf(new Date(2026, 2, 7, 23, 30).getTime(), now)).toBe("week");
  });

  it("agrupa por site e ordena pelos mais visitados de cada período", () => {
    const now = new Date(2026, 11, 10, 12, 0).getTime();
    const today = (hour: number) => new Date(2026, 11, 10, hour, 0);
    const visits = [
      visit("https://www.github.com/a", today(8), "GitHub A"),
      visit("https://github.com/b", today(10), "GitHub B", "https://github.com/favicon.ico"),
      visit("https://github.com/c", today(9), "GitHub C"),
      visit("https://figma.com/", today(11), "Figma"),
      visit("https://linear.app/", today(7), ""),
      visit("https://linear.app/x", today(6), "Linear X"),
      visit("https://news.ycombinator.com/", new Date(2026, 11, 9, 18), "HN"),
      visit("https://old.example/", new Date(2026, 10, 1), "Antigo"),
      visit("agzos://historico", today(11), "Histórico"),
      visit("file:///tmp/a.txt", today(11), "arquivo"),
    ];
    const periods = groupHistoryByPeriod(visits, now);
    expect(periods.map((period) => period.label)).toEqual(["Hoje", "Ontem", "Mais antigo"]);
    const [hoje] = periods;
    expect(hoje!.sites.map((site) => [site.host, site.visits])).toEqual([
      ["github.com", 3],
      ["linear.app", 2],
      ["figma.com", 1],
    ]);
    // A página mais recente do site é a que abre; o título vazio cai no host.
    expect(hoje!.sites[0]).toMatchObject({
      url: "https://github.com/b",
      title: "GitHub B",
      icon: "https://github.com/favicon.ico",
    });
    expect(hoje!.sites[1]).toMatchObject({ url: "https://linear.app/", title: "linear.app" });
  });

  it("limita a quantidade de sites por período", () => {
    const now = new Date(2026, 11, 10, 12, 0).getTime();
    const visits = Array.from({ length: 10 }, (_, index) =>
      visit(`https://site${index}.com/`, new Date(2026, 11, 10, 1, index)),
    );
    expect(groupHistoryByPeriod(visits, now, 4)[0]!.sites).toHaveLength(4);
    expect(groupHistoryByPeriod([], now)).toEqual([]);
  });
});
