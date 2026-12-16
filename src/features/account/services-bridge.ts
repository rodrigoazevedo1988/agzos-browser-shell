// Ponte dos Serviços Agzos (window.agzosServices, electron/preload.cjs). A casca só recebe
// dados de exibição: nunca a URL bruta, o token da conta nem a URL de pacote de extensão.

export type ServiceOpenMode = "pwa" | "tab" | "panel";

export type ServiceView = {
  slug: string;
  name: string;
  description: string;
  /** PNG em data: (recodificado no main), ou null. */
  icon: string | null;
  openMode: ServiceOpenMode;
  allowPanel: boolean;
  /** Fora do plano da conta (Premium). Sem endereço. */
  locked: boolean;
  hasExtension: boolean;
  installed: boolean;
};

export type ServiceNotice = {
  id: number;
  text: string;
  link?: string;
  placement: "conta" | "newtab";
};

export type ServicesList = {
  items: ServiceView[];
  notices: ServiceNotice[];
  /** Quando o catálogo foi confirmado pela última vez (ms), ou null. */
  fetchedAt: number | null;
  loggedIn: boolean;
};

export type ServicesResult = { ok: boolean; error?: string };

/** Resposta de open(): no modo painel o main devolve o painel que a casca deve abrir. */
export type ServicesOpenResult = ServicesResult & {
  panel?: { id: string; name: string; url: string; icon?: string | null };
  installable?: boolean;
};

export type ServicesBridge = {
  list(): Promise<ServicesList>;
  refresh(): Promise<ServicesResult & Partial<ServicesList>>;
  open(slug: string, mode?: ServiceOpenMode): Promise<ServicesOpenResult>;
  install(slug: string): Promise<ServicesResult & { viaTab?: boolean }>;
  installExtension(slug: string): Promise<ServicesResult>;
  onChange(callback: (list: ServicesList) => void): () => void;
};

/** A ponte do app para computador; null no preview web. */
export function servicesBridge(): ServicesBridge | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { agzosServices?: ServicesBridge }).agzosServices ?? null;
}
