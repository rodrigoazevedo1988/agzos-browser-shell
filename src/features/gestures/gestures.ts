/**
 * Gestos (4.0): trackpad (deslizar com dois dedos, pinça), botões laterais do mouse e
 * gestos desenhados com o botão direito segurado. A detecção roda nas páginas
 * (electron/page-preload.cjs) e na casca; o mapa gesto → ação mora nas preferências.
 * 5.3.0: rocker (um botão segurado + clique no outro), roda com o botão direito segurado,
 * Alt + arrastar no lugar do botão direito, e qualquer comando ou cadeia como ação.
 */
export type GestureId =
  | "swipe-right"
  | "swipe-left"
  | "pinch"
  | "mouse-back"
  | "mouse-forward"
  | "draw-left"
  | "draw-right"
  | "draw-up-down"
  | "draw-down"
  | "draw-down-right"
  | "rocker-left"
  | "rocker-right"
  | "wheel-up"
  | "wheel-down"
  | "alt-draw";

/** Ações prontas dos gestos. */
export type BuiltinGestureAction =
  | "back"
  | "forward"
  | "reload"
  | "tab-new"
  | "tab-close"
  | "tab-next"
  | "tab-previous"
  | "zoom"
  | "none";

/**
 * Ação de um gesto: uma das prontas, um comando do registro (`cmd:tab.duplicate`) ou uma
 * cadeia de comandos (`chain:<id>`). O id do comando é conferido no registro ao carregar.
 */
export type GestureAction = BuiltinGestureAction | `cmd:${string}` | `chain:${string}`;

export type GestureSetting = { on: boolean; action: GestureAction };
export type GesturePrefs = Record<GestureId, GestureSetting>;

/** Ações que dá para escolher nos gestos de navegação (a pinça só faz zoom). */
export const NAV_ACTIONS: BuiltinGestureAction[] = [
  "back",
  "forward",
  "reload",
  "tab-new",
  "tab-close",
  "tab-next",
  "tab-previous",
  "none",
];

export const ACTION_LABELS: Record<BuiltinGestureAction, string> = {
  back: "Voltar",
  forward: "Avançar",
  reload: "Recarregar",
  "tab-new": "Nova guia",
  "tab-close": "Fechar guia",
  "tab-next": "Próxima guia",
  "tab-previous": "Guia anterior",
  zoom: "Zoom",
  none: "Nada",
};

const COMMAND_ACTION = /^cmd:[a-z0-9][a-z0-9.-]{0,63}$/;
const CHAIN_ACTION = /^chain:[a-z0-9-]{1,40}$/;

/** Ação no formato certo (o id do comando ou da cadeia ainda pode não existir). */
export function isGestureAction(value: unknown): value is GestureAction {
  return (
    typeof value === "string" &&
    ((NAV_ACTIONS as string[]).includes(value) ||
      COMMAND_ACTION.test(value) ||
      CHAIN_ACTION.test(value))
  );
}

/** Quem confere se o comando ou a cadeia de uma ação existem (snapshot e Configurações). */
export type GestureActionCheck = {
  command: (id: string) => boolean;
  chain?: (id: string) => boolean;
};

export const GESTURES: {
  id: GestureId;
  label: string;
  hint: string;
  /** Ação fixa (a pinça só faz zoom). */
  fixed?: boolean;
  /** Só liga/desliga um modo (Alt + arrastar usa as ações dos traços). */
  toggle?: boolean;
}[] = [
  {
    id: "swipe-right",
    label: "Deslizar dois dedos para a direita",
    hint: "Trackpad do macOS e do Windows",
  },
  {
    id: "swipe-left",
    label: "Deslizar dois dedos para a esquerda",
    hint: "Trackpad do macOS e do Windows",
  },
  {
    id: "pinch",
    label: "Pinça",
    hint: "Zoom da página ou do painel sob o cursor",
    fixed: true,
  },
  { id: "mouse-back", label: "Botão lateral de trás do mouse", hint: "XButton1" },
  { id: "mouse-forward", label: "Botão lateral da frente do mouse", hint: "XButton2" },
  { id: "draw-left", label: "Botão direito + arrastar ←", hint: "Gesto desenhado" },
  { id: "draw-right", label: "Botão direito + arrastar →", hint: "Gesto desenhado" },
  { id: "draw-up-down", label: "Botão direito + arrastar ↑↓", hint: "Gesto desenhado" },
  { id: "draw-down", label: "Botão direito + arrastar ↓", hint: "Gesto desenhado" },
  { id: "draw-down-right", label: "Botão direito + arrastar ↓→", hint: "Gesto desenhado" },
  {
    id: "rocker-left",
    label: "Segurar o direito + clicar o esquerdo",
    hint: "Rocker gesture (o clique esquerdo não chega à página)",
  },
  {
    id: "rocker-right",
    label: "Segurar o esquerdo + clicar o direito",
    hint: "Rocker gesture (o menu de contexto não abre)",
  },
  { id: "wheel-up", label: "Botão direito + roda para cima", hint: "Uma ação por passo da roda" },
  {
    id: "wheel-down",
    label: "Botão direito + roda para baixo",
    hint: "Uma ação por passo da roda",
  },
  {
    id: "alt-draw",
    label: "Alt + arrastar desenha os gestos",
    hint: "No lugar do botão direito, com as mesmas ações; no Linux o gerenciador de janelas pode ficar com o Alt + arrastar",
    toggle: true,
  },
];

/**
 * Como no Chrome e no Safari: os dedos para a direita voltam (a página anterior "entra"
 * pela esquerda). Dá para inverter nas Configurações.
 */
export const DEFAULT_GESTURES: GesturePrefs = {
  "swipe-right": { on: true, action: "back" },
  "swipe-left": { on: true, action: "forward" },
  pinch: { on: true, action: "zoom" },
  "mouse-back": { on: true, action: "back" },
  "mouse-forward": { on: true, action: "forward" },
  "draw-left": { on: true, action: "back" },
  "draw-right": { on: true, action: "forward" },
  "draw-up-down": { on: true, action: "reload" },
  "draw-down": { on: true, action: "tab-new" },
  "draw-down-right": { on: true, action: "tab-close" },
  // 5.3.0: desligados de início (apertar os dois botões ou rolar com o direito segurado
  // é comum em jogos e editores; quem quiser liga em Configurações).
  "rocker-left": { on: false, action: "back" },
  "rocker-right": { on: false, action: "forward" },
  "wheel-up": { on: false, action: "tab-previous" },
  "wheel-down": { on: false, action: "tab-next" },
  "alt-draw": { on: false, action: "none" },
};

/** Traço desenhado (direções em sequência) → gesto. */
export const STROKE_GESTURES: Record<string, GestureId> = {
  L: "draw-left",
  R: "draw-right",
  UD: "draw-up-down",
  D: "draw-down",
  DR: "draw-down-right",
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Preferências do disco. Sem `check`, só o formato da ação é conferido; com ele, um comando
 * ou cadeia que não existe mais volta para a ação padrão do gesto.
 */
export function parseGestures(value: unknown, check?: GestureActionCheck): GesturePrefs {
  const raw = isObject(value) ? value : {};
  const result = {} as GesturePrefs;
  for (const { id, fixed, toggle } of GESTURES) {
    const item = isObject(raw[id]) ? raw[id] : {};
    const fallback = DEFAULT_GESTURES[id];
    const action = item["action"];
    result[id] = {
      on: typeof item["on"] === "boolean" ? item["on"] : fallback.on,
      action:
        !fixed && !toggle && isGestureAction(action) && known(action, check)
          ? action
          : fallback.action,
    };
  }
  return result;
}

function known(action: GestureAction, check?: GestureActionCheck) {
  if (!check) return true;
  if (action.startsWith("cmd:")) return check.command(action.slice(4));
  if (action.startsWith("chain:")) return check.chain ? check.chain(action.slice(6)) : true;
  return true;
}

/** O que as páginas precisam saber (o main repassa para cada guia e painel). */
export type GestureConfig = {
  swipe: boolean;
  pinch: boolean;
  draw: boolean;
  mouse: boolean;
  /** 5.3.0: direito segurado + clique esquerdo. */
  rockerLeft: boolean;
  /** 5.3.0: esquerdo segurado + clique direito. */
  rockerRight: boolean;
  /** 5.3.0: roda com o direito segurado. */
  wheel: boolean;
  /** 5.3.0: Alt + arrastar (botão esquerdo) desenha os traços. */
  altDraw: boolean;
  /** 5.4.0: deslizar invertido (direita avança): os PWAs, sem casca, seguem a escolha. */
  swipeInverted: boolean;
};

export function gestureConfigOf(prefs: GesturePrefs): GestureConfig {
  const draw = GESTURES.some(({ id }) => id.startsWith("draw-") && prefs[id].on);
  return {
    swipe: prefs["swipe-right"].on || prefs["swipe-left"].on,
    pinch: prefs.pinch.on,
    draw,
    mouse: prefs["mouse-back"].on || prefs["mouse-forward"].on,
    rockerLeft: Boolean(gestureAction(prefs, "rocker-left")),
    rockerRight: Boolean(gestureAction(prefs, "rocker-right")),
    wheel: Boolean(gestureAction(prefs, "wheel-up") || gestureAction(prefs, "wheel-down")),
    altDraw: draw && prefs["alt-draw"].on,
    swipeInverted:
      gestureAction(prefs, "swipe-right") === "forward" ||
      gestureAction(prefs, "swipe-left") === "back",
  };
}

/** Ação do gesto, ou null quando está desligado / sem ação. */
export function gestureAction(prefs: GesturePrefs, id: GestureId): GestureAction | null {
  const setting = prefs[id];
  if (!setting?.on || setting.action === "none" || id === "alt-draw") return null;
  return setting.action;
}

export function isGestureId(value: unknown): value is GestureId {
  return typeof value === "string" && GESTURES.some((item) => item.id === value);
}

// --- Detecção (mesma regra do page-preload; aqui para a casca e para os testes) ---

/** Distância horizontal acumulada (px) que conta como deslizar. */
export const SWIPE_DISTANCE = 160;
/** Pausa (ms) que encerra um movimento do trackpad. */
export const SWIPE_GAP_MS = 220;
/** Evento conta como horizontal quando |deltaX| > |deltaY| × SWIPE_RATIO. */
export const SWIPE_RATIO = 1.5;
/**
 * 5.5.0: só rolagem vertical de verdade (|deltaY| ≥ este valor e maior que o horizontal)
 * zera a soma; evento diagonal menor é ruído do trackpad e só é ignorado.
 */
export const SWIPE_VERTICAL = 4;
/** Pinça acumulada (deltaY) por passo de zoom. */
export const PINCH_STEP = 45;
/** Segmento mínimo (px) de um traço do gesto desenhado. */
export const STROKE_SEGMENT = 36;
/** Roda com o direito segurado: delta acumulado por troca de guia (um passo do mouse). */
export const WHEEL_TAB_STEP = 50;
/** Intervalo mínimo (ms) entre duas trocas pela roda (trackpads mandam rajadas). */
export const WHEEL_TAB_GAP_MS = 90;

/**
 * Deslizar com dois dedos: soma o deltaX dos eventos de roda predominantemente
 * horizontais; ao passar do limite dispara uma vez e trava até o movimento acabar.
 * 5.5.0: trackpads de verdade mandam eventos diagonais pequenos no começo e no fim do
 * movimento (deltaX 3, deltaY 2); antes cada um zerava a soma e o deslizar raramente
 * chegava ao limite. Agora são ignorados; só rolagem vertical zera.
 * deltaX < 0 (conteúdo indo para a esquerda = dedos para a direita) → "swipe-right".
 */
export function createSwipeTracker(now: () => number = Date.now) {
  let total = 0;
  let last = 0;
  let fired = false;
  return {
    push(deltaX: number, deltaY: number): "swipe-right" | "swipe-left" | null {
      const time = now();
      if (time - last > SWIPE_GAP_MS) {
        total = 0;
        fired = false;
      }
      last = time;
      if (fired) return null;
      const dx = Math.abs(deltaX);
      const dy = Math.abs(deltaY);
      if (dx <= dy * SWIPE_RATIO) {
        if (dy >= SWIPE_VERTICAL && dy > dx) total = 0;
        return null;
      }
      total += deltaX;
      if (Math.abs(total) < SWIPE_DISTANCE) return null;
      fired = true;
      return total < 0 ? "swipe-right" : "swipe-left";
    },
    reset() {
      total = 0;
      fired = false;
    },
  };
}

/** Pinça: Ctrl+roda com deltas finos (trackpad). Devolve 1 (aproximar), -1 ou 0. */
export function createPinchTracker() {
  let total = 0;
  return {
    push(deltaY: number): 1 | -1 | 0 {
      total += deltaY;
      if (total <= -PINCH_STEP) {
        total = 0;
        return 1;
      }
      if (total >= PINCH_STEP) {
        total = 0;
        return -1;
      }
      return 0;
    },
  };
}

/**
 * Roda de mouse com Ctrl (passos inteiros, de qualquer tamanho) não é pinça: o Chromium já
 * trata e avisa zoom-changed. A pinça do trackpad vem em deltas fracionários.
 */
export function isPinchWheel(deltaY: number, deltaMode: number) {
  return deltaMode === 0 && !Number.isInteger(deltaY);
}

/** Pontos do traço → direções ("UD", "DR"…), juntando repetidas. */
export function strokeOf(points: { x: number; y: number }[]): string {
  let result = "";
  let anchor = points[0];
  if (!anchor) return result;
  for (const point of points.slice(1)) {
    const dx = point.x - anchor.x;
    const dy = point.y - anchor.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < STROKE_SEGMENT) continue;
    const direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "R" : "L") : dy > 0 ? "D" : "U";
    if (!result.endsWith(direction)) result += direction;
    anchor = point;
  }
  return result;
}

/**
 * Roda com o botão direito segurado (5.3.0): soma o deltaY e dispara uma vez por passo,
 * com um intervalo mínimo entre disparos. deltaY < 0 (roda para cima) → "wheel-up".
 */
export function createWheelTabTracker(now: () => number = Date.now) {
  let total = 0;
  let last = -Infinity;
  return {
    push(deltaY: number): "wheel-up" | "wheel-down" | null {
      if ((total < 0 && deltaY > 0) || (total > 0 && deltaY < 0)) total = 0;
      total += deltaY;
      if (Math.abs(total) < WHEEL_TAB_STEP) return null;
      const time = now();
      const up = total < 0;
      total = 0;
      if (time - last < WHEEL_TAB_GAP_MS) return null;
      last = time;
      return up ? "wheel-up" : "wheel-down";
    },
    reset() {
      total = 0;
    },
  };
}

/**
 * Rocker (5.3.0): com um botão segurado, apertar o outro é gesto. `button` é o botão que
 * desceu (0 esquerdo, 2 direito) e `buttons` o bitmask do MouseEvent (1 esquerdo, 2 direito).
 */
export function rockerOf(button: number, buttons: number): "rocker-left" | "rocker-right" | null {
  if (button === 0 && buttons & 2) return "rocker-left";
  if (button === 2 && buttons & 1) return "rocker-right";
  return null;
}
