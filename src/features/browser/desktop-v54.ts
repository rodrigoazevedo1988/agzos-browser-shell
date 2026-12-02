/** 5.4 (bloco U): barra de status e "Ocultar a interface" no bridge do desktop. */
export type DesktopV54 = {
  /** Zoom da guia num degrau exato (slider da barra de status); vale para o host todo. */
  zoomTo(id: number, factor: number): Promise<void>;
  /** Liga/desliga o acompanhamento do ponteiro pelo main (interface oculta). */
  uiPointerWatch(on: boolean): Promise<void>;
  /** Ponteiro em coordenadas do conteúdo da janela; null: saiu da janela. */
  onUiPointer(callback: (point: { x: number; y: number } | null) => void): () => void;
};

/** Eventos de guia da barra de status. */
export type V54TabEvent =
  /** Endereço do link sob o cursor ("" quando sai do link). Só texto. */
  | { type: "link-hover"; id: number; url: string }
  | { type: "loading"; id: number; loading: boolean };
