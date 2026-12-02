// 5.4 Contrato F ↔ D (docs/prd/v5.4.0-vivaldi-paridade.md): próximos eventos da Agenda,
// para o widget do painel da página inicial.

import { allEvents, DAY, occurrencesBetween } from "./model";
import { loadCalendar } from "./store";

export type EventSummary = {
  id: string;
  title: string;
  start: number;
  end?: number;
  allDay: boolean;
};

/**
 * Ocorrências de agora até `days` dias à frente (eventos repetidos aparecem uma vez por
 * ocorrência; `id` é o do evento + "@" + o início). Inclui o que já começou e não acabou.
 */
export async function upcomingEvents(days: number): Promise<EventSummary[]> {
  const span = Math.max(0, Math.min(366, days));
  if (!span) return [];
  const library = await loadCalendar();
  const now = Date.now();
  return occurrencesBetween(allEvents(library), now, now + span * DAY).map((occurrence) => ({
    id: occurrence.key,
    title: occurrence.event.title,
    start: occurrence.start,
    end: occurrence.end,
    allDay: occurrence.event.allDay,
  }));
}
