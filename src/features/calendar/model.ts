// 5.4 Calendário local e privado: eventos gravados na seção "calendar" do BrowserStore.
// Regras puras: validar o que veio do disco, criar/editar/apagar, repetir (diária, semanal,
// mensal, anual) e listar as ocorrências de um intervalo. Horários em ms (hora local); um
// evento de dia inteiro começa à meia-noite local e termina à meia-noite do dia seguinte ao
// último (fim exclusivo).

export const CALENDAR_URL = "agzos://agenda";
export const CALENDAR_TITLE = "Agenda";

export const EVENTS_LIMIT = 3000;
export const SUBSCRIPTIONS_LIMIT = 20;
export const REMOTE_EVENTS_LIMIT = 2000;
const TEXT_LIMIT = 200;
const NOTES_LIMIT = 4000;
export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export type Repeat = "none" | "daily" | "weekly" | "monthly" | "yearly";
export const REPEATS: Repeat[] = ["none", "daily", "weekly", "monthly", "yearly"];
export const REPEAT_LABEL: Record<Repeat, string> = {
  none: "Não repete",
  daily: "Todo dia",
  weekly: "Toda semana",
  monthly: "Todo mês",
  yearly: "Todo ano",
};

export type CalendarEvent = {
  id: string;
  title: string;
  start: number;
  /** Fim exclusivo; sem fim vale 1 h (ou o dia, se dia inteiro). */
  end?: number;
  allDay: boolean;
  repeat: Repeat;
  /** A cada quantos dias/semanas/meses (padrão 1). */
  interval?: number;
  /** Última data em que pode começar (inclusive). */
  until?: number;
  /** Quantas ocorrências no total. */
  count?: number;
  /** Lembrete: minutos antes do início (null = sem lembrete). */
  reminder: number | null;
  location?: string;
  notes?: string;
  /** Assinatura de onde veio (só leitura). */
  source?: string;
};

export type CalendarSubscription = {
  id: string;
  url: string;
  name: string;
  fetchedAt?: number;
  error?: string;
  events: CalendarEvent[];
};

export type CalendarLibrary = {
  version: 1;
  events: CalendarEvent[];
  subscriptions: CalendarSubscription[];
};

export type Occurrence = {
  event: CalendarEvent;
  start: number;
  end: number;
  /** Única por ocorrência (id do evento + início). */
  key: string;
};

export const emptyCalendar = (): CalendarLibrary => ({ version: 1, events: [], subscriptions: [] });

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const cleanText = (value: unknown, limit = TEXT_LIMIT) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
const isTime = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 8.64e15;

export function newEventId(): string {
  const random =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `ev-${random.toLowerCase()}`;
}

export function parseEvent(raw: unknown, source?: string): CalendarEvent | null {
  if (!isObject(raw)) return null;
  const id = cleanText(raw["id"], 128);
  const start = raw["start"];
  if (!id || !isTime(start)) return null;
  const allDay = raw["allDay"] === true;
  const end = isTime(raw["end"]) && raw["end"] > start ? raw["end"] : undefined;
  const repeat = REPEATS.includes(raw["repeat"] as Repeat) ? (raw["repeat"] as Repeat) : "none";
  const interval =
    typeof raw["interval"] === "number" && raw["interval"] >= 1 && raw["interval"] <= 365
      ? Math.floor(raw["interval"])
      : undefined;
  const reminder =
    typeof raw["reminder"] === "number" && raw["reminder"] >= 0 && raw["reminder"] <= 60 * 24 * 28
      ? Math.floor(raw["reminder"])
      : null;
  const notes = typeof raw["notes"] === "string" ? raw["notes"].slice(0, NOTES_LIMIT) : "";
  const location = cleanText(raw["location"]);
  return {
    id,
    title: cleanText(raw["title"]) || "(sem título)",
    start,
    ...(end !== undefined ? { end } : {}),
    allDay,
    repeat,
    ...(interval && interval > 1 ? { interval } : {}),
    ...(repeat !== "none" && isTime(raw["until"]) ? { until: raw["until"] } : {}),
    ...(repeat !== "none" && typeof raw["count"] === "number" && raw["count"] >= 1
      ? { count: Math.min(5000, Math.floor(raw["count"])) }
      : {}),
    reminder,
    ...(location ? { location } : {}),
    ...(notes.trim() ? { notes } : {}),
    ...(source ? { source } : {}),
  };
}

export function parseCalendar(value: unknown): CalendarLibrary {
  if (!isObject(value)) return emptyCalendar();
  const events: CalendarEvent[] = [];
  for (const raw of Array.isArray(value["events"]) ? value["events"] : []) {
    const event = parseEvent(raw);
    if (event && !events.some((other) => other.id === event.id)) events.push(event);
    if (events.length >= EVENTS_LIMIT) break;
  }
  const subscriptions: CalendarSubscription[] = [];
  for (const raw of Array.isArray(value["subscriptions"]) ? value["subscriptions"] : []) {
    if (!isObject(raw)) continue;
    const id = cleanText(raw["id"], 64);
    const url =
      typeof raw["url"] === "string" && /^https?:\/\//i.test(raw["url"]) ? raw["url"] : "";
    if (!id || !url || subscriptions.some((sub) => sub.id === id)) continue;
    const remote: CalendarEvent[] = [];
    for (const item of Array.isArray(raw["events"]) ? raw["events"] : []) {
      const event = parseEvent(item, id);
      if (event) remote.push(event);
      if (remote.length >= REMOTE_EVENTS_LIMIT) break;
    }
    subscriptions.push({
      id,
      url: url.slice(0, 2048),
      name: cleanText(raw["name"]) || "Calendário",
      ...(isTime(raw["fetchedAt"]) ? { fetchedAt: raw["fetchedAt"] } : {}),
      ...(typeof raw["error"] === "string" ? { error: cleanText(raw["error"], 80) } : {}),
      events: remote,
    });
    if (subscriptions.length >= SUBSCRIPTIONS_LIMIT) break;
  }
  return { version: 1, events, subscriptions };
}

/** Cria ou substitui (mesmo id) um evento local. */
export function upsertEvent(library: CalendarLibrary, event: CalendarEvent): CalendarLibrary {
  const clean = parseEvent(event);
  if (!clean) return library;
  const exists = library.events.some((other) => other.id === clean.id);
  if (!exists && library.events.length >= EVENTS_LIMIT) return library;
  return {
    ...library,
    events: exists
      ? library.events.map((other) => (other.id === clean.id ? clean : other))
      : [...library.events, clean],
  };
}

export const removeEvent = (library: CalendarLibrary, id: string): CalendarLibrary => ({
  ...library,
  events: library.events.filter((event) => event.id !== id),
});

/** Junta eventos importados: o mesmo id (UID do .ics) substitui. */
export function importEvents(library: CalendarLibrary, events: CalendarEvent[]) {
  let next = library;
  let added = 0;
  for (const event of events) {
    const before = next.events.length;
    next = upsertEvent(next, event);
    if (next.events.length > before) added += 1;
  }
  return { library: next, added };
}

export function allEvents(library: CalendarLibrary): CalendarEvent[] {
  return [...library.events, ...library.subscriptions.flatMap((sub) => sub.events)];
}

// --- Datas -----------------------------------------------------------------------------

export function startOfDay(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function addDays(time: number, days: number): number {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

/** Soma meses; null quando o dia não existe no mês (31 de abril). */
export function addMonths(time: number, months: number): number | null {
  const date = new Date(time);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  if (day > last) return null;
  date.setDate(day);
  return date.getTime();
}

/** Semana começando no domingo (como no calendário brasileiro de parede). */
export function startOfWeek(time: number): number {
  const day = startOfDay(time);
  return addDays(day, -new Date(day).getDay());
}

export function startOfMonth(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

export function durationOf(event: CalendarEvent): number {
  if (event.end !== undefined && event.end > event.start) return event.end - event.start;
  return event.allDay ? DAY : HOUR;
}

function nthStart(event: CalendarEvent, index: number): number | null {
  const step = event.interval ?? 1;
  switch (event.repeat) {
    case "daily":
      return addDays(event.start, index * step);
    case "weekly":
      return addDays(event.start, index * step * 7);
    case "monthly":
      return addMonths(event.start, index * step);
    case "yearly":
      return addMonths(event.start, index * step * 12);
    default:
      return index === 0 ? event.start : null;
  }
}

/** Índice de onde começar a procurar (pula o passado distante sem iterar tudo). */
function firstIndex(event: CalendarEvent, from: number): number {
  const step = event.interval ?? 1;
  const gap = from - event.start - durationOf(event);
  if (gap <= 0) return 0;
  const unit =
    event.repeat === "daily"
      ? DAY
      : event.repeat === "weekly"
        ? 7 * DAY
        : event.repeat === "monthly"
          ? 28 * DAY
          : 365 * DAY;
  // Margem de duas unidades para horário de verão e meses curtos.
  return Math.max(0, Math.floor(gap / (unit * step)) - 2);
}

const OCCURRENCES_LIMIT = 5000;

/** Ocorrências que tocam [from, to), em ordem de início. */
export function occurrencesBetween(
  events: CalendarEvent[],
  from: number,
  to: number,
): Occurrence[] {
  const out: Occurrence[] = [];
  for (const event of events) {
    const duration = durationOf(event);
    if (event.repeat === "none") {
      if (event.start < to && event.start + duration > from) {
        out.push({
          event,
          start: event.start,
          end: event.start + duration,
          key: `${event.id}@${event.start}`,
        });
      }
      continue;
    }
    let index = firstIndex(event, from);
    // Com COUNT, a contagem vale desde a primeira ocorrência.
    if (event.count !== undefined && index >= event.count) continue;
    for (let guard = 0; guard < OCCURRENCES_LIMIT; guard += 1, index += 1) {
      if (event.count !== undefined && index >= event.count) break;
      const start = nthStart(event, index);
      if (start === null) {
        // Mês sem aquele dia: pula, mas para se já passou do fim.
        if (event.repeat !== "monthly" && event.repeat !== "yearly") break;
        const probe = addMonths(startOfMonth(event.start), index * (event.interval ?? 1));
        if (probe !== null && probe >= to) break;
        continue;
      }
      if (start >= to) break;
      if (event.until !== undefined && start > event.until) break;
      if (start + duration > from) {
        out.push({ event, start, end: start + duration, key: `${event.id}@${start}` });
      }
    }
  }
  return out.sort((a, b) => a.start - b.start || Number(b.event.allDay) - Number(a.event.allDay));
}

/** Ocorrências cujo lembrete venceu em (since, now] (cada janela confere de tempos em tempos). */
export function dueReminders(events: CalendarEvent[], since: number, now: number): Occurrence[] {
  const withReminder = events.filter((event) => event.reminder !== null);
  if (!withReminder.length) return [];
  // O lembrete mais longo é de 4 semanas: procura ocorrências até lá.
  const horizon = now + 28 * DAY + DAY;
  return occurrencesBetween(withReminder, since - DAY, horizon).filter((occurrence) => {
    const at = occurrence.start - (occurrence.event.reminder ?? 0) * 60_000;
    return at > since && at <= now;
  });
}

export function sameDay(a: number, b: number): boolean {
  return startOfDay(a) === startOfDay(b);
}

export function formatTime(time: number): string {
  return new Date(time).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

export function formatDay(time: number): string {
  return new Date(time).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

/** "dd/mm" + hora, ou "dia inteiro". */
export function whenOf(occurrence: Occurrence): string {
  if (occurrence.event.allDay) {
    const days = Math.round((occurrence.end - occurrence.start) / DAY);
    return days > 1
      ? `${formatDay(occurrence.start)} · ${days} dias`
      : `${formatDay(occurrence.start)} · dia inteiro`;
  }
  return `${formatDay(occurrence.start)} · ${formatTime(occurrence.start)}–${formatTime(occurrence.end)}`;
}
