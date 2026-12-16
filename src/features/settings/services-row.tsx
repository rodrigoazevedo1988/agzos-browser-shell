import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ServiceView } from "@/features/account/services-bridge";
import type { AgzosServicesPrefs, ServicesShowIn } from "@/features/account/services-model";
import { desktopBridge } from "@/features/browser/desktop";
import { Toggle } from "@/features/ui/toggle";

export type ServicesAdmin = {
  onManage: () => void;
  pinned: ServiceView[];
  onUnpin: (slug: string) => void;
};

/** Configurações › Apps e extensões › Serviços Agzos: o liga/desliga do recurso e onde aparecem. */
export function ServicesSetting({
  prefs,
  onChange,
  admin,
}: {
  prefs: AgzosServicesPrefs;
  onChange: (next: AgzosServicesPrefs) => void;
  admin: ServicesAdmin | null | undefined;
}) {
  const desktop = desktopBridge();
  const [flag, setFlag] = useState<boolean | null>(null);
  useEffect(() => {
    if (!desktop) return;
    void desktop.featureFlags().then((flags) => setFlag(flags.agzos_services !== false));
    return desktop.onFeatureFlags((flags) => setFlag(flags.agzos_services !== false));
  }, [desktop]);
  const on = flag !== false;
  const show = (key: keyof ServicesShowIn, value: boolean) =>
    onChange({ ...prefs, showIn: { ...prefs.showIn, [key]: value } });
  return (
    <div className="settings-block svc-setting">
      <Toggle
        label="Recurso Serviços Agzos"
        hint="Desligado, os serviços somem da conta, da barra lateral, do menu, da nova guia e da barra de endereço."
        checked={on}
        disabled={flag === null}
        onChange={(value) => {
          void desktop?.setFeatureFlag("agzos_services", value).then((flags) => {
            setFlag(flags.agzos_services !== false);
          });
        }}
      />
      <Toggle
        label="Mostrar no menu ⋯"
        checked={prefs.showIn.menu}
        disabled={!on}
        onChange={(value) => show("menu", value)}
      />
      <Toggle
        label="Mostrar na nova guia"
        hint="Fixados e avisos dos serviços."
        checked={prefs.showIn.newtab}
        disabled={!on}
        onChange={(value) => show("newtab", value)}
      />
      <Toggle
        label="Sugerir na barra de endereço"
        hint="Digitar “off” sugere “Abrir Agzos Office”."
        checked={prefs.showIn.omnibox}
        disabled={!on}
        onChange={(value) => show("omnibox", value)}
      />
      {admin && on && (
        <>
          {admin.pinned.length > 0 ? (
            <ul className="svc-setting-pinned" aria-label="Serviços fixados">
              {admin.pinned.map((service) => (
                <li key={service.slug}>
                  <span>{service.name}</span>
                  <button
                    type="button"
                    className="svc-link"
                    aria-label={`Desafixar ${service.name}`}
                    onClick={() => admin.onUnpin(service.slug)}
                  >
                    Desafixar
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="svc-muted">Nenhum serviço fixado.</p>
          )}
          <div>
            <Button type="button" size="sm" variant="outline" onClick={admin.onManage}>
              Gerenciar serviços
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
