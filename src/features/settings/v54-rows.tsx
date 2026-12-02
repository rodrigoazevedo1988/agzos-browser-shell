import { useEffect, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";
import type { FeatureFlags } from "@/features/browser/desktop-v48";
import {
  SPATIAL_DIRECTIONS,
  type FeaturePrefs,
  type SpatialShortcutId,
} from "@/features/browser/feature-prefs";
import { Toggle } from "@/features/ui/toggle";

import { ShortcutField } from "./v47-rows";

/**
 * 5.4.0: navegação espacial (flag spatial_nav, só no app). Liga/desliga e os combos das
 * quatro direções, que ficam em prefs.features.shortcuts como os das ferramentas.
 */
export function SpatialNavSettings({
  desktop,
  features,
  setFeatures,
  isMac,
}: {
  desktop: DesktopBridge | null;
  features: FeaturePrefs;
  setFeatures: (patch: Partial<FeaturePrefs>) => void;
  isMac: boolean;
}) {
  const [flags, setFlags] = useState<FeatureFlags | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then(setFlags);
    return desktop.onFeatureFlags(setFlags);
  }, [desktop]);
  if (!desktop) {
    return (
      <div className="settings-block">
        <small>A navegação espacial funciona no app para computador.</small>
      </div>
    );
  }
  const enabled = flags?.spatial_nav ?? true;
  return (
    <div className="settings-block">
      <Toggle
        label="Navegação espacial"
        hint="Shift+setas leva o foco ao link ou controle mais próximo naquela direção. Enter abre, Shift+Enter abre o link numa guia nova e Esc sai. Em campos de texto as setas continuam do campo."
        checked={enabled}
        disabled={flags === null}
        onChange={(value) => void desktop.setFeatureFlag("spatial_nav", value).then(setFlags)}
      />
      {enabled &&
        SPATIAL_DIRECTIONS.map((dir) => (
          <ShortcutField
            key={dir}
            id={`spatial.${dir}` satisfies SpatialShortcutId}
            features={features}
            setFeatures={setFeatures}
            isMac={isMac}
          />
        ))}
    </div>
  );
}
