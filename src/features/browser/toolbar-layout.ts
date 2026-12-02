/**
 * 5.4 (flag toolbar_editor): barras de ferramentas editáveis. Regras puras do layout dos
 * botões da barra de endereço (antes e depois da omnibox) e da barra lateral (os botões
 * fixos do topo). Fica em `prefs.toolbarLayout` (BrowserStore) e é validado na leitura:
 * ids desconhecidos somem e botões novos de versões futuras entram no lugar padrão.
 */

/** Onde um botão pode ficar: antes da omnibox, depois dela, ou na barra lateral. */
export type ToolbarZone = "start" | "end" | "side";

export const TOOLBAR_ZONES: readonly ToolbarZone[] = ["start", "end", "side"];

export type ToolbarItemId =
  | "back"
  | "forward"
  | "reload"
  | "home"
  | "privacy"
  | "pip"
  | "downloads"
  | "colors"
  | "chains"
  | "extensions"
  | "key"
  | "theme"
  | "ai"
  | "control"
  | "ports"
  | "tools";

export type ToolbarItem = {
  id: ToolbarItemId;
  label: string;
  /** Barra do botão: os da barra de endereço vão para start/end; os laterais, só side. */
  bar: "address" | "side";
};

/** Todos os botões editáveis, na ordem em que aparecem no layout padrão. */
export const TOOLBAR_ITEMS: readonly ToolbarItem[] = [
  { id: "back", label: "Voltar", bar: "address" },
  { id: "forward", label: "Avançar", bar: "address" },
  { id: "reload", label: "Recarregar", bar: "address" },
  { id: "home", label: "Página inicial", bar: "address" },
  { id: "privacy", label: "Rastreadores bloqueados", bar: "address" },
  { id: "pip", label: "Picture-in-picture", bar: "address" },
  { id: "downloads", label: "Downloads", bar: "address" },
  { id: "colors", label: "ColorTools", bar: "address" },
  { id: "chains", label: "Cadeias de comandos", bar: "address" },
  { id: "extensions", label: "Extensões", bar: "address" },
  { id: "key", label: "Agzos Key", bar: "address" },
  { id: "theme", label: "Tema claro/escuro", bar: "address" },
  { id: "ai", label: "Agzos AI", bar: "address" },
  { id: "control", label: "GX Control", bar: "side" },
  { id: "ports", label: "Portas em uso", bar: "side" },
  { id: "tools", label: "Ferramentas", bar: "side" },
];

export type ToolbarLayout = {
  start: ToolbarItemId[];
  end: ToolbarItemId[];
  side: ToolbarItemId[];
  /** Tirados pelo usuário: não voltam sozinhos (só por "Restaurar padrão" ou arrastando). */
  removed: ToolbarItemId[];
};

const DEFAULT_ZONES: Record<ToolbarZone, readonly ToolbarItemId[]> = {
  start: ["back", "forward", "reload"],
  end: ["privacy", "pip", "downloads", "colors", "chains", "extensions", "key", "theme", "ai"],
  side: ["control", "ports", "tools"],
};

/**
 * Botões que existem mas não nascem na barra (o usuário põe pelo editor). Ficam em
 * `removed` no padrão, então não entram sozinhos como "botão novo".
 */
const DEFAULT_REMOVED: readonly ToolbarItemId[] = ["home"];

const ITEM_IDS = new Set<string>(TOOLBAR_ITEMS.map((item) => item.id));

export function isToolbarItemId(value: unknown): value is ToolbarItemId {
  return typeof value === "string" && ITEM_IDS.has(value);
}

export function toolbarItem(id: ToolbarItemId): ToolbarItem {
  return TOOLBAR_ITEMS.find((item) => item.id === id)!;
}

export type AddressItemId = Exclude<ToolbarItemId, "control" | "ports" | "tools">;

/** Botão da barra de endereço (não da lateral). */
export function isAddressItem(id: ToolbarItemId): id is AddressItemId {
  return toolbarItem(id).bar === "address";
}

/** O botão pode ficar nesta zona? */
export function zoneAccepts(zone: ToolbarZone, id: ToolbarItemId): boolean {
  const bar = toolbarItem(id).bar;
  return zone === "side" ? bar === "side" : bar === "address";
}

/** Zona do botão no layout padrão (onde ele volta ao ser restaurado). */
export function defaultZoneOf(id: ToolbarItemId): ToolbarZone {
  for (const zone of TOOLBAR_ZONES) if (DEFAULT_ZONES[zone].includes(id)) return zone;
  return toolbarItem(id).bar === "side" ? "side" : "end";
}

export function defaultToolbarLayout(): ToolbarLayout {
  return {
    start: [...DEFAULT_ZONES.start],
    end: [...DEFAULT_ZONES.end],
    side: [...DEFAULT_ZONES.side],
    removed: [...DEFAULT_REMOVED],
  };
}

/** Zona onde o botão está agora (null: removido ou ausente). */
export function zoneOf(layout: ToolbarLayout, id: ToolbarItemId): ToolbarZone | null {
  for (const zone of TOOLBAR_ZONES) if (layout[zone].includes(id)) return zone;
  return null;
}

function without(layout: ToolbarLayout, id: ToolbarItemId): ToolbarLayout {
  return {
    start: layout.start.filter((item) => item !== id),
    end: layout.end.filter((item) => item !== id),
    side: layout.side.filter((item) => item !== id),
    removed: layout.removed.filter((item) => item !== id),
  };
}

/**
 * Lugar padrão de um botão num layout qualquer: na zona padrão, logo depois do vizinho
 * anterior (na ordem padrão) que estiver lá; sem nenhum, antes do próximo; senão no fim.
 */
function defaultIndex(list: readonly ToolbarItemId[], id: ToolbarItemId, zone: ToolbarZone) {
  const order: readonly ToolbarItemId[] = DEFAULT_ZONES[zone].includes(id)
    ? DEFAULT_ZONES[zone]
    : TOOLBAR_ITEMS.map((item) => item.id);
  const at = order.indexOf(id);
  for (let index = at - 1; index >= 0; index -= 1) {
    const found = list.indexOf(order[index]!);
    if (found >= 0) return found + 1;
  }
  for (let index = at + 1; index < order.length; index += 1) {
    const found = list.indexOf(order[index]!);
    if (found >= 0) return found;
  }
  return list.length;
}

function insertAtDefault(layout: ToolbarLayout, id: ToolbarItemId): ToolbarLayout {
  const zone = defaultZoneOf(id);
  const list = [...layout[zone]];
  list.splice(defaultIndex(list, id, zone), 0, id);
  return { ...layout, [zone]: list };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Lê o layout salvo: só ids conhecidos, cada um uma vez e numa zona que aceita o botão.
 * Botão que o perfil não conhece (de uma versão mais nova do app) entra no lugar padrão.
 */
export function parseToolbarLayout(value: unknown): ToolbarLayout {
  if (!isObject(value)) return defaultToolbarLayout();
  const seen = new Set<ToolbarItemId>();
  const listOf = (raw: unknown, accept: (id: ToolbarItemId) => boolean) => {
    const out: ToolbarItemId[] = [];
    if (!Array.isArray(raw)) return out;
    for (const item of raw) {
      if (!isToolbarItemId(item) || seen.has(item) || !accept(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  };
  let layout: ToolbarLayout = {
    start: listOf(value["start"], (id) => zoneAccepts("start", id)),
    end: listOf(value["end"], (id) => zoneAccepts("end", id)),
    side: listOf(value["side"], (id) => zoneAccepts("side", id)),
    removed: listOf(value["removed"], () => true),
  };
  for (const item of TOOLBAR_ITEMS) {
    if (seen.has(item.id)) continue;
    // Botão que nasce fora da barra continua fora; o resto entra no lugar padrão.
    layout = DEFAULT_REMOVED.includes(item.id)
      ? { ...layout, removed: [...layout.removed, item.id] }
      : insertAtDefault(layout, item.id);
  }
  return layout;
}

/** Move (ou devolve, se estava removido) o botão para a zona, na posição pedida. */
export function moveToolbarItem(
  layout: ToolbarLayout,
  id: ToolbarItemId,
  zone: ToolbarZone,
  index: number,
): ToolbarLayout {
  if (!zoneAccepts(zone, id)) return layout;
  const before = layout[zone].indexOf(id);
  const next = without(layout, id);
  const list = [...next[zone]];
  // Arrastar para a direita dentro da mesma zona: o índice contava o próprio botão.
  const target = before >= 0 && before < index ? index - 1 : index;
  list.splice(Math.max(0, Math.min(list.length, Math.round(target))), 0, id);
  return { ...next, [zone]: list };
}

/** Tira o botão da barra (fica em `removed` até ser posto de volta). */
export function removeToolbarItem(layout: ToolbarLayout, id: ToolbarItemId): ToolbarLayout {
  if (zoneOf(layout, id) === null) return layout;
  const next = without(layout, id);
  return { ...next, removed: [...next.removed, id] };
}

/** Põe de volta no lugar padrão um botão removido. */
export function restoreToolbarItem(layout: ToolbarLayout, id: ToolbarItemId): ToolbarLayout {
  if (zoneOf(layout, id) !== null) return layout;
  return insertAtDefault(without(layout, id), id);
}

export function sameToolbarLayout(a: ToolbarLayout, b: ToolbarLayout): boolean {
  return (
    TOOLBAR_ZONES.every((zone) => a[zone].join() === b[zone].join()) &&
    [...a.removed].sort().join() === [...b.removed].sort().join()
  );
}

export function isDefaultToolbarLayout(layout: ToolbarLayout): boolean {
  return sameToolbarLayout(layout, defaultToolbarLayout());
}

/** Botões removidos de uma barra (para a lista "Adicionar" do editor). */
export function removedOf(layout: ToolbarLayout, bar: ToolbarItem["bar"]): ToolbarItemId[] {
  return layout.removed.filter((id) => toolbarItem(id).bar === bar);
}

/**
 * Posição de soltura numa zona a partir das bordas dos botões dela (x ou y do centro de
 * cada um): antes do primeiro centro que passa do ponteiro.
 */
export function dropIndex(centers: readonly number[], pointer: number): number {
  const at = centers.findIndex((center) => pointer < center);
  return at < 0 ? centers.length : at;
}
