// 5.4 Painel: widgets que vêm com o navegador. Os reservados `feeds` e `calendar` são
// registrados pela sessão líder depois do merge do bloco F (ver o topo de widgets.ts).

import { CalendarClock, CheckSquare, Globe, NotebookPen, Timer } from "lucide-react";
import { lazy } from "react";

import { registerWidget } from "./widgets";

let registered = false;

export function registerBuiltinWidgets(): void {
  if (registered) return;
  registered = true;
  registerWidget({
    id: "clock",
    title: "Relógio",
    icon: CalendarClock,
    component: lazy(() => import("./widgets/clock")),
    sizes: [1, 2],
  });
  registerWidget({
    id: "tasks",
    title: "Tarefas do Foco",
    icon: CheckSquare,
    component: lazy(() => import("./widgets/tasks")),
    sizes: [1, 2],
  });
  registerWidget({
    id: "notes",
    title: "Notas",
    icon: NotebookPen,
    component: lazy(() => import("./widgets/notes")),
    sizes: [1, 2],
  });
  registerWidget({
    id: "sites",
    title: "Sites",
    icon: Globe,
    component: lazy(() => import("./widgets/sites")),
    sizes: [1, 2],
    defaultSize: 2,
  });
  registerWidget({
    id: "focus",
    title: "Foco",
    icon: Timer,
    component: lazy(() => import("./widgets/focus")),
    sizes: [1],
  });
}
