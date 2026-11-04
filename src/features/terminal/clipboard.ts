/**
 * Terminal (5.1.0): regras puras de copiar/colar, no estilo do Windows Terminal. Nada aqui
 * toca no DOM, no xterm nem no IPC; a view só aplica a decisão.
 */

/** Maior texto aceito de um OSC 52 (tmux/vim copiando): acima disso é descartado. */
export const OSC52_MAX_BYTES = 1024 * 1024;
/** Acima disso a colagem pede confirmação (quando a opção está ligada). */
export const PASTE_WARN_CHARS = 5000;
/** Mais linhas que isso, sem bracketed paste, pede confirmação. */
export const PASTE_WARN_LINES = 5;

export type Osc52Result =
  | { kind: "write"; text: string }
  /** O programa quer LER a área de transferência: sempre recusado (vazaria o que o usuário copiou). */
  | { kind: "query" }
  | { kind: "ignore" };

/**
 * Carga de um `ESC ] 52 ; Pc ; Pd BEL`. Só escrita: `Pd` em base64 vira texto UTF-8; `?` é
 * pedido de leitura (recusado) e qualquer outra coisa (base64 inválido, grande demais,
 * vazio) é ignorada. `Pc` (c, p, s, 0-7…) não importa: só existe uma área de transferência.
 */
export function parseOsc52(data: string, maxBytes = OSC52_MAX_BYTES): Osc52Result {
  const split = data.indexOf(";");
  if (split < 0) return { kind: "ignore" };
  const payload = data.slice(split + 1).replace(/\s+/g, "");
  if (payload === "?") return { kind: "query" };
  if (!payload || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) return { kind: "ignore" };
  // 4 caracteres base64 = 3 bytes: confere o tamanho antes de decodificar.
  if (Math.floor((payload.length * 3) / 4) > maxBytes) return { kind: "ignore" };
  try {
    const binary = atob(payload);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const text = new TextDecoder("utf-8").decode(bytes);
    return text ? { kind: "write", text } : { kind: "ignore" };
  } catch {
    return { kind: "ignore" };
  }
}

/**
 * Texto a colar: tira os marcadores do bracketed paste (um texto malicioso com `ESC[201~`
 * escaparia do modo e executaria o resto como comandos) e normaliza as quebras de linha
 * para CR (o xterm faz o mesmo em `term.paste`, aqui serve para contar as linhas).
 */
export function sanitizePaste(text: string) {
  // eslint-disable-next-line no-control-regex -- o ESC é justamente o que se remove
  return text.replace(/\x1b\[20[01]~/g, "").replace(/\r\n|\n/g, "\r");
}

/** Linhas de um texto colado (a quebra final não conta como linha a mais). */
export function pasteLines(text: string) {
  const body = text.replace(/(\r\n|\r|\n)$/, "");
  return body ? body.split(/\r\n|\r|\n/).length : 0;
}

/**
 * Pede confirmação antes de colar? Texto grande sempre; muitas linhas só quando o programa
 * não ligou o bracketed paste (com ele, o shell recebe o bloco inteiro e não executa nada
 * sozinho, como no tmux/vim/zsh/bash recentes).
 */
export function shouldConfirmPaste(
  text: string,
  { enabled, bracketed }: { enabled: boolean; bracketed: boolean },
) {
  if (!enabled) return false;
  if (text.length > PASTE_WARN_CHARS) return true;
  return !bracketed && pasteLines(text) > PASTE_WARN_LINES;
}

export type RightClickAction = "copy" | "paste" | "none";

/**
 * Botão direito, como no Windows Terminal: com seleção copia, sem seleção cola. Se o
 * programa captura o mouse (tmux `mouse on`), o clique é dele, a não ser com Shift.
 */
export function rightClickAction({
  enabled,
  hasSelection,
  mouseTracking,
  forceSelection,
}: {
  enabled: boolean;
  hasSelection: boolean;
  mouseTracking: boolean;
  forceSelection: boolean;
}): RightClickAction {
  if (!enabled) return "none";
  if (mouseTracking && !forceSelection) return "none";
  return hasSelection ? "copy" : "paste";
}

/** Tecla que força a seleção nativa enquanto o programa captura o mouse (xterm.js). */
export function selectionOverrideKey(mac: boolean) {
  return mac ? "Option" : "Shift";
}

/** O clique tem a tecla que força a seleção (Shift; Option no Mac)? */
export function forcesSelection(event: { shiftKey: boolean; altKey: boolean }, mac: boolean) {
  return mac ? event.altKey : event.shiftKey;
}

/**
 * Mostra a dica "Shift+arraste para selecionar"? Só quando o programa captura o mouse, o
 * usuário começou a arrastar sem a tecla de seleção e a dica ainda não foi vista.
 */
export function shouldShowMouseHint({
  mouseTracking,
  forceSelection,
  seen,
}: {
  mouseTracking: boolean;
  forceSelection: boolean;
  seen: boolean;
}) {
  return mouseTracking && !forceSelection && !seen;
}

/** Texto a copiar: vazio não toca na área de transferência (o Ctrl+Shift+C sem seleção). */
export function copyableText(selection: string) {
  return selection.length > 0 ? selection : null;
}
