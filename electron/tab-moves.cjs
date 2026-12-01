// 5.3: guias que mudam de janela (destacar arrastando, soltar na barra de outra janela,
// mover a pilha). Regras puras: o main (electron/main.cjs) move os WebContentsView.

const MAX_MOVED_TABS = 100;
const STACK_COLORS = new Set([
  "grey",
  "blue",
  "red",
  "yellow",
  "green",
  "pink",
  "purple",
  "cyan",
  "orange",
]);

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isPoint = (value) => isObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y);

/**
 * Pedido da casca: `ids` das guias desta janela, `tabs` (o estado de cada uma, validado de
 * novo pela casca que receber), `activeId`, `stack` (vão como pilha), `point` (tela) e
 * `all` (eram todas as guias da janela). null quando não serve.
 */
function validMoveRequest(payload, maxBytes) {
  if (!isObject(payload) || !Array.isArray(payload.ids) || !Array.isArray(payload.tabs)) {
    return null;
  }
  const { ids, tabs } = payload;
  if (!ids.length || ids.length > MAX_MOVED_TABS || ids.length !== tabs.length) return null;
  if (!ids.every(Number.isSafeInteger) || new Set(ids).size !== ids.length) return null;
  if (!tabs.every((tab) => isObject(tab) && Array.isArray(tab.history) && tab.history.length)) {
    return null;
  }
  let size = 0;
  try {
    size = JSON.stringify(tabs).length;
  } catch {
    return null;
  }
  if (size > maxBytes) return null;
  const stack =
    isObject(payload.stack) && typeof payload.stack.title === "string"
      ? {
          title: payload.stack.title.slice(0, 60),
          color: STACK_COLORS.has(payload.stack.color) ? payload.stack.color : "grey",
        }
      : null;
  return {
    ids,
    tabs,
    activeId: ids.includes(payload.activeId) ? payload.activeId : ids[0],
    stack,
    point: isPoint(payload.point)
      ? { x: Math.round(payload.point.x), y: Math.round(payload.point.y) }
      : null,
    all: payload.all === true,
  };
}

/**
 * Sessão inicial da janela nova: as guias ganham ids 1…n (os mesmos de `detachTabViews`),
 * sem grupo/workspace da janela antiga; vindo como pilha, voltam juntas numa pilha.
 */
function movedSession(request) {
  const tabs = request.tabs.map((tab, index) => {
    const { groupId: _group, workspaceId: _workspace, ...rest } = tab;
    return request.stack ? { ...rest, id: index + 1, groupId: 1 } : { ...rest, id: index + 1 };
  });
  return {
    tabs,
    activeId: request.ids.indexOf(request.activeId) + 1 || 1,
    ...(request.stack
      ? {
          groups: [
            { id: 1, title: request.stack.title, color: request.stack.color, kind: "stack" },
          ],
        }
      : {}),
  };
}

/** Janela nova onde a guia foi solta: o mesmo tamanho, com a barra sob o ponteiro. */
function boundsAtPoint(size, point) {
  const width = Number.isFinite(size?.width) ? size.width : 1200;
  const height = Number.isFinite(size?.height) ? size.height : 800;
  return { x: Math.round(point.x - 120), y: Math.round(point.y - 20), width, height };
}

function pointInBounds(point, bounds) {
  return (
    isPoint(point) &&
    isObject(bounds) &&
    point.x >= bounds.x &&
    point.y >= bounds.y &&
    point.x < bounds.x + bounds.width &&
    point.y < bounds.y + bounds.height
  );
}

module.exports = {
  MAX_MOVED_TABS,
  validMoveRequest,
  movedSession,
  boundsAtPoint,
  pointInBounds,
};
