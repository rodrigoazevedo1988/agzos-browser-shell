import type { GestureEvent } from "@/features/browser/desktop";
import { gestureAction, type GesturePrefs } from "./gestures";

/** O que a casca sabe fazer com um gesto (injetado para os testes). */
export type GestureDeps = {
  activeId: number;
  /** Histórico da guia ativa (vale para páginas internas também). */
  step: (delta: -1 | 1) => void;
  /** Histórico de outra guia (o outro pane da tela dividida). */
  navigate: (tabId: number, delta: -1 | 1) => void;
  zoom: (tabId: number, direction: 1 | -1) => void;
  panelZoom: (app: string, direction: 1 | -1) => void;
  panelNav: (app: string, action: "back" | "forward" | "reload") => void;
  /** Comando do registro (commands.ts) para a guia. */
  command: (id: string, tabId: number) => void;
  /** 5.3.0: cadeia de comandos (some quando a flag está desligada). */
  chain?: (id: string) => void;
};

const BUILTIN_COMMANDS: Record<string, string> = {
  reload: "tab.reload",
  "tab-new": "tab.new",
  "tab-close": "tab.close",
  "tab-next": "tab.next",
  "tab-previous": "tab.previous",
};

/** Gesto → ação, conforme as preferências e a superfície onde aconteceu. */
export function runGesture(event: GestureEvent, prefs: GesturePrefs, deps: GestureDeps) {
  const { surface } = event;
  if (event.gesture === "pinch") {
    if (!prefs.pinch.on) return false;
    const direction = event.direction === -1 ? -1 : 1;
    if (surface.kind === "panel") deps.panelZoom(surface.app, direction);
    else deps.zoom(surface.kind === "tab" ? surface.id : deps.activeId, direction);
    return true;
  }
  const action = gestureAction(prefs, event.gesture);
  if (!action || action === "zoom") return false;
  if (action.startsWith("chain:")) {
    if (!deps.chain) return false;
    deps.chain(action.slice(6));
    return true;
  }
  if (
    surface.kind === "panel" &&
    (action === "back" || action === "forward" || action === "reload")
  ) {
    deps.panelNav(surface.app, action);
    return true;
  }
  const tabId = surface.kind === "tab" ? surface.id : deps.activeId;
  if (action.startsWith("cmd:")) {
    // Comandos escolhidos valem para a guia onde o gesto aconteceu (ou a ativa).
    deps.command(action.slice(4), tabId);
    return true;
  }
  if (action === "back" || action === "forward") {
    const delta = action === "back" ? -1 : 1;
    if (tabId === deps.activeId) deps.step(delta);
    else deps.navigate(tabId, delta);
    return true;
  }
  const command = BUILTIN_COMMANDS[action];
  if (!command) return false;
  deps.command(command, tabId);
  return true;
}
