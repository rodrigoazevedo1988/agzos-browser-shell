/**
 * 5.3.0 (flag `command_chains`): cadeias de comandos (macros). Uma cadeia é uma lista de
 * comandos do registro (src/features/browser/commands.ts) com pausas entre eles. Só ids
 * conhecidos entram: nada de JavaScript, URL ou texto livre vira passo. Ficam em
 * `prefs.chains` (BrowserStore) e são disparadas por atalho, gesto, botão na barra ou pela
 * busca de comandos.
 */
import { cleanCombo } from "@/features/browser/feature-prefs";

export type ChainStep = { kind: "command"; id: string } | { kind: "wait"; ms: number };

export type CommandChain = {
  id: string;
  name: string;
  /** Emoji ou até dois caracteres. */
  icon: string;
  steps: ChainStep[];
  /** Combo no formato do main ("mod+alt+1"); "" sem atalho. */
  shortcut: string;
  /** Botão na barra de ferramentas. */
  toolbar: boolean;
};

export const CHAIN_LIMITS = {
  chains: 40,
  steps: 32,
  nameLength: 40,
  iconLength: 8,
  /** Pausa máxima de um passo "Esperar". */
  waitMax: 10_000,
} as const;

export const DEFAULT_CHAIN_ICON = "⚡";

/** Ícones sugeridos no editor (qualquer emoji curto vale). */
export const CHAIN_ICONS = ["⚡", "📖", "🪟", "🌐", "🧪", "🎬", "📌", "🔁", "🧭", "🛠️"];

const CHAIN_ID = /^[a-z0-9-]{1,40}$/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Conferência do id de comando (o registro de commands.ts, injetado). */
export type KnownCommand = (id: string) => boolean;

export function newChainId(random: () => number = Math.random): string {
  const part = () =>
    Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0");
  return `c-${part()}${part()}`;
}

export function clampWait(value: unknown): number {
  const ms = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(CHAIN_LIMITS.waitMax, Math.max(0, ms)));
}

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  // Sem caracteres de controle; espaços repetidos viram um.
  const visible = [...value.replace(/\s+/g, " ")].filter((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code >= 0x20 && code !== 0x7f;
  });
  return [...visible.join("").trim()].slice(0, max).join("");
}

export type ChainProblem = { step: number | null; text: string };

/** Passo do disco ou de um JSON importado; null quando não vale. */
export function parseStep(value: unknown, known: KnownCommand): ChainStep | null {
  if (!isObject(value)) return null;
  if (value["kind"] === "wait") return { kind: "wait", ms: clampWait(value["ms"]) };
  if (value["kind"] === "command" && typeof value["id"] === "string" && known(value["id"])) {
    return { kind: "command", id: value["id"] };
  }
  return null;
}

/**
 * Uma cadeia do disco ou importada. Passos inválidos somem (e viram problema); sem nenhum
 * comando válido, a cadeia inteira é recusada.
 */
export function parseChain(
  value: unknown,
  known: KnownCommand,
): { chain: CommandChain | null; problems: ChainProblem[] } {
  const problems: ChainProblem[] = [];
  if (!isObject(value))
    return { chain: null, problems: [{ step: null, text: "não é uma cadeia" }] };
  const name = cleanText(value["name"], CHAIN_LIMITS.nameLength);
  if (!name) problems.push({ step: null, text: "sem nome" });
  const rawSteps = Array.isArray(value["steps"]) ? value["steps"] : [];
  const steps: ChainStep[] = [];
  rawSteps.slice(0, CHAIN_LIMITS.steps).forEach((raw, index) => {
    const step = parseStep(raw, known);
    if (step) steps.push(step);
    else {
      const id = isObject(raw) && typeof raw["id"] === "string" ? raw["id"] : null;
      problems.push({
        step: index + 1,
        text: id ? `comando desconhecido "${id.slice(0, 64)}"` : "passo inválido",
      });
    }
  });
  if (rawSteps.length > CHAIN_LIMITS.steps) {
    problems.push({ step: null, text: `mais de ${CHAIN_LIMITS.steps} passos` });
  }
  if (!name || !steps.some((step) => step.kind === "command")) {
    if (name) problems.push({ step: null, text: "nenhum comando válido" });
    return { chain: null, problems };
  }
  const rawId = value["id"];
  const shortcut = cleanCombo(value["shortcut"] ?? "");
  const icon = cleanText(value["icon"], CHAIN_LIMITS.iconLength).replace(/[<>&"']/g, "");
  return {
    chain: {
      id: typeof rawId === "string" && CHAIN_ID.test(rawId) ? rawId : newChainId(),
      name,
      icon: icon || DEFAULT_CHAIN_ICON,
      steps,
      shortcut: shortcut ?? "",
      toolbar: value["toolbar"] === true,
    },
    problems,
  };
}

/** Lista do disco: ids repetidos ganham id novo; atalho repetido fica com a primeira. */
export function parseChains(value: unknown, known: KnownCommand): CommandChain[] {
  if (!Array.isArray(value)) return [];
  const result: CommandChain[] = [];
  const ids = new Set<string>();
  const combos = new Set<string>();
  for (const raw of value) {
    if (result.length >= CHAIN_LIMITS.chains) break;
    const { chain } = parseChain(raw, known);
    if (!chain) continue;
    if (ids.has(chain.id)) chain.id = newChainId();
    ids.add(chain.id);
    if (chain.shortcut && combos.has(chain.shortcut)) chain.shortcut = "";
    if (chain.shortcut) combos.add(chain.shortcut);
    result.push(chain);
  }
  return result;
}

const EXPORT_FORMAT = "agzos-command-chains";

/** JSON para exportar (só os campos da cadeia, sem nada do perfil). */
export function exportChains(chains: CommandChain[]): string {
  return JSON.stringify(
    {
      format: EXPORT_FORMAT,
      version: 1,
      chains: chains.map(({ id, name, icon, steps, shortcut, toolbar }) => ({
        id,
        name,
        icon,
        steps,
        shortcut,
        toolbar,
      })),
    },
    null,
    2,
  );
}

export type ImportResult = {
  chains: CommandChain[];
  added: number;
  problems: { chain: string; step: number | null; text: string }[];
  error: string | null;
};

/**
 * Importa um JSON exportado (ou só a lista). As importadas entram no fim com id novo (não
 * sobrescrevem as existentes); atalho que já está em uso fica vazio.
 */
export function importChains(
  text: string,
  existing: CommandChain[],
  known: KnownCommand,
  takenCombo: (combo: string) => boolean = () => false,
): ImportResult {
  const fail = (error: string): ImportResult => ({
    chains: existing,
    added: 0,
    problems: [],
    error,
  });
  if (text.length > 512 * 1024) return fail("Arquivo grande demais.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail("Não é um JSON válido.");
  }
  const list = Array.isArray(data)
    ? data
    : isObject(data) && data["format"] === EXPORT_FORMAT && Array.isArray(data["chains"])
      ? data["chains"]
      : null;
  if (!list) return fail("O JSON não tem cadeias de comandos do Agzos.");
  const chains = [...existing];
  const problems: ImportResult["problems"] = [];
  const combos = new Set(existing.map((chain) => chain.shortcut).filter(Boolean));
  let added = 0;
  for (const [index, raw] of list.entries()) {
    const label =
      isObject(raw) && typeof raw["name"] === "string"
        ? cleanText(raw["name"], CHAIN_LIMITS.nameLength) || `#${index + 1}`
        : `#${index + 1}`;
    if (chains.length >= CHAIN_LIMITS.chains) {
      problems.push({ chain: label, step: null, text: `limite de ${CHAIN_LIMITS.chains} cadeias` });
      break;
    }
    const { chain, problems: found } = parseChain(raw, known);
    problems.push(...found.map((problem) => ({ chain: label, ...problem })));
    if (!chain) continue;
    chain.id = newChainId();
    if (chain.shortcut && (combos.has(chain.shortcut) || takenCombo(chain.shortcut))) {
      problems.push({ chain: label, step: null, text: "atalho já em uso (ficou sem atalho)" });
      chain.shortcut = "";
    }
    if (chain.shortcut) combos.add(chain.shortcut);
    chains.push(chain);
    added += 1;
  }
  return { chains, added, problems, error: null };
}

/** Cadeia do combo apertado (null: nenhuma). */
export function chainOfCombo(chains: CommandChain[], combo: string): CommandChain | null {
  if (!combo) return null;
  return chains.find((chain) => chain.shortcut === combo) ?? null;
}

/** Combos das cadeias, para o main repassar com o foco na página (shortcuts:extra). */
export function chainCombos(chains: CommandChain[]): string[] {
  return chains.map((chain) => chain.shortcut).filter(Boolean);
}

/** Move o passo `from` para `to` (arrastar no editor). */
export function moveStep<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}
