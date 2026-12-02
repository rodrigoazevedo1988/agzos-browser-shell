// 5.4 Painel: registro de widgets da página inicial (flag `dashboard`).
//
// Como registrar um widget novo (ex.: os reservados `feeds` e `calendar`, que a sessão
// líder liga depois do merge do bloco F):
//
//   // src/features/dashboard/builtin.ts (ou um arquivo do recurso importado por ele)
//   import { Rss } from "lucide-react";
//   registerWidget({
//     id: "feeds",                 // RESERVED_WIDGET_IDS já aceita "feeds" e "calendar"
//     title: "Feeds",
//     icon: Rss,
//     component: lazy(() => import("./widgets/feeds")),
//     sizes: [1, 2],
//     defaultSize: 2,
//   });
//
//   // src/features/dashboard/widgets/feeds.tsx — export default, recebe WidgetProps
//   export default function FeedsWidget({ size }: WidgetProps) {
//     const { openUrl } = useDashboard();          // context.ts: abre links na guia
//     // latestFeedItems(size === 2 ? 8 : 4) de src/features/feeds/summary.ts
//     // (upcomingEvents(7) de src/features/calendar/summary.ts para "calendar").
//     // Renderizar só como elementos React; links só http(s) (isLinkableUrl).
//   }
//
// Um id fora de KNOWN_WIDGET_IDS (layout.ts) é descartado ao ler as prefs: um widget novo que
// não seja `feeds`/`calendar` precisa entrar em BUILTIN_WIDGET_IDS ou RESERVED_WIDGET_IDS.
// O componente é lazy (fica fora do pedaço principal da casca) e a view põe um <Suspense>
// por widget. Registrar o mesmo id de novo substitui o anterior.

import type { LucideIcon } from "lucide-react";
import type { ComponentType, LazyExoticComponent } from "react";

import { WIDGET_SIZES, type WidgetSize } from "./layout";

export type { WidgetSize } from "./layout";

export type WidgetProps = {
  /** Largura atual em colunas. */
  size: WidgetSize;
};

export type DashboardWidget = {
  id: string;
  title: string;
  icon: LucideIcon;
  component: LazyExoticComponent<ComponentType<WidgetProps>>;
  /** Larguras aceitas (1 e/ou 2 colunas). */
  sizes: readonly WidgetSize[];
  /** Largura ao adicionar (padrão: a primeira de `sizes`). */
  defaultSize?: WidgetSize;
};

const registry = new Map<string, DashboardWidget>();
const listeners = new Set<() => void>();
let version = 0;

export function registerWidget(widget: DashboardWidget): void {
  const sizes = widget.sizes.filter((size) => WIDGET_SIZES.includes(size));
  if (!widget.id || !sizes.length) return;
  registry.set(widget.id, { ...widget, sizes });
  version += 1;
  for (const listener of listeners) listener();
}

export function widgetOf(id: string): DashboardWidget | undefined {
  return registry.get(id);
}

/** Widgets registrados, na ordem de registro. */
export function registeredWidgets(): DashboardWidget[] {
  return [...registry.values()];
}

export function defaultSizeOf(widget: DashboardWidget): WidgetSize {
  return widget.defaultSize && widget.sizes.includes(widget.defaultSize)
    ? widget.defaultSize
    : widget.sizes[0]!;
}

/** Para a view re-renderizar quando um widget é registrado depois (useSyncExternalStore). */
export function subscribeWidgets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function widgetsVersion(): number {
  return version;
}
