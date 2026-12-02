import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

/** Notas por página (seção `notes`), as mais recentes primeiro; clicar abre a nota. */
export default function NotesWidget({ size }: WidgetProps) {
  const { notes, openNote } = useDashboard();
  const list = Object.values(notes)
    .filter((note) => note.text.trim())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, size === 2 ? 8 : 5);
  if (!list.length) {
    return (
      <p className="dash-empty">
        Nenhuma nota ainda. Abra uma página e use o painel de notas para escrever.
      </p>
    );
  }
  return (
    <ul className="dash-list">
      {list.map((note) => (
        <li key={note.url}>
          <button
            type="button"
            className="dash-row"
            title={note.url}
            onClick={() => openNote(note)}
          >
            <strong>{note.title || note.url}</strong>
            <small>{note.text.replace(/\s+/g, " ").trim().slice(0, 120)}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}
