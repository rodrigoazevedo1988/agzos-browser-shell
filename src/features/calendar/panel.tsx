import { CalendarDays, ExternalLink, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";

import { addDays, allEvents, formatDay, occurrencesBetween, startOfDay, whenOf } from "./model";
import { useCalendar } from "./store";

const PANEL_DAYS = 14;

/** Painel lateral da Agenda (5.4): próximos 14 dias, agrupados por dia. */
export function AgendaPanel({
  onOpenPage,
  onClose,
}: {
  onOpenPage: () => void;
  onClose: () => void;
}) {
  const { library } = useCalendar();
  // Relógio de minuto: o que já acabou sai da lista sem reabrir o painel.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const groups = useMemo(() => {
    const list = occurrencesBetween(allEvents(library), now, addDays(startOfDay(now), PANEL_DAYS));
    const byDay = new Map<number, typeof list>();
    for (const occurrence of list) {
      const day = Math.max(startOfDay(occurrence.start), startOfDay(now));
      byDay.set(day, [...(byDay.get(day) ?? []), occurrence]);
    }
    return [...byDay.entries()];
  }, [library, now]);
  const today = startOfDay(now);

  return (
    <aside className="focus-panel agenda-panel" aria-label="Agenda" data-agenda-panel>
      <header className="notes-head">
        <CalendarDays aria-hidden="true" />
        <strong>Agenda</strong>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Abrir a Agenda"
          title="Abrir a Agenda"
          onClick={onOpenPage}
        >
          <ExternalLink />
        </Button>
        <Button variant="ghost" size="icon" aria-label="Fechar Agenda" onClick={onClose}>
          <X />
        </Button>
      </header>
      <div className="notes-body">
        {!groups.length ? (
          <p className="library-empty">
            Nada nos próximos {PANEL_DAYS} dias.{" "}
            <button type="button" className="focus-link" onClick={onOpenPage}>
              Criar um evento
            </button>
          </p>
        ) : (
          groups.map(([day, list]) => (
            <section key={day} className="agenda-panel-day">
              <h4>
                {day === today ? "Hoje" : day === addDays(today, 1) ? "Amanhã" : formatDay(day)}
              </h4>
              <ul>
                {list.map((occurrence) => (
                  <li key={occurrence.key}>
                    <strong>{occurrence.event.title}</strong>
                    <span>{whenOf(occurrence)}</span>
                    {occurrence.event.location && <small>{occurrence.event.location}</small>}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </aside>
  );
}
