// 5.4 Painel (Dashboard da página inicial): regras puras do layout. O layout é a lista de
// widgets na ordem do usuário, cada um com a largura em colunas (1 ou 2). Fica nas prefs
// (`prefs.dashboard`) e é validado na leitura (parsePrefs): ids desconhecidos somem, mas os
// reservados (`feeds`, `calendar`) ficam guardados até a líder registrar os widgets deles.

export type WidgetSize = 1 | 2;
export const WIDGET_SIZES: readonly WidgetSize[] = [1, 2];

export type DashboardItem = { id: string; size: WidgetSize };
export type DashboardLayout = DashboardItem[];

/** Página inicial: a discagem (atalhos) ou o Painel de widgets. */
export type HomeMode = "dial" | "dashboard";
export const HOME_MODES: readonly HomeMode[] = ["dial", "dashboard"];

/** Widgets que já vêm com o navegador (ver builtin.ts). */
export const BUILTIN_WIDGET_IDS = ["clock", "tasks", "notes", "sites", "focus"] as const;
/**
 * Reservados para o bloco F (feeds e agenda): a sessão líder registra depois do merge. Ficam
 * no layout salvo mesmo sem registro; a tela só mostra os registrados.
 */
export const RESERVED_WIDGET_IDS = ["feeds", "calendar"] as const;
export const KNOWN_WIDGET_IDS: readonly string[] = [...BUILTIN_WIDGET_IDS, ...RESERVED_WIDGET_IDS];

export const DASHBOARD_LIMIT = 24;

export const DEFAULT_DASHBOARD: DashboardLayout = [
  { id: "clock", size: 1 },
  { id: "tasks", size: 1 },
  { id: "notes", size: 1 },
  { id: "sites", size: 2 },
  { id: "focus", size: 1 },
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const isWidgetSize = (value: unknown): value is WidgetSize => value === 1 || value === 2;

export function parseHomeMode(value: unknown): HomeMode {
  return value === "dashboard" ? "dashboard" : "dial";
}

/**
 * Layout gravado → layout válido. Sem valor (perfil antigo) vale o padrão; uma lista vazia
 * fica vazia (o usuário tirou tudo). Itens repetidos ou de id desconhecido somem; tamanho
 * inválido vira 1.
 */
export function parseDashboard(
  value: unknown,
  known: readonly string[] = KNOWN_WIDGET_IDS,
): DashboardLayout {
  if (!Array.isArray(value)) return DEFAULT_DASHBOARD.map((item) => ({ ...item }));
  const allowed = new Set(known);
  const seen = new Set<string>();
  const layout: DashboardLayout = [];
  for (const item of value) {
    if (!isObject(item) || typeof item["id"] !== "string") continue;
    const id = item["id"];
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    layout.push({ id, size: isWidgetSize(item["size"]) ? item["size"] : 1 });
    if (layout.length >= DASHBOARD_LIMIT) break;
  }
  return layout;
}

/** Tamanho que vale para o widget: o pedido se ele aceita, senão o primeiro que ele aceita. */
export function fitSize(size: WidgetSize, allowed: readonly WidgetSize[]): WidgetSize {
  if (!allowed.length || allowed.includes(size)) return size;
  return allowed[0]!;
}

/** Adiciona no fim (ou na posição pedida); um id que já está no layout não repete. */
export function addWidget(
  layout: DashboardLayout,
  id: string,
  size: WidgetSize = 1,
  index = layout.length,
): DashboardLayout {
  if (!id || layout.some((item) => item.id === id) || layout.length >= DASHBOARD_LIMIT) {
    return layout;
  }
  const at = Math.max(0, Math.min(layout.length, Math.trunc(index)));
  const next = [...layout];
  next.splice(at, 0, { id, size });
  return next;
}

export function removeWidget(layout: DashboardLayout, id: string): DashboardLayout {
  return layout.some((item) => item.id === id) ? layout.filter((item) => item.id !== id) : layout;
}

/**
 * Leva o widget para a posição `index` da lista como ela é antes da mudança (igual ao
 * arrastar do Discador: soltar sobre o card N põe o widget no lugar dele). `index` além do
 * fim vai para o fim.
 */
export function moveWidget(layout: DashboardLayout, id: string, index: number): DashboardLayout {
  const from = layout.findIndex((item) => item.id === id);
  if (from < 0 || !Number.isFinite(index)) return layout;
  let to = Math.max(0, Math.min(layout.length, Math.trunc(index)));
  if (to > from) to -= 1;
  if (to === from) return layout;
  const next = [...layout];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

/**
 * Teclado: troca de lugar com o vizinho visível antes (-1) ou depois (1). Os itens que a tela
 * não mostra (reservados sem registro) não contam como vizinho; nas pontas não muda.
 */
export function stepWidget(
  layout: DashboardLayout,
  id: string,
  delta: -1 | 1,
  isVisible: (id: string) => boolean = () => true,
): DashboardLayout {
  const shown = layout.filter((item) => item.id === id || isVisible(item.id));
  const at = shown.findIndex((item) => item.id === id);
  const neighbor = at < 0 ? undefined : shown[at + delta];
  if (!neighbor) return layout;
  const target = layout.findIndex((item) => item.id === neighbor.id);
  return moveWidget(layout, id, delta < 0 ? target : target + 1);
}

export function resizeWidget(
  layout: DashboardLayout,
  id: string,
  size: WidgetSize,
  allowed: readonly WidgetSize[] = WIDGET_SIZES,
): DashboardLayout {
  if (!isWidgetSize(size) || !allowed.includes(size)) return layout;
  const current = layout.find((item) => item.id === id);
  if (!current || current.size === size) return layout;
  return layout.map((item) => (item.id === id ? { ...item, size } : item));
}

/** O outro tamanho aceito pelo widget (o botão de largura alterna); null se só há um. */
export function nextSize(size: WidgetSize, allowed: readonly WidgetSize[]): WidgetSize | null {
  const options = WIDGET_SIZES.filter((option) => allowed.includes(option));
  if (options.length < 2) return null;
  return options[(options.indexOf(size) + 1) % options.length] ?? null;
}

/** Itens que a tela mostra: só os de widgets registrados (os reservados esperam o registro). */
export function visibleItems(
  layout: DashboardLayout,
  isRegistered: (id: string) => boolean,
): DashboardLayout {
  return layout.filter((item) => isRegistered(item.id));
}

/** Widgets registrados que ainda não estão no layout ("Adicionar widget"), na ordem dada. */
export function missingWidgets(layout: DashboardLayout, registered: readonly string[]): string[] {
  const used = new Set(layout.map((item) => item.id));
  return registered.filter((id) => !used.has(id));
}
