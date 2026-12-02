import { SiteIcon } from "@/features/browser/ui/site-icon";
import { dialHref } from "@/features/dial/dial";

import { useDashboard } from "../context";
import type { WidgetProps } from "../widgets";

/** Sites do Discador, na ordem do usuário; clicar abre na guia. */
export default function SitesWidget({ size }: WidgetProps) {
  const { dial, openUrl } = useDashboard();
  const list = dial.slice(0, size === 2 ? 12 : 6);
  if (!list.length) {
    return <p className="dash-empty">Nenhum site no Discador. Adicione pelo Discador.</p>;
  }
  return (
    <ul className="dash-sites" aria-label="Sites do Discador">
      {list.map((link) => (
        <li key={link.url}>
          <button type="button" title={link.url} onClick={() => openUrl(dialHref(link))}>
            <SiteIcon url={link.url} name={link.name} className="site-icon dash-site-icon" />
            <small>{link.name}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}
