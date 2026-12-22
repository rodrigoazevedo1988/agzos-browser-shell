// Ligação entre as guias da casca e o motor do Música. Fica fora do pedaço sob demanda da
// página (não importa o motor): a casca avisa quais guias mostram o Música, e o motor, quando
// existe, para assim que a última fecha ou sai do endereço.

let stopPlayback: (() => void) | null = null;
let openTabs = new Set<number>();
/** Guia → arquivo (?file=) que ela já mandou tocar: voltar à guia não toca de novo. */
const startedFiles = new Map<number, string>();

/** O motor diz como parar tudo (chamado uma vez, na criação dele). */
export function onMusicClosed(stop: () => void): void {
  stopPlayback = stop;
}

/** Guias que mostram o Música agora, em qualquer área de trabalho desta janela. */
export function syncMusicTabs(ids: number[]): void {
  const next = new Set(ids);
  for (const id of startedFiles.keys()) if (!next.has(id)) startedFiles.delete(id);
  const closed = openTabs.size > 0 && next.size === 0;
  openTabs = next;
  if (closed) stopPlayback?.();
}

/** Verdadeiro só na primeira vez que a guia pede este arquivo. */
export function claimMusicFile(tabId: number, file: string): boolean {
  if (startedFiles.get(tabId) === file) return false;
  startedFiles.set(tabId, file);
  return true;
}

/** O sistema abriu o arquivo de novo: a guia que já o mostrou volta a tocá-lo ao aparecer. */
export function releaseMusicFile(file: string): void {
  for (const [id, started] of startedFiles) if (started === file) startedFiles.delete(id);
}
