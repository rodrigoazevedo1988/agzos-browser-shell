// 5.4: iCalendar (.ics, RFC 5545) de e para os eventos da Agenda. Só o que a Agenda usa:
// VEVENT com UID, SUMMARY, DESCRIPTION, LOCATION, DTSTART/DTEND/DURATION, RRULE simples
// (FREQ, INTERVAL, UNTIL, COUNT) e o primeiro VALARM. TZID é convertido pelo Intl; fuso
// desconhecido vira hora local.

import { DAY, type CalendarEvent, type Repeat } from "./model";

const FREQ: Record<string, Repeat> = {
  DAILY: "daily",
  WEEKLY: "weekly",
  MONTHLY: "monthly",
  YEARLY: "yearly",
};

type Property = { name: string; params: Record<string, string>; value: string };

function unfold(text: string): string[] {
  return text
    .replace(/\r\n|\r/g, "\n")
    .replace(/\n[ \t]/g, "")
    .split("\n")
    .filter((line) => line.trim());
}

function parseLine(line: string): Property | null {
  // NOME;PARAM=valor;PARAM="va:lor":VALOR (o primeiro ":" fora de aspas separa o valor).
  let quote = false;
  let split = -1;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') quote = !quote;
    else if (char === ":" && !quote) {
      split = index;
      break;
    }
  }
  if (split < 0) return null;
  const [rawName, ...rawParams] = line.slice(0, split).split(";");
  const params: Record<string, string> = {};
  for (const part of rawParams) {
    const at = part.indexOf("=");
    if (at > 0) params[part.slice(0, at).toUpperCase()] = part.slice(at + 1).replace(/^"|"$/g, "");
  }
  return { name: (rawName ?? "").toUpperCase(), params, value: line.slice(split + 1) };
}

export function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_whole, char: string) =>
    char === "n" || char === "N" ? "\n" : char,
  );
}

export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Deslocamento (ms) do fuso `zone` no instante `utc`; null se o fuso não existe. */
function zoneOffset(utc: number, zone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    }).formatToParts(new Date(utc));
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    const asUtc = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour") % 24,
      get("minute"),
      get("second"),
    );
    return asUtc - utc;
  } catch {
    return null;
  }
}

/** Valor de data do iCal → { time, allDay }. */
export function parseIcsDate(
  value: string,
  params: Record<string, string> = {},
): { time: number; allDay: boolean } | null {
  const text = value.trim();
  const date = /^(\d{4})(\d{2})(\d{2})$/.exec(text);
  if (date || params["VALUE"] === "DATE") {
    if (!date) return null;
    return {
      time: new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])).getTime(),
      allDay: true,
    };
  }
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(text);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = [1, 2, 3, 4, 5, 6].map((at) =>
    Number(match[at] ?? 0),
  ) as [number, number, number, number, number, number];
  if (match[7])
    return { time: Date.UTC(year, month - 1, day, hour, minute, second), allDay: false };
  const zone = params["TZID"];
  if (zone) {
    const guess = Date.UTC(year, month - 1, day, hour, minute, second);
    const first = zoneOffset(guess, zone);
    if (first !== null) {
      const second2 = zoneOffset(guess - first, zone) ?? first;
      return { time: guess - second2, allDay: false };
    }
  }
  return { time: new Date(year, month - 1, day, hour, minute, second).getTime(), allDay: false };
}

/** DURATION/TRIGGER ("-PT15M", "P1D", "PT1H30M") → ms (com sinal). */
export function parseIcsDuration(value: string): number | null {
  const match = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (!match) return null;
  const [, sign, weeks, days, hours, minutes, seconds] = match;
  const total =
    Number(weeks ?? 0) * 7 * DAY +
    Number(days ?? 0) * DAY +
    Number(hours ?? 0) * 3_600_000 +
    Number(minutes ?? 0) * 60_000 +
    Number(seconds ?? 0) * 1000;
  return sign === "-" ? -total : total;
}

const safeId = (uid: string) => {
  const clean = uid.replace(/[^\w@.-]/g, "").slice(0, 100);
  return clean ? `ics-${clean}` : null;
};

/** Eventos de um .ics. `prefix` separa os ids de uma assinatura dos eventos locais. */
export function parseIcs(text: string, { prefix = "" }: { prefix?: string } = {}): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  let current: Property[] | null = null;
  let alarm: Property[] | null = null;
  let alarmTrigger: string | null = null;
  let depth = 0;
  let fallback = 0;
  for (const line of unfold(text)) {
    const property = parseLine(line);
    if (!property) continue;
    if (property.name === "BEGIN") {
      const what = property.value.trim().toUpperCase();
      if (what === "VEVENT" && current === null) {
        current = [];
        alarmTrigger = null;
      } else if (what === "VALARM" && current) alarm = [];
      else if (current) depth += 1;
      continue;
    }
    if (property.name === "END") {
      const what = property.value.trim().toUpperCase();
      if (what === "VALARM" && alarm) {
        const trigger = alarm.find((prop) => prop.name === "TRIGGER");
        if (trigger && alarmTrigger === null && trigger.params["VALUE"] !== "DATE-TIME") {
          alarmTrigger = trigger.value;
        }
        alarm = null;
      } else if (what === "VEVENT" && current) {
        const event = buildEvent(current, alarmTrigger, prefix, (fallback += 1));
        if (event) events.push(event);
        current = null;
      } else if (current && depth > 0) depth -= 1;
      continue;
    }
    if (alarm) alarm.push(property);
    else if (current && depth === 0) current.push(property);
  }
  return events;
}

function buildEvent(
  props: Property[],
  trigger: string | null,
  prefix: string,
  index: number,
): CalendarEvent | null {
  const get = (name: string) => props.find((prop) => prop.name === name);
  const startProp = get("DTSTART");
  if (!startProp) return null;
  const start = parseIcsDate(startProp.value, startProp.params);
  if (!start) return null;
  const endProp = get("DTEND");
  const end = endProp ? parseIcsDate(endProp.value, endProp.params) : null;
  const durationProp = get("DURATION");
  const duration = durationProp ? parseIcsDuration(durationProp.value) : null;
  let endTime = end?.time;
  if (endTime === undefined && duration !== null && duration > 0) endTime = start.time + duration;
  if (endTime !== undefined && endTime <= start.time) endTime = undefined;
  if (start.allDay && endTime === undefined) endTime = start.time + DAY;

  let repeat: Repeat = "none";
  let interval: number | undefined;
  let until: number | undefined;
  let count: number | undefined;
  const rule = get("RRULE");
  if (rule) {
    const parts = Object.fromEntries(
      rule.value.split(";").map((part) => {
        const at = part.indexOf("=");
        return [part.slice(0, at).toUpperCase(), part.slice(at + 1)];
      }),
    );
    repeat = FREQ[String(parts["FREQ"] ?? "").toUpperCase()] ?? "none";
    const step = Number(parts["INTERVAL"]);
    if (Number.isFinite(step) && step > 1) interval = Math.min(365, Math.floor(step));
    if (parts["UNTIL"]) until = parseIcsDate(parts["UNTIL"])?.time;
    const total = Number(parts["COUNT"]);
    if (Number.isFinite(total) && total >= 1) count = Math.floor(total);
  }
  const reminderMs = trigger ? parseIcsDuration(trigger) : null;
  const uid = get("UID")?.value.trim() ?? "";
  // Evento que a própria Agenda exportou volta com o mesmo id (reimportar não duplica).
  const own = !prefix ? /^(ev-[a-z0-9]{4,40})@agzos$/.exec(uid) : null;
  const id =
    own?.[1] ?? safeId(`${prefix}${uid}`) ?? `ics-${prefix}${start.time.toString(36)}-${index}`;
  const location = get("LOCATION");
  const description = get("DESCRIPTION");
  return {
    id,
    title: unescapeText(get("SUMMARY")?.value ?? "").trim() || "(sem título)",
    start: start.time,
    ...(endTime !== undefined ? { end: endTime } : {}),
    allDay: start.allDay,
    repeat,
    ...(interval ? { interval } : {}),
    ...(repeat !== "none" && until !== undefined ? { until } : {}),
    ...(repeat !== "none" && count !== undefined ? { count } : {}),
    reminder: reminderMs !== null && reminderMs <= 0 ? Math.round(-reminderMs / 60_000) : null,
    ...(location ? { location: unescapeText(location.value).trim().slice(0, 200) } : {}),
    ...(description ? { notes: unescapeText(description.value).slice(0, 4000) } : {}),
  };
}

const pad = (value: number, size = 2) => String(value).padStart(size, "0");

function icsDate(time: number): string {
  const date = new Date(time);
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
}

function icsUtc(time: number): string {
  const date = new Date(time);
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

/** Quebra em linhas de no máximo 75 caracteres (continuação começa com espaço). */
function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts = [line.slice(0, 75)];
  for (let at = 75; at < line.length; at += 74) parts.push(` ${line.slice(at, at + 74)}`);
  return parts.join("\r\n");
}

const RRULE_FREQ: Record<Repeat, string> = {
  none: "",
  daily: "DAILY",
  weekly: "WEEKLY",
  monthly: "MONTHLY",
  yearly: "YEARLY",
};

export function exportIcs(events: CalendarEvent[], now = Date.now()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Agzos//Agzos Browser Agenda//PT-BR",
    "CALSCALE:GREGORIAN",
  ];
  for (const event of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${event.id.replace(/^ics-/, "")}${event.id.includes("@") ? "" : "@agzos"}`);
    lines.push(`DTSTAMP:${icsUtc(now)}`);
    if (event.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${icsDate(event.start)}`);
      lines.push(`DTEND;VALUE=DATE:${icsDate(event.end ?? event.start + DAY)}`);
    } else {
      lines.push(`DTSTART:${icsUtc(event.start)}`);
      if (event.end !== undefined) lines.push(`DTEND:${icsUtc(event.end)}`);
    }
    lines.push(`SUMMARY:${escapeText(event.title)}`);
    if (event.location) lines.push(`LOCATION:${escapeText(event.location)}`);
    if (event.notes) lines.push(`DESCRIPTION:${escapeText(event.notes)}`);
    if (event.repeat !== "none") {
      const rule = [`FREQ=${RRULE_FREQ[event.repeat]}`];
      if (event.interval && event.interval > 1) rule.push(`INTERVAL=${event.interval}`);
      if (event.count) rule.push(`COUNT=${event.count}`);
      else if (event.until !== undefined) rule.push(`UNTIL=${icsUtc(event.until)}`);
      lines.push(`RRULE:${rule.join(";")}`);
    }
    if (event.reminder !== null) {
      lines.push(
        "BEGIN:VALARM",
        "ACTION:DISPLAY",
        `DESCRIPTION:${escapeText(event.title)}`,
        `TRIGGER:-PT${event.reminder}M`,
        "END:VALARM",
      );
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR", "");
  return lines.map(fold).join("\r\n");
}
