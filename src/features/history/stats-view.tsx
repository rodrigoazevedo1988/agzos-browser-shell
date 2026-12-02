import { BarChart3, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { HistoryStore } from "@/features/browser/persistence/history-store";

import {
  computeHistoryStats,
  formatDuration,
  loadVisitsSince,
  statsWindowStart,
  type HistoryStats,
} from "./stats";

import "./stats.css";

const dayShort = (day: number) =>
  new Date(day).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const dayLong = (day: number) =>
  new Date(day).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("pt-BR")} ${value === 1 ? one : many}`;

/** Barras verticais em SVG (sem biblioteca); cores pelas variáveis do tema. */
function BarChart({
  label,
  values,
  labels,
  titles,
  tickEvery,
}: {
  label: string;
  values: number[];
  labels: string[];
  titles: string[];
  tickEvery: number;
}) {
  const width = 600;
  const height = 150;
  const top = 10;
  const bottom = 22;
  const plot = height - top - bottom;
  const max = Math.max(1, ...values);
  const slot = width / values.length;
  const bar = Math.max(2, slot * 0.68);
  return (
    <svg
      className="history-chart"
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="none"
    >
      <line className="history-chart-axis" x1={0} x2={width} y1={top + plot} y2={top + plot} />
      {values.map((value, index) => {
        const h = value ? Math.max(2, (value / max) * plot) : 0;
        const x = index * slot + (slot - bar) / 2;
        return (
          <g key={index}>
            <rect
              className={
                value === max && value > 0 ? "history-chart-bar peak" : "history-chart-bar"
              }
              x={x}
              y={top + plot - h}
              width={bar}
              height={h}
              rx={Math.min(3, bar / 2)}
            >
              <title>{titles[index]}</title>
            </rect>
            {index % tickEvery === 0 && (
              <text className="history-chart-tick" x={index * slot + slot / 2} y={height - 6}>
                {labels[index]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Summary({ stats, capped }: { stats: HistoryStats; capped: boolean }) {
  const items = [
    { label: "Visitas", value: stats.totalVisits.toLocaleString("pt-BR") },
    { label: "Sites diferentes", value: stats.distinctSites.toLocaleString("pt-BR") },
    {
      label: "Média por dia ativo",
      value: stats.averagePerActiveDay.toLocaleString("pt-BR", { maximumFractionDigits: 1 }),
    },
    {
      label: "Tempo estimado",
      value: formatDuration(stats.estimatedMs),
      hint: `${count(stats.sessions, "sessão", "sessões")} de navegação`,
    },
    {
      label: "Horário de pico",
      value: stats.busiestHour === null ? "—" : `${String(stats.busiestHour).padStart(2, "0")}h`,
      hint: stats.busiestDay ? `Dia mais cheio: ${dayShort(stats.busiestDay.day)}` : undefined,
    },
  ];
  return (
    <>
      <dl className="history-stats-summary">
        {items.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
            {item.hint && <small>{item.hint}</small>}
          </div>
        ))}
      </dl>
      {capped && (
        <p className="history-stats-note">
          Histórico muito grande: as contas usam as 10 000 visitas mais recentes.
        </p>
      )}
    </>
  );
}

/**
 * 5.4.0 (flag `history_stats`): estatísticas visuais no topo da página do histórico. Lê a
 * mesma fonte da lista (`HistoryStore.list`); `version` muda quando a página apaga algo.
 */
export function HistoryStatsPanel({
  store,
  version,
}: {
  store: HistoryStore | null;
  version: number;
}) {
  const [open, setOpen] = useState(true);
  const [data, setData] = useState<{ stats: HistoryStats; capped: boolean } | null>(null);

  useEffect(() => {
    if (!open || !store) return;
    let alive = true;
    const now = Date.now();
    void loadVisitsSince(store, statsWindowStart(now)).then(({ visits, capped }) => {
      if (alive) setData({ stats: computeHistoryStats(visits, now), capped });
    });
    return () => {
      alive = false;
    };
  }, [open, store, version]);

  const charts = useMemo(() => {
    if (!data) return null;
    const { days, hours } = data.stats;
    return {
      days: {
        values: days.map((item) => item.count),
        labels: days.map((item) => dayShort(item.day)),
        titles: days.map(
          (item) => `${dayLong(item.day)}: ${count(item.count, "visita", "visitas")}`,
        ),
      },
      hours: {
        values: hours,
        labels: hours.map((_, hour) => `${hour}h`),
        titles: hours.map(
          (value, hour) =>
            `${String(hour).padStart(2, "0")}h–${String(hour).padStart(2, "0")}h59: ${count(value, "visita", "visitas")}`,
        ),
      },
    };
  }, [data]);

  if (!store) return null;
  const toggle = () => setOpen((value) => !value);

  return (
    <section className="history-stats" aria-label="Estatísticas do histórico">
      <button type="button" className="history-stats-toggle" aria-expanded={open} onClick={toggle}>
        <BarChart3 aria-hidden="true" />
        <span>Estatísticas dos últimos 30 dias</span>
        <ChevronDown aria-hidden="true" className={open ? "open" : undefined} />
      </button>
      {open && !data && <p className="history-stats-note">Calculando…</p>}
      {open && data && charts && data.stats.totalVisits === 0 && (
        <p className="history-stats-note">Nenhuma visita nos últimos 30 dias.</p>
      )}
      {open && data && charts && data.stats.totalVisits > 0 && (
        <div className="history-stats-body">
          <Summary stats={data.stats} capped={data.capped} />
          <div className="history-stats-grid">
            <figure className="history-stats-card wide">
              <figcaption>Visitas por dia</figcaption>
              <BarChart
                label="Visitas por dia nos últimos 30 dias"
                tickEvery={5}
                {...charts.days}
              />
            </figure>
            <figure className="history-stats-card">
              <figcaption>Por hora do dia</figcaption>
              <BarChart label="Visitas por hora do dia" tickEvery={6} {...charts.hours} />
            </figure>
            <figure className="history-stats-card">
              <figcaption>Sites mais visitados</figcaption>
              <ol className="history-stats-domains">
                {data.stats.topDomains.map((domain) => (
                  <li key={domain.host}>
                    <span className="history-stats-domain" title={domain.host}>
                      {domain.host}
                    </span>
                    <span className="history-stats-meter" aria-hidden="true">
                      <i
                        style={{
                          width: `${Math.max(3, (domain.visits / data.stats.topDomains[0]!.visits) * 100)}%`,
                        }}
                      />
                    </span>
                    <span className="history-stats-count">
                      {domain.visits.toLocaleString("pt-BR")}
                      <small> · {Math.round(domain.share * 100)}%</small>
                    </span>
                  </li>
                ))}
              </ol>
            </figure>
          </div>
        </div>
      )}
    </section>
  );
}
