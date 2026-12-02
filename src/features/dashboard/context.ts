// 5.4 Painel: o que a casca entrega aos widgets (dados e ações), sem passar por props.

import { createContext, useContext } from "react";

import type { PageNote, QuickLink } from "@/features/browser/types";

export type DashboardHost = {
  notes: Record<string, PageNote>;
  /** Cards do Discador (sites do widget "Sites"). */
  dial: QuickLink[];
  /** Abre um endereço ou texto na guia atual (como a barra de endereço). */
  openUrl: (value: string) => void;
  /** Abre a página da nota e o painel de notas ao lado. */
  openNote: (note: PageNote) => void;
  /** Flag focus_tools: sem ela os widgets do Foco mostram que o recurso está desligado. */
  focusEnabled: boolean;
};

const noop = () => {};

export const DashboardContext = createContext<DashboardHost>({
  notes: {},
  dial: [],
  openUrl: noop,
  openNote: noop,
  focusEnabled: true,
});

export const useDashboard = () => useContext(DashboardContext);
