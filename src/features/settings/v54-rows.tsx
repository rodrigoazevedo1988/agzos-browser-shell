import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlagName, FeatureFlags } from "@/features/browser/desktop-v48";
import { comboLabel, type FeaturePrefs } from "@/features/browser/feature-prefs";
import {
  defaultToolbarLayout,
  isDefaultToolbarLayout,
  type ToolbarLayout,
} from "@/features/browser/toolbar-layout";
import { Toggle } from "@/features/ui/toggle";

/** Flags do app (no web, null: os recursos ficam ligados e sem o liga/desliga). */
function useFlags(desktop: DesktopBridge | null) {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then(setFlags);
    return desktop.onFeatureFlags(setFlags);
  }, [desktop]);
  const enabled = (name: FeatureFlagName) => !desktop || (flags?.[name] ?? true);
  const set = (name: FeatureFlagName, value: boolean) =>
    void desktop?.setFeatureFlag(name, value).then(setFlags);
  return { flags, enabled, set };
}

/** 5.4: barra de status (flag status_bar e a preferência de mostrar). */
export function StatusBarSetting({
  desktop,
  shown,
  onShown,
}: {
  desktop: DesktopBridge | null;
  shown: boolean;
  onShown: (shown: boolean) => void;
}) {
  const { flags, enabled, set } = useFlags(desktop);
  const on = enabled("status_bar");
  return (
    <div className="settings-block">
      {desktop && (
        <Toggle
          label="Recurso barra de status"
          hint="Desligado, a barra de status e o comando dela somem."
          checked={on}
          disabled={flags === null}
          onChange={(value) => set("status_bar", value)}
        />
      )}
      <Toggle
        label="Mostrar a barra de status"
        hint="Embaixo da janela: carregamento, link sob o cursor, guias, zoom da guia e relógio."
        checked={shown}
        disabled={!on}
        onChange={onShown}
      />
    </div>
  );
}

/** 5.4: "Ocultar a interface" (flag auto_hide_ui) e o atalho dele. */
export function AutoHideSetting({
  desktop,
  isMac,
  shortcuts,
}: {
  desktop: DesktopBridge | null;
  isMac: boolean;
  shortcuts: FeaturePrefs["shortcuts"];
}) {
  const { flags, enabled, set } = useFlags(desktop);
  const combo = shortcuts["ui.autohide"];
  const hint = `Esconde as barras; encoste o mouse numa borda para vê-las. Atalho: ${comboLabel(combo, isMac)} (mude em Atalhos).`;
  return desktop ? (
    <Toggle
      label="Ocultar a interface"
      hint={hint}
      checked={enabled("auto_hide_ui")}
      disabled={flags === null}
      onChange={(value) => set("auto_hide_ui", value)}
    />
  ) : (
    <div className="setting-row">
      <span>
        <strong>Ocultar a interface</strong>
        <small>{hint}</small>
      </span>
    </div>
  );
}

/** 5.4: barras de ferramentas editáveis (flag toolbar_editor) e "Restaurar padrão". */
export function ToolbarEditorSetting({
  desktop,
  layout,
  onLayout,
}: {
  desktop: DesktopBridge | null;
  layout: ToolbarLayout;
  onLayout: (layout: ToolbarLayout) => void;
}) {
  const { flags, enabled, set } = useFlags(desktop);
  const on = enabled("toolbar_editor");
  return (
    <div className="settings-block">
      {desktop && (
        <Toggle
          label="Barras de ferramentas editáveis"
          hint="Clique direito na barra (ou no menu ⋯) → Personalizar barra de ferramentas."
          checked={on}
          disabled={flags === null}
          onChange={(value) => set("toolbar_editor", value)}
        />
      )}
      <div className="setting-row">
        <span>
          <strong>Ordem dos botões</strong>
          <small>
            {isDefaultToolbarLayout(layout)
              ? "Barra de endereço e barra lateral no padrão."
              : "Personalizada. Restaurar volta todos os botões ao lugar de fábrica."}
          </small>
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!on || isDefaultToolbarLayout(layout)}
          onClick={() => onLayout(defaultToolbarLayout())}
        >
          Restaurar padrão
        </Button>
      </div>
    </div>
  );
}
