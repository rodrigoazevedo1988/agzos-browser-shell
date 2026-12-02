import { describe, expect, it } from "vitest";

import { exportIcs, parseIcs, parseIcsDate, parseIcsDuration } from "./ics";
import {
  addDays,
  addMonths,
  DAY,
  dueReminders,
  emptyCalendar,
  HOUR,
  importEvents,
  occurrencesBetween,
  parseCalendar,
  removeEvent,
  upsertEvent,
  type CalendarEvent,
} from "./model";

const at = (y: number, m: number, d: number, h = 0, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();

const event = (patch: Partial<CalendarEvent>): CalendarEvent => ({
  id: "ev-1",
  title: "Evento",
  start: at(2025, 6, 10, 9),
  end: at(2025, 6, 10, 10),
  allDay: false,
  repeat: "none",
  reminder: null,
  ...patch,
});

describe("5.4 agenda: ocorrências e repetição", () => {
  it("evento simples aparece só no intervalo que toca", () => {
    const one = event({});
    expect(occurrencesBetween([one], at(2025, 6, 10), at(2025, 6, 11))).toHaveLength(1);
    expect(occurrencesBetween([one], at(2025, 6, 10, 10), at(2025, 6, 11))).toHaveLength(0);
    expect(occurrencesBetween([one], at(2025, 6, 9), at(2025, 6, 10, 9))).toHaveLength(0);
  });

  it("dia inteiro de vários dias cobre cada dia (fim exclusivo)", () => {
    const trip = event({ allDay: true, start: at(2025, 6, 10), end: at(2025, 6, 13) });
    expect(occurrencesBetween([trip], at(2025, 6, 12), at(2025, 6, 13))).toHaveLength(1);
    expect(occurrencesBetween([trip], at(2025, 6, 13), at(2025, 6, 14))).toHaveLength(0);
  });

  it("repete todo dia, toda semana e todo mês, com até e contagem", () => {
    const daily = event({ repeat: "daily", until: at(2025, 6, 12, 23, 59) });
    expect(
      occurrencesBetween([daily], at(2025, 6, 1), at(2025, 7, 1)).map((o) =>
        new Date(o.start).getDate(),
      ),
    ).toEqual([10, 11, 12]);
    const weekly = event({ repeat: "weekly", count: 3 });
    expect(
      occurrencesBetween([weekly], at(2025, 6, 1), at(2025, 12, 1)).map((o) =>
        new Date(o.start).getDate(),
      ),
    ).toEqual([10, 17, 24]);
    // Dia 31: meses sem 31 ficam sem ocorrência.
    const monthly = event({
      repeat: "monthly",
      start: at(2025, 1, 31, 9),
      end: at(2025, 1, 31, 10),
    });
    const months = occurrencesBetween([monthly], at(2025, 1, 1), at(2025, 6, 1)).map((o) =>
      new Date(o.start).getMonth(),
    );
    expect(months).toEqual([0, 2, 4]);
    const yearly = event({ repeat: "yearly", interval: 2 });
    expect(occurrencesBetween([yearly], at(2025, 1, 1), at(2030, 1, 1))).toHaveLength(3);
  });

  it("repetição antiga não itera desde o começo e acerta a ocorrência de hoje", () => {
    const old = event({ repeat: "daily", start: at(2000, 1, 1, 8), end: at(2000, 1, 1, 9) });
    const list = occurrencesBetween([old], at(2025, 6, 10), at(2025, 6, 11));
    expect(list).toHaveLength(1);
    expect(list[0]!.start).toBe(at(2025, 6, 10, 8));
    expect(list[0]!.key).toBe(`ev-1@${at(2025, 6, 10, 8)}`);
  });

  it("lembrete vence uma vez na janela (since, now]", () => {
    const meeting = event({ reminder: 15 });
    const due = at(2025, 6, 10, 8, 45);
    expect(dueReminders([meeting], due - 30_000, due)).toHaveLength(1);
    expect(dueReminders([meeting], due, due + 30_000)).toHaveLength(0);
    expect(dueReminders([event({ reminder: null })], due - 30_000, due)).toHaveLength(0);
    // Repetido: cada ocorrência tem o seu lembrete.
    const daily = event({ reminder: 0, repeat: "daily" });
    expect(dueReminders([daily], at(2025, 6, 12, 9) - 1000, at(2025, 6, 12, 9))[0]!.start).toBe(
      at(2025, 6, 12, 9),
    );
  });

  it("datas: soma dias e meses na hora local", () => {
    expect(addDays(at(2025, 6, 30), 1)).toBe(at(2025, 7, 1));
    expect(addMonths(at(2025, 1, 31), 1)).toBeNull();
    expect(addMonths(at(2025, 1, 15), 13)).toBe(at(2026, 2, 15));
  });
});

describe("5.4 agenda: biblioteca", () => {
  it("cria, edita e apaga; valida o que veio do disco", () => {
    let library = upsertEvent(emptyCalendar(), event({}));
    library = upsertEvent(library, event({ title: "Novo título" }));
    expect(library.events.map((item) => item.title)).toEqual(["Novo título"]);
    library = removeEvent(library, "ev-1");
    expect(library.events).toEqual([]);
    const parsed = parseCalendar({
      events: [
        { id: "a", title: "ok", start: 1, end: 0, allDay: false, repeat: "hourly", reminder: -5 },
        { id: "b", title: "sem início" },
        "lixo",
      ],
      subscriptions: [
        { id: "s", url: "javascript:1", events: [] },
        { id: "t", url: "https://x/a.ics", events: [{ id: "r", start: 5 }] },
      ],
    });
    expect(parsed.events).toEqual([
      { id: "a", title: "ok", start: 1, allDay: false, repeat: "none", reminder: null },
    ]);
    expect(parsed.subscriptions.map((sub) => sub.id)).toEqual(["t"]);
    expect(parsed.subscriptions[0]!.events[0]!.source).toBe("t");
  });
});

const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VTIMEZONE",
  "TZID:America/Sao_Paulo",
  "BEGIN:STANDARD",
  "DTSTART:19700101T000000",
  "END:STANDARD",
  "END:VTIMEZONE",
  "BEGIN:VEVENT",
  "UID:abc@google.com",
  "DTSTART;TZID=America/Sao_Paulo:20250610T090000",
  "DTEND;TZID=America/Sao_Paulo:20250610T103000",
  "SUMMARY:Reunião\\, semanal",
  "DESCRIPTION:Linha 1\\nLinha 2 com texto bem comprido que foi quebrado pelo programa que ",
  " exportou",
  "LOCATION:Sala 2",
  "RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=5",
  "BEGIN:VALARM",
  "TRIGGER:-PT15M",
  "ACTION:DISPLAY",
  "END:VALARM",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:feriado",
  "DTSTART;VALUE=DATE:20251225",
  "SUMMARY:Natal",
  "RRULE:FREQ=YEARLY",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:utc",
  "DTSTART:20250101T120000Z",
  "DURATION:PT45M",
  "SUMMARY:UTC",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "SUMMARY:Sem início",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("5.4 agenda: .ics", () => {
  it("lê VEVENT com TZID, RRULE, VALARM, dia inteiro, DURATION e linhas dobradas", () => {
    const events = parseIcs(ICS);
    expect(events).toHaveLength(3);
    const [meeting, christmas, utc] = events;
    expect(meeting).toMatchObject({
      id: "ics-abc@google.com",
      title: "Reunião, semanal",
      start: Date.UTC(2025, 5, 10, 12),
      end: Date.UTC(2025, 5, 10, 13, 30),
      allDay: false,
      repeat: "weekly",
      interval: 2,
      count: 5,
      reminder: 15,
      location: "Sala 2",
    });
    expect(meeting!.notes).toBe(
      "Linha 1\nLinha 2 com texto bem comprido que foi quebrado pelo programa que exportou",
    );
    expect(christmas).toMatchObject({
      allDay: true,
      start: at(2025, 12, 25),
      end: at(2025, 12, 26),
      repeat: "yearly",
      reminder: null,
    });
    expect(utc).toMatchObject({
      start: Date.UTC(2025, 0, 1, 12),
      end: Date.UTC(2025, 0, 1, 12, 45),
    });
  });

  it("exporta e reimporta sem perder nada nem duplicar", () => {
    const original = [
      event({
        id: "ev-abc123",
        title: "A; b, c",
        notes: "x\ny",
        location: "Casa",
        reminder: 10,
        repeat: "monthly",
        until: at(2025, 12, 31, 23, 59),
      }),
      event({
        id: "ev-def456",
        allDay: true,
        start: at(2025, 6, 1),
        end: at(2025, 6, 3),
        title: "Viagem",
      }),
    ];
    const text = exportIcs(original, 0);
    expect(text).toContain("SUMMARY:A\\; b\\, c");
    expect(text).toContain("DTSTART;VALUE=DATE:20250601");
    for (const line of text.split("\r\n")) expect(line.length).toBeLessThanOrEqual(75);
    const back = parseIcs(text);
    expect(back[0]).toMatchObject({
      id: "ev-abc123",
      title: "A; b, c",
      notes: "x\ny",
      location: "Casa",
      reminder: 10,
      repeat: "monthly",
      start: original[0]!.start,
      end: original[0]!.end,
    });
    expect(back[1]).toMatchObject({
      id: "ev-def456",
      allDay: true,
      start: at(2025, 6, 1),
      end: at(2025, 6, 3),
    });
    const once = importEvents(emptyCalendar(), back);
    expect(once.added).toBe(2);
    expect(importEvents(once.library, back).added).toBe(0);
  });

  it("datas e durações do iCal", () => {
    expect(parseIcsDate("20250102")).toEqual({ time: at(2025, 1, 2), allDay: true });
    expect(parseIcsDate("20250102T030405Z")).toEqual({
      time: Date.UTC(2025, 0, 2, 3, 4, 5),
      allDay: false,
    });
    expect(parseIcsDate("20250102T030405", { TZID: "Fuso/Inexistente" })).toEqual({
      time: at(2025, 1, 2, 3, 4) + 5000,
      allDay: false,
    });
    expect(parseIcsDate("lixo")).toBeNull();
    expect(parseIcsDuration("-PT1H30M")).toBe(-(HOUR + 30 * 60_000));
    expect(parseIcsDuration("P1W2D")).toBe(9 * DAY);
    expect(parseIcsDuration("xyz")).toBeNull();
  });
});
