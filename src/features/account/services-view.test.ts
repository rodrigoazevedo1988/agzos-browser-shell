import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { installDoneText } from "./services-model";
import { ServicesGrid, type ServicesUi } from "./services-view";

const ui = (items: unknown[], fetchedAt: number | null): ServicesUi =>
  ({
    bridge: null,
    enabled: true,
    list: { items, notices: [], fetchedAt, loggedIn: true },
    failed: false,
    pinned: [],
    onPin: () => {},
    onOpen: async () => ({ ok: true }),
    onReload: async () => {},
    onOpenLink: () => {},
  }) as unknown as ServicesUi;

const render = (value: ServicesUi) =>
  renderToStaticMarkup(
    createElement(ServicesGrid, { ui: value, onPremium: () => {}, notify: () => {} }),
  );

describe("ServicesGrid vazio", () => {
  it("catálogo válido sem itens mostra estado neutro, sem erro", () => {
    const html = render(ui([], 1000));
    expect(html).toContain("Nenhum serviço disponível agora.");
    expect(html).not.toContain("Não foi possível carregar");
  });
  it("sem catálogo ainda (fetchedAt nulo) segue como erro", () => {
    expect(render(ui([], null))).toContain("Não foi possível carregar os serviços agora.");
  });
});

describe("installDoneText", () => {
  it("viaTab tem aviso próprio", () => {
    expect(installDoneText("Flix", { viaTab: true })).toBe(
      "Abrimos o site. Use Instalar como app na barra de endereço.",
    );
    expect(installDoneText("Flix", {})).toBe("Flix instalado como app.");
  });
});
