import { Check, Copy, CreditCard, IdCard, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { FormEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import type { VaultEntry } from "@/features/browser/types";

import {
  ADDRESS_FIELDS,
  DOCUMENT_FIELDS,
  DOCUMENT_TYPES,
  buildAddressEntry,
  buildCardEntry,
  buildDocumentEntry,
  cardBrand,
  cardExpired,
  digitsOf,
  luhnValid,
  maskCardNumber,
  normalizeExpiry,
  walletEntries,
  walletSummary,
  type WalletKind,
} from "./wallet";

const COPY: Record<
  WalletKind,
  { empty: string; add: string; icon: typeof CreditCard; noun: string; hint: string }
> = {
  card: {
    empty: "Nenhum cartão salvo.",
    add: "Novo cartão",
    icon: CreditCard,
    noun: "cartão",
    hint: "O código de segurança (CVV) nunca é guardado: o site sempre pede para você digitar.",
  },
  address: {
    empty: "Nenhum endereço ou contato salvo.",
    add: "Novo endereço",
    icon: MapPin,
    noun: "endereço",
    hint: "Preenche formulários de entrega, cadastro e contato quando você escolhe no campo.",
  },
  document: {
    empty: "Nenhum documento salvo.",
    add: "Novo documento",
    icon: IdCard,
    noun: "documento",
    hint: "CPF, RG e CNPJ preenchem os campos dos formulários; os outros ficam só no cofre.",
  },
};

/**
 * 5.3.0: Métodos de pagamento, Endereços e contatos e Documentos de identificação, dentro
 * do Agzos Key. Tudo vai para o cofre cifrado (onSave → agzosKey:save no app). O número do
 * cartão nunca aparece inteiro: lista, resumo e edição mostram só os 4 últimos dígitos.
 */
export function WalletSection({
  kind,
  entries,
  copied,
  onSave,
  onRemove,
  onCopy,
}: {
  kind: WalletKind;
  entries: VaultEntry[];
  copied: string | null;
  onSave: (entry: VaultEntry) => void;
  onRemove: (id: string) => void;
  onCopy: (id: string, value: string) => void;
}) {
  const [editing, setEditing] = useState<VaultEntry | "new" | null>(null);
  const list = walletEntries(entries, kind);
  const text = COPY[kind];

  if (editing) {
    const existing = editing === "new" ? null : editing;
    const done = (entry: VaultEntry) => {
      onSave(entry);
      setEditing(null);
    };
    return kind === "card" ? (
      <CardEditor existing={existing} onSave={done} onCancel={() => setEditing(null)} />
    ) : kind === "address" ? (
      <AddressEditor existing={existing} onSave={done} onCancel={() => setEditing(null)} />
    ) : (
      <DocumentEditor existing={existing} onSave={done} onCancel={() => setEditing(null)} />
    );
  }

  return (
    <>
      <div className="credential-list wallet-list" data-wallet={kind}>
        {list.length === 0 && <p className="key-empty">{text.empty}</p>}
        {list.map((item) => {
          const expired = kind === "card" && cardExpired(item.cardExpiry, Date.now());
          return (
            <div className="credential" key={item.id}>
              <div className="domain-icon">
                <text.icon aria-hidden="true" />
              </div>
              <div className="credential-copy">
                <strong>{item.title}</strong>
                <span>
                  {walletSummary(item)}
                  {expired ? " · vencido" : ""}
                </span>
              </div>
              <div className="credential-actions">
                {kind === "card" && item.cardNumber && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => onCopy(`card-${item.id}`, digitsOf(item.cardNumber))}
                    title="Copiar número"
                    aria-label={`Copiar número do cartão ${item.title}`}
                  >
                    {copied === `card-${item.id}` ? <Check /> : <Copy />}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setEditing(item)}
                  title="Editar"
                  aria-label={`Editar ${text.noun} ${item.title}`}
                >
                  <Pencil />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => onRemove(item.id)}
                  title="Excluir"
                  aria-label={`Excluir ${text.noun} ${item.title}`}
                >
                  <Trash2 />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <p className="key-hint wallet-hint">{text.hint}</p>
      <div className="settings-actions key-actions">
        <Button variant="outline" size="sm" className="text-xs" onClick={() => setEditing("new")}>
          <Plus /> {text.add}
        </Button>
      </div>
    </>
  );
}

const newId = () => crypto.randomUUID();

function EditorFrame({
  title,
  canSave,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  canSave: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children: React.ReactNode;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (canSave) onSubmit();
  };
  return (
    <form className="key-form key-editor wallet-editor" onSubmit={submit} autoComplete="off">
      <p className="key-editor-title">{title}</p>
      {children}
      <div className="key-form-actions">
        <Button size="sm" type="submit" disabled={!canSave}>
          Salvar
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  invalid,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  invalid?: boolean;
  inputMode?: "numeric" | "text" | "email" | "tel";
}) {
  return (
    <label className="key-field">
      <span>{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={invalid || undefined}
        inputMode={inputMode}
        autoComplete="off"
      />
    </label>
  );
}

function CardEditor({
  existing,
  onSave,
  onCancel,
}: {
  existing: VaultEntry | null;
  onSave: (entry: VaultEntry) => void;
  onCancel: () => void;
}) {
  const [holder, setHolder] = useState(existing?.cardholderName ?? "");
  // O número salvo nunca volta para o campo: vazio mantém o que está no cofre.
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState(existing?.cardExpiry ?? "");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [site, setSite] = useState(existing?.url ?? "");
  const digits = digitsOf(number);
  const keepNumber = Boolean(existing?.cardNumber) && !digits;
  const numberInvalid = digits.length > 0 && !luhnValid(digits);
  const expiryInvalid = expiry.trim() !== "" && !normalizeExpiry(expiry);
  const canSave = (keepNumber || (digits.length > 0 && !numberInvalid)) && !expiryInvalid;
  const save = () => {
    const entry = buildCardEntry(
      {
        id: existing?.id ?? newId(),
        title: title.trim() || (existing && !digits ? existing.title : ""),
        holder,
        number: keepNumber ? (existing?.cardNumber ?? "") : digits,
        expiry,
        category: existing?.category,
        url: site,
        favorite: existing?.favorite,
      },
      Date.now(),
    );
    const merged: VaultEntry = { ...existing, ...entry };
    if (!site.trim()) delete merged.url;
    onSave(merged);
  };
  return (
    <EditorFrame
      title={existing ? "Editar cartão" : "Novo cartão"}
      canSave={canSave}
      onSubmit={save}
      onCancel={onCancel}
    >
      <Field label="Nome no cartão" value={holder} onChange={setHolder} placeholder="MARIA SILVA" />
      <Field
        label="Número do cartão"
        value={number}
        onChange={setNumber}
        inputMode="numeric"
        invalid={numberInvalid}
        placeholder={
          existing?.cardNumber
            ? `${maskCardNumber(existing.cardNumber)} (vazio mantém o atual)`
            : "0000 0000 0000 0000"
        }
      />
      {numberInvalid && (
        <small className="form-error" role="alert">
          Número de cartão inválido.
        </small>
      )}
      {digits.length >= 6 && !numberInvalid && (
        <small className="key-hint">{cardBrand(digits)}</small>
      )}
      <Field
        label="Validade (MM/AA)"
        value={expiry}
        onChange={setExpiry}
        placeholder="MM/AA"
        invalid={expiryInvalid}
      />
      <Field
        label="Apelido (opcional)"
        value={title}
        onChange={setTitle}
        placeholder="Cartão da empresa"
      />
      <Field
        label="Usar só neste site (opcional)"
        value={site}
        onChange={setSite}
        placeholder="https://loja.com.br"
      />
      <p className="key-hint">
        O código de segurança (CVV) nunca é guardado: o site sempre pede para você digitar.
      </p>
    </EditorFrame>
  );
}

function AddressEditor({
  existing,
  onSave,
  onCancel,
}: {
  existing: VaultEntry | null;
  onSave: (entry: VaultEntry) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(existing?.title ?? "");
  const [fields, setFields] = useState<Record<string, string>>(
    existing?.autofill?.kind === "address" ? existing.autofill.fields : {},
  );
  const filled = Object.values(fields).some((value) => value.trim());
  const save = () => {
    const entry = buildAddressEntry(
      { id: existing?.id ?? newId(), title, fields, category: existing?.category },
      Date.now(),
    );
    onSave({ ...existing, ...entry });
  };
  return (
    <EditorFrame
      title={existing ? "Editar endereço" : "Novo endereço"}
      canSave={filled}
      onSubmit={save}
      onCancel={onCancel}
    >
      <Field
        label="Nome do endereço"
        value={title}
        onChange={setTitle}
        placeholder="Casa, Trabalho…"
      />
      {ADDRESS_FIELDS.map((field) => (
        <Field
          key={field.key}
          label={field.label}
          value={fields[field.key] ?? ""}
          onChange={(value) => setFields((current) => ({ ...current, [field.key]: value }))}
          placeholder={field.placeholder}
          inputMode={field.key === "tel" ? "tel" : field.key === "email" ? "email" : "text"}
        />
      ))}
    </EditorFrame>
  );
}

function DocumentEditor({
  existing,
  onSave,
  onCancel,
}: {
  existing: VaultEntry | null;
  onSave: (entry: VaultEntry) => void;
  onCancel: () => void;
}) {
  const current = existing?.autofill?.kind === "document" ? existing.autofill : null;
  const [title, setTitle] = useState(existing?.title ?? "");
  const [docType, setDocType] = useState(current?.docType ?? "cpf");
  const [fields, setFields] = useState<Record<string, string>>(current?.fields ?? {});
  const save = () => {
    const entry = buildDocumentEntry(
      { id: existing?.id ?? newId(), title, docType, fields, category: existing?.category },
      Date.now(),
    );
    onSave({ ...existing, ...entry });
  };
  return (
    <EditorFrame
      title={existing ? "Editar documento" : "Novo documento"}
      canSave={Boolean(fields["number"]?.trim())}
      onSubmit={save}
      onCancel={onCancel}
    >
      <label className="key-field">
        <span>Tipo de documento</span>
        <select
          value={docType}
          onChange={(event) => setDocType(event.target.value)}
          aria-label="Tipo de documento"
        >
          {DOCUMENT_TYPES.map((type) => (
            <option key={type.id} value={type.id}>
              {type.label}
            </option>
          ))}
        </select>
      </label>
      {DOCUMENT_FIELDS.map((field) => (
        <Field
          key={field.key}
          label={field.label}
          value={fields[field.key] ?? ""}
          onChange={(value) => setFields((now) => ({ ...now, [field.key]: value }))}
          placeholder={field.placeholder}
        />
      ))}
      <Field label="Nome (opcional)" value={title} onChange={setTitle} placeholder="CPF da Maria" />
    </EditorFrame>
  );
}
