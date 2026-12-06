// What the Ledger and its facet pages read besides the findings themselves (SPEC §6 `/ledger`, `/ledger/[facet]/[value]`): the findings
// grouped by the year of their id, and the facet links with the number of findings behind each. Pure over a loaded `Content`: no file, no
// clock, no markup, so a test runs it on the sample, the empty folder or a copy. Every finding is read as `filedFinding()` files it on the
// newest edition's date (SPEC §6), through `lib/site-data.ts`.
//
// New for this project; Cyber has no counterpart.
import { removedPathsOf } from "@/components/finding/props";
import { makerShown } from "@/components/finding/text";
import type { Content } from "@/lib/content";
import type { Bilingual } from "@/lib/i18n";
import { byCodeUnit } from "@/lib/ids";
import type { Facet } from "@/lib/page-text";
import type { Finding } from "@/lib/schema/finding";
import type { Correction } from "@/lib/schema/misc";
import { FACETS, claimedMaker, facetLabel, facetValueOf, filedFindingsNewestFirst, findingYear, ledgerFacetValues } from "@/lib/site-data";

type FilingContent = Pick<Content, "briefs" | "corrections" | "findings">;

/** One year of the Ledger: the year of the findings' ids, and the findings, newest first. */
export interface YearGroup {
  year: string;
  findings: Finding[];
}

/**
 * `findings` (already in the Ledger's order, `compareNewestFirst()`) cut into groups by the year in their ids, newest year first. A group
 * keeps the findings' own order, so the Ledger and a facet page list a year the same way.
 */
export function groupByYear(findings: readonly Finding[]): YearGroup[] {
  const groups = new Map<string, Finding[]>();
  for (const finding of findings) {
    const year = findingYear(finding.id);
    const group = groups.get(year);
    if (group === undefined) groups.set(year, [finding]);
    else group.push(finding);
  }
  return [...groups.entries()].sort(([a], [b]) => byCodeUnit(b, a)).map(([year, list]) => ({ year, findings: list }));
}

/** One link of the Ledger's "Browse by": a facet value, its label and how many findings have it. */
export interface FacetLink {
  facet: Facet;
  value: string;
  label: Bilingual;
  count: number;
}

/** One facet and its links, in the order `ledgerFacetValues()` gives (fields, rungs and roles in the vocabulary's order, years newest first). */
export interface FacetGroup {
  facet: Facet;
  links: FacetLink[];
}

/**
 * The four facets in `FACETS` order, each with a link for every value that at least one finding has, as the newest edition files the
 * findings, and the number of findings behind it. A facet with no finding has an empty list (the Ledger leaves it out).
 */
export function facetGroups(content: FilingContent): FacetGroup[] {
  const findings = filedFindingsNewestFirst(content);
  const values = ledgerFacetValues(content);
  return FACETS.map((facet) => ({
    facet,
    links: values[facet].flatMap((value) => {
      const label = facetLabel(facet, value);
      if (label === null) return [];
      return [{ facet, value, label, count: findings.filter((f) => facetValueOf(f, facet) === value).length }];
    }),
  }));
}

/**
 * The maker each finding's AI chip names, by finding id, as `FindingBlock` and `FindingPage` print it (`makerShown()`): `claimedMaker()`, unless a
 * `removed` correction took out the first system's name or maker (the stored text is then `REMOVED_TEXT`), when it is null and the chip has no
 * "claimed by" part. A finding with no named maker is null too.
 */
export function chipMakers(findings: readonly Finding[], corrections: readonly Pick<Correction, "type" | "path" | "finding_id">[]): Map<string, string | null> {
  const byFinding = new Map<string, Pick<Correction, "type" | "path" | "finding_id">[]>();
  for (const c of corrections) {
    if (c.finding_id !== null) byFinding.set(c.finding_id, [...(byFinding.get(c.finding_id) ?? []), c]);
  }
  return new Map(findings.map((f) => [f.id, makerShown({ maker: claimedMaker(f), removedPaths: removedPathsOf(byFinding.get(f.id) ?? []) })]));
}
