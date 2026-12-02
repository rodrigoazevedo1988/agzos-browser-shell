import { describe, expect, it } from "vitest";

import { registerBuiltinWidgets } from "./builtin";
import { RESERVED_WIDGET_IDS } from "./layout";
import { widgetOf } from "./widgets";

describe("5.4 Painel: widgets do navegador", () => {
  it("registra Feeds e Agenda nos ids reservados ao bloco F", () => {
    registerBuiltinWidgets();
    for (const id of RESERVED_WIDGET_IDS) expect(widgetOf(id)).toBeDefined();
    expect(widgetOf("feeds")?.title).toBe("Feeds");
    expect(widgetOf("calendar")?.title).toBe("Agenda");
  });
});
