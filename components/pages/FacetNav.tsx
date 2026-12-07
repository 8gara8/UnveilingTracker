// The Ledger's "Browse by" links (SPEC §6 `/ledger`): for each facet (field, rung, AI role, year) a row of links to
// `/ledger/<facet>/<value>`, each with its label and the number of findings behind it, so a link can be shared and no script runs. On a facet
// page the same row shows the other values of that facet, with the current one marked (`aria-current="page"`). Links are `Link` with
// `ledgerFacetPath()`; the words are the vocabulary's labels and `lib/page-text.ts`'s.
//
// New for this project; Cyber's Ledger filters (client-side) have no counterpart.
import Link from "next/link";
import type { FacetGroup } from "@/components/pages/ledger-data";
import type { Lang } from "@/lib/i18n";
import { pageText } from "@/lib/page-text";
import { ledgerFacetPath } from "@/lib/site";

export interface FacetNavProps {
  groups: readonly FacetGroup[];
  /** The facet value of the page being shown, marked as the current one; null on the Ledger itself. */
  current: { facet: string; value: string } | null;
  lang: Lang;
}

export function FacetNav({ groups, current, lang }: FacetNavProps) {
  return (
    <div className="space-y-4">
      {groups.filter((g) => g.links.length > 0).map((group) => (
        <div key={group.facet} data-facet={group.facet}>
          <h3 className="kicker mb-1">{pageText(`facet.${group.facet}`, lang)}</h3>
          <ul className="flex flex-wrap gap-2">
            {group.links.map((link) => {
              const here = current !== null && current.facet === link.facet && current.value === link.value;
              return (
                <li key={link.value}>
                  <Link
                    href={ledgerFacetPath(link.facet, link.value)}
                    aria-current={here ? "page" : undefined}
                    className={`tap inline-flex items-center gap-2 border bg-panel px-3 py-1 text-[14px] no-underline ${here ? "border-fg font-semibold" : "border-line"}`}
                  >
                    <span>{link.label[lang]}</span>
                    <span className="tabular text-[12px] text-muted">{link.count}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
