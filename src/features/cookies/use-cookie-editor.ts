/**
 * 5.5 (flag `cookie_editor`): editor de cookies na casca. Busca os cookies da guia ativa
 * no main (só pelo id dela) e monta o painel da camada. Ao trocar de guia ou de endereço
 * com o painel aberto, a lista é lida de novo (nunca mostra cookies de outra guia).
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { DesktopBridge } from "@/features/browser/desktop";
import type { PanelSpec } from "@/features/browser/overlay/panels";

import type {
  CookieExportResult,
  CookieFormat,
  CookieIdentity,
  CookieItem,
  CookieResult,
} from "./bridge";
import { errorText, importText } from "./model";
import type { CookieActionResult, CookiePanelData } from "./panel";

export type CookiePanelKind = "cookies";

const EMPTY: CookiePanelData = {
  status: "loading",
  host: "",
  secure: false,
  partition: null,
  cookies: [],
};

export function useCookieEditorShell({
  desktop,
  enabled,
  panel,
  setPanel,
  activeTabId,
  activeUrl,
}: {
  desktop: DesktopBridge | null;
  /** Flag `cookie_editor` (Configurações → Recursos). */
  enabled: boolean;
  panel: string | null;
  setPanel: (kind: CookiePanelKind | null) => void;
  activeTabId: number;
  activeUrl: string;
}) {
  const [data, setData] = useState<CookiePanelData>(EMPTY);
  const [reload, setReload] = useState(false);
  const request = useRef(0);
  const tabRef = useRef(activeTabId);
  tabRef.current = activeTabId;
  const open = panel === "cookies" && desktop !== null && enabled;

  const apply = useCallback((result: CookieResult) => {
    if (result.ok) {
      setData({
        status: "ready",
        host: result.host,
        secure: result.url.startsWith("https:"),
        partition: result.partition,
        cookies: result.cookies,
      });
    } else if (
      result.error === "page" ||
      result.error === "tab" ||
      result.error === "unavailable"
    ) {
      setData({
        ...EMPTY,
        status: "error",
        partition: result.partition ?? null,
        message: result.message ?? errorText(result.error),
      });
    }
  }, []);

  const refresh = useCallback(() => {
    if (!desktop) return;
    const id = ++request.current;
    const tabId = tabRef.current;
    void desktop
      .cookies("list", { tabId })
      .then((result) => {
        if (id === request.current && tabId === tabRef.current) apply(result);
      })
      .catch(() => undefined);
  }, [desktop, apply]);

  // Abriu, trocou de guia ou de página: lê de novo (e esquece a lista da guia anterior).
  useEffect(() => {
    if (!open) return;
    setData(EMPTY);
    refresh();
  }, [open, activeTabId, activeUrl, refresh]);

  /** Chamada que muda cookies: a resposta já traz a lista nova da mesma guia. */
  const mutate = useCallback(
    async (
      call: (tabId: number) => Promise<CookieResult>,
      ok: (result: CookieResult & { ok: true }) => string,
    ) => {
      const tabId = tabRef.current;
      request.current += 1;
      const result = await call(tabId).catch((): CookieResult => ({
        ok: false,
        error: "ipc",
        message: errorText("ipc"),
      }));
      if (tabId !== tabRef.current) return { ok: false };
      apply(result);
      if (result.ok) return { ok: true, message: ok(result) };
      const message = result.message ?? errorText(result.error);
      return { ok: false, message: message || undefined };
    },
    [apply],
  );

  const toggle = useCallback(() => {
    setPanel(panel === "cookies" ? null : "cookies");
  }, [panel, setPanel]);

  const spec: PanelSpec | null =
    open && desktop
      ? {
          kind: "cookies",
          key: "cookies",
          props: {
            right: 12,
            top: 52,
            data,
            reload,
            onReloadChange: (value: boolean) => setReload(value),
            onRefresh: refresh,
            onSave: (cookie: CookieItem, original?: CookieIdentity) =>
              mutate(
                (tabId) => desktop.cookies("save", { tabId, cookie, original, reload }),
                () => (original ? "Cookie salvo." : "Cookie criado."),
              ),
            onRemove: (cookie: CookieIdentity) =>
              mutate(
                (tabId) => desktop.cookies("remove", { tabId, cookie, reload }),
                () => "Cookie apagado.",
              ),
            onClear: () =>
              mutate(
                (tabId) => desktop.cookies("clear", { tabId, reload }),
                (result) =>
                  result.removed === 1
                    ? "1 cookie apagado."
                    : `${result.removed ?? 0} cookies apagados.`,
              ),
            onImport: (text: string | null) =>
              mutate(
                (tabId) =>
                  desktop.cookies("import", { tabId, ...(text === null ? {} : { text }), reload }),
                (result) => importText(result.imported ?? 0, result.skippedCount ?? 0),
              ),
            onCopy: async (cookie: CookieIdentity): Promise<CookieActionResult> => {
              const result = await desktop
                .cookies("copy", { tabId: tabRef.current, cookie })
                .catch(() => ({ ok: false, message: undefined }));
              return result.ok
                ? { ok: true, message: "Valor copiado." }
                : { ok: false, message: result.message ?? errorText("ipc") };
            },
            onExport: async (
              format: CookieFormat,
              to: "clipboard" | "file",
            ): Promise<CookieActionResult> => {
              const result = await desktop
                .cookies("export", { tabId: tabRef.current, format, to })
                .catch((): CookieExportResult => ({ ok: false, error: "ipc" }));
              if (!result.ok) {
                const message = result.message ?? errorText(result.error);
                return { ok: false, message: message || undefined };
              }
              const what = format === "json" ? "JSON" : "cookies.txt";
              const count = result.count === 1 ? "1 cookie" : `${result.count} cookies`;
              return {
                ok: true,
                message:
                  result.to === "file"
                    ? `${count} ${result.count === 1 ? "salvo" : "salvos"} em ${result.fileName ?? "arquivo"}.`
                    : `${count} ${result.count === 1 ? "copiado" : "copiados"} (${what}).`,
              };
            },
            onClose: () => setPanel(null),
          },
        }
      : null;

  return { toggle, spec, enabled: enabled && desktop !== null };
}
