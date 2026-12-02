import { useEffect, useState } from "react";

import { CALENDAR_URL } from "@/features/calendar/model";
import { upcomingEvents, type EventSummary } from "@/features/calendar/summary";

import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

const dayFormat = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "2-digit",
  month: "short",
});
const timeFormat = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" });

function when(event: EventSummary): string {
  const day = dayFormat.format(event.start);
  return event.allDay ? `${day} · dia inteiro` : `${day} · ${timeFormat.format(event.start)}`;
}

/** 5.4: próximos eventos da Agenda (contrato F ↔ D); clicar abre a Agenda. */
export default function CalendarWidget({ size }: WidgetProps) {
  const { openUrl } = useDashboard();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  useEffect(() => {
    let alive = true;
    upcomingEvents(14)
      .then((list) => alive && setEvents(list))
      .catch(() => alive && setEvents([]));
    return () => {
      alive = false;
    };
  }, []);
  if (events === null) return null;
  if (!events.length) {
    return (
      <p className="dash-empty">
        Nada marcado nos próximos 14 dias.{" "}
        <button type="button" className="dash-link" onClick={() => openUrl(CALENDAR_URL)}>
          Abrir Agenda
        </button>
      </p>
    );
  }
  return (
    <ul className="dash-list">
      {events.slice(0, size === 2 ? 8 : 5).map((event) => (
        <li key={event.id}>
          <button type="button" className="dash-row" onClick={() => openUrl(CALENDAR_URL)}>
            <strong>{event.title || "(sem título)"}</strong>
            <small>{when(event)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}
