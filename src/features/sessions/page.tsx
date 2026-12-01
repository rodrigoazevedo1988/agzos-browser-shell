import { AppWindow, Layers, Pencil, Replace, Save, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { entryOf, hostOf } from "@/features/browser/store/selectors";
import type { DesktopBridge } from "@/features/browser/desktop";

import {
  addSession,
  defaultSessionName,
  newSavedSessionId,
  parseSavedWindow,
  removeSession,
  renameSession,
  savedWindowOf,
  tabCountOf,
  type SavedSession,
  type SavedWindow,
} from "./model";
import { useSavedSessions } from "./store";

type Scope = "window" | "all" | "pick";

export type SessionOpenMode = "new-window" | "replace";

const dateOf = (time: number) =>
  new Date(time).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Guias de outra janela que o main mandou (validadas como ao restaurar). */
async function otherWindows(desktop: DesktopBridge | null): Promise<SavedWindow[]> {
  if (!desktop) return [];
  const raw = await desktop.sessionWindows().catch(() => []);
  return raw.map(parseSavedWindow).filter((window): window is SavedWindow => window !== null);
}

/**
 * agzos://sessoes (5.3): conjuntos de guias com nome. Salva esta janela, todas as janelas
 * ou só as guias escolhidas; reabre numa janela nova ou no lugar desta. Guias anônimas
 * nunca entram. Não é o mesmo que Session Tab (guia com cookies isolados).
 */
export function SavedSessionsPage({
  desktop,
  current,
  onOpen,
  onNotice,
}: {
  desktop: DesktopBridge | null;
  /** Esta janela, ao vivo (as outras vêm do main). */
  current: Parameters<typeof savedWindowOf>[0];
  onOpen: (windows: SavedWindow[], mode: SessionOpenMode) => void;
  onNotice: (text: string) => void;
}) {
  const { library, loaded, update } = useSavedSessions();
  const [name, setName] = useState("");
  const [scope, setScope] = useState<Scope>("window");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const savable = useMemo(() => current.tabs.filter((tab) => !tab.private), [current.tabs]);
  const privateCount = current.tabs.length - savable.length;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const here = savedWindowOf(current, scope === "pick" ? picked : null);
    const windows = [
      ...(here ? [here] : []),
      ...(scope === "all" ? await otherWindows(desktop) : []),
    ];
    if (!windows.length) {
      onNotice(
        scope === "pick"
          ? "Escolha ao menos uma guia."
          : "Não há guias para salvar (anônimas não entram).",
      );
      return;
    }
    setSaving(true);
    const now = Date.now();
    const label = name.trim() || defaultSessionName(now);
    const ok = await update((list) =>
      addSession(list, { id: newSavedSessionId(), name: label, now, windows }),
    );
    setSaving(false);
    if (!ok) {
      onNotice("Não foi possível salvar a sessão (grande demais ou sem armazenamento).");
      return;
    }
    setName("");
    setPicked(new Set());
    onNotice(`Sessão "${label}" salva.`);
  };

  const rename = async (session: SavedSession, value: string) => {
    setRenaming(null);
    if (!value.trim() || value.trim() === session.name) return;
    await update((list) => renameSession(list, session.id, value, Date.now()));
  };

  return (
    <div className="library-page sessions-page" aria-label="Sessões salvas">
      <header className="library-head">
        <div className="library-title">
          <Layers aria-hidden="true" />
          <div>
            <h1>Sessões salvas</h1>
            <p>
              Guarde um conjunto de guias com um nome e reabra quando quiser. As guias só carregam
              quando você as abre. Guias anônimas nunca são salvas.
            </p>
          </div>
        </div>

        <form className="sessions-save" onSubmit={(event) => void save(event)}>
          <label className="sessions-name">
            <span>Nome</span>
            <input
              value={name}
              maxLength={80}
              placeholder={defaultSessionName(Date.now())}
              aria-label="Nome da sessão"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <fieldset className="sessions-scope">
            <legend>O que salvar</legend>
            <label>
              <input
                type="radio"
                name="sessions-scope"
                checked={scope === "window"}
                onChange={() => setScope("window")}
              />
              Esta janela ({plural(savable.length, "guia", "guias")})
            </label>
            {desktop && (
              <label>
                <input
                  type="radio"
                  name="sessions-scope"
                  checked={scope === "all"}
                  onChange={() => setScope("all")}
                />
                Todas as janelas
              </label>
            )}
            <label>
              <input
                type="radio"
                name="sessions-scope"
                checked={scope === "pick"}
                onChange={() => setScope("pick")}
              />
              Escolher guias
            </label>
          </fieldset>
          {scope === "pick" && (
            <ul className="sessions-pick" aria-label="Guias para salvar">
              {savable.map((tab) => {
                const entry = entryOf(tab);
                const title = entry.kind === "home" ? "Nova aba" : entry.title || entry.url;
                return (
                  <li key={tab.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={picked.has(tab.id)}
                        onChange={(event) =>
                          setPicked((set) => {
                            const next = new Set(set);
                            if (event.target.checked) next.add(tab.id);
                            else next.delete(tab.id);
                            return next;
                          })
                        }
                      />
                      <span>{title}</span>
                      {hostOf(entry.url) && <small>{hostOf(entry.url)}</small>}
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="sessions-save-actions">
            {privateCount > 0 && (
              <small>
                {plural(privateCount, "guia anônima fica", "guias anônimas ficam")} de fora.
              </small>
            )}
            <Button type="submit" size="sm" disabled={saving}>
              <Save /> Salvar sessão
            </Button>
          </div>
        </form>
      </header>

      {loaded && library.items.length === 0 && (
        <p className="library-empty">Nenhuma sessão salva ainda.</p>
      )}

      <ul className="sessions-list" aria-label="Lista de sessões salvas">
        {library.items.map((session) => {
          const count = tabCountOf(session);
          const titles = session.windows.flatMap((window) =>
            window.tabs.map((tab) => {
              const entry = entryOf(tab);
              return entry.kind === "home" ? "Nova aba" : entry.title || entry.url;
            }),
          );
          return (
            <li key={session.id} className="sessions-item" data-session-id={session.id}>
              <div className="sessions-info">
                {renaming?.id === session.id ? (
                  <input
                    autoFocus
                    aria-label="Novo nome da sessão"
                    value={renaming.name}
                    maxLength={80}
                    onChange={(event) => setRenaming({ id: session.id, name: event.target.value })}
                    onBlur={() => void rename(session, renaming.name)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void rename(session, renaming.name);
                      if (event.key === "Escape") setRenaming(null);
                    }}
                  />
                ) : (
                  <strong>{session.name}</strong>
                )}
                <small>
                  {dateOf(session.createdAt)} · {plural(count, "guia", "guias")}
                  {session.windows.length > 1 &&
                    ` · ${plural(session.windows.length, "janela", "janelas")}`}
                </small>
                <p className="sessions-tabs" title={titles.join("\n")}>
                  {titles.slice(0, 4).join(" · ")}
                  {titles.length > 4 && ` · +${titles.length - 4}`}
                </p>
              </div>
              <div className="sessions-actions">
                <Button size="sm" onClick={() => onOpen(session.windows, "new-window")}>
                  <AppWindow /> {desktop ? "Abrir em nova janela" : "Abrir nesta janela"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onOpen(session.windows, "replace")}
                >
                  <Replace /> Substituir esta janela
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Renomear ${session.name}`}
                  title="Renomear"
                  onClick={() => setRenaming({ id: session.id, name: session.name })}
                >
                  <Pencil />
                </Button>
                {confirmDelete === session.id ? (
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      setConfirmDelete(null);
                      void update((list) => removeSession(list, session.id));
                    }}
                    onBlur={() => setConfirmDelete(null)}
                  >
                    Confirmar exclusão
                  </Button>
                ) : (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Excluir ${session.name}`}
                    title="Excluir"
                    onClick={() => setConfirmDelete(session.id)}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
