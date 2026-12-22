// 5.4 (flag theme_share): Configurações → Aparência → Temas. Vários temas salvos e um
// ativo, editor (cores, cantos, papel de parede, claro/escuro), exportar/importar
// `.agzostheme` (no app pelos diálogos do main; na web pelo seletor de arquivo) e o
// agendamento por horário.

import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlags } from "@/features/browser/desktop-v48";
import { Toggle } from "@/features/ui/toggle";

import { THEME_PRESETS, presetInMode, themePreset } from "./presets";
import { updateThemes, useActiveTheme, useThemeStore } from "./store";
import {
  MAX_THEME_FILE_BYTES,
  MAX_WALLPAPER_BYTES,
  PANEL_RADIUS,
  TAB_RADIUS,
  WALLPAPER_BLUR,
  WALLPAPER_OPACITY,
  addTheme,
  minutesToTime,
  newThemeId,
  parseThemeFile,
  removeTheme,
  serializeThemeFile,
  setActiveTheme,
  setSchedule,
  themeContentOf,
  themeFileName,
  themeFromLook,
  timeToMinutes,
  updateTheme,
  validWallpaperUrl,
  wallpaperCss,
  wallpaperFromBytes,
  type Theme,
  type ThemeColors,
  type ThemeContent,
} from "./theme";

const COLOR_LABELS: { key: keyof ThemeColors; label: string }[] = [
  { key: "background", label: "Fundo" },
  { key: "foreground", label: "Texto" },
  { key: "accent", label: "Destaque" },
  { key: "bar", label: "Barra" },
];

const IMPORT_ERRORS: Record<string, string> = {
  size: "O arquivo passa de 2 MB",
  format: "O arquivo não é um tema do Agzos",
  read: "Não foi possível ler o arquivo",
  unavailable: "Temas compartilháveis estão desligados",
};

type Filter = "all" | "dark" | "light";
const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "dark", label: "Escuros" },
  { id: "light", label: "Claros" },
];

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Miniatura da janela do navegador com as cores do tema. */
function Preview({ theme }: { theme: ThemeContent }) {
  const { background, foreground, accent, bar } = theme.colors;
  const style = {
    "--p-bg": background,
    "--p-fg": foreground,
    "--p-accent": accent,
    "--p-bar": bar,
    "--p-radius": `${Math.round(theme.radius.tabs / 2)}px`,
  } as CSSProperties;
  return (
    <span className="themes-preview" aria-hidden="true" style={style}>
      <span className="themes-preview-tabs">
        <i />
        <i />
      </span>
      <span className="themes-preview-bar">
        <i />
      </span>
      <span
        className="themes-preview-page"
        style={theme.wallpaper ? { backgroundImage: wallpaperCss(theme.wallpaper) } : undefined}
      >
        <i />
        <i />
        <i />
      </span>
    </span>
  );
}

/** Aviso na cor de acento: com um tema ativo, vale a cor dele. */
export function AccentNote() {
  const theme = useActiveTheme();
  if (!theme) return null;
  return (
    <small>
      O tema {theme.name} usa a própria cor. A escolhida aqui vale com o tema Agzos (Padrão).
    </small>
  );
}

export function ThemeSettings({
  desktop,
  look,
}: {
  desktop: DesktopBridge | null;
  /** Visual de agora (modo e acento das preferências): base do "Novo tema". */
  look: { dark: boolean; accentColor: string };
}) {
  const { library, loaded } = useThemeStore();
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ThemeContent | null>(null);
  const [urlText, setUrlText] = useState("");
  const importInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then(setFlags);
    return desktop.onFeatureFlags(setFlags);
  }, [desktop]);
  const enabled = !desktop || (flags?.theme_share ?? true);

  const editing: Theme | null =
    library.themes.find((theme) => theme.id === editingId) ??
    library.themes.find((theme) => theme.id === library.activeId) ??
    null;
  const preset = themePreset(library.activeId);

  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const words = plain(search).split(/\s+/).filter(Boolean);
  const shown = [...library.themes, ...THEME_PRESETS].filter((theme) => {
    if (filter !== "all" && theme.mode !== filter) return false;
    const text = plain(`${theme.name} ${"keywords" in theme ? theme.keywords : "meu"}`);
    return words.every((word) => text.includes(word));
  });

  // A galeria abre já no tema em uso.
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = gallery.current;
    const active = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && active) list.scrollTop = active.offsetTop - list.offsetTop - 8;
  }, [loaded, enabled]);

  // Rascunho do tema em edição: muda na hora e grava com um pequeno atraso.
  const draftFor = useRef<string | null>(null);
  useEffect(() => {
    if (!editing) {
      draftFor.current = null;
      setDraft(null);
      return;
    }
    if (draftFor.current !== editing.id) {
      draftFor.current = editing.id;
      setDraft(themeContentOf(editing));
      setUrlText(editing.wallpaper?.kind === "url" ? editing.wallpaper.url : "");
    }
  }, [editing]);

  const editingKey = editing?.id ?? null;
  const draftJson = draft ? JSON.stringify(draft) : null;
  useEffect(() => {
    if (!editingKey || !draftJson) return;
    const stored = library.themes.find((theme) => theme.id === editingKey);
    if (!stored || JSON.stringify(themeContentOf(stored)) === draftJson) return;
    const timer = window.setTimeout(() => {
      const content = JSON.parse(draftJson) as ThemeContent;
      void updateThemes((current) => updateTheme(current, editingKey, content, Date.now())).then(
        (result) => setError(result.ok ? null : result.error),
      );
    }, 250);
    return () => window.clearTimeout(timer);
  }, [editingKey, draftJson, library]);

  const patch = (change: Partial<ThemeContent>) =>
    setDraft((current) => (current ? { ...current, ...change } : current));

  const report = (
    result: { ok: boolean; error?: string | undefined },
    success: string | null = null,
  ) => {
    setError(result.ok ? null : (result.error ?? "Falhou"));
    setMessage(result.ok ? success : null);
  };

  /** Tema novo: do visual de agora ou, com um tema pronto ativo, uma cópia dele. */
  const create = async () => {
    const id = newThemeId();
    const result = await updateThemes((current) =>
      addTheme(
        current,
        preset
          ? { ...themeContentOf(preset), name: `${preset.name} (meu)` }
          : themeFromLook(look, `Tema ${current.themes.length + 1}`),
        { id, now: Date.now(), activate: true },
      ),
    );
    if (result.ok) setEditingId(id);
    report(result);
  };

  const importText = async (text: string) => {
    const parsed = parseThemeFile(text);
    if (!parsed.ok) {
      report(parsed);
      return;
    }
    const id = newThemeId();
    const result = await updateThemes((current) =>
      addTheme(current, parsed.value, { id, now: Date.now(), activate: true }),
    );
    if (result.ok) setEditingId(id);
    report(result, result.ok ? `Tema "${parsed.value.name}" importado` : null);
  };

  const onImport = async () => {
    if (!desktop) {
      importInput.current?.click();
      return;
    }
    const result = await desktop.themeImport();
    if (result.ok) await importText(result.text);
    else if (result.error !== "canceled") report({ ok: false, error: IMPORT_ERRORS[result.error] });
  };

  const onImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_THEME_FILE_BYTES) {
      report({ ok: false, error: IMPORT_ERRORS["size"] });
      return;
    }
    await importText(await file.text());
  };

  const onExport = async () => {
    const content = draft ?? preset;
    if (!content) return;
    const text = serializeThemeFile(content);
    if (desktop) {
      const result = await desktop.themeExport(content.name, text);
      if (result.ok) report(result, `Tema exportado em ${result.fileName}`);
      else if (result.error !== "canceled")
        report({ ok: false, error: "Não foi possível exportar" });
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = themeFileName(content.name);
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    report({ ok: true }, "Tema exportado");
  };

  const onImageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_WALLPAPER_BYTES) {
      report({ ok: false, error: "A imagem passa de 1 MB" });
      return;
    }
    const result = wallpaperFromBytes(new Uint8Array(await file.arrayBuffer()));
    if (!result.ok) {
      report(result);
      return;
    }
    setUrlText("");
    patch({ wallpaper: result.value });
    report({ ok: true });
  };

  const onRemove = async () => {
    if (!editing) return;
    const result = await updateThemes((current) => removeTheme(current, editing.id));
    setEditingId(null);
    report(result);
  };

  const { schedule } = library;
  const range = (
    label: string,
    value: number,
    limits: { min: number; max: number },
    onValue: (value: number) => void,
    unit = "px",
  ) => (
    <label>
      <span>
        {label}: {value}
        {unit}
      </span>
      <input
        type="range"
        aria-label={label}
        min={limits.min}
        max={limits.max}
        step={1}
        value={value}
        onChange={(event) => onValue(Number(event.target.value))}
      />
    </label>
  );

  return (
    <div className="settings-block themes-editor" data-testid="themes-editor">
      {desktop && (
        <Toggle
          label="Temas compartilháveis"
          hint="Cores, cantos e papel de parede em temas que você pode exportar e importar (.agzostheme)"
          checked={enabled}
          disabled={flags === null}
          onChange={(value) => void desktop.setFeatureFlag("theme_share", value).then(setFlags)}
        />
      )}
      {enabled && (
        <>
          <div className="flex flex-col gap-1">
            <strong>Temas</strong>
            <small>
              Clique para aplicar em todas as janelas. &quot;Agzos&quot; é o padrão, com o modo e a
              cor de acento que você escolheu.
            </small>
          </div>
          <div className="themes-tools">
            <div className="theme-choice" role="group" aria-label="Filtrar temas">
              {FILTERS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={filter === item.id}
                  onClick={() => setFilter(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <input
              type="search"
              placeholder="Buscar tema…"
              aria-label="Buscar tema"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <small aria-live="polite">
              {shown.length === 1 ? "1 tema" : `${shown.length} temas`}
            </small>
          </div>
          <div className="themes-list" role="group" aria-label="Galeria de temas" ref={gallery}>
            {words.length === 0 && (
              <button
                type="button"
                className="themes-item"
                aria-pressed={library.activeId === null}
                onClick={() => {
                  setEditingId(null);
                  void updateThemes((current) => setActiveTheme(current, null));
                }}
              >
                <Preview theme={themeFromLook(look)} />
                <strong>Agzos</strong>
                <small>Padrão</small>
              </button>
            )}
            {shown.map((theme) => (
              <button
                key={theme.id}
                type="button"
                className="themes-item"
                aria-pressed={library.activeId === theme.id}
                aria-label={`Tema ${theme.name}`}
                onClick={() => {
                  setEditingId(themePreset(theme.id) ? null : theme.id);
                  void updateThemes((current) => setActiveTheme(current, theme.id));
                }}
              >
                <Preview theme={theme} />
                <strong>{theme.name}</strong>
                <small>
                  {themePreset(theme.id) ? (theme.mode === "dark" ? "Escuro" : "Claro") : "Meu"}
                </small>
              </button>
            ))}
            {shown.length === 0 && <p className="themes-note">Nenhum tema com essa busca.</p>}
          </div>
          <div className="themes-actions">
            <Button size="sm" variant="outline" disabled={!loaded} onClick={() => void create()}>
              {preset ? "Personalizar este tema" : "Novo tema"}
            </Button>
            <Button size="sm" variant="outline" disabled={!loaded} onClick={() => void onImport()}>
              Importar tema…
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!draft && !preset}
              onClick={() => void onExport()}
            >
              Exportar tema…
            </Button>
            <Button size="sm" variant="outline" disabled={!editing} onClick={() => void onRemove()}>
              Excluir tema
            </Button>
            <input
              ref={importInput}
              type="file"
              accept=".agzostheme,application/json"
              hidden
              aria-label="Arquivo de tema"
              onChange={(event) => void onImportFile(event)}
            />
          </div>
          {error && (
            <p className="themes-error" role="alert">
              {error}
            </p>
          )}
          {message && (
            <p className="themes-note" role="status">
              {message}
            </p>
          )}

          {draft && editing && (
            <div className="flex flex-col gap-3" aria-label="Editar tema" role="group">
              <strong>Editar “{editing.name}”</strong>
              <div className="themes-form">
                <label>
                  <span>Nome</span>
                  <input
                    type="text"
                    aria-label="Nome do tema"
                    maxLength={60}
                    value={draft.name}
                    onChange={(event) =>
                      event.target.value.trim() && patch({ name: event.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Modo</span>
                  <select
                    aria-label="Modo do tema"
                    value={draft.mode}
                    onChange={(event) =>
                      patch({ mode: event.target.value === "light" ? "light" : "dark" })
                    }
                  >
                    <option value="dark">Escuro</option>
                    <option value="light">Claro</option>
                  </select>
                </label>
                {COLOR_LABELS.map(({ key, label }) => (
                  <label key={key}>
                    <span>{label}</span>
                    <input
                      type="color"
                      aria-label={`Cor: ${label}`}
                      value={draft.colors[key]}
                      onChange={(event) =>
                        patch({
                          colors: { ...draft.colors, [key]: event.target.value.toLowerCase() },
                        })
                      }
                    />
                  </label>
                ))}
                {range("Cantos das guias", draft.radius.tabs, TAB_RADIUS, (tabs) =>
                  patch({ radius: { ...draft.radius, tabs } }),
                )}
                {range("Cantos dos painéis", draft.radius.panels, PANEL_RADIUS, (panels) =>
                  patch({ radius: { ...draft.radius, panels } }),
                )}
              </div>

              <strong>Papel de parede da página inicial</strong>
              <div className="themes-actions">
                <Button size="sm" variant="outline" onClick={() => imageInput.current?.click()}>
                  Escolher imagem…
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!draft.wallpaper}
                  onClick={() => {
                    setUrlText("");
                    patch({ wallpaper: null });
                  }}
                >
                  Remover imagem
                </Button>
                <input
                  ref={imageInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  aria-label="Imagem do papel de parede"
                  onChange={(event) => void onImageFile(event)}
                />
              </div>
              <div className="themes-form">
                <label>
                  <span>Ou endereço (https)</span>
                  <input
                    type="url"
                    aria-label="Endereço do papel de parede"
                    placeholder="https://…"
                    value={urlText}
                    onChange={(event) => {
                      setUrlText(event.target.value);
                      const url = validWallpaperUrl(event.target.value.trim());
                      if (url) patch({ wallpaper: { kind: "url", url } });
                    }}
                  />
                </label>
                {range("Desfoque", draft.wallpaperBlur, WALLPAPER_BLUR, (wallpaperBlur) =>
                  patch({ wallpaperBlur }),
                )}
                {range(
                  "Opacidade",
                  draft.wallpaperOpacity,
                  WALLPAPER_OPACITY,
                  (wallpaperOpacity) => patch({ wallpaperOpacity }),
                  "%",
                )}
              </div>
              <small className="themes-note">
                Imagem PNG, JPEG ou WebP de até 1 MB; ela vai junto no arquivo exportado.
              </small>
            </div>
          )}

          <Toggle
            label="Trocar de tema pelo horário"
            hint="Um tema de dia e outro de noite (por exemplo, claro de dia e escuro à noite)"
            checked={schedule.enabled}
            onChange={(on) =>
              void updateThemes((current) =>
                setSchedule(current, {
                  enabled: on,
                  dayThemeId:
                    current.schedule.dayThemeId ??
                    presetInMode(current.activeId, "light") ??
                    current.themes[0]?.id ??
                    null,
                  nightThemeId:
                    current.schedule.nightThemeId ??
                    presetInMode(current.activeId, "dark") ??
                    current.themes[1]?.id ??
                    current.themes[0]?.id ??
                    null,
                }),
              )
            }
          />
          {schedule.enabled && (
            <div className="themes-form" role="group" aria-label="Agendamento do tema">
              {(
                [
                  { which: "day", label: "Tema de dia", id: schedule.dayThemeId },
                  { which: "night", label: "Tema de noite", id: schedule.nightThemeId },
                ] as const
              ).map((item) => (
                <label key={item.which}>
                  <span>{item.label}</span>
                  <select
                    aria-label={item.label}
                    value={item.id ?? ""}
                    onChange={(event) =>
                      void updateThemes((current) =>
                        setSchedule(
                          current,
                          item.which === "day"
                            ? { dayThemeId: event.target.value || null }
                            : { nightThemeId: event.target.value || null },
                        ),
                      )
                    }
                  >
                    <option value="">Tema escolhido acima</option>
                    {[
                      { label: "Meus temas", themes: library.themes },
                      { label: "Temas prontos", themes: THEME_PRESETS },
                    ].map(
                      ({ label, themes }) =>
                        themes.length > 0 && (
                          <optgroup key={label} label={label}>
                            {themes.map((theme) => (
                              <option key={theme.id} value={theme.id}>
                                {theme.name}
                              </option>
                            ))}
                          </optgroup>
                        ),
                    )}
                  </select>
                </label>
              ))}
              {(
                [
                  { which: "dayStart", label: "Dia começa às", value: schedule.dayStart },
                  { which: "nightStart", label: "Noite começa às", value: schedule.nightStart },
                ] as const
              ).map((item) => (
                <label key={item.which}>
                  <span>{item.label}</span>
                  <input
                    type="time"
                    aria-label={item.label}
                    value={minutesToTime(item.value)}
                    onChange={(event) => {
                      const minutes = timeToMinutes(event.target.value);
                      if (minutes === null) return;
                      void updateThemes((current) =>
                        setSchedule(current, { [item.which]: minutes }),
                      );
                    }}
                  />
                </label>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
