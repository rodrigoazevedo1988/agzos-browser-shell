// 5.5.6: monitor de páginas sem RSS. Prévia dos itens, intervalo e "Escolher itens na página".

import { MousePointerClick } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";

import { previewWatch, subscribeWatch, teachWhenReady, updateWatch } from "./actions";
import { feedErrorText, type PageWatchItem } from "./bridge";
import type { FeedWatch } from "./model";
import { patchWatchDraft, setWatchDraft, type WatchDraft } from "./watch-draft";

export const WATCH_INTERVALS: { value: FeedWatch["every"]; label: string }[] = [
  { value: 15, label: "15 min" },
  { value: 60, label: "1 h" },
  { value: 360, label: "6 h" },
];

/** Só http(s) vira imagem do cartão (a prévia vem de um site qualquer). */
const imageOf = (value: string | undefined) =>
  value && /^https?:\/\//i.test(value) ? value : null;

export function EveryPicker({
  value,
  onChange,
}: {
  value: FeedWatch["every"];
  onChange: (value: FeedWatch["every"]) => void;
}) {
  return (
    <select
      aria-label="Intervalo da checagem"
      value={value}
      onChange={(event) => onChange(Number(event.target.value) as FeedWatch["every"])}
    >
      {WATCH_INTERVALS.map((option) => (
        <option key={option.value} value={option.value}>
          Checar a cada {option.label}
        </option>
      ))}
    </select>
  );
}

type Preview =
  | { state: "loading" }
  | { state: "ok"; items: PageWatchItem[]; route: string }
  | { state: "error"; error: string };

export function WatchPanel({
  desktop,
  draft,
  folderId,
  onOpenForTeach,
  onNotice,
  onSaved,
}: {
  desktop: DesktopBridge | null;
  draft: WatchDraft;
  folderId: string | null;
  onOpenForTeach: (url: string) => number;
  onNotice: (text: string) => void;
  onSaved: (url: string) => void;
}) {
  const [preview, setPreview] = useState<Preview>({ state: "loading" });
  const [saving, setSaving] = useState(false);
  const { url, every, selector, count, teachTab, editId } = draft;
  const seq = useRef(0);

  useEffect(() => {
    // Aguardando a guia de ensinar: a prévia espera o seletor chegar.
    if (teachTab !== undefined) return;
    const mine = ++seq.current;
    setPreview({ state: "loading" });
    void previewWatch(desktop, url, {
      mode: "auto",
      every,
      ...(selector ? { selector } : {}),
    }).then((result) => {
      if (mine !== seq.current) return;
      setPreview(
        result.ok
          ? { state: "ok", items: result.items ?? [], route: String(result.route ?? "light") }
          : { state: "error", error: result.error ?? "render" },
      );
    });
  }, [desktop, url, every, selector, teachTab]);

  const teach = () => {
    if (!desktop || teachTab !== undefined) return;
    const tabId = onOpenForTeach(url);
    patchWatchDraft({ teachTab: tabId });
    void teachWhenReady(desktop, tabId).then((ok) => {
      if (!ok) {
        patchWatchDraft({ teachTab: undefined });
        onNotice("Não foi possível ligar a escolha de itens nessa guia.");
      }
    });
  };

  const watchOf = (): FeedWatch => ({
    every,
    // A prévia leve não achou o seletor e o navegador achou: guarda a rota que funciona.
    mode: selector && preview.state === "ok" && preview.route === "render" ? "render" : "auto",
    ...(selector ? { selector } : {}),
  });

  const save = async () => {
    if (saving || preview.state !== "ok") return;
    setSaving(true);
    try {
      if (editId) {
        const ok = await updateWatch(desktop, editId, url, watchOf());
        if (!ok) {
          onNotice("Não foi possível gravar a assinatura.");
          return;
        }
        onNotice("Itens atualizados.");
      } else {
        const result = await subscribeWatch(desktop, url, watchOf(), undefined, folderId);
        if (!result.ok) {
          onNotice(result.message);
          return;
        }
        onNotice(`Monitorando: ${result.title}.`);
      }
      setWatchDraft(null);
      onSaved(url);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="feeds-watch" aria-label="Monitorar esta página">
      <header>
        <h2>Monitorar esta página</h2>
        <p className="feeds-watch-url">{url}</p>
        <p>
          Esta página não tem feed. O app confere se aparecem itens novos e avisa, como num feed.
        </p>
      </header>
      <div className="feeds-watch-controls">
        <EveryPicker value={every} onChange={(value) => patchWatchDraft({ every: value })} />
        <Button size="sm" variant="ghost" disabled={teachTab !== undefined} onClick={teach}>
          <MousePointerClick /> Escolher itens na página
        </Button>
      </div>
      {teachTab !== undefined && (
        <p className="library-message">
          Clique num item da página que abriu. Os parecidos são marcados; confirme lá.
        </p>
      )}
      {teachTab === undefined && selector && (
        <p className="feeds-watch-count">
          {count === 1 ? "1 item encontrado" : `${count ?? 0} itens encontrados`}
        </p>
      )}
      {teachTab === undefined && preview.state === "loading" && (
        <p className="library-empty">Buscando os itens…</p>
      )}
      {teachTab === undefined && preview.state === "error" && (
        <p className="library-message">
          {preview.error === "empty" ? "Nenhum item encontrado." : feedErrorText(preview.error)}
          {preview.error === "empty" ? ` ${feedErrorText("empty")}` : ""}
        </p>
      )}
      {teachTab === undefined && preview.state === "ok" && (
        <ul className="feeds-watch-cards">
          {preview.items.map((item) => {
            const image = imageOf(item.image);
            return (
              <li key={item.key} className="feeds-watch-card">
                {image && <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" />}
                <span>{item.title || item.text || item.url || "Item"}</span>
              </li>
            );
          })}
        </ul>
      )}
      <div className="feeds-watch-actions">
        <Button
          size="sm"
          disabled={saving || teachTab !== undefined || preview.state !== "ok"}
          onClick={() => void save()}
        >
          {editId ? "Salvar" : "Assinar"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setWatchDraft(null)}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}
