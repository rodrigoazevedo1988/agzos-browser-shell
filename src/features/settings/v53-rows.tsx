import { useEffect, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlags } from "@/features/browser/desktop-v48";
import type { StackMode } from "@/features/browser/store/state";
import { Toggle } from "@/features/ui/toggle";

const MODES: { value: StackMode; label: string; hint: string }[] = [
  {
    value: "two-level",
    label: "Duas barras",
    hint: "A pilha aparece como uma guia; as guias dela ficam numa segunda barra logo abaixo.",
  },
  {
    value: "accordion",
    label: "Acordeão",
    hint: "Clicar na pilha abre e fecha as guias dela na própria barra.",
  },
];

/**
 * 5.3: pilhas de guias. Liga/desliga (flag tab_stacks, só no app) e o jeito de mostrar.
 * Empilhar: arraste uma guia e pare sobre outra, ou selecione com Ctrl/Shift+clique e use
 * "Empilhar guias selecionadas" no menu da guia.
 */
export function TabStacksSettings({
  desktop,
  mode,
  onMode,
}: {
  desktop: DesktopBridge | null;
  mode: StackMode;
  onMode: (mode: StackMode) => void;
}) {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then(setFlags);
    return desktop.onFeatureFlags(setFlags);
  }, [desktop]);
  const enabled = !desktop || (flags?.tab_stacks ?? true);
  const current = MODES.find((item) => item.value === mode) ?? MODES[0]!;
  return (
    <div className="settings-block">
      {desktop && (
        <Toggle
          label="Pilhas de guias"
          hint="Arraste uma guia e pare sobre outra para empilhar; Ctrl/Shift+clique seleciona várias."
          checked={enabled}
          disabled={flags === null}
          onChange={(value) => void desktop.setFeatureFlag("tab_stacks", value).then(setFlags)}
        />
      )}
      <div className="flex flex-col gap-1">
        <strong>Como mostrar as pilhas</strong>
        <small>{current.hint} Na barra vertical, as guias da pilha aparecem recuadas.</small>
      </div>
      <div className="theme-choice" role="radiogroup" aria-label="Como mostrar as pilhas">
        {MODES.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={mode === option.value}
            disabled={!enabled}
            onClick={() => onMode(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
