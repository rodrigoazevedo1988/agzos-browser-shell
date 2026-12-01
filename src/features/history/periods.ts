import type { HistoryStore } from "@/features/browser/persistence/history-store";
import type { HistoryVisit } from "@/features/browser/types";

/**
 * Histórico por período para o submenu "Histórico" do ⋯ (5.3.0): Hoje, Ontem, Últimos 7
 * dias e Mais antigo, cada um com os sites mais visitados. Regra pura: os limites dos dias
 * seguem o fuso local (meia-noite local, não UTC) e a virada de dia muda o grupo.
 */
export type PeriodId = "today" | "yesterday" | "week" | "older";

export const PERIOD_LABELS: Record<PeriodId, string> = {
  today: "Hoje",
  yesterday: "Ontem",
  week: "Últimos 7 dias",
  older: "Mais antigo",
};

const PERIOD_ORDER: PeriodId[] = ["today", "yesterday", "week", "older"];

export type PeriodSite = {
  /** Host sem www. (a chave do agrupamento). */
  host: string;
  /** Página visitada mais recentemente desse site no período (o clique abre ela). */
  url: string;
  title: string;
  icon: string | null;
  visits: number;
  lastVisit: number;
};

export type HistoryPeriod = { id: PeriodId; label: string; sites: PeriodSite[] };

/** Meia-noite local do dia de `time` (respeita horário de verão: usa o calendário local). */
export function startOfLocalDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Meia-noite local `days` dias antes do dia de `time` (pelo calendário, não 24 h fixas). */
function localDayShift(time: number, days: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - days).getTime();
}

/** Período de uma visita em relação a `now`. Visitas "no futuro" (relógio) contam como hoje. */
export function periodOf(visitedAt: number, now: number): PeriodId {
  const today = startOfLocalDay(now);
  if (visitedAt >= today) return "today";
  if (visitedAt >= localDayShift(now, 1)) return "yesterday";
  // Últimos 7 dias: os 7 dias do calendário até hoje (hoje e ontem já têm grupo próprio).
  if (visitedAt >= localDayShift(now, 6)) return "week";
  return "older";
}

function siteKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Agrupa as visitas por período e, dentro de cada um, por site: os `limit` sites com mais
 * visitas (empate: o mais recente). Períodos sem visita ficam de fora; só http(s).
 */
export function groupHistoryByPeriod(
  visits: readonly HistoryVisit[],
  now: number,
  limit = 6,
): HistoryPeriod[] {
  const buckets = new Map<PeriodId, Map<string, PeriodSite>>();
  for (const visit of visits) {
    const host = siteKey(visit.url);
    if (!host) continue;
    const period = periodOf(visit.visitedAt, now);
    const sites = buckets.get(period) ?? new Map<string, PeriodSite>();
    buckets.set(period, sites);
    const site = sites.get(host);
    if (!site) {
      sites.set(host, {
        host,
        url: visit.url,
        title: visit.title.trim() || host,
        icon: visit.icon ?? null,
        visits: 1,
        lastVisit: visit.visitedAt,
      });
      continue;
    }
    site.visits += 1;
    if (visit.visitedAt > site.lastVisit) {
      site.lastVisit = visit.visitedAt;
      site.url = visit.url;
      site.title = visit.title.trim() || host;
      site.icon = visit.icon ?? site.icon;
    } else if (!site.icon && visit.icon) site.icon = visit.icon;
  }
  return PERIOD_ORDER.flatMap((id) => {
    const sites = buckets.get(id);
    if (!sites?.size) return [];
    const top = [...sites.values()]
      .sort((a, b) => b.visits - a.visits || b.lastVisit - a.lastVisit)
      .slice(0, limit);
    return [{ id, label: PERIOD_LABELS[id], sites: top }];
  });
}

/** Visitas recentes para o submenu (até `pages` páginas de 200, da mais nova para trás). */
export async function loadRecentVisits(
  store: Pick<HistoryStore, "list">,
  pages = 5,
  pageSize = 200,
): Promise<HistoryVisit[]> {
  const out: HistoryVisit[] = [];
  let before: number | null = null;
  for (let page = 0; page < pages; page++) {
    const batch: HistoryVisit[] = await store
      .list({ before, limit: pageSize })
      .catch((): HistoryVisit[] => []);
    out.push(...batch);
    if (batch.length < pageSize) break;
    before = batch[batch.length - 1]!.visitedAt;
  }
  return out;
}
