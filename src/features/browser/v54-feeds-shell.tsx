/**
 * 5.4 na casca: leitor de feeds (agzos://feeds, ícone de assinar na barra de endereço) e
 * Agenda (agzos://agenda, lembretes). Os dois painéis laterais dividem o lado direito com
 * Notas, Agzos AI e Foco: abrir um fecha os outros. Fica fora de chrome.tsx pelo tamanho.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CALENDAR_TITLE, CALENDAR_URL } from "@/features/calendar/model";
import { startCalendar, stopCalendar } from "@/features/calendar/store";
import { subscribeFeed } from "@/features/feeds/actions";
import type { PageFeed } from "@/features/feeds/bridge";
import { FEEDS_TITLE, FEEDS_URL } from "@/features/feeds/model";
import { useFeedsLibrary } from "@/features/feeds/store";
import {
  applyTaught,
  isTeachTab,
  setTeachOffHandler,
  setWatchDraft,
} from "@/features/feeds/watch-draft";

import type { DesktopBridge } from "./desktop";
import type { FeatureFlags } from "./desktop-v48";

export type DailyDock = "feeds" | "agenda" | null;

export function useV54FeedsShell({
  desktop,
  flags,
  activeTabId,
  activePrivate,
  activeUrl,
  dock,
  setDock,
  setNotice,
  openInternal,
  closeOtherDocks,
  otherDockOpen,
}: {
  desktop: DesktopBridge | null;
  flags: FeatureFlags | null;
  activeTabId: number;
  activePrivate: boolean;
  /** URL http(s) da página da guia ativa (null em páginas internas). */
  activeUrl: string | null;
  dock: DailyDock;
  setDock: (dock: DailyDock) => void;
  setNotice: (text: string) => void;
  openInternal: (url: string, title: string) => void;
  /** Fecha Notas, Agzos AI e Foco. */
  closeOtherDocks: () => void;
  otherDockOpen: boolean;
}) {
  // Na web não há flags: os dois recursos ficam ligados.
  const feedsEnabled = !desktop || (flags?.feeds ?? true);
  const calendarEnabled = !desktop || (flags?.calendar ?? true);

  useEffect(() => {
    if (!calendarEnabled) return;
    startCalendar();
    return () => stopCalendar();
  }, [calendarEnabled]);

  // Feeds que cada guia anuncia (o main manda; some ao navegar).
  const [pageFeeds, setPageFeeds] = useState<Record<number, PageFeed[]>>({});
  useEffect(
    () =>
      desktop?.onFeedState(({ tabId, feeds }) =>
        setPageFeeds((map) => ({ ...map, [tabId]: feeds })),
      ),
    [desktop],
  );
  const { library } = useFeedsLibrary();
  const subscribedUrls = useMemo(
    () => new Set(library.subscriptions.map((sub) => sub.url)),
    [library.subscriptions],
  );

  const openFeeds = useCallback(() => openInternal(FEEDS_URL, FEEDS_TITLE), [openInternal]);
  const openAgenda = useCallback(() => openInternal(CALENDAR_URL, CALENDAR_TITLE), [openInternal]);

  const dockRef = useRef(dock);
  dockRef.current = dock;
  const toggleDock = useCallback(
    (which: Exclude<DailyDock, null>) => {
      if (dockRef.current === which) {
        setDock(null);
        return;
      }
      closeOtherDocks();
      setDock(which);
    },
    [closeOtherDocks, setDock],
  );
  // Notas, Agzos AI ou Foco abriram: este painel sai.
  useEffect(() => {
    if (otherDockOpen) setDock(null);
  }, [otherDockOpen, setDock]);
  useEffect(() => {
    if ((dock === "feeds" && !feedsEnabled) || (dock === "agenda" && !calendarEnabled)) {
      setDock(null);
    }
  }, [dock, feedsEnabled, calendarEnabled, setDock]);

  // 5.5.6: monitor de páginas sem RSS (só no app, com a flag).
  const watchEnabled = Boolean(desktop) && (flags?.page_watch ?? true);
  const openFeedsRef = useRef(openFeeds);
  openFeedsRef.current = openFeeds;
  useEffect(() => {
    if (!desktop || !watchEnabled) return;
    return desktop.onPageWatchTaught((payload) => {
      if (!isTeachTab(payload.tabId)) return;
      if ("cancel" in payload) {
        applyTaught({ tabId: payload.tabId });
        setNotice("Escolha de itens cancelada.");
      } else if (applyTaught(payload)) {
        setNotice(
          payload.count === 1
            ? "1 item encontrado. Confirme em Feeds."
            : `${payload.count} itens encontrados. Confirme em Feeds.`,
        );
      } else return;
      openFeedsRef.current();
    });
  }, [desktop, watchEnabled, setNotice]);

  useEffect(() => {
    if (!desktop || !watchEnabled) return;
    setTeachOffHandler((tabId) => void desktop.pageWatchTeachOff(tabId).catch(() => null));
    return () => setTeachOffHandler(null);
  }, [desktop, watchEnabled]);

  const [subscribing, setSubscribing] = useState(false);
  const feeds = feedsEnabled && desktop && !activePrivate ? (pageFeeds[activeTabId] ?? []) : [];
  const first = feeds[0];
  const subscribed = feeds.find((feed) => subscribedUrls.has(feed.url));
  const feedButton = first
    ? {
        subscribed: Boolean(subscribed),
        busy: subscribing,
        title: subscribed?.title ?? first.title ?? "",
        onClick: () => {
          if (subscribed) {
            openFeeds();
            return;
          }
          if (subscribing) return;
          setSubscribing(true);
          void subscribeFeed(desktop, first.url)
            .then((result) =>
              setNotice(
                result.ok
                  ? result.already
                    ? `Você já assina "${result.title}".`
                    : `Assinado: ${result.title}. Veja em Feeds.`
                  : result.message,
              ),
            )
            .finally(() => setSubscribing(false));
        },
      }
    : null;

  const watchedHere = activeUrl ? subscribedUrls.has(activeUrl) : false;
  const watchButton =
    !feedButton && feedsEnabled && watchEnabled && !activePrivate && activeUrl
      ? {
          subscribed: watchedHere,
          busy: false,
          title: "",
          watch: true,
          onClick: () => {
            if (!watchedHere) setWatchDraft({ url: activeUrl, every: 60 });
            openFeeds();
          },
        }
      : null;

  return {
    feedsEnabled,
    calendarEnabled,
    openFeeds,
    openAgenda,
    toggleFeedsPanel: () => toggleDock("feeds"),
    toggleAgendaPanel: () => toggleDock("agenda"),
    feedsPanelOpen: dock === "feeds" && feedsEnabled,
    agendaPanelOpen: dock === "agenda" && calendarEnabled,
    closeDock: () => setDock(null),
    feedButton: feedButton ?? watchButton,
  };
}
