import { ShieldCheck, X } from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { HomeMode } from "@/features/dashboard/layout";

import type { DesktopBridge } from "../desktop";
import { engineOf } from "../engines";
import { describeCrash } from "../load-errors";
import { StartPage } from "../start-page";
import { entryOf, splitShown } from "../store/selectors";
import type { BrowserState } from "../store/state";
import {
  dropEdge,
  isLeaf,
  nodeAt,
  tileIds,
  tileRects,
  type TileDivider,
  type TileEdge,
  type TileRect,
} from "../tiling";
import type { Tab } from "../types";
import { WebFrame } from "../web-frame";
import { ErrorPage } from "./error-page";

/** Vão entre os panes do tiling (é onde fica a divisória arrastável). */
const TILE_GAP = 6;

/** 5.3: guia arrastada sobre um pane: o alvo e a zona onde ela cairia. */
export type TileDrop = { target: number; edge: TileEdge };

/** Ações das telas de erro e da página sem resposta (guia ativa). */
export type ErrorActions = {
  canBack: boolean;
  onRetry: (id: number) => void;
  onBack: (id: number) => void;
  onAllowCertificate: (id: number) => void;
  onAllowSite: (id: number) => void;
  onSearch: (text: string) => void;
};

export function Viewport({
  state,
  tab,
  loading,
  blockedToday,
  snapshot,
  desktop,
  layoutSignature = "",
  onOpen,
  onRequestAddLink,
  onRemoveLink,
  onOpenDial,
  homeDashboard,
  servicesStrip,
  onHomeMode,
  onRecover,
  errors,
  internal,
  onTileResize,
  onActivatePane,
  onClosePane,
  onCloseSplit,
  tileDrop = null,
}: {
  errors: ErrorActions;
  /** Página da casca (histórico, favoritos, configurações) para o endereço dado. */
  internal: (url: string) => ReactNode;
  state: BrowserState;
  tab: Tab;
  loading: boolean;
  blockedToday: number | null;
  /** Foto da página enquanto o WebContentsView está escondido (painel aberto). */
  snapshot: string | null;
  desktop: DesktopBridge | null;
  /** Muda quando as faixas acima da página (favoritos, permissão, aviso) entram/saem. */
  layoutSignature?: string;
  onOpen: (value: string) => void;
  onRequestAddLink: () => void;
  onRemoveLink: (url: string) => void;
  onOpenDial: () => void;
  /** 5.4: Painel da página inicial (flag dashboard); sem ele, só a discagem. */
  homeDashboard?: ReactNode;
  /** 5.5.8: faixa dos serviços Agzos fixados (nova guia). */
  servicesStrip?: ReactNode;
  onHomeMode?: ((mode: HomeMode) => void) | undefined;
  onRecover: (id: number) => void;
  /**
   * Tela dividida (2.0) / tiling (5.3): arrastar uma divisória, clicar num pane, fechar um
   * pane e desfazer.
   */
  onTileResize?: (path: number[], index: number, position: number) => void;
  onActivatePane?: (id: number) => void;
  onClosePane?: (id: number) => void;
  onCloseSplit?: () => void;
  /** 5.3: guia arrastada da barra: pane alvo e zona (prévia de onde ela cai). */
  tileDrop?: TileDrop | null;
}) {
  const splitRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const split = splitShown(state);
  const tiled = split !== null;
  useLayoutEffect(() => {
    const box = splitRef.current;
    if (!tiled || !box) return;
    const measure = () => {
      const width = Math.round(box.clientWidth);
      const height = Math.round(box.clientHeight);
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [tiled]);

  const contentOf = (paneTab: Tab, active: boolean, pane: boolean) => {
    const current = entryOf(paneTab);
    const rejectedUrl = state.loginRejected[paneTab.id];
    const failure = state.failed[paneTab.id];
    if (rejectedUrl) {
      return (
        <div className="crash-page">
          <ShieldCheck aria-hidden="true" />
          <h1>O Google recusou o login nesta guia</h1>
          <p>
            O Google bloqueia alguns logins feitos em navegadores que ele não reconhece. Você pode
            continuar pelo navegador padrão do sistema ou voltar e tentar de novo.
          </p>
          <div className="fallback-actions">
            <Button onClick={() => void desktop?.openExternal(rejectedUrl)}>
              Entrar pelo navegador do sistema
            </Button>
            <Button variant="outline" onClick={() => void desktop?.goBack(paneTab.id)}>
              Voltar
            </Button>
          </div>
        </div>
      );
    }
    if (state.crashed.includes(paneTab.id)) {
      const crash = describeCrash(state.crashReasons[paneTab.id]);
      return (
        <div className="crash-page" role="alert" aria-label="Guia travada">
          <ShieldCheck aria-hidden="true" />
          <h1>{crash.title}</h1>
          <p>{crash.message}</p>
          <Button onClick={() => onRecover(paneTab.id)}>Recarregar</Button>
        </div>
      );
    }
    if (failure && current.kind === "page") {
      return (
        <ErrorPage
          key={`${paneTab.id}-${failure.url}-${failure.code}`}
          failure={failure}
          canBack={active ? errors.canBack : false}
          onRetry={() => errors.onRetry(paneTab.id)}
          onBack={() => errors.onBack(paneTab.id)}
          onAllowCertificate={() => errors.onAllowCertificate(paneTab.id)}
          onAllowSite={() => errors.onAllowSite(paneTab.id)}
          onSearch={errors.onSearch}
        />
      );
    }
    if (current.kind === "internal") return internal(current.url);
    if (current.kind === "home") {
      return (
        <StartPage
          links={state.links}
          engine={engineOf(state.prefs.engine)}
          blocked={blockedToday}
          prefs={state.prefs}
          onOpen={onOpen}
          onRequestAdd={onRequestAddLink}
          onRemove={onRemoveLink}
          onOpenDial={onOpenDial}
          dashboard={homeDashboard}
          servicesStrip={servicesStrip}
          onHomeMode={onHomeMode}
        />
      );
    }
    return (
      <WebFrame
        key={paneTab.id}
        tabId={paneTab.id}
        title={current.title}
        url={current.url}
        dark={state.prefs.dark}
        privateTab={Boolean(paneTab.private)}
        sessionId={paneTab.session?.id}
        muted={Boolean(paneTab.muted)}
        active={active}
        pane={pane}
        layout={layoutSignature}
      />
    );
  };

  const preview = (id: number) =>
    tileDrop && tileDrop.target === id ? (
      <div
        className={cn("tile-drop-preview", `edge-${tileDrop.edge}`)}
        data-edge={tileDrop.edge}
        aria-hidden="true"
      />
    ) : null;

  const ids = split ? tileIds(split.root) : [];
  const paneTabs = ids
    .map((id) => state.tabs.find((item) => item.id === id))
    .filter((item): item is Tab => item !== undefined);

  if (!split || paneTabs.length !== ids.length || paneTabs.length < 2) {
    return (
      <section className={cn("viewport", tab.private && "private")} data-tile-target={tab.id}>
        {loading && <div className="loading-line" />}
        {contentOf(tab, true, false)}
        {snapshot && <img className="view-snapshot" src={snapshot} alt="" aria-hidden="true" />}
        {preview(tab.id)}
      </section>
    );
  }

  const { panes, dividers } = tileRects(
    split.root,
    { x: 0, y: 0, width: size.width, height: size.height },
    TILE_GAP,
  );

  /** Posição atual da divisória (fração da divisão dela). */
  const positionOf = (divider: TileDivider) => {
    const node = nodeAt(split.root, divider.path);
    if (!node || isLeaf(node)) return 0.5;
    return node.sizes.slice(0, divider.index + 1).reduce((sum, value) => sum + value, 0);
  };

  // Arrastar uma divisória muda só os dois panes vizinhos dela.
  const startDrag = (divider: TileDivider) => (event: PointerEvent<HTMLDivElement>) => {
    const container = splitRef.current?.getBoundingClientRect();
    if (!container || !onTileResize || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const move = (moveEvent: globalThis.PointerEvent) => {
      const position =
        divider.dir === "row"
          ? (moveEvent.clientX - container.left - divider.box.x) / Math.max(1, divider.box.width)
          : (moveEvent.clientY - container.top - divider.box.y) / Math.max(1, divider.box.height);
      onTileResize(divider.path, divider.index, position);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const keyResize = (divider: TileDivider) => (event: KeyboardEvent<HTMLDivElement>) => {
    const back = divider.dir === "row" ? "ArrowLeft" : "ArrowUp";
    const forward = divider.dir === "row" ? "ArrowRight" : "ArrowDown";
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    const step = event.key === forward ? 0.05 : -0.05;
    onTileResize?.(divider.path, divider.index, positionOf(divider) + step);
  };

  const placed = (rect: TileRect | undefined): CSSProperties =>
    rect
      ? { left: rect.x, top: rect.y, width: rect.width, height: rect.height }
      : { display: "none" };

  return (
    <section
      className={cn("viewport split", paneTabs.length > 2 && "tiled")}
      aria-label={paneTabs.length > 2 ? `Tiling com ${paneTabs.length} guias` : "Tela dividida"}
    >
      {loading && <div className="loading-line" />}
      <div className="split-view" ref={splitRef}>
        {paneTabs.map((paneTab) => {
          const active = paneTab.id === state.activeId;
          const title = entryOf(paneTab).title || "Nova aba";
          return (
            <div
              key={paneTab.id}
              className={cn("split-pane", active && "active", paneTab.private && "private")}
              style={placed(panes.get(paneTab.id))}
              data-pane-id={paneTab.id}
              data-tile-target={paneTab.id}
              onPointerDown={() => !active && onActivatePane?.(paneTab.id)}
            >
              <div className="tile-pane-bar">
                <span className="tile-pane-title" title={title}>
                  {title}
                </span>
                {onClosePane && (
                  <button
                    type="button"
                    className="tile-pane-close"
                    aria-label={`Fechar pane ${title}`}
                    title="Fechar pane (a guia continua aberta)"
                    onPointerDown={(event) => event.stopPropagation()}
                    onClick={() => onClosePane(paneTab.id)}
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="tile-pane-body">{contentOf(paneTab, active, true)}</div>
              {preview(paneTab.id)}
            </div>
          );
        })}
        {dividers.map((divider) => (
          <div
            key={`${divider.path.join(".")}:${divider.index}`}
            className={cn("split-divider", divider.dir === "column" && "horizontal")}
            style={placed(divider.rect)}
            role="separator"
            tabIndex={0}
            aria-orientation={divider.dir === "row" ? "vertical" : "horizontal"}
            aria-label="Divisória da tela dividida (arraste; duplo clique desfaz)"
            aria-valuenow={Math.round(positionOf(divider) * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            onPointerDown={startDrag(divider)}
            onKeyDown={keyResize(divider)}
            onDoubleClick={onCloseSplit}
          />
        ))}
      </div>
      {snapshot && <img className="view-snapshot" src={snapshot} alt="" aria-hidden="true" />}
    </section>
  );
}

/** 5.3: pane (ou a área da guia única) sob o ponteiro e a zona dele, para soltar uma guia. */
export function tileDropAt(point: { x: number; y: number }): TileDrop | null {
  for (const element of document.querySelectorAll<HTMLElement>("[data-tile-target]")) {
    const box = element.getBoundingClientRect();
    if (
      point.x < box.left ||
      point.x > box.right ||
      point.y < box.top ||
      point.y > box.bottom ||
      box.width <= 0
    ) {
      continue;
    }
    const target = Number(element.dataset["tileTarget"]);
    if (!Number.isSafeInteger(target)) continue;
    return {
      target,
      edge: dropEdge({ x: box.left, y: box.top, width: box.width, height: box.height }, point),
    };
  }
  return null;
}
