import { useCallback, useEffect, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";

import { servicesBridge, type ServicesBridge, type ServicesList } from "./services-bridge";

export type UseServices = {
  /** Ponte do app; null no preview web. */
  bridge: ServicesBridge | null;
  /** Ponte presente e flag `agzos_services` ligada: com false, todas as telas somem. */
  enabled: boolean;
  list: ServicesList | null;
  /** Falha do último carregamento (sem catálogo nem cache). */
  failed: boolean;
  reload: () => Promise<void>;
};

/** Catálogo dos serviços para as telas da casca; a flag manda em todas elas. */
export function useAgzosServices(desktop: DesktopBridge | null): UseServices {
  const bridge = servicesBridge();
  const [flag, setFlag] = useState(false);
  const [list, setList] = useState<ServicesList | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!desktop || !bridge) return;
    let alive = true;
    void desktop
      .featureFlags()
      .then((flags) => alive && setFlag(flags.agzos_services !== false))
      .catch(() => {});
    const off = desktop.onFeatureFlags((flags) => setFlag(flags.agzos_services !== false));
    return () => {
      alive = false;
      off();
    };
  }, [desktop, bridge]);

  const reload = useCallback(async () => {
    if (!bridge) return;
    try {
      setList(await bridge.list());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [bridge]);

  useEffect(() => {
    if (!bridge || !flag) return;
    void reload();
    return bridge.onChange((next) => {
      setList(next);
      setFailed(false);
    });
  }, [bridge, flag, reload]);

  return { bridge, enabled: Boolean(bridge) && flag, list, failed, reload };
}
