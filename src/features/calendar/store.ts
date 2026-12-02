// 5.4 Agenda: seção "calendar" do BrowserStore (eventos locais e assinaturas ICS), lembretes
// e atualização das assinaturas. Os lembretes rodam em cada janela; o main deixa sair um
// aviso só por ocorrência (calendar:notify, como o focus:notify).

import { useCallback, useEffect, useState } from "react";

import { desktopBridge, type DesktopBridge } from "@/features/browser/desktop";
import {
  loadSection,
  onSectionSync,
  saveSection,
} from "@/features/browser/persistence/section-store";

import { parseIcs } from "./ics";
import {
  allEvents,
  dueReminders,
  emptyCalendar,
  newEventId,
  parseCalendar,
  REMOTE_EVENTS_LIMIT,
  SUBSCRIPTIONS_LIMIT,
  whenOf,
  type CalendarLibrary,
} from "./model";

let cache: CalendarLibrary | null = null;
const listeners = new Set<(library: CalendarLibrary) => void>();
let syncOff: (() => void) | null = null;

function publish(library: CalendarLibrary) {
  cache = library;
  for (const listener of listeners) listener(library);
}

function watchSync() {
  syncOff ??= onSectionSync("calendar", (value) => publish(parseCalendar(value)));
}

export async function loadCalendar(): Promise<CalendarLibrary> {
  watchSync();
  const library = parseCalendar(await loadSection("calendar"));
  publish(library);
  return library;
}

/** Aplica `change` à agenda atual (relida) e grava; devolve a nova ou null. */
export async function updateCalendar(
  change: (library: CalendarLibrary) => CalendarLibrary,
): Promise<CalendarLibrary | null> {
  const next = change(parseCalendar(await loadSection("calendar")));
  if (!(await saveSection("calendar", next))) return null;
  publish(next);
  return next;
}

export function useCalendar() {
  const [library, setLibrary] = useState<CalendarLibrary | null>(cache);
  useEffect(() => {
    listeners.add(setLibrary);
    void loadCalendar();
    return () => {
      listeners.delete(setLibrary);
    };
  }, []);
  const update = useCallback(
    (change: (library: CalendarLibrary) => CalendarLibrary) => updateCalendar(change),
    [],
  );
  return { library: library ?? emptyCalendar(), loaded: library !== null, update };
}

// --- Assinaturas ICS -----------------------------------------------------------------

const SUBSCRIPTION_EVERY_MS = 6 * 60 * 60 * 1000;

/** Assina um calendário .ics por URL (só leitura). */
export async function subscribeCalendar(
  desktop: DesktopBridge | null,
  url: string,
  name: string,
): Promise<{ ok: true; count: number } | { ok: false; message: string }> {
  if (!desktop) return { ok: false, message: "Assinar calendários só funciona no app." };
  const result = await desktop.calendarFetch(url).catch(() => null);
  if (!result || !result.ok) {
    return { ok: false, message: "Não foi possível ler o calendário desse endereço." };
  }
  const id = newEventId().replace(/^ev-/, "cal-");
  const events = parseIcs(result.text, { prefix: `${id}-` }).slice(0, REMOTE_EVENTS_LIMIT);
  const saved = await updateCalendar((library) =>
    library.subscriptions.length >= SUBSCRIPTIONS_LIMIT ||
    library.subscriptions.some((sub) => sub.url === result.url)
      ? library
      : {
          ...library,
          subscriptions: [
            ...library.subscriptions,
            {
              id,
              url: result.url,
              name: name.trim() || new URL(result.url).hostname,
              fetchedAt: Date.now(),
              events: events.map((event) => ({ ...event, source: id })),
            },
          ],
        },
  );
  return saved
    ? { ok: true, count: events.length }
    : { ok: false, message: "Não foi possível gravar." };
}

/** Relê as assinaturas vencidas (ou todas, com `force`). */
export async function refreshCalendarSubscriptions(
  desktop: DesktopBridge | null,
  force = false,
): Promise<void> {
  if (!desktop) return;
  const library = cache ?? (await loadCalendar());
  const now = Date.now();
  const due = library.subscriptions.filter(
    (sub) => force || !sub.fetchedAt || now - sub.fetchedAt >= SUBSCRIPTION_EVERY_MS,
  );
  for (const sub of due) {
    const result = await desktop.calendarFetch(sub.url).catch(() => null);
    await updateCalendar((current) => ({
      ...current,
      subscriptions: current.subscriptions.map((other) => {
        if (other.id !== sub.id) return other;
        if (!result || !result.ok) return { ...other, fetchedAt: now, error: "fetch" };
        const events = parseIcs(result.text, { prefix: `${sub.id}-` })
          .slice(0, REMOTE_EVENTS_LIMIT)
          .map((event) => ({ ...event, source: sub.id }));
        const { error: _error, ...rest } = other;
        return { ...rest, fetchedAt: now, events };
      }),
    }));
  }
}

// --- Lembretes -------------------------------------------------------------------------

const TICK_MS = 30_000;
/** Ao abrir, lembretes vencidos há até 2 min ainda saem. */
const CATCH_UP_MS = 2 * 60_000;
let reminderTimer: ReturnType<typeof setInterval> | null = null;
let lastCheck = 0;
let ticks = 0;
const shownHere = new Set<string>();

async function notify(desktop: DesktopBridge | null, key: string, title: string, body: string) {
  if (desktop) {
    await desktop.calendarNotify({ key, title, body }).catch(() => null);
    return;
  }
  // Web: aviso do navegador, se o usuário já deu permissão (nunca pede sozinho).
  if (shownHere.has(key)) return;
  shownHere.add(key);
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") {
      new Notification(title, { body });
    }
  } catch {
    // Sem suporte: nada.
  }
}

async function tick(desktop: DesktopBridge | null) {
  const now = Date.now();
  const since = lastCheck || now - CATCH_UP_MS;
  lastCheck = now;
  const library = cache ?? (await loadCalendar().catch(() => null));
  if (!library) return;
  for (const occurrence of dueReminders(allEvents(library), since, now)) {
    await notify(desktop, occurrence.key, occurrence.event.title, whenOf(occurrence));
  }
}

/** Liga os lembretes desta janela (uma vez; desligar a flag para com `stopCalendar`). */
export function startCalendar() {
  if (reminderTimer) return;
  const desktop = desktopBridge();
  void loadCalendar().then(() => refreshCalendarSubscriptions(desktop));
  reminderTimer = setInterval(() => {
    void tick(desktop);
    // A cada 30 min confere as assinaturas (cada uma só é relida a cada 6 h).
    ticks += 1;
    if (ticks % 60 === 0) void refreshCalendarSubscriptions(desktop);
  }, TICK_MS);
  void tick(desktop);
}

export function stopCalendar() {
  if (reminderTimer) clearInterval(reminderTimer);
  reminderTimer = null;
  lastCheck = 0;
}
