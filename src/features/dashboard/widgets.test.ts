import { Rss } from "lucide-react";
import { lazy } from "react";
import { describe, expect, it } from "vitest";

import {
  defaultSizeOf,
  registerWidget,
  registeredWidgets,
  subscribeWidgets,
  widgetOf,
  widgetsVersion,
} from "./widgets";

const component = lazy(async () => ({ default: () => null }));

describe("5.4 Painel: registro de widgets", () => {
  it("registra, avisa quem escuta e substitui o mesmo id", () => {
    let calls = 0;
    const stop = subscribeWidgets(() => (calls += 1));
    const before = widgetsVersion();
    registerWidget({ id: "feeds", title: "Feeds", icon: Rss, component, sizes: [1, 2] });
    registerWidget({ id: "feeds", title: "Notícias", icon: Rss, component, sizes: [2] });
    stop();
    expect(calls).toBe(2);
    expect(widgetsVersion()).toBe(before + 2);
    expect(widgetOf("feeds")?.title).toBe("Notícias");
    expect(registeredWidgets().filter((widget) => widget.id === "feeds")).toHaveLength(1);
  });

  it("ignora widget sem id ou sem tamanho válido e calcula o tamanho padrão", () => {
    registerWidget({ id: "", title: "x", icon: Rss, component, sizes: [1] });
    registerWidget({ id: "calendar", title: "Agenda", icon: Rss, component, sizes: [3 as never] });
    expect(widgetOf("calendar")).toBeUndefined();
    const widget = { id: "w", title: "W", icon: Rss, component, sizes: [1, 2] as const };
    expect(defaultSizeOf({ ...widget, sizes: [1, 2] })).toBe(1);
    expect(defaultSizeOf({ ...widget, sizes: [1, 2], defaultSize: 2 })).toBe(2);
    expect(defaultSizeOf({ ...widget, sizes: [1], defaultSize: 2 })).toBe(1);
  });
});
