import type { HistoryStore } from "@/features/browser/persistence/history-store";
import type { HistoryVisit } from "@/features/browser/types";

import { startOfLocalDay } from "./periods";

/**
 * 5.4.0 (flag `history_stats`): estatísticas da página do histórico. Regras puras: visitas
 * por dia (os últimos 30 dias do calendário local, hoje incluído), por hora do dia, sites
 * mais visitados e uma estimativa do tempo de navegação.
 *
 * O histórico só guarda o instante de cada visita, então o tempo é estimado: entre duas
 * visitas seguidas conta o intervalo, se for até `idleMs`; um intervalo maior fecha a
 * sessão de navegação, e a última página de cada sessão vale `tailMs`.
 */

export const STATS_DAYS = 30;
export const IDLE_MS = 10 * 60 * 1000;
export const TAIL_MS = 60 * 1000;

export type DayCount = { /** Meia-noite local do dia. */ day: number; count: number };
export type DomainCount = {
  host: string;
  visits: number;
  /** 0–1 do total com site. */ share: number;
};

export type HistoryStats = {
  /** `days` dias, do mais antigo para hoje (dias sem visita entram com 0). */
  days: DayCount[];
  /** 24 posições, hora local 0–23. */
  hours: number[];
  topDomains: DomainCount[];
  totalVisits: number;
  distinctSites: number;
  activeDays: number;
  /** Média por dia com visita (0 sem visitas). */
  averagePerActiveDay: number;
  sessions: number;
  estimatedMs: number;
  busiestDay: DayCount | null;
  busiestHour: number | null;
};

/** Host sem www. de uma URL http(s); null para páginas internas e arquivos. */
export function statsHostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.replace(/^www\./, "").toLowerCase() || null;
  } catch {
    return null;
  }
}

/** Meia-noite local `days` dias antes do dia de `time` (pelo calendário, não 24 h fixas). */
function dayShift(time: number, days: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime();
}

/** Início da janela das estatísticas: meia-noite local de `days - 1` dias atrás. */
export function statsWindowStart(now: number, days = STATS_DAYS): number {
  return dayShift(now, days - 1);
}

export function computeHistoryStats(
  visits: readonly Pick<HistoryVisit, "url" | "visitedAt">[],
  now: number,
  { days = STATS_DAYS, top = 8, idleMs = IDLE_MS, tailMs = TAIL_MS } = {},
): HistoryStats {
  const from = statsWindowStart(now, days);
  const starts = Array.from({ length: days }, (_, index) => dayShift(now, days - 1 - index));
  const dayIndex = new Map(starts.map((day, index) => [day, index]));
  const dayCounts = starts.map((day) => ({ day, count: 0 }));
  const hours = Array.from({ length: 24 }, () => 0);
  const hosts = new Map<string, number>();
  const times: number[] = [];

  for (const visit of visits) {
    const at = visit.visitedAt;
    // Relógio adiantado: visita "no futuro" conta como agora.
    const time = Math.min(at, now);
    if (!Number.isFinite(time) || time < from) continue;
    const index = dayIndex.get(startOfLocalDay(time));
    if (index === undefined) continue;
    dayCounts[index]!.count += 1;
    hours[new Date(time).getHours()]! += 1;
    times.push(time);
    const host = statsHostOf(visit.url);
    if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }

  times.sort((a, b) => a - b);
  let sessions = 0;
  let estimatedMs = 0;
  for (let index = 0; index < times.length; index++) {
    if (index === 0 || times[index]! - times[index - 1]! > idleMs) sessions += 1;
    const next = times[index + 1];
    const gap = next === undefined ? Infinity : next - times[index]!;
    estimatedMs += gap <= idleMs ? gap : tailMs;
  }

  const withHost = [...hosts.values()].reduce((sum, count) => sum + count, 0);
  const topDomains = [...hosts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, top)
    .map(([host, count]) => ({ host, visits: count, share: withHost ? count / withHost : 0 }));

  const activeDays = dayCounts.filter((item) => item.count > 0).length;
  let busiestDay: DayCount | null = null;
  for (const item of dayCounts) {
    if (item.count > 0 && (!busiestDay || item.count >= busiestDay.count)) busiestDay = item;
  }
  let busiestHour: number | null = null;
  hours.forEach((count, hour) => {
    if (count > 0 && (busiestHour === null || count > hours[busiestHour]!)) busiestHour = hour;
  });

  return {
    days: dayCounts,
    hours,
    topDomains,
    totalVisits: times.length,
    distinctSites: hosts.size,
    activeDays,
    averagePerActiveDay: activeDays ? times.length / activeDays : 0,
    sessions,
    estimatedMs,
    busiestDay,
    busiestHour,
  };
}

/** "2 h 15 min", "45 min", "menos de 1 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "menos de 1 min";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/**
 * Visitas desde `from`, pela mesma fonte da página (`HistoryStore.list`), de 200 em 200 da
 * mais nova para trás. `maxPages` limita o custo num histórico enorme (`capped` avisa).
 */
export async function loadVisitsSince(
  store: Pick<HistoryStore, "list">,
  from: number,
  { maxPages = 50, pageSize = 200 } = {},
): Promise<{ visits: HistoryVisit[]; capped: boolean }> {
  const visits: HistoryVisit[] = [];
  let before: number | null = null;
  for (let page = 0; page < maxPages; page++) {
    const batch: HistoryVisit[] = await store
      .list({ before, limit: pageSize })
      .catch((): HistoryVisit[] => []);
    for (const visit of batch) if (visit.visitedAt >= from) visits.push(visit);
    const last = batch[batch.length - 1];
    if (batch.length < pageSize || !last || last.visitedAt < from) {
      return { visits, capped: false };
    }
    before = last.visitedAt;
  }
  return { visits, capped: true };
}
