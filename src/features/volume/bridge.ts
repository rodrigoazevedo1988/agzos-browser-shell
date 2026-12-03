/**
 * 5.5 (bloco V, flag `volume_boost`): volume por guia de 0 % a 600 %, como o Volume Master.
 * O estado é do main (electron/volume.cjs) e o ganho é aplicado no mundo isolado 4141
 * (electron/volume-page.cjs); a casca só recebe o resumo de cada página e manda comandos.
 * Alvo = `webContents.id` da guia ou da página de um PWA.
 */
export type VolumeItem = {
  contentsId: number;
  kind: "tab" | "pwa";
  /** Id da guia nesta janela (null: guia de outra janela ou PWA). */
  tabId: number | null;
  title: string;
  host: string;
  level: number;
  remembered: boolean;
  canRemember: boolean;
  muted: boolean;
  audible: boolean;
  /** Mídias achadas na página, as que passam pelo reforço e as limitadas a 100 %. */
  media: number;
  boosted: number;
  limited: number;
};

export type VolumeGone = { contentsId: number; gone: true };

export type DesktopVolume = {
  volumeList(): Promise<{ enabled: boolean; items: VolumeItem[] }>;
  volumeGet(tabId: number): Promise<VolumeItem | null>;
  volumeSet(target: number, level: number): Promise<VolumeItem | null>;
  volumeMute(target: number, muted: boolean): Promise<boolean>;
  volumeRemember(target: number, on: boolean): Promise<boolean>;
  volumeFocus(target: number): Promise<boolean>;
  onVolume(callback: (payload: VolumeItem | VolumeGone) => void): () => void;
};

export const VOLUME_MIN = 0;
export const VOLUME_MAX = 600;
export const VOLUME_DEFAULT = 100;
/** Os mesmos de electron/volume-rules.cjs (QUICK_LEVELS). */
export const VOLUME_QUICK = [0, 50, 100, 150, 200, 300, 400, 600] as const;

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return VOLUME_DEFAULT;
  return Math.max(VOLUME_MIN, Math.min(VOLUME_MAX, Math.round(value)));
}

export const volumeLabel = (level: number) => `${clampVolume(level)} %`;

/** Indicador curto na guia (só quando o nível não é 100 %). */
export function volumeBadge(level: number | undefined): string | null {
  if (level === undefined) return null;
  const clean = clampVolume(level);
  return clean === VOLUME_DEFAULT ? null : `${clean}%`;
}

/** Aviso do painel quando parte da mídia não aceita o reforço (outra origem sem CORS). */
export function volumeLimitNote(item: Pick<VolumeItem, "level" | "limited" | "boosted">) {
  if (item.level <= VOLUME_DEFAULT || item.limited === 0) return null;
  return item.boosted > 0
    ? "Parte da mídia desta página vem de outro site sem permissão (CORS): nela o volume vai só até 100 %."
    : "O reforço acima de 100 % não está disponível na mídia desta página (vem de outro site sem permissão CORS). O som segue em 100 %.";
}

/** Passo das setas do teclado no slider. */
export function stepVolume(level: number, direction: 1 | -1, step = 10): number {
  return clampVolume(level + direction * step);
}
