// Regras puras dos Serviços Agzos na casca: preferência, sugestões da barra de endereço,
// texto "Atualizado há X" e inicial do ícone. Sem React nem ponte.

export const MAX_PINNED_SERVICES = 20;
// Igual ao servidor e ao main: `svc-<slug>` sempre cabe no id do painel lateral (30).
const SLUG = /^[a-z0-9-]{2,26}$/;

export type ServicesShowIn = { menu: boolean; newtab: boolean; omnibox: boolean };
export type AgzosServicesPrefs = { pinned: string[]; showIn: ServicesShowIn };

export const DEFAULT_AGZOS_SERVICES: AgzosServicesPrefs = {
  pinned: [],
  showIn: { menu: true, newtab: true, omnibox: true },
};

export const validServiceSlug = (value: unknown): value is string =>
  typeof value === "string" && SLUG.test(value);

/** Preferência `agzosServices`: até 20 slugs válidos e sem repetição; destinos ligados por padrão. */
export function parseAgzosServices(value: unknown): AgzosServicesPrefs {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const pinned: string[] = [];
  if (Array.isArray(raw["pinned"])) {
    for (const slug of raw["pinned"]) {
      if (validServiceSlug(slug) && !pinned.includes(slug)) pinned.push(slug);
      if (pinned.length >= MAX_PINNED_SERVICES) break;
    }
  }
  const showRaw =
    raw["showIn"] && typeof raw["showIn"] === "object"
      ? (raw["showIn"] as Record<string, unknown>)
      : {};
  const flag = (key: keyof ServicesShowIn) => showRaw[key] !== false;
  return {
    pinned,
    showIn: { menu: flag("menu"), newtab: flag("newtab"), omnibox: flag("omnibox") },
  };
}

/** Fixa ou solta um serviço, respeitando o limite. */
export function togglePinned(prefs: AgzosServicesPrefs, slug: string): AgzosServicesPrefs {
  if (!validServiceSlug(slug)) return prefs;
  const pinned = prefs.pinned.includes(slug)
    ? prefs.pinned.filter((item) => item !== slug)
    : [...prefs.pinned, slug].slice(0, MAX_PINNED_SERVICES);
  return { ...prefs, pinned };
}

/** "Atualizado agora", "há 5 min", "há 3 h", "há 2 dias". */
export function updatedAgo(fetchedAt: number | null, now: number): string {
  if (fetchedAt === null) return "Ainda não atualizado";
  const minutes = Math.max(0, Math.floor((now - fetchedAt) / 60_000));
  if (minutes < 1) return "Atualizado agora";
  if (minutes < 60) return `Atualizado há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Atualizado há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `Atualizado há ${days} ${days === 1 ? "dia" : "dias"}`;
}

/** Inicial do nome, para o ícone ausente ou inválido. */
export function serviceInitial(name: string): string {
  const letter = [...name.trim()].find((char) => /\p{L}|\p{N}/u.test(char));
  return (letter ?? "?").toUpperCase();
}

/** Ícone aceito só se for PNG em data: (o main já recodifica). */
export const validServiceIcon = (icon: string | null | undefined): icon is string =>
  typeof icon === "string" && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(icon);

export type ServiceLite = {
  slug: string;
  name: string;
  icon: string | null;
  locked: boolean;
};

export const SERVICE_URL_PREFIX = "agzos-service:";

/** Slug de uma sugestão `agzos-service:<slug>`, ou null. */
export function serviceSlugOfUrl(url: string): string | null {
  if (!url.startsWith(SERVICE_URL_PREFIX)) return null;
  const slug = url.slice(SERVICE_URL_PREFIX.length);
  return validServiceSlug(slug) ? slug : null;
}

export type ServiceSuggestion = {
  kind: "service";
  title: string;
  url: string;
  detail: string;
  icon: string | null;
};

const MAX_SERVICE_SUGGESTIONS = 2;

/** "off" → "Abrir Agzos Office". Nunca com `showIn.omnibox` desligado; bloqueados ficam fora. */
export function serviceSuggestions(
  raw: string,
  services: ServiceLite[],
  showIn: ServicesShowIn,
): ServiceSuggestion[] {
  const input = raw.trim().toLowerCase();
  if (!showIn.omnibox || input.length < 2) return [];
  const terms = input.split(/\s+/).filter(Boolean);
  const scored: { score: number; service: ServiceLite }[] = [];
  for (const service of services) {
    if (service.locked) continue;
    const name = service.name.toLowerCase();
    const words = name.split(/\s+/);
    if (!terms.every((term) => name.includes(term) || service.slug.includes(term))) continue;
    const prefix = words.some((word) => word.startsWith(terms[0]!)) ? 1 : 0;
    scored.push({ score: prefix, service });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_SERVICE_SUGGESTIONS).map(({ service }) => ({
    kind: "service" as const,
    title: `Abrir ${service.name}`,
    url: `${SERVICE_URL_PREFIX}${service.slug}`,
    detail: "Serviço Agzos",
    icon: validServiceIcon(service.icon) ? service.icon : null,
  }));
}

// Seção da Conta pedida de fora (Configurações e menu › Gerenciar serviços). Vale com a página
// já aberta (ouvintes) e na próxima abertura (pendente).
let requestedSection: "services" | null = null;
const sectionListeners = new Set<() => void>();
export function requestAccountSection(section: "services") {
  requestedSection = section;
  for (const listener of [...sectionListeners]) listener();
}
export function takeRequestedSection(): "services" | null {
  const section = requestedSection;
  requestedSection = null;
  return section;
}
export function onSectionRequest(listener: () => void): () => void {
  sectionListeners.add(listener);
  return () => sectionListeners.delete(listener);
}

/** Painel `svc-<slug>` aberto que já não está entre os serviços da barra: tem que fechar. */
export function staleServicePanel(open: string | null, barIds: string[]): boolean {
  return open !== null && open.startsWith("svc-") && !barIds.includes(open);
}

/** Aviso depois de instalar: site com manifesto próprio só abre a guia (a instalação vem da barra). */
export function installDoneText(name: string, result: { viaTab?: boolean }): string {
  return result.viaTab
    ? "Abrimos o site. Use Instalar como app na barra de endereço."
    : `${name} instalado como app.`;
}
