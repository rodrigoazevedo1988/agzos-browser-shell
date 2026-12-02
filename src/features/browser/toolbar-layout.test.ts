import { describe, expect, it } from "vitest";

import {
  TOOLBAR_ITEMS,
  defaultToolbarLayout,
  dropIndex,
  isDefaultToolbarLayout,
  moveToolbarItem,
  parseToolbarLayout,
  removeToolbarItem,
  removedOf,
  restoreToolbarItem,
  zoneAccepts,
  zoneOf,
} from "./toolbar-layout";

const allIds = (layout: ReturnType<typeof defaultToolbarLayout>) =>
  [...layout.start, ...layout.end, ...layout.side, ...layout.removed].sort();

describe("5.4 barras de ferramentas editáveis: layout", () => {
  it("o padrão tem cada botão uma vez (o Início nasce fora da barra)", () => {
    const layout = defaultToolbarLayout();
    expect(allIds(layout)).toEqual(TOOLBAR_ITEMS.map((item) => item.id).sort());
    expect(layout.start).toEqual(["back", "forward", "reload"]);
    expect(layout.side).toEqual(["control", "ports", "tools"]);
    expect(layout.removed).toEqual(["home"]);
    expect(isDefaultToolbarLayout(layout)).toBe(true);
  });

  it("sem nada salvo (ou lixo), volta ao padrão", () => {
    for (const raw of [undefined, null, 3, "x", [], { start: "back" }]) {
      expect(isDefaultToolbarLayout(parseToolbarLayout(raw)), String(raw)).toBe(true);
    }
  });

  it("descarta ids desconhecidos, repetidos e botões na barra errada", () => {
    const layout = parseToolbarLayout({
      start: ["reload", "bogus", "reload", "control", 7],
      end: ["ai", "back"],
      side: ["tools", "key"],
      removed: ["forward", "nope"],
    });
    expect(layout.start).toEqual(["reload"]);
    // "control" estava em start (barra errada): volta ao lugar padrão, na lateral.
    expect(layout.side[0]).toBe("control");
    expect(layout.side).toContain("tools");
    expect(layout.removed).toContain("forward");
    // A ordem salva fica; os que faltavam entram em volta dela.
    expect(layout.end.indexOf("back")).toBe(layout.end.indexOf("ai") + 1);
    expect(allIds(layout)).toEqual(TOOLBAR_ITEMS.map((item) => item.id).sort());
  });

  it("botão novo (que o perfil não conhecia) entra no lugar padrão, ao lado do vizinho", () => {
    // Layout salvo por uma versão sem "colors" nem "ports": eles entram onde nasceriam.
    const layout = parseToolbarLayout({
      start: ["back", "forward", "reload"],
      end: ["ai", "downloads", "privacy", "pip", "chains", "extensions", "key", "theme"],
      side: ["tools", "control"],
      removed: ["home"],
    });
    expect(layout.end).toEqual([
      "ai",
      "downloads",
      "colors",
      "privacy",
      "pip",
      "chains",
      "extensions",
      "key",
      "theme",
    ]);
    expect(layout.side).toEqual(["tools", "control", "ports"]);
  });

  it("removido pelo usuário continua removido; o Início só entra se o usuário puser", () => {
    const layout = parseToolbarLayout({
      start: ["back"],
      end: [],
      side: [],
      removed: ["forward", "reload", "privacy"],
    });
    expect(layout.removed).toEqual(
      expect.arrayContaining(["forward", "reload", "privacy", "home"]),
    );
    expect(layout.start).toEqual(["back"]);
  });

  it("mover reordena na zona, troca de zona e devolve removidos", () => {
    let layout = defaultToolbarLayout();
    layout = moveToolbarItem(layout, "back", "start", 3);
    expect(layout.start).toEqual(["forward", "reload", "back"]);
    layout = moveToolbarItem(layout, "reload", "end", 0);
    expect(layout.start).toEqual(["forward", "back"]);
    expect(layout.end[0]).toBe("reload");
    layout = moveToolbarItem(layout, "home", "start", 0);
    expect(layout.start[0]).toBe("home");
    expect(layout.removed).not.toContain("home");
    // Botão lateral não vai para a barra de endereço (e vice-versa).
    expect(moveToolbarItem(layout, "control", "end", 0)).toBe(layout);
    expect(moveToolbarItem(layout, "ai", "side", 0)).toBe(layout);
    expect(zoneAccepts("side", "tools")).toBe(true);
  });

  it("remover e restaurar", () => {
    let layout = removeToolbarItem(defaultToolbarLayout(), "key");
    expect(zoneOf(layout, "key")).toBeNull();
    expect(removedOf(layout, "address")).toEqual(["home", "key"]);
    expect(removedOf(layout, "side")).toEqual([]);
    layout = removeToolbarItem(layout, "ports");
    expect(removedOf(layout, "side")).toEqual(["ports"]);
    layout = restoreToolbarItem(layout, "key");
    expect(layout.end).toEqual(defaultToolbarLayout().end);
    layout = restoreToolbarItem(layout, "ports");
    expect(isDefaultToolbarLayout(layout)).toBe(true);
    // Remover o que já saiu não muda nada.
    expect(removeToolbarItem(layout, "home")).toBe(layout);
  });

  it("posição de soltura pelos centros dos botões", () => {
    expect(dropIndex([10, 40, 70], 0)).toBe(0);
    expect(dropIndex([10, 40, 70], 25)).toBe(1);
    expect(dropIndex([10, 40, 70], 90)).toBe(3);
    expect(dropIndex([], 5)).toBe(0);
  });
});
