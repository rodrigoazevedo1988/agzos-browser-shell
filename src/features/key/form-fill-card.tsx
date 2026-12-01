import {
  Ban,
  ClipboardList,
  CreditCard,
  IdCard,
  Lock,
  MapPin,
  Settings2,
  Wand2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { formKindLabel, typeLabel } from "./form-fill";

/** Dados do formulário clicado (atravessam o IPC até a camada: só texto e números). */
export type FormFillInfo = {
  kind: string;
  field: string | null;
  fillable: number;
  /** Perfis: id, nome e um resumo curto (nunca os valores todos). */
  profiles: { id: string; name: string; summary: string }[];
  /** Preencher não achou campos (a página mudou): o cartão avisa. */
  missed: boolean;
  /** Sem chaveiro no sistema: perfis não podem ser gravados. */
  available: boolean;
  /**
   * 5.3.0: endereços, documentos e cartões do Agzos Key que servem para esta página. Só o
   * nome e um resumo (o cartão, mascarado); os valores ficam na casca até o clique.
   */
  vault?: { id: string; kind: "card" | "address" | "document"; name: string; summary: string }[];
  /** O cofre está bloqueado: o cartão oferece desbloquear. */
  vaultLocked?: boolean;
};

const VAULT_ICONS = { card: CreditCard, address: MapPin, document: IdCard } as const;
const VAULT_LABELS = { card: "cartão", address: "endereço", document: "documento" } as const;

/**
 * Cartão "Preencher formulário" do popup do Agzos Key: aparece quando o usuário clica num
 * campo de um formulário de dados (endereço, contato, cadastro) e oferece os perfis.
 */
export function FormFillCard({
  host,
  form,
  onFillProfile,
  onFillVault,
  onOpenKey,
  onNeverSite,
  onOpenSettings,
  onClose,
}: {
  host: string;
  form: FormFillInfo;
  onFillProfile?: ((id: string) => void) | undefined;
  onFillVault?: ((id: string) => void) | undefined;
  onOpenKey?: (() => void) | undefined;
  onNeverSite?: (() => void) | undefined;
  onOpenSettings?: (() => void) | undefined;
  onClose: () => void;
}) {
  const payment = form.kind === "payment";
  const vault = form.vault ?? [];
  const title = payment
    ? "Preencher pagamento"
    : `Preencher ${formKindLabel(form.kind).toLowerCase()}`;
  return (
    <aside className="autofill-popup form-fill" data-mode="form" aria-label="Preencher formulário">
      <div className="autofill-head">
        <span className="key-mark">
          <ClipboardList aria-hidden="true" />
        </span>
        <div className="autofill-title">
          <strong>{title}</strong>
          <small>
            {host}
            {form.field ? ` · ${typeLabel(form.field)}` : ""}
            {form.fillable > 1 ? ` · ${form.fillable} campos` : ""}
          </small>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
          <X />
        </Button>
      </div>
      <div className="autofill-list">
        {vault.map((item) => {
          const Icon = VAULT_ICONS[item.kind];
          return (
            <div className="autofill-item" key={`vault:${item.id}`} data-wallet={item.kind}>
              <div className="autofill-info">
                <strong>
                  <Icon aria-hidden="true" className="autofill-kind" /> {item.name}
                </strong>
                {item.summary && <small>{item.summary}</small>}
              </div>
              <div className="autofill-actions">
                <Button
                  size="sm"
                  className="autofill-fill"
                  onClick={() => onFillVault?.(item.id)}
                  aria-label={`Preencher com o ${VAULT_LABELS[item.kind]} ${item.name}`}
                >
                  <Wand2 /> Preencher
                </Button>
              </div>
            </div>
          );
        })}
        {form.vaultLocked && (
          <button type="button" className="autofill-unlock" onClick={() => onOpenKey?.()}>
            <Lock aria-hidden="true" />
            {payment
              ? "Desbloqueie o Agzos Key para usar seus cartões"
              : "Desbloqueie o Agzos Key para usar endereços e documentos"}
          </button>
        )}
        {payment ? (
          vault.length === 0 &&
          !form.vaultLocked && (
            <p className="autofill-empty">
              Nenhum cartão salvo para este site. Adicione um em Agzos Key › Métodos de pagamento (o
              código de segurança nunca é guardado).
            </p>
          )
        ) : form.profiles.length === 0 ? (
          vault.length > 0 ? null : (
            <p className="autofill-empty">
              {form.available
                ? "Nenhum perfil de preenchimento ainda. Crie um em Configurações (Pessoal, Trabalho…)."
                : "O sistema não tem um chaveiro disponível: os perfis não podem ser guardados com segurança."}
            </p>
          )
        ) : (
          form.profiles.map((profile) => (
            <div className="autofill-item" key={profile.id}>
              <div className="autofill-info">
                <strong>{profile.name}</strong>
                {profile.summary && <small>{profile.summary}</small>}
              </div>
              <div className="autofill-actions">
                <Button
                  size="sm"
                  className="autofill-fill"
                  onClick={() => onFillProfile?.(profile.id)}
                  aria-label={`Preencher com o perfil ${profile.name}`}
                >
                  <Wand2 /> Preencher
                </Button>
              </div>
            </div>
          ))
        )}
        {form.missed && (
          <small className="autofill-miss" role="status">
            Não achei campos para preencher. O formulário pode ter mudado: clique num campo dele e
            tente de novo.
          </small>
        )}
      </div>
      <div className="autofill-foot">
        <button type="button" onClick={() => onNeverSite?.()}>
          <Ban aria-hidden="true" /> Nunca neste site
        </button>
        <button type="button" onClick={() => onOpenSettings?.()}>
          <Settings2 aria-hidden="true" /> Perfis e campos
        </button>
      </div>
    </aside>
  );
}
