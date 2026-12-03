import {
  ArrowLeft,
  Clipboard,
  Cookie,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import type { CookieFormat, CookieIdentity, CookieItem, CookiePartition } from "./bridge";
import {
  PARTITION_LABELS,
  SAME_SITE_LABELS,
  cookieKey,
  cookieOfDraft,
  draftOf,
  emptyDraft,
  expiryText,
  filterCookies,
  identityOf,
  type CookieDraft,
} from "./model";
import "./cookies.css";

export type CookieActionResult = { ok: boolean; message?: string | undefined };

export type CookiePanelData = {
  status: "loading" | "ready" | "error";
  host: string;
  secure: boolean;
  partition: CookiePartition | null;
  cookies: CookieItem[];
  message?: string;
};

export type CookieEditorPanelProps = {
  right: number;
  top: number;
  data: CookiePanelData;
  /** Recarregar a guia depois de cada mudança. */
  reload: boolean;
  onReloadChange: (value: boolean) => void;
  onRefresh: () => void;
  onSave: (cookie: CookieItem, original?: CookieIdentity) => Promise<CookieActionResult>;
  onRemove: (cookie: CookieIdentity) => Promise<CookieActionResult>;
  onClear: () => Promise<CookieActionResult>;
  onCopy: (cookie: CookieIdentity) => Promise<CookieActionResult>;
  onExport: (format: CookieFormat, to: "clipboard" | "file") => Promise<CookieActionResult>;
  onImport: (text: string | null) => Promise<CookieActionResult>;
  onClose: () => void;
};

type View =
  | { kind: "list" }
  | { kind: "edit"; draft: CookieDraft; original: CookieIdentity | null }
  | { kind: "import"; text: string };

/**
 * Editor de cookies da guia ativa (5.5), na camada acima da página. Mesma ideia da
 * extensão Cookie-Editor: lista com busca, editar todos os campos, criar, apagar um ou
 * todos, importar e exportar (JSON do Cookie-Editor ou cookies.txt) e copiar o valor.
 */
export function CookieEditorPanel(props: CookieEditorPanelProps) {
  const { data, right, top } = props;
  const [view, setView] = useState<View>({ kind: "list" });
  const [query, setQuery] = useState("");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<CookieActionResult>, after?: () => void) => {
    setBusy(true);
    try {
      const result = await action();
      if (result?.message) setFeedback({ ok: result.ok, text: result.message });
      else setFeedback(null);
      if (result?.ok) after?.();
    } finally {
      setBusy(false);
    }
  };

  const shown = filterCookies(data.cookies, query);
  const partition = data.partition ? PARTITION_LABELS[data.partition] : null;

  return (
    <aside
      className="key-panel cookie-panel"
      aria-label="Editor de cookies"
      style={{ right, top, maxHeight: `calc(100vh - ${top + 12}px)` }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && view.kind !== "list") {
          event.preventDefault();
          event.stopPropagation();
          setView({ kind: "list" });
        }
      }}
    >
      <div className="panel-heading">
        <div className="panel-title">
          <span className="key-mark">
            <Cookie />
          </span>
          <div>
            <strong>Cookies</strong>
            <small title={data.host}>
              {data.host || "Sem site"}
              {partition ? ` · ${partition}` : ""}
            </small>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={props.onClose} aria-label="Fechar cookies">
          <X />
        </Button>
      </div>

      {feedback && (
        <p
          className={feedback.ok ? "cookie-note" : "cookie-error"}
          role={feedback.ok ? "status" : "alert"}
        >
          {feedback.text}
        </p>
      )}

      {data.status === "error" ? (
        <p className="cookie-note" role="status">
          {data.message || "Abra um site (http ou https) para ver os cookies dele."}
        </p>
      ) : view.kind === "edit" ? (
        <CookieForm
          draft={view.draft}
          isNew={view.original === null}
          host={data.host}
          busy={busy}
          onChange={(draft) => setView({ ...view, draft })}
          onCancel={() => {
            setFeedback(null);
            setView({ kind: "list" });
          }}
          onSubmit={() => {
            const cookie = cookieOfDraft(view.draft);
            if ("error" in cookie) {
              setFeedback({ ok: false, text: cookie.error });
              return;
            }
            void run(
              () => props.onSave(cookie, view.original ?? undefined),
              () => setView({ kind: "list" }),
            );
          }}
        />
      ) : view.kind === "import" ? (
        <div className="cookie-import">
          <label className="cookie-field">
            <span>Cole o JSON (Cookie-Editor) ou o cookies.txt (Netscape)</span>
            <textarea
              aria-label="Texto para importar"
              rows={8}
              spellCheck={false}
              value={view.text}
              onChange={(event) => setView({ kind: "import", text: event.target.value })}
            />
          </label>
          <p className="cookie-note">Só entram cookies de {data.host} ou dos domínios pais dele.</p>
          <div className="cookie-actions">
            <Button variant="ghost" size="sm" onClick={() => setView({ kind: "list" })}>
              <ArrowLeft /> Voltar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  () => props.onImport(null),
                  () => setView({ kind: "list" }),
                )
              }
            >
              <Upload /> De um arquivo…
            </Button>
            <Button
              size="sm"
              disabled={busy || !view.text.trim()}
              onClick={() =>
                void run(
                  () => props.onImport(view.text),
                  () => setView({ kind: "list" }),
                )
              }
            >
              Importar
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="cookie-toolbar">
            <input
              type="search"
              className="cookie-search"
              placeholder="Buscar por nome, valor ou domínio"
              aria-label="Buscar cookies"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Atualizar a lista"
              title="Atualizar"
              onClick={() => props.onRefresh()}
            >
              <RefreshCw />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Novo cookie"
              title="Novo cookie"
              disabled={data.status !== "ready"}
              onClick={() => {
                setFeedback(null);
                setView({
                  kind: "edit",
                  draft: emptyDraft(data.host, data.secure),
                  original: null,
                });
              }}
            >
              <Plus />
            </Button>
          </div>

          <ul className="cookie-list" aria-label="Cookies do site">
            {data.status === "loading" && data.cookies.length === 0 ? (
              <li className="cookie-empty">Carregando…</li>
            ) : shown.length === 0 ? (
              <li className="cookie-empty">
                {data.cookies.length
                  ? "Nenhum cookie com essa busca."
                  : "Nenhum cookie neste site."}
              </li>
            ) : (
              shown.map((item) => (
                <li key={cookieKey(item)} className="cookie-row" data-cookie={item.name}>
                  <button
                    type="button"
                    className="cookie-main"
                    aria-label={`Editar ${item.name}`}
                    onClick={() => {
                      setFeedback(null);
                      setView({ kind: "edit", draft: draftOf(item), original: identityOf(item) });
                    }}
                  >
                    <strong>{item.name}</strong>
                    <span className="cookie-value">{item.value || "(vazio)"}</span>
                    <small>
                      {item.domain}
                      {item.path !== "/" ? item.path : ""} · {expiryText(item)}
                      {item.secure ? " · Secure" : ""}
                      {item.httpOnly ? " · HttpOnly" : ""}
                    </small>
                  </button>
                  <span className="cookie-row-actions">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Copiar o valor de ${item.name}`}
                      title="Copiar o valor"
                      onClick={() => void run(() => props.onCopy(identityOf(item)))}
                    >
                      <Clipboard />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Apagar ${item.name}`}
                      title="Apagar"
                      disabled={busy}
                      onClick={() => void run(() => props.onRemove(identityOf(item)))}
                    >
                      <Trash2 />
                    </Button>
                  </span>
                </li>
              ))
            )}
          </ul>

          <div className="cookie-footer">
            <label className="cookie-check">
              <input
                type="checkbox"
                checked={props.reload}
                onChange={(event) => props.onReloadChange(event.target.checked)}
              />
              <span>Recarregar a guia depois de mudar</span>
            </label>
            <div className="cookie-actions">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || data.status !== "ready"}
                onClick={() => {
                  setFeedback(null);
                  setView({ kind: "import", text: "" });
                }}
              >
                <Upload /> Importar
              </Button>
              <ExportMenu
                busy={busy}
                onExport={(format, to) => run(() => props.onExport(format, to))}
              />
              {confirmClear ? (
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setConfirmClear(false);
                    void run(() => props.onClear());
                  }}
                  onBlur={() => setConfirmClear(false)}
                >
                  Confirmar: apagar {data.cookies.length}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || data.cookies.length === 0}
                  onClick={() => setConfirmClear(true)}
                >
                  <Trash2 /> Apagar todos
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </aside>
  );
}

function ExportMenu({
  busy,
  onExport,
}: {
  busy: boolean;
  onExport: (format: CookieFormat, to: "clipboard" | "file") => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const pick = (format: CookieFormat, to: "clipboard" | "file") => {
    setOpen(false);
    void onExport(format, to);
  };
  return (
    <span className="cookie-export">
      <Button
        variant="ghost"
        size="sm"
        disabled={busy}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Download /> Exportar
      </Button>
      {open && (
        <span className="cookie-export-menu" role="menu" aria-label="Exportar cookies">
          <button type="button" role="menuitem" onClick={() => pick("json", "clipboard")}>
            Copiar JSON (Cookie-Editor)
          </button>
          <button type="button" role="menuitem" onClick={() => pick("netscape", "clipboard")}>
            Copiar cookies.txt (Netscape)
          </button>
          <button type="button" role="menuitem" onClick={() => pick("json", "file")}>
            Salvar JSON…
          </button>
          <button type="button" role="menuitem" onClick={() => pick("netscape", "file")}>
            Salvar cookies.txt…
          </button>
        </span>
      )}
    </span>
  );
}

function CookieForm({
  draft,
  isNew,
  host,
  busy,
  onChange,
  onCancel,
  onSubmit,
}: {
  draft: CookieDraft;
  isNew: boolean;
  host: string;
  busy: boolean;
  onChange: (draft: CookieDraft) => void;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const set = <K extends keyof CookieDraft>(key: K, value: CookieDraft[K]) =>
    onChange({ ...draft, [key]: value });
  return (
    <form
      className="cookie-form"
      aria-label={isNew ? "Novo cookie" : `Editar ${draft.name}`}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <label className="cookie-field">
        <span>Nome</span>
        <input
          aria-label="Nome"
          value={draft.name}
          spellCheck={false}
          autoFocus={isNew}
          onChange={(event) => set("name", event.target.value)}
        />
      </label>
      <label className="cookie-field">
        <span>Valor</span>
        <textarea
          aria-label="Valor"
          rows={3}
          spellCheck={false}
          value={draft.value}
          onChange={(event) => set("value", event.target.value)}
        />
      </label>
      <div className="cookie-grid">
        <label className="cookie-field">
          <span>Domínio</span>
          <input
            aria-label="Domínio"
            value={draft.domain}
            spellCheck={false}
            placeholder={host}
            onChange={(event) => set("domain", event.target.value)}
          />
        </label>
        <label className="cookie-field">
          <span>Caminho</span>
          <input
            aria-label="Caminho"
            value={draft.path}
            spellCheck={false}
            onChange={(event) => set("path", event.target.value)}
          />
        </label>
      </div>
      <div className="cookie-grid">
        <label className="cookie-field">
          <span>Expira</span>
          <input
            type="datetime-local"
            aria-label="Expira em"
            disabled={draft.session}
            value={draft.expires}
            onChange={(event) => set("expires", event.target.value)}
          />
        </label>
        <label className="cookie-field">
          <span>SameSite</span>
          <select
            aria-label="SameSite"
            value={draft.sameSite}
            onChange={(event) => set("sameSite", event.target.value as CookieDraft["sameSite"])}
          >
            {Object.entries(SAME_SITE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="cookie-flags">
        <label className="cookie-check">
          <input
            type="checkbox"
            checked={draft.session}
            onChange={(event) => set("session", event.target.checked)}
          />
          <span>Sessão</span>
        </label>
        <label className="cookie-check">
          <input
            type="checkbox"
            checked={draft.hostOnly}
            onChange={(event) => set("hostOnly", event.target.checked)}
          />
          <span>Só este host</span>
        </label>
        <label className="cookie-check">
          <input
            type="checkbox"
            checked={draft.secure}
            onChange={(event) => set("secure", event.target.checked)}
          />
          <span>Secure</span>
        </label>
        <label className="cookie-check">
          <input
            type="checkbox"
            checked={draft.httpOnly}
            onChange={(event) => set("httpOnly", event.target.checked)}
          />
          <span>HttpOnly</span>
        </label>
      </div>
      <div className="cookie-actions">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          <ArrowLeft /> Voltar
        </Button>
        <Button type="submit" size="sm" disabled={busy || !draft.name}>
          {isNew ? (
            <>
              <Plus /> Criar
            </>
          ) : (
            <>
              <Pencil /> Salvar
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
