import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from "lucide-react";
import { useMemo, useRef, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import { cn } from "@/lib/utils";

import { exportIcs, parseIcs } from "./ics";
import {
  addDays,
  addMonths,
  allEvents,
  DAY,
  formatTime,
  HOUR,
  importEvents,
  newEventId,
  occurrencesBetween,
  removeEvent,
  REPEAT_LABEL,
  REPEATS,
  startOfDay,
  startOfMonth,
  startOfWeek,
  upsertEvent,
  type CalendarEvent,
  type Occurrence,
  type Repeat,
} from "./model";
import { refreshCalendarSubscriptions, subscribeCalendar, useCalendar } from "./store";

type View = "month" | "week" | "day";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const REMINDERS: { value: number | null; label: string }[] = [
  { value: null, label: "Sem lembrete" },
  { value: 0, label: "Na hora" },
  { value: 5, label: "5 min antes" },
  { value: 10, label: "10 min antes" },
  { value: 15, label: "15 min antes" },
  { value: 30, label: "30 min antes" },
  { value: 60, label: "1 h antes" },
  { value: 1440, label: "1 dia antes" },
];

const pad = (value: number) => String(value).padStart(2, "0");
const dateInput = (time: number) => {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};
const timeInput = (time: number) => {
  const date = new Date(time);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/** "2025-06-10" + "14:30" → ms (hora local); null se inválido. */
function fromInputs(day: string, time = "00:00"): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  const t = /^(\d{2}):(\d{2})$/.exec(time);
  if (!d || !t) return null;
  const value = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  return Number.isNaN(value.getTime()) ? null : value.getTime();
}

type Draft = {
  id: string;
  isNew: boolean;
  title: string;
  allDay: boolean;
  day: string;
  endDay: string;
  startTime: string;
  endTime: string;
  repeat: Repeat;
  until: string;
  reminder: number | null;
  location: string;
  notes: string;
};

function draftOf(event: CalendarEvent, isNew: boolean): Draft {
  const end = event.end ?? event.start + (event.allDay ? DAY : HOUR);
  return {
    id: event.id,
    isNew,
    title: isNew ? "" : event.title,
    allDay: event.allDay,
    day: dateInput(event.start),
    endDay: dateInput(event.allDay ? end - 1 : end),
    startTime: timeInput(event.start),
    endTime: timeInput(end),
    repeat: event.repeat,
    until: event.until !== undefined ? dateInput(event.until) : "",
    reminder: event.reminder,
    location: event.location ?? "",
    notes: event.notes ?? "",
  };
}

/** Rascunho do formulário → evento (null com datas inválidas). */
function eventOf(draft: Draft): CalendarEvent | null {
  let start: number | null;
  let end: number | null;
  if (draft.allDay) {
    start = fromInputs(draft.day);
    const last = fromInputs(draft.endDay || draft.day);
    end = last !== null ? addDays(last, 1) : null;
  } else {
    start = fromInputs(draft.day, draft.startTime);
    end = fromInputs(draft.day, draft.endTime);
    // Fim antes do início: termina no dia seguinte (evento que vira a meia-noite).
    if (start !== null && end !== null && end <= start) end = addDays(end, 1);
  }
  if (start === null || end === null || end <= start) return null;
  const until = draft.until ? fromInputs(draft.until, "23:59") : null;
  return {
    id: draft.id,
    title: draft.title.trim() || "(sem título)",
    start,
    end,
    allDay: draft.allDay,
    repeat: draft.repeat,
    ...(draft.repeat !== "none" && until !== null ? { until } : {}),
    reminder: draft.reminder,
    ...(draft.location.trim() ? { location: draft.location.trim() } : {}),
    ...(draft.notes.trim() ? { notes: draft.notes } : {}),
  };
}

function download(name: string, text: string, type: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function rangeOf(view: View, cursor: number): { from: number; to: number } {
  if (view === "day") {
    const from = startOfDay(cursor);
    return { from, to: addDays(from, 1) };
  }
  if (view === "week") {
    const from = startOfWeek(cursor);
    return { from, to: addDays(from, 7) };
  }
  const from = startOfWeek(startOfMonth(cursor));
  return { from, to: addDays(from, 42) };
}

function titleOf(view: View, cursor: number): string {
  const date = new Date(cursor);
  if (view === "month") {
    return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  }
  if (view === "day") {
    return date.toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }
  const from = startOfWeek(cursor);
  const to = addDays(from, 6);
  const fmt = (time: number) =>
    new Date(time).toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
  return `${fmt(from)} – ${fmt(to)} de ${new Date(to).getFullYear()}`;
}

/**
 * agzos://agenda (5.4): calendário local e privado. Mês, semana e dia; eventos de dia inteiro,
 * repetição simples, lembrete por aviso do sistema e .ics de entrada e saída. Calendários por
 * URL entram só para leitura.
 */
export function CalendarPage({
  desktop,
  onNotice,
}: {
  desktop: DesktopBridge | null;
  onNotice: (text: string) => void;
}) {
  const { library, update } = useCalendar();
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(() => Date.now());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [readOnly, setReadOnly] = useState<Occurrence | null>(null);
  const [subscribing, setSubscribing] = useState<{ url: string; name: string } | null>(null);
  const icsInput = useRef<HTMLInputElement>(null);

  const range = rangeOf(view, cursor);
  const occurrences = useMemo(
    () => occurrencesBetween(allEvents(library), range.from, range.to),
    [library, range.from, range.to],
  );
  const today = startOfDay(Date.now());

  const step = (direction: -1 | 1) => {
    if (view === "month") setCursor((value) => addMonths(startOfMonth(value), direction) ?? value);
    else setCursor((value) => addDays(value, direction * (view === "week" ? 7 : 1)));
  };

  const newEvent = (day: number, allDay = false) => {
    const base = startOfDay(day);
    const hour = new Date().getHours() + 1;
    const start = allDay ? base : base + Math.min(23, hour) * HOUR;
    setReadOnly(null);
    setDraft(
      draftOf(
        {
          id: newEventId(),
          title: "",
          start,
          allDay,
          repeat: "none",
          reminder: allDay ? null : 10,
        },
        true,
      ),
    );
  };

  const openOccurrence = (occurrence: Occurrence) => {
    if (occurrence.event.source) {
      setDraft(null);
      setReadOnly(occurrence);
      return;
    }
    const original = library.events.find((event) => event.id === occurrence.event.id);
    if (original) {
      setReadOnly(null);
      setDraft(draftOf(original, false));
    }
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    const next = eventOf(draft);
    if (!next) {
      onNotice("Confira as datas: o fim precisa ser depois do início.");
      return;
    }
    const saved = await update((current) => upsertEvent(current, next));
    if (!saved) {
      onNotice("Não foi possível salvar o evento.");
      return;
    }
    setDraft(null);
  };

  const remove = async () => {
    if (!draft || draft.isNew) return;
    await update((current) => removeEvent(current, draft.id));
    setDraft(null);
  };

  const importFile = async (file: File) => {
    const text = await file.text().catch(() => "");
    const events = parseIcs(text);
    if (!events.length) {
      onNotice("Nenhum evento encontrado neste arquivo .ics.");
      return;
    }
    let added = 0;
    const saved = await update((current) => {
      const result = importEvents(current, events);
      added = result.added;
      return result.library;
    });
    onNotice(
      saved
        ? `${events.length} ${events.length === 1 ? "evento importado" : "eventos importados"}${added < events.length ? ` (${events.length - added} já existiam e foram atualizados)` : ""}.`
        : "Não foi possível importar o arquivo.",
    );
  };

  const subscribe = async (event: FormEvent) => {
    event.preventDefault();
    if (!subscribing?.url.trim()) return;
    const result = await subscribeCalendar(desktop, subscribing.url, subscribing.name);
    if (!result.ok) {
      onNotice(result.message);
      return;
    }
    setSubscribing(null);
    onNotice(`Calendário assinado (${result.count} eventos).`);
  };

  const chip = (occurrence: Occurrence, compact = false) => (
    <button
      key={occurrence.key}
      type="button"
      className={cn(
        "agenda-chip",
        occurrence.event.allDay && "all-day",
        occurrence.event.source && "remote",
      )}
      onClick={(event) => {
        event.stopPropagation();
        openOccurrence(occurrence);
      }}
      title={occurrence.event.title}
    >
      {!occurrence.event.allDay && <time>{formatTime(occurrence.start)}</time>}
      <span>{occurrence.event.title}</span>
      {!compact && occurrence.event.location && <small>{occurrence.event.location}</small>}
    </button>
  );

  const onDay = (day: number) =>
    occurrences.filter((occurrence) => occurrence.start < addDays(day, 1) && occurrence.end > day);

  return (
    <div className="agenda-page" aria-label="Agenda">
      <header className="agenda-head">
        <div className="library-title">
          <CalendarDays aria-hidden="true" />
          <div>
            <h1>Agenda</h1>
            <p>Seu calendário fica só neste computador. Lembretes saem como aviso do sistema.</p>
          </div>
        </div>
        <div className="agenda-toolbar">
          <div className="agenda-nav">
            <Button size="icon" variant="ghost" aria-label="Anterior" onClick={() => step(-1)}>
              <ChevronLeft />
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCursor(Date.now())}>
              Hoje
            </Button>
            <Button size="icon" variant="ghost" aria-label="Próximo" onClick={() => step(1)}>
              <ChevronRight />
            </Button>
            <h2 aria-live="polite">{titleOf(view, cursor)}</h2>
          </div>
          <div className="theme-choice" role="radiogroup" aria-label="Visão">
            {(["month", "week", "day"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={view === value}
                onClick={() => setView(value)}
              >
                {value === "month" ? "Mês" : value === "week" ? "Semana" : "Dia"}
              </button>
            ))}
          </div>
          <div className="agenda-actions">
            <Button size="sm" onClick={() => newEvent(view === "month" ? Date.now() : cursor)}>
              <Plus /> Novo evento
            </Button>
            <Button size="sm" variant="ghost" onClick={() => icsInput.current?.click()}>
              <Upload /> Importar .ics
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!library.events.length}
              onClick={() =>
                download("agzos-agenda.ics", exportIcs(library.events), "text/calendar")
              }
            >
              <Download /> Exportar .ics
            </Button>
            {desktop && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSubscribing(subscribing ? null : { url: "", name: "" })}
              >
                <Link2 /> Assinar por URL
              </Button>
            )}
            <input
              ref={icsInput}
              type="file"
              accept=".ics,text/calendar"
              hidden
              aria-label="Arquivo .ics"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void importFile(file);
              }}
            />
          </div>
        </div>
        {subscribing && (
          <form className="agenda-subscribe" onSubmit={(event) => void subscribe(event)}>
            <input
              aria-label="Endereço do calendário (.ics)"
              placeholder="https://… ou webcal://… (.ics)"
              value={subscribing.url}
              autoFocus
              onChange={(event) => setSubscribing({ ...subscribing, url: event.target.value })}
            />
            <input
              aria-label="Nome do calendário"
              placeholder="Nome (opcional)"
              value={subscribing.name}
              onChange={(event) => setSubscribing({ ...subscribing, name: event.target.value })}
            />
            <Button type="submit" size="sm">
              Assinar
            </Button>
          </form>
        )}
        {library.subscriptions.length > 0 && (
          <ul className="agenda-subscriptions" aria-label="Calendários assinados">
            {library.subscriptions.map((sub) => (
              <li key={sub.id}>
                <span title={sub.url}>{sub.name}</span>
                <small>
                  {sub.events.length} eventos{sub.error ? " · falhou na última leitura" : ""}
                </small>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Atualizar ${sub.name}`}
                  onClick={() => void refreshCalendarSubscriptions(desktop, true)}
                >
                  <RefreshCw />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Remover ${sub.name}`}
                  onClick={() =>
                    void update((current) => ({
                      ...current,
                      subscriptions: current.subscriptions.filter((other) => other.id !== sub.id),
                    }))
                  }
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </header>

      <div className="agenda-body">
        {view === "month" && (
          <div className="agenda-month" role="grid" aria-label="Mês">
            {WEEKDAYS.map((name) => (
              <div key={name} className="agenda-weekday" role="columnheader">
                {name}
              </div>
            ))}
            {Array.from({ length: 42 }, (_, index) => {
              const day = addDays(range.from, index);
              const list = onDay(day);
              const outside = new Date(day).getMonth() !== new Date(cursor).getMonth();
              return (
                <div
                  key={day}
                  role="gridcell"
                  className={cn("agenda-cell", outside && "outside", day === today && "today")}
                  onDoubleClick={() => newEvent(day)}
                >
                  <button
                    type="button"
                    className="agenda-daynum"
                    aria-label={new Date(day).toLocaleDateString("pt-BR", {
                      day: "numeric",
                      month: "long",
                    })}
                    onClick={() => {
                      setCursor(day);
                      setView("day");
                    }}
                  >
                    {new Date(day).getDate()}
                  </button>
                  {list.slice(0, 4).map((occurrence) => chip(occurrence, true))}
                  {list.length > 4 && (
                    <button
                      type="button"
                      className="agenda-more"
                      onClick={() => {
                        setCursor(day);
                        setView("day");
                      }}
                    >
                      +{list.length - 4}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {view === "week" && (
          <div className="agenda-week" aria-label="Semana">
            {Array.from({ length: 7 }, (_, index) => {
              const day = addDays(range.from, index);
              return (
                <section
                  key={day}
                  className={cn("agenda-weekcol", day === today && "today")}
                  aria-label={new Date(day).toLocaleDateString("pt-BR", {
                    weekday: "long",
                    day: "numeric",
                  })}
                >
                  <header>
                    <span>{WEEKDAYS[index]}</span>
                    <strong>{new Date(day).getDate()}</strong>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Novo evento neste dia"
                      onClick={() => newEvent(day)}
                    >
                      <Plus />
                    </Button>
                  </header>
                  {onDay(day).map((occurrence) => chip(occurrence))}
                </section>
              );
            })}
          </div>
        )}

        {view === "day" && (
          <div className="agenda-day" aria-label="Dia">
            <div className="agenda-allday">
              {onDay(range.from)
                .filter((occurrence) => occurrence.event.allDay)
                .map((occurrence) => chip(occurrence))}
            </div>
            {Array.from({ length: 24 }, (_, hour) => {
              const from = range.from + hour * HOUR;
              const list = occurrences.filter(
                (occurrence) =>
                  !occurrence.event.allDay &&
                  (new Date(occurrence.start).getHours() === hour &&
                  sameStartDay(occurrence, range.from)
                    ? true
                    : hour === 0 && occurrence.start < range.from),
              );
              return (
                <div key={hour} className="agenda-hour" onDoubleClick={() => newEvent(from)}>
                  <time>{pad(hour)}:00</time>
                  <div>{list.map((occurrence) => chip(occurrence))}</div>
                </div>
              );
            })}
          </div>
        )}

        {(draft || readOnly) && (
          <aside className="agenda-editor" aria-label={draft ? "Evento" : "Evento assinado"}>
            {readOnly ? (
              <div className="agenda-readonly">
                <h3>{readOnly.event.title}</h3>
                <p>{new Date(readOnly.start).toLocaleString("pt-BR")}</p>
                {readOnly.event.location && <p>{readOnly.event.location}</p>}
                {readOnly.event.notes && <p className="agenda-notes">{readOnly.event.notes}</p>}
                <small>
                  De um calendário assinado (só leitura):{" "}
                  {library.subscriptions.find((sub) => sub.id === readOnly.event.source)?.name}
                </small>
                <Button size="sm" variant="ghost" onClick={() => setReadOnly(null)}>
                  Fechar
                </Button>
              </div>
            ) : draft ? (
              <form onSubmit={(event) => void save(event)}>
                <h3>{draft.isNew ? "Novo evento" : "Editar evento"}</h3>
                <label>
                  <span>Título</span>
                  <input
                    aria-label="Título do evento"
                    value={draft.title}
                    autoFocus
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </label>
                <label className="focus-check">
                  <input
                    type="checkbox"
                    checked={draft.allDay}
                    onChange={(event) => setDraft({ ...draft, allDay: event.target.checked })}
                  />
                  Dia inteiro
                </label>
                <label>
                  <span>{draft.allDay ? "Primeiro dia" : "Dia"}</span>
                  <input
                    type="date"
                    aria-label="Dia do evento"
                    value={draft.day}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        day: event.target.value,
                        endDay:
                          draft.endDay < event.target.value ? event.target.value : draft.endDay,
                      })
                    }
                  />
                </label>
                {draft.allDay ? (
                  <label>
                    <span>Último dia</span>
                    <input
                      type="date"
                      aria-label="Último dia do evento"
                      value={draft.endDay}
                      min={draft.day}
                      onChange={(event) => setDraft({ ...draft, endDay: event.target.value })}
                    />
                  </label>
                ) : (
                  <div className="agenda-times">
                    <label>
                      <span>Início</span>
                      <input
                        type="time"
                        aria-label="Hora de início"
                        value={draft.startTime}
                        onChange={(event) => setDraft({ ...draft, startTime: event.target.value })}
                      />
                    </label>
                    <label>
                      <span>Fim</span>
                      <input
                        type="time"
                        aria-label="Hora de fim"
                        value={draft.endTime}
                        onChange={(event) => setDraft({ ...draft, endTime: event.target.value })}
                      />
                    </label>
                  </div>
                )}
                <label>
                  <span>Repetir</span>
                  <select
                    aria-label="Repetir"
                    value={draft.repeat}
                    onChange={(event) =>
                      setDraft({ ...draft, repeat: event.target.value as Repeat })
                    }
                  >
                    {REPEATS.map((repeat) => (
                      <option key={repeat} value={repeat}>
                        {REPEAT_LABEL[repeat]}
                      </option>
                    ))}
                  </select>
                </label>
                {draft.repeat !== "none" && (
                  <label>
                    <span>Até (opcional)</span>
                    <input
                      type="date"
                      aria-label="Repetir até"
                      value={draft.until}
                      min={draft.day}
                      onChange={(event) => setDraft({ ...draft, until: event.target.value })}
                    />
                  </label>
                )}
                <label>
                  <span>Lembrete</span>
                  <select
                    aria-label="Lembrete"
                    value={draft.reminder === null ? "" : String(draft.reminder)}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        reminder: event.target.value === "" ? null : Number(event.target.value),
                      })
                    }
                  >
                    {REMINDERS.map((option) => (
                      <option key={option.label} value={option.value === null ? "" : option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Local</span>
                  <input
                    aria-label="Local"
                    value={draft.location}
                    onChange={(event) => setDraft({ ...draft, location: event.target.value })}
                  />
                </label>
                <label>
                  <span>Notas</span>
                  <textarea
                    aria-label="Notas"
                    rows={3}
                    value={draft.notes}
                    onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
                  />
                </label>
                <div className="agenda-editor-actions">
                  {!draft.isNew && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => void remove()}>
                      <Trash2 /> Excluir
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)}>
                    Cancelar
                  </Button>
                  <Button type="submit" size="sm">
                    Salvar
                  </Button>
                </div>
              </form>
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
}

function sameStartDay(occurrence: Occurrence, day: number) {
  return startOfDay(occurrence.start) === day;
}
