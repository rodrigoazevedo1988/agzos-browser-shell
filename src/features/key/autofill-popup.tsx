import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  Plus,
  Search,
  User,
  Wand2,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import type { VaultEntry } from "@/features/browser/types";
import { hostOf, searchLogins, siteOf } from "@/features/browser/vault";

import { FormFillCard, type FormFillInfo } from "./form-fill-card";
import { generatePassword } from "./password";
import { TotpCode } from "./totp-code";

export type AutofillStatus = "ready" | "locked" | "unpaired" | "loading";

export type QuickLogin = { title: string; username: string; password: string };

/**
 * Popup do Agzos Key para o site aberto. Abre sozinho quando o usuário clica num campo de
 * login (`suggest`) ou pela chave da barra de endereço (`site`). Lista os logins do cofre
 * para o site (preencher, copiar, código MFA), busca no cofre inteiro (o login escolhido
 * passa a ter a URL do site) e salva um login novo na hora — tudo no Agzos Key.
 */
export function AutofillPopup({
  host,
  status,
  mode = "suggest",
  entries,
  related = [],
  vault = [],
  capture = null,
  copied,
  canFill,
  missed = null,
  onCopy,
  onFill,
  onSave,
  onUnlock,
  onOpenVault,
  onClose,
  form = null,
  onFillProfile,
  onFillVault,
  onOpenKey,
  onNeverSite,
  onOpenSettings,
}: {
  /** Site aberto (sem www.). */
  host: string;
  status: AutofillStatus;
  mode?: "suggest" | "site";
  /** Logins que servem para o site. */
  entries: VaultEntry[];
  /** Logins de outro subdomínio do mesmo site: grupo recolhido, com confirmação ao preencher. */
  related?: VaultEntry[];
  /** Cofre inteiro (logins), para a busca. */
  vault?: VaultEntry[];
  /** O que o usuário já digitou na página (pré-preenche "salvar login"). */
  capture?: { username: string; password: string } | null;
  copied: string | null;
  /** Só no desktop dá para preencher a página de verdade. */
  canFill: boolean;
  /** Login que não achou campos para preencher na página (o popup avisa). */
  missed?: string | null;
  onCopy: (id: string, value: string) => void;
  /** Preenche (e, se o login não tem URL, guarda a do site no cofre). */
  onFill: (entry: VaultEntry) => void;
  onSave: (login: QuickLogin) => void;
  onUnlock: () => void;
  onOpenVault: () => void;
  onClose: () => void;
  /** Campo de formulário de dados clicado: o popup vira "Preencher formulário" (perfis). */
  form?: FormFillInfo | null;
  onFillProfile?: ((id: string) => void) | undefined;
  /** 5.3.0: endereço, documento ou cartão do Agzos Key (pelo id da entrada). */
  onFillVault?: ((id: string) => void) | undefined;
  onOpenKey?: (() => void) | undefined;
  onNeverSite?: (() => void) | undefined;
  onOpenSettings?: (() => void) | undefined;
}) {
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(
    mode === "site" && status === "ready" && entries.length === 0,
  );
  const [relatedOpen, setRelatedOpen] = useState(false);
  // Login de outro subdomínio escolhido: pede confirmação antes de preencher.
  const [pending, setPending] = useState<VaultEntry | null>(null);
  const relatedIds = useMemo(() => new Set(related.map((entry) => entry.id)), [related]);
  const results = useMemo(
    () =>
      query.trim()
        ? searchLogins(vault, query).filter((entry) => !entries.some((m) => m.id === entry.id))
        : [],
    [vault, query, entries],
  );

  const head = (
    <div className="autofill-head">
      <span className="key-mark">
        <KeyRound aria-hidden="true" />
      </span>
      <div className="autofill-title">
        <strong>Agzos Key</strong>
        <small>{host}</small>
      </div>
      <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fechar">
        <X />
      </Button>
    </div>
  );

  if (form) {
    return (
      <FormFillCard
        host={host}
        form={form}
        onFillProfile={onFillProfile}
        onFillVault={onFillVault}
        onOpenKey={onOpenKey}
        onNeverSite={onNeverSite}
        onOpenSettings={onOpenSettings}
        onClose={onClose}
      />
    );
  }

  if (status !== "ready") {
    return (
      <aside className="autofill-popup" data-mode={mode} aria-label="Entrar com o Agzos Key">
        {head}
        <div className="autofill-locked">
          <Lock aria-hidden="true" />
          <p>
            {status === "unpaired"
              ? "Conecte o Agzos Key para preencher os logins deste site."
              : status === "loading"
                ? "Abrindo o cofre…"
                : "Desbloqueie o Agzos Key para preencher os logins deste site."}
          </p>
          {status !== "loading" && (
            <Button size="sm" onClick={onUnlock}>
              {status === "unpaired" ? "Conectar" : "Desbloquear"}
            </Button>
          )}
        </div>
      </aside>
    );
  }

  const item = (entry: VaultEntry) => {
    // Outro subdomínio do site: não ganha a URL daqui e pede confirmação ao preencher.
    const isRelated = relatedIds.has(entry.id);
    const linking = !isRelated && !entry.url?.trim();
    const entryHost = hostOf(entry.url);
    return (
      <div className="autofill-item" key={entry.id}>
        <div className="autofill-info">
          <strong>{entry.username || entry.title}</strong>
          <small>
            {linking ? (
              <>
                <Link2 aria-hidden="true" /> {entry.title} · vincular a {host}
              </>
            ) : isRelated && entryHost ? (
              `${entry.title} · ${entryHost}`
            ) : (
              entry.title
            )}
          </small>
          {missed === entry.id && (
            <small className="autofill-miss" role="status">
              Não achei campos de login nesta página. Abra a tela de login ou copie o usuário e a
              senha ao lado.
            </small>
          )}
          {entry.totpSecret && (
            <TotpCode
              secret={entry.totpSecret}
              onCopy={(code) => onCopy(`afa-${entry.id}`, code)}
              copied={copied === `afa-${entry.id}`}
            />
          )}
        </div>
        <div className="autofill-actions">
          {canFill && (
            <Button
              size="sm"
              className="autofill-fill"
              onClick={() => (isRelated ? setPending(entry) : onFill(entry))}
              title={linking ? `Preencher e guardar ${host} neste login` : "Preencher login"}
              aria-label={`Preencher login de ${entry.title}`}
            >
              <LogIn /> Preencher
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onCopy(`afu-${entry.id}`, entry.username ?? "")}
            title="Copiar usuário"
            aria-label={`Copiar usuário de ${entry.title}`}
          >
            {copied === `afu-${entry.id}` ? <Check /> : <User />}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onCopy(`afp-${entry.id}`, entry.password ?? "")}
            title="Copiar senha"
            aria-label={`Copiar senha de ${entry.title}`}
          >
            {copied === `afp-${entry.id}` ? <Check /> : <Copy />}
          </Button>
        </div>
      </div>
    );
  };

  return (
    <aside className="autofill-popup" data-mode={mode} aria-label="Entrar com o Agzos Key">
      {head}
      {saving ? (
        <QuickSave
          host={host}
          capture={capture}
          onSave={(login) => {
            onSave(login);
            setSaving(false);
          }}
          onCancel={() => setSaving(false)}
        />
      ) : (
        <>
          {pending && (
            <div
              className="m-2 flex flex-col gap-2 rounded-md border border-border bg-muted p-3 text-sm"
              role="alertdialog"
              aria-label="Confirmar preenchimento"
            >
              <p className="m-0">
                Este login é de <strong>{hostOf(pending.url) ?? pending.title}</strong>. Preencher
                em <strong>{host}</strong>?
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const entry = pending;
                    setPending(null);
                    onFill(entry);
                  }}
                >
                  Preencher
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
                  Cancelar
                </Button>
              </div>
            </div>
          )}
          <div className="autofill-list">
            {entries.length === 0 && !query && (
              <p className="autofill-empty">Nenhum login salvo para {host}.</p>
            )}
            {entries.map((entry) => item(entry))}
            {results.map((entry) => item(entry))}
            {query && results.length === 0 && (
              <p className="autofill-empty">Nada encontrado no cofre.</p>
            )}
            {!query && related.length > 0 && (
              <>
                <button
                  type="button"
                  className="flex w-full items-center gap-2 border-0 border-t border-border bg-transparent px-3 py-2 text-left text-xs font-semibold text-muted-foreground hover:bg-muted"
                  aria-expanded={relatedOpen}
                  onClick={() => setRelatedOpen((open) => !open)}
                >
                  {relatedOpen ? (
                    <ChevronDown aria-hidden="true" className="size-3.5" />
                  ) : (
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  )}
                  Outros logins de {siteOf(host)} ({related.length})
                </button>
                {relatedOpen && related.map((entry) => item(entry))}
              </>
            )}
          </div>
          <label className="autofill-search">
            <Search aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar outro login no cofre"
              aria-label="Buscar login no cofre"
            />
          </label>
          <div className="autofill-foot">
            <button type="button" onClick={() => setSaving(true)}>
              <Plus aria-hidden="true" /> Salvar login deste site
            </button>
            <button type="button" onClick={onOpenVault}>
              Abrir o cofre
            </button>
          </div>
        </>
      )}
    </aside>
  );
}

function QuickSave({
  host,
  capture,
  onSave,
  onCancel,
}: {
  host: string;
  capture: { username: string; password: string } | null;
  onSave: (login: QuickLogin) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(host);
  const [username, setUsername] = useState(capture?.username ?? "");
  const [password, setPassword] = useState(capture?.password ?? "");
  const [show, setShow] = useState(false);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!password && !username) return;
    onSave({ title: title.trim() || host, username: username.trim(), password });
  };

  return (
    <form className="autofill-save" onSubmit={submit}>
      <label className="key-field">
        <span>Nome</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="key-field">
        <span>Usuário ou e-mail</span>
        <input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoFocus={!username}
          aria-label="Usuário"
        />
      </label>
      <label className="key-field">
        <span>Senha</span>
        <div className="key-password">
          <input
            type={show ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-label="Senha"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setShow((value) => !value)}
            aria-label={show ? "Ocultar senha" : "Mostrar senha"}
          >
            {show ? <EyeOff /> : <Eye />}
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              setPassword(generatePassword());
              setShow(true);
            }}
            title="Gerar senha forte"
            aria-label="Gerar senha forte"
          >
            <Wand2 />
          </Button>
        </div>
      </label>
      <div className="key-form-actions">
        <Button size="sm" type="submit" disabled={!password && !username}>
          Salvar no Agzos Key
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
