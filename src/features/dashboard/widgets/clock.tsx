import { useEffect, useState } from "react";

import type { WidgetProps } from "../widgets";

const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

/** Relógio e data de hoje (atualiza a cada segundo só neste widget). */
export default function ClockWidget({ size }: WidgetProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className={size === 2 ? "dash-clock wide" : "dash-clock"}>
      <time className="dash-clock-time" dateTime={now.toISOString()}>
        {timeFormat.format(now)}
      </time>
      <span className="dash-clock-date">{dateFormat.format(now)}</span>
    </div>
  );
}
