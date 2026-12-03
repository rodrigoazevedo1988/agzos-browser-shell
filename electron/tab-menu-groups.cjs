// 5.5 (flags tab_groups_v2 e tab_rename): a parte de grupos e de renomear do menu nativo da
// guia, como no Comet. Regras puras: devolve descritores ({ id, label, accelerator, enabled,
// submenu } ou { type: "separator" }) que o main transforma em itens de Menu. Os textos
// vindos da casca (nomes de grupo) chegam já cortados por `menuText` no main.

const MAX_GROUPS = 30;
const COMBO = /^(?:(?:mod|alt|shift)\+){1,3}[a-z0-9]$/;

/** "alt+shift+c" → "Alt+Shift+C" (accelerator do Electron); combo inválido → undefined. */
function acceleratorOf(combo) {
  if (typeof combo !== "string" || !COMBO.test(combo)) return undefined;
  return combo
    .split("+")
    .map((part) =>
      part === "mod"
        ? "CmdOrCtrl"
        : part === "alt"
          ? "Alt"
          : part === "shift"
            ? "Shift"
            : part.toUpperCase(),
    )
    .join("+");
}

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? Math.min(value, 500) : 1);

/** "Fixar"/"Desfixar", ou "Fixar 3 guias" com várias guias marcadas. */
function pinLabel(context, flags) {
  const verb = context.pinned ? "Desfixar" : "Fixar";
  const selection = flags.tab_groups_v2 ? count(context.selection) : 1;
  return selection > 1 ? `${verb} ${selection} guias` : verb;
}

/**
 * Itens de grupo (v2) e de renomear. `groups`: [{ id, title }] já com o título limpo;
 * `label(title)` dá o texto do grupo sem nome.
 */
function groupMenuItems(context, flags, label = (title) => title || "Grupo sem nome") {
  const items = [];
  const selection = count(context.selection);
  const groups = Array.isArray(context.groups) ? context.groups.slice(0, MAX_GROUPS) : [];
  const inGroup = Number.isSafeInteger(context.groupId);
  const shortcuts =
    context.groupShortcuts && typeof context.groupShortcuts === "object"
      ? context.groupShortcuts
      : {};
  if (flags.tab_groups_v2) {
    const others = groups.filter(
      (group) => group && Number.isSafeInteger(group.id) && group.id !== context.groupId,
    );
    items.push({
      label: selection > 1 ? `Adicionar ${selection} guias ao grupo` : "Adicionar guia ao grupo",
      submenu: [
        { id: "group.new", label: "Novo grupo", accelerator: "CmdOrCtrl+Shift+G" },
        ...(others.length ? [{ type: "separator" }] : []),
        ...others.map((group) => ({
          id: `group.add:${group.id}`,
          label: label(typeof group.title === "string" ? group.title : ""),
        })),
      ],
    });
    if (inGroup) {
      items.push(
        { id: "group.leave", label: "Remover do grupo" },
        {
          id: "group.new-tab",
          label: "Nova guia no grupo",
          accelerator: acceleratorOf(shortcuts["group.new-tab"]),
        },
        {
          id: "group.close",
          label: "Fechar grupo",
          accelerator: acceleratorOf(shortcuts["group.close"]),
        },
      );
    }
    if (selection > 1) {
      const limit = flags.tab_tiling === false ? 2 : 9;
      items.push({
        id: "tabs.split-selection",
        label: "Abrir em tela dividida",
        enabled: selection <= limit,
      });
    }
  }
  if (flags.tab_rename) {
    if (items.length) items.push({ type: "separator" });
    items.push({ id: "tab.rename", label: "Renomear guia" });
    if (context.customTitle === true) {
      items.push({ id: "tab.restore-title", label: "Restaurar nome do site" });
    }
  }
  // Sem undefined no descritor (o Menu do Electron reclama de chaves com undefined).
  return items.map(clean);
}

function clean(item) {
  const next = {};
  for (const [key, value] of Object.entries(item)) {
    if (value === undefined) continue;
    next[key] = key === "submenu" ? value.map(clean) : value;
  }
  return next;
}

module.exports = { groupMenuItems, pinLabel, acceleratorOf };
