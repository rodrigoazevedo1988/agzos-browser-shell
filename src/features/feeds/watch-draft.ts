// 5.5.6: rascunho do monitor de páginas. Vive fora do React porque "Escolher itens na página"
// abre outra guia (a página de Feeds sai da tela) e a resposta chega com a página já fechada.

import { useSyncExternalStore } from "react";

import type { FeedWatch } from "./model";

export type WatchDraft = {
  url: string;
  every: FeedWatch["every"];
  /** Seletor escolhido na página (modo ensinar). */
  selector?: string;
  count?: number;
  /** Guia aberta para ensinar; some quando a resposta chega. */
  teachTab?: number | undefined;
  /** Assinatura que está sendo editada (senão é uma assinatura nova). */
  editId?: string;
};

let draft: WatchDraft | null = null;
const listeners = new Set<() => void>();

export const getWatchDraft = () => draft;

let teachOff: ((tabId: number) => void) | null = null;

/** A casca registra como desligar o modo ensinar de uma guia (null sem o app). */
export const setTeachOffHandler = (handler: ((tabId: number) => void) | null) => {
  teachOff = handler;
};

export function setWatchDraft(next: WatchDraft | null) {
  const previous = draft?.teachTab;
  if (previous !== undefined && next?.teachTab !== previous) teachOff?.(previous);
  draft = next;
  for (const listener of [...listeners]) listener();
}

export function patchWatchDraft(patch: Partial<WatchDraft>) {
  if (draft) setWatchDraft({ ...draft, ...patch });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useWatchDraft = () => useSyncExternalStore(subscribe, getWatchDraft, getWatchDraft);

/** Resposta do modo ensinar: guarda o seletor se a guia for a do rascunho. */
export function applyTaught(payload: { tabId: number; selector?: string; count?: number }) {
  if (!draft || draft.teachTab !== payload.tabId) return false;
  const { teachTab: _gone, ...rest } = draft;
  setWatchDraft(
    payload.selector
      ? { ...rest, selector: payload.selector, count: payload.count ?? 0 }
      : { ...rest },
  );
  return Boolean(payload.selector);
}

/** A guia é a que o rascunho abriu para ensinar. */
export const isTeachTab = (tabId: number) => draft?.teachTab === tabId;
