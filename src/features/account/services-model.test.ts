import { describe, expect, it } from "vitest";

import { buildSuggestions } from "@/features/browser/omnibox-suggest";
import type { HistoryUrl } from "@/features/browser/types";

import {
  onSectionRequest,
  parseAgzosServices,
  requestAccountSection,
  staleServicePanel,
  takeRequestedSection,
  serviceInitial,
  serviceSlugOfUrl,
  serviceSuggestions,
  togglePinned,
  updatedAgo,
  type ServiceLite,
} from "./services-model";

const ALL = { menu: true, newtab: true, omnibox: true };
const services: ServiceLite[] = [
  { slug: "office", name: "Agzos Office", icon: null, locked: false },
  { slug: "flix", name: "Agzos Flix", icon: null, locked: false },
  { slug: "premium-x", name: "Agzos Offline", icon: null, locked: true },
];

describe("parseAgzosServices", () => {
  it("usa os padrões com valor ausente ou inválido", () => {
    for (const value of [undefined, null, 3, "x", []]) {
      expect(parseAgzosServices(value)).toEqual({ pinned: [], showIn: ALL });
    }
  });
  it("só aceita slugs válidos, sem repetição, até 20", () => {
    const pinned = ["office", "office", "Bad Slug", 7, "x", "a".repeat(27), "flix"];
    expect(parseAgzosServices({ pinned }).pinned).toEqual(["office", "flix"]);
    const many = Array.from({ length: 30 }, (_, index) => `s${index}`);
    expect(parseAgzosServices({ pinned: many }).pinned).toHaveLength(20);
  });
  it("showIn só desliga com false explícito", () => {
    expect(parseAgzosServices({ showIn: { menu: false, newtab: 0 } }).showIn).toEqual({
      menu: false,
      newtab: true,
      omnibox: true,
    });
  });
  it("fixa e solta", () => {
    const base = parseAgzosServices({});
    const pinned = togglePinned(base, "office");
    expect(pinned.pinned).toEqual(["office"]);
    expect(togglePinned(pinned, "office").pinned).toEqual([]);
    expect(togglePinned(base, "../x")).toBe(base);
  });
});

describe("sugestões de serviço", () => {
  const history: HistoryUrl[] = [
    {
      url: "https://office.example.com/",
      title: "Office antigo",
      icon: null,
      visitCount: 20,
      lastVisit: Date.now(),
    } as HistoryUrl,
  ];
  const base = {
    input: "off",
    engine: "duckduckgo" as const,
    history,
    bookmarks: [],
    tabs: [],
    remote: [],
    now: Date.now(),
  };

  it("“off” sugere Abrir Agzos Office acima do histórico", () => {
    const list = buildSuggestions({ ...base, services, serviceShowIn: ALL });
    const service = list.findIndex((item) => item.kind === "service");
    const hist = list.findIndex((item) => item.kind === "history");
    expect(list[service]!.title).toBe("Abrir Agzos Office");
    expect(serviceSlugOfUrl(list[service]!.url)).toBe("office");
    expect(service).toBeGreaterThanOrEqual(0);
    expect(service).toBeLessThan(hist);
  });
  it("nunca com showIn.omnibox desligado, nem para bloqueado", () => {
    expect(serviceSuggestions("off", services, { ...ALL, omnibox: false })).toEqual([]);
    expect(serviceSuggestions("offl", services, ALL)).toEqual([]);
    const list = buildSuggestions({ ...base, services, serviceShowIn: { ...ALL, omnibox: false } });
    expect(list.some((item) => item.kind === "service")).toBe(false);
  });
  it("sem serviços, a lista é a de sempre", () => {
    expect(buildSuggestions(base).some((item) => item.kind === "service")).toBe(false);
  });
  it("só entende agzos-service:<slug>", () => {
    expect(serviceSlugOfUrl("https://x.com")).toBeNull();
    expect(serviceSlugOfUrl("agzos-service:BAD!")).toBeNull();
  });
});

describe("textos", () => {
  const now = 10_000_000_000;
  it("Atualizado há X", () => {
    expect(updatedAgo(null, now)).toBe("Ainda não atualizado");
    expect(updatedAgo(now - 20_000, now)).toBe("Atualizado agora");
    expect(updatedAgo(now - 5 * 60_000, now)).toBe("Atualizado há 5 min");
    expect(updatedAgo(now - 3 * 3_600_000, now)).toBe("Atualizado há 3 h");
    expect(updatedAgo(now - 86_400_000, now)).toBe("Atualizado há 1 dia");
    expect(updatedAgo(now - 3 * 86_400_000, now)).toBe("Atualizado há 3 dias");
  });
  it("inicial do ícone", () => {
    expect(serviceInitial("agzos Office")).toBe("A");
    expect(serviceInitial("  ")).toBe("?");
    expect(serviceInitial("🙂 Flix")).toBe("F");
  });
});

describe("slug e pedidos", () => {
  it("slug de 2 a 26 caracteres", () => {
    expect(
      parseAgzosServices({ pinned: ["ab", "a".repeat(26), "a".repeat(27), "a"] }).pinned,
    ).toEqual(["ab", "a".repeat(26)]);
  });
  it("pedido de seção avisa quem ouve e fica pendente", () => {
    let calls = 0;
    const off = onSectionRequest(() => calls++);
    requestAccountSection("services");
    expect(calls).toBe(1);
    expect(takeRequestedSection()).toBe("services");
    expect(takeRequestedSection()).toBeNull();
    off();
    requestAccountSection("services");
    expect(calls).toBe(1);
    takeRequestedSection();
  });
  it("painel de serviço fora da barra é velho", () => {
    expect(staleServicePanel("svc-office", [])).toBe(true);
    expect(staleServicePanel("svc-office", ["svc-office"])).toBe(false);
    expect(staleServicePanel("whatsapp", [])).toBe(false);
    expect(staleServicePanel(null, [])).toBe(false);
  });
});
