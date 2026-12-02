import { createElement, Fragment, useMemo, type ReactNode } from "react";

import { sanitizeHtml, type SafeNode } from "./sanitize";

/** Árvore segura → elementos React. Links abrem numa guia nova pela casca. */
function render(nodes: SafeNode[], onOpenUrl: (url: string) => void, prefix = ""): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${prefix}${index}`;
    if (typeof node === "string") return <Fragment key={key}>{node}</Fragment>;
    if (node.tag === "br" || node.tag === "hr") return createElement(node.tag, { key });
    if (node.tag === "img") {
      return (
        <img
          key={key}
          src={node.src}
          alt={node.alt ?? ""}
          loading="lazy"
          referrerPolicy="no-referrer"
          draggable={false}
        />
      );
    }
    const children = render(node.children, onOpenUrl, `${key}.`);
    if (node.tag === "a" && node.href) {
      const href = node.href;
      return (
        <a
          key={key}
          href={href}
          rel="noopener noreferrer"
          onClick={(event) => {
            event.preventDefault();
            onOpenUrl(href);
          }}
        >
          {children}
        </a>
      );
    }
    return createElement(node.tag, { key }, ...children);
  });
}

/** Conteúdo de um item de feed, como elementos React (nunca innerHTML). */
export function FeedContent({
  html,
  base,
  images = true,
  onOpenUrl,
}: {
  html: string;
  base?: string;
  images?: boolean;
  onOpenUrl: (url: string) => void;
}) {
  const nodes = useMemo(() => sanitizeHtml(html, { base, images }), [html, base, images]);
  return <div className="feed-content">{render(nodes, onOpenUrl)}</div>;
}
