/**
 * 5.3: hibernação manual. O main aplica as mesmas regras da automática
 * (electron/hibernate.cjs, `manualHibernateBlock`) e devolve o motivo quando não pode;
 * aqui fica só o texto do aviso.
 */
export type HibernateReason =
  | "visible"
  | "audible"
  | "loading"
  | "capturing"
  | "pendingPermission"
  | "fullscreen"
  | "devtools"
  | "edited"
  | "unloaded";

export type HibernateResult = { ok: boolean; reason?: HibernateReason | undefined };

const REASONS: Record<HibernateReason, string> = {
  visible: "está à vista",
  audible: "está tocando som",
  loading: "ainda está carregando",
  capturing: "usa câmera, microfone ou picture-in-picture",
  pendingPermission: "espera uma resposta de permissão",
  fullscreen: "está em tela cheia",
  devtools: "está com o DevTools aberto",
  edited: "tem um formulário preenchido",
  unloaded: "já está sem página carregada",
};

export function hibernateReasonText(reason: HibernateReason | undefined): string {
  return (reason && REASONS[reason]) || "não pôde ser hibernada agora";
}

/**
 * Aviso depois de hibernar várias guias: null quando todas foram (ou nenhuma foi tentada).
 * `results` vem na ordem das guias, com o título de cada uma.
 */
export function hibernateSummary(results: { title: string; result: HibernateResult }[]) {
  const failed = results.filter(({ result }) => !result.ok && result.reason !== "unloaded");
  if (!failed.length) return null;
  const done = results.filter(({ result }) => result.ok).length;
  if (failed.length === 1) {
    const [{ title, result }] = failed as [(typeof failed)[number]];
    const head = done ? `${done} ${done === 1 ? "guia hibernada" : "guias hibernadas"}. ` : "";
    return `${head}"${shorten(title)}" não hibernou: ${hibernateReasonText(result.reason)}.`;
  }
  const head = done ? `${done} hibernada${done === 1 ? "" : "s"}; ` : "";
  return `${head}${failed.length} guias não hibernaram (som, formulário preenchido, câmera ou carregando).`;
}

function shorten(text: string) {
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
