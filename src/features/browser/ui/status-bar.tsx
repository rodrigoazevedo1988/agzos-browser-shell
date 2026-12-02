/**
 * 5.4 (flag status_bar): barra de status embaixo da janela, como no Vivaldi. Mostra o
 * carregamento da guia ativa, o endereço do link sob o cursor (só texto), quantas guias
 * há no workspace, o zoom da guia (slider pelos degraus do zoom por host) e o relógio.
 * Fica no fluxo da casca: a área da página encolhe e nada é coberto.
 */
import { Loader2, Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import { ZOOM_STEPS, zoomStepIndex } from "../zoom-steps";
import { type BarTooltips, useBarTooltips } from "./bar-tooltip";

const clockFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full" });

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    // Acerta no começo de cada minuto e depois segue de minuto em minuto.
    let timer = window.setTimeout(
      function tick() {
        setNow(new Date());
        timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
      },
      60_000 - (Date.now() % 60_000),
    );
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <time className="status-clock" dateTime={now.toISOString()} title={dateFormat.format(now)}>
      {clockFormat.format(now)}
    </time>
  );
}

export function StatusBar({
  loading,
  link,
  tabCount,
  zoom,
  zoomEnabled,
  onZoom,
  tooltips = null,
}: {
  loading: boolean;
  /** Link sob o cursor na página ("" sem link). */
  link: string;
  tabCount: number;
  zoom: number;
  /** Só guias com página (no app) têm zoom. */
  zoomEnabled: boolean;
  onZoom: (factor: number) => void;
  tooltips?: BarTooltips | null;
}) {
  const tips = useBarTooltips(tooltips);
  const index = zoomStepIndex(zoom);
  const percent = Math.round(zoom * 100);
  const step = (delta: -1 | 1) => {
    const next = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, index + delta))]!;
    if (next !== ZOOM_STEPS[index]) onZoom(next);
  };
  return (
    <footer className="status-bar" aria-label="Barra de status" {...tips}>
      <span className={cn("status-load", loading && "busy")} role="status" aria-live="polite">
        {loading ? <Loader2 className="spin" aria-hidden="true" /> : null}
        {loading ? "Carregando…" : "Pronto"}
      </span>
      <span className="status-link" title={link || undefined} data-empty={link ? undefined : ""}>
        {link}
      </span>
      <span className="status-tabs">{tabCount === 1 ? "1 guia" : `${tabCount} guias`}</span>
      <span className={cn("status-zoom", !zoomEnabled && "disabled")}>
        <button
          type="button"
          title="Diminuir zoom"
          aria-label="Diminuir zoom"
          disabled={!zoomEnabled || index === 0}
          onClick={() => step(-1)}
        >
          <Minus aria-hidden="true" />
        </button>
        <input
          type="range"
          min={0}
          max={ZOOM_STEPS.length - 1}
          step={1}
          value={index}
          disabled={!zoomEnabled}
          aria-label="Zoom da guia"
          aria-valuetext={`${percent}%`}
          onChange={(event) => {
            const next = ZOOM_STEPS[Number(event.currentTarget.value)];
            if (next !== undefined) onZoom(next);
          }}
        />
        <button
          type="button"
          title="Aumentar zoom"
          aria-label="Aumentar zoom"
          disabled={!zoomEnabled || index === ZOOM_STEPS.length - 1}
          onClick={() => step(1)}
        >
          <Plus aria-hidden="true" />
        </button>
        <button
          type="button"
          className="status-zoom-value"
          title="Voltar a 100%"
          aria-label={`Zoom ${percent}%. Voltar a 100%`}
          disabled={!zoomEnabled || percent === 100}
          onClick={() => onZoom(1)}
        >
          {percent}%
        </button>
      </span>
      <Clock />
    </footer>
  );
}
