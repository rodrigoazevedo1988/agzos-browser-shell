import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { DesktopBridge } from "@/features/browser/desktop";
import { formatBytes } from "@/features/downloads/format";

import type { ChunkResult, TestResult } from "./queue-bridge";
import { durationText, errorKindLabel, labErrorText, speedText } from "./logic";

type Outcome = { kind: "info"; result: TestResult } | { kind: "chunk"; result: ChunkResult };

/**
 * Testador (5.1): "Testar" lê o link (--simulate -J) e mostra extrator, formatos e o erro
 * classificado; "Testar trecho" baixa uns segundos numa pasta temporária e apaga. Cookies só da
 * guia aberta do mesmo site, User-Agent e Referer validados no main.
 */
export function LabPanel({
  desktop,
  onNotice,
}: {
  desktop: DesktopBridge;
  onNotice: (text: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [cookies, setCookies] = useState(true);
  const [userAgent, setUserAgent] = useState("");
  const [referer, setReferer] = useState("");
  const [busy, setBusy] = useState<"info" | "chunk" | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const options = () => ({
    url: url.trim(),
    cookies,
    ...(userAgent.trim() ? { userAgent: userAgent.trim() } : {}),
    ...(referer.trim() ? { referer: referer.trim() } : {}),
  });

  const run = async (kind: "info" | "chunk") => {
    if (!url.trim()) return;
    setBusy(kind);
    setOutcome(null);
    try {
      if (kind === "info") {
        setOutcome({ kind, result: await desktop.ytdlpTest(options()) });
      } else {
        setOutcome({ kind, result: await desktop.ytdlpTestChunk(options()) });
      }
    } catch {
      onNotice("O teste não pôde ser executado.");
    } finally {
      setBusy(null);
    }
  };

  const copyLog = (log: string[] | undefined) => {
    if (!log?.length) return;
    void desktop.clipboardWrite(log.join("\n")).then(() => onNotice("Log copiado."));
  };

  return (
    <div className="yq-pane">
      <div className="yq-row">
        <input
          type="url"
          value={url}
          placeholder="Cole o link a testar"
          aria-label="Link a testar"
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.stopPropagation();
              void run("info");
            }
          }}
        />
        <Button size="sm" disabled={busy !== null || !url.trim()} onClick={() => void run("info")}>
          {busy === "info" ? "Testando…" : "Testar"}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={busy !== null || !url.trim()}
          onClick={() => void run("chunk")}
        >
          {busy === "chunk" ? "Baixando trecho…" : "Testar trecho"}
        </Button>
      </div>
      <div className="yq-row yq-opts">
        <label className="yq-check">
          <input
            type="checkbox"
            checked={cookies}
            onChange={(event) => setCookies(event.target.checked)}
          />
          Usar os cookies de uma guia aberta deste site
        </label>
        <input
          value={userAgent}
          maxLength={300}
          placeholder="User-Agent (opcional)"
          aria-label="User-Agent"
          onChange={(event) => setUserAgent(event.target.value)}
        />
        <input
          value={referer}
          maxLength={2048}
          placeholder="Referer (opcional, http/https)"
          aria-label="Referer"
          onChange={(event) => setReferer(event.target.value)}
        />
      </div>

      {outcome?.kind === "info" && <InfoResult result={outcome.result} onCopy={copyLog} />}
      {outcome?.kind === "chunk" && <ChunkView result={outcome.result} onCopy={copyLog} />}
    </div>
  );
}

function Failure({
  result,
  onCopy,
}: {
  result: {
    error?: string;
    errorKind?: string | null;
    message?: string;
    hint?: string;
    detail?: string;
    needsCookies?: boolean;
    withCookies?: boolean;
    log?: string[];
  };
  onCopy: (log: string[] | undefined) => void;
}) {
  const text = labErrorText(result.error);
  return (
    <div className="yq-result is-error" role="alert">
      <p>
        <strong>{text ? "Não foi possível testar" : errorKindLabel(result.errorKind)}</strong>
        {" · "}
        {text || result.message || result.hint}
      </p>
      {!text && result.hint && result.hint !== result.message && <p>{result.hint}</p>}
      {result.needsCookies && !result.withCookies && (
        <p>Tente de novo com os cookies de uma guia aberta e logada neste site.</p>
      )}
      {result.detail && <code>{result.detail}</code>}
      <LogBox log={result.log} onCopy={onCopy} />
    </div>
  );
}

function LogBox({
  log,
  onCopy,
}: {
  log: string[] | undefined;
  onCopy: (log: string[] | undefined) => void;
}) {
  if (!log?.length) return null;
  return (
    <details className="yq-log">
      <summary>Log do yt-dlp ({log.length} linhas, sem cookies nem tokens)</summary>
      <pre>{log.join("\n")}</pre>
      <Button variant="ghost" size="sm" onClick={() => onCopy(log)}>
        Copiar log
      </Button>
    </details>
  );
}

function InfoResult({
  result,
  onCopy,
}: {
  result: TestResult;
  onCopy: (log: string[] | undefined) => void;
}) {
  if (!result.ok || !result.info) return <Failure result={result} onCopy={onCopy} />;
  const { info } = result;
  return (
    <div className="yq-result" role="status">
      <dl className="yq-facts">
        <dt>Extrator</dt>
        <dd>{info.extractor || "—"}</dd>
        <dt>Título</dt>
        <dd>{info.title || "—"}</dd>
        <dt>Duração</dt>
        <dd>{info.live ? "Ao vivo" : durationText(info.duration)}</dd>
        <dt>DRM</dt>
        <dd>{info.drm ? "Sim: não dá para baixar" : "Não"}</dd>
        <dt>Cookies</dt>
        <dd>
          {result.withCookies
            ? "Usados nesta consulta"
            : result.needsCookies
              ? "O vídeo exige idade mínima: teste com os cookies da guia logada"
              : "Não foram necessários"}
        </dd>
        <dt>Tempo</dt>
        <dd>{result.ms ? `${(result.ms / 1000).toFixed(1)} s` : "—"}</dd>
      </dl>
      {info.drm && <p className="yq-error">{result.hint}</p>}
      <div className="yq-table-wrap">
        <table className="yq-table">
          <caption>
            {info.formatCount} formatos
            {info.formatCount > info.formats.length ? " (primeiros)" : ""}
          </caption>
          <thead>
            <tr>
              <th>ID</th>
              <th>Tipo</th>
              <th>Resolução</th>
              <th>Ext</th>
              <th>Codecs</th>
              <th>Tamanho</th>
              <th>kbps</th>
              <th>Protocolo</th>
            </tr>
          </thead>
          <tbody>
            {info.formats.map((format) => (
              <tr key={format.id + format.protocol + format.ext + format.resolution}>
                <td>{format.id}</td>
                <td>{format.kind}</td>
                <td>
                  {format.resolution || "—"}
                  {format.fps ? ` · ${format.fps}fps` : ""}
                </td>
                <td>{format.ext}</td>
                <td>{[format.vcodec, format.acodec].filter(Boolean).join(" + ") || "—"}</td>
                <td>{format.size ? formatBytes(format.size) : "—"}</td>
                <td>{format.bitrate ?? "—"}</td>
                <td>{format.protocol || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <LogBox log={result.log} onCopy={onCopy} />
    </div>
  );
}

function ChunkView({
  result,
  onCopy,
}: {
  result: ChunkResult;
  onCopy: (log: string[] | undefined) => void;
}) {
  if (!result.ok) return <Failure result={result} onCopy={onCopy} />;
  return (
    <div className="yq-result" role="status">
      <p>
        <strong>O trecho baixou.</strong> {formatBytes(result.bytes ?? 0)} em{" "}
        {((result.ms ?? 0) / 1000).toFixed(1)} s ({speedText(result.speed)}).{" "}
        {result.mode === "sections"
          ? "Só os primeiros segundos (com ffmpeg)."
          : "Sem ffmpeg: parou depois do primeiro bloco."}{" "}
        O arquivo de teste já foi apagado.
      </p>
      <LogBox log={result.log} onCopy={onCopy} />
    </div>
  );
}
