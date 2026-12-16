import {
  Crown,
  ExternalLink,
  Lock,
  PanelRight,
  Pin,
  PinOff,
  Puzzle,
  RefreshCw,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import "./services.css";
import type {
  ServiceNotice,
  ServiceOpenMode,
  ServicesBridge,
  ServicesList,
  ServicesResult,
  ServiceView,
} from "./services-bridge";
import { installDoneText, serviceInitial, updatedAgo, validServiceIcon } from "./services-model";

/** Tudo que as telas dos serviços precisam da casca (montado em chrome.tsx). */
export type ServicesUi = {
  bridge: ServicesBridge | null;
  enabled: boolean;
  list: ServicesList | null;
  failed: boolean;
  pinned: string[];
  onPin: (slug: string) => void;
  /** Abre (guia, PWA ou painel lateral, conforme o modo). */
  onOpen: (slug: string, mode?: ServiceOpenMode) => Promise<ServicesResult>;
  onReload: () => Promise<void>;
  onOpenLink: (url: string) => void;
};

/** Mensagem em português para o erro que a ponte devolve. */
export function serviceErrorText(error: string | undefined): string {
  if (error === "locked") return "Disponível no Premium.";
  if (error === "login" || error === "logged-out") return "Entre na sua conta Agzos.";
  return "Não foi possível concluir agora. Tente de novo.";
}

/** Ícone do serviço; ausente ou inválido, a inicial do nome. */
export function ServiceIcon({
  service,
  size = 36,
}: {
  service: Pick<ServiceView, "name" | "icon">;
  size?: number;
}) {
  const icon = validServiceIcon(service.icon) ? service.icon : null;
  return (
    <span
      className={cn("svc-icon", !icon && "initial")}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.46) }}
      aria-hidden="true"
    >
      {icon ? <img src={icon} alt="" draggable={false} /> : serviceInitial(service.name)}
    </span>
  );
}

const safeLink = (link: string | undefined) => (link && /^https:\/\//i.test(link) ? link : null);

export function ServiceNotices({
  notices,
  placement,
  onOpenLink,
}: {
  notices: ServiceNotice[];
  placement: ServiceNotice["placement"];
  onOpenLink: (url: string) => void;
}) {
  const shown = notices.filter((notice) => notice.placement === placement);
  if (shown.length === 0) return null;
  return (
    <ul className="svc-notices" aria-label="Avisos dos serviços">
      {shown.map((notice) => {
        const link = safeLink(notice.link);
        return (
          <li key={notice.id} className="svc-notice">
            <span>{notice.text}</span>
            {link && (
              <button type="button" className="svc-link" onClick={() => onOpenLink(link)}>
                Saiba mais
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Faixa de fixados da nova guia (e avisos `newtab`). */
export function ServicesStrip({ ui }: { ui: ServicesUi }) {
  const list = ui.list;
  if (!ui.enabled || !list?.loggedIn) return null;
  const pinned = ui.pinned
    .map((slug) => list.items.find((item) => item.slug === slug))
    .filter((item): item is ServiceView => Boolean(item) && !item!.locked);
  const hasNotices = list.notices.some((notice) => notice.placement === "newtab");
  if (pinned.length === 0 && !hasNotices) return null;
  return (
    <section className="svc-strip" aria-label="Serviços Agzos">
      <ServiceNotices notices={list.notices} placement="newtab" onOpenLink={ui.onOpenLink} />
      {pinned.length > 0 && (
        <div className="svc-strip-row">
          {pinned.map((service) => (
            <button
              key={service.slug}
              type="button"
              className="svc-strip-item"
              title={service.description || service.name}
              onClick={() => void ui.onOpen(service.slug)}
            >
              <ServiceIcon service={service} size={40} />
              <small>{service.name}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function ServiceCard({
  service,
  pinned,
  ui,
  notify,
  onPremium,
}: {
  service: ServiceView;
  pinned: boolean;
  ui: ServicesUi;
  notify: (text: string) => void;
  onPremium: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const run = async <T extends ServicesResult>(
    work: () => Promise<T>,
    done?: string | ((result: T) => string),
  ) => {
    setBusy(true);
    try {
      const result = await work();
      if (!result.ok) notify(`${service.name}: ${serviceErrorText(result.error)}`);
      else if (done) notify(typeof done === "function" ? done(result) : done);
    } catch {
      notify(`${service.name}: ${serviceErrorText(undefined)}`);
    } finally {
      setBusy(false);
    }
  };
  const bridge = ui.bridge;
  return (
    <li
      className={cn("svc-card", service.locked && "locked")}
      data-service={service.slug}
      aria-label={service.name}
    >
      <div className="svc-card-head">
        <ServiceIcon service={service} />
        <strong>{service.name}</strong>
        {service.locked && (
          <span className="svc-badge">
            <Crown aria-hidden="true" /> Premium
          </span>
        )}
      </div>
      <p>{service.description}</p>
      {service.locked ? (
        <div className="svc-actions">
          <button type="button" className="svc-link" onClick={onPremium}>
            <Lock aria-hidden="true" /> Disponível no Premium
          </button>
        </div>
      ) : (
        <div className="svc-actions">
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void run(() => ui.onOpen(service.slug))}
          >
            <ExternalLink aria-hidden="true" /> Abrir
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || service.installed || !bridge}
            onClick={() =>
              bridge &&
              void run(
                () => bridge.install(service.slug),
                (result) => installDoneText(service.name, result),
              )
            }
          >
            {service.installed ? "App instalado" : "Instalar como app"}
          </Button>
          {service.allowPanel && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => ui.onOpen(service.slug, "panel"))}
            >
              <PanelRight aria-hidden="true" /> Abrir no painel lateral
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={pinned}
            onClick={() => ui.onPin(service.slug)}
          >
            {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
            {pinned ? "Desafixar" : "Fixar"}
          </Button>
          {service.hasExtension && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !bridge}
              onClick={() =>
                bridge &&
                void run(
                  () => bridge.installExtension(service.slug),
                  `Extensão de ${service.name} instalada.`,
                )
              }
            >
              <Puzzle aria-hidden="true" /> Instalar extensão
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** Grade da seção Serviços da Conta Agzos. */
export function ServicesGrid({
  ui,
  onPremium,
  notify,
}: {
  ui: ServicesUi;
  onPremium: () => void;
  notify: (text: string) => void;
}): ReactNode {
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const list = ui.list;

  const refresh = async () => {
    if (!ui.bridge) return;
    setRefreshing(true);
    try {
      const result = await ui.bridge.refresh();
      if (!result.ok) notify("Não foi possível atualizar os serviços agora.");
      await ui.onReload();
    } catch {
      notify("Não foi possível atualizar os serviços agora.");
    } finally {
      setRefreshing(false);
      setNow(Date.now());
    }
  };

  if (!list) {
    return ui.failed ? (
      <div className="svc-state" role="alert">
        <p>Não foi possível carregar os serviços agora.</p>
        <Button type="button" size="sm" onClick={() => void ui.onReload()}>
          Tentar de novo
        </Button>
      </div>
    ) : (
      <p className="svc-muted">Carregando…</p>
    );
  }
  if (!list.loggedIn) {
    return <p className="svc-muted">Entre na sua conta Agzos para ver os serviços.</p>;
  }
  return (
    <>
      <ServiceNotices notices={list.notices} placement="conta" onOpenLink={ui.onOpenLink} />
      {list.items.length === 0 && list.fetchedAt != null ? (
        <p className="svc-muted" role="status">
          Nenhum serviço disponível agora.
        </p>
      ) : list.items.length === 0 ? (
        <div className="svc-state" role="status">
          <p>Não foi possível carregar os serviços agora.</p>
          <Button type="button" size="sm" disabled={refreshing} onClick={() => void refresh()}>
            Tentar de novo
          </Button>
        </div>
      ) : (
        <ul className="svc-grid">
          {list.items.map((service) => (
            <ServiceCard
              key={service.slug}
              service={service}
              pinned={ui.pinned.includes(service.slug)}
              ui={ui}
              notify={notify}
              onPremium={onPremium}
            />
          ))}
        </ul>
      )}
      <footer className="svc-foot">
        <span className="svc-muted">{updatedAgo(list.fetchedAt, now)}</span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          <RefreshCw aria-hidden="true" className={cn(refreshing && "spin")} /> Atualizar
        </Button>
      </footer>
    </>
  );
}
