// The contract of the finding components (SPEC §7 "BriefView and section order" (FindingBlock), "Explainer", "LadderBar", "AiChip", "SignificancePips", "FigureBlock",
// "FindingPage"): the typed plain-data props of every finding component, and the pure selectors that build them from a loaded
// `Content`. The brief page renders `FindingBlock` from a `FindingView`, and `FindingPage` renders it too. Each side is written and
// tested against these props alone (a finding of the sample, or a literal). The optional props `Explainer` takes (`findingId` and
// `afterParts`) and `RungHistory` takes (`findingId`, `anchoredElsewhere` and `removedPaths`) are here, so that this file says what
// the components take.
//
// Every component takes `lang: Lang` so that P6 can render the Chinese pages with the same components; P4 passes "en", and a
// component reads its fixed words from lib/page-text.ts, lib/vocab.ts or an `L10n` value through `t()`, never from a string
// written in JSX. A `Finding` in these props is always the finding as `filedFinding()` files it on the newest edition's date
// (SPEC §6), so its `significance`, `field`, `subfield`, `kind`, `ai.role` and `ai.confidence` are the filed ones.
//
// New for this project; Cyber's components/brief/props.ts (`briefPropsFor()`) is the pattern for a props file with its selector.

import type { ReactNode } from "react";
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import type { AiConfidence, AiRole, Edition, FieldId, Figure, FindingSource, IsoDate, L10n, Rung, Significance } from "@/lib/schema/common";
import type { Issue } from "@/lib/schema/issue";
import type { Finding } from "@/lib/schema/finding";
import type { Term } from "@/lib/schema/glossary";
import type { Correction, Report } from "@/lib/schema/misc";
import type { ExplainerPart, Format, RungRoute } from "@/lib/vocab";
import { entryRoutes, findingRoute } from "./route";
import { l10nOrRemoved } from "./text";
import {
  claimedMaker, correctionsForFinding, editionsOfFinding, filedFindingById, issuesNaming, relatedFindings, reportsForFinding, termName, termsOfFinding,
} from "@/lib/site-data";

// ── The small components ─────────────────────────────────────────────────────────────────────────

/** `FieldCode`: the field's code in mono capitals (MATH, PHYS, CHEM, BIO, EARTH, SOC, HUM; `fieldGlyph()` of lib/vocab.ts), A.3. */
export interface FieldCodeProps {
  field: FieldId;
  lang: Lang;
}

/** `SignificancePips`: `●●●○ MAJOR` as `significanceChip()` writes it, in the four treatments of A.3, the words always shown. */
export interface SignificancePipsProps {
  significance: Significance;
  lang: Lang;
}

/**
 * `AiChip`: the role's label (`AI_ROLE_INFO`); filled gold when `confidence` is confirmed, a gold-ink outline plus `claimedBy(maker)`
 * when claimed (nothing after the chip when `maker` is null: no named system), a muted outline "No AI role" for `none`.
 */
export interface AiChipProps {
  role: AiRole;
  /** Null exactly when `role` is `none`. */
  confidence: AiConfidence | null;
  /** `claimedMaker(finding)`: the first named system's maker of a claimed role, else null. */
  maker: string | null;
  lang: Lang;
}

/**
 * `LadderBar`: five steps, Claimed to Applied, filled up to `rung`, the rung's badge beside it (`routeBadge(rung, route)`: "Checked · rerun by
 * another team", the rung's word alone when `route` is null), accessible name `ladderName(rung, route)`; Disputed and Retracted replace the bar
 * with a brick chip and the word (SPEC §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)).
 */
export interface LadderBarProps {
  rung: Rung;
  /** The route of the entry that put the finding on its rung, read through `routeOf()` (`findingRoute()`); null on a rung with no route. */
  route: RungRoute | null;
  lang: Lang;
}

/** `OpenBadge`: the chip with the word `OPEN_BADGE`, accessible name `badge.openName` (SPEC §7). `KickerRow` draws it when `isOpen(finding)`. */
export interface OpenBadgeProps {
  lang: Lang;
}

/**
 * `FigureBlock`: `<figure>` with the image (`loading="lazy"`, `referrerPolicy="no-referrer"`, alt from `figure.alt`) and a
 * `<figcaption>` of `figureCaption(credit, licence)`. It renders nothing without a figure, nor when `removedPaths` holds
 * `figure.image_url` or `figure.credit` (a `removed` correction, SPEC §4.10), nor when `blockedEntry(figure.image_url)` is set or
 * `safeHref()` refuses the address (SPEC §7: `Content` marks no such figure, so the component tests the address itself).
 */
export interface FigureBlockProps {
  figure: Figure | null;
  removedPaths: readonly string[];
  lang: Lang;
}

/** `ReportErrorLink`: the "Report an error" link to `issueFormUrl(findingId)`, with the words of `finding.report` saying it opens GitHub. */
export interface ReportErrorLinkProps {
  findingId: string;
  /**
   * The finding's name (`findingLinkName()`): with it the link's accessible name ends with it, so that the links of a brief's blocks differ. A
   * page that holds one such link, under the finding's own `h1`, leaves it out.
   */
  name?: string;
  lang: Lang;
}

/** `CorrectionBanner`: one correction's banner (type word, date, reason, before and after as `correctionText()` prints them). */
export interface CorrectionBannerProps {
  correction: Correction;
  lang: Lang;
}

/** `RungHistory`: the ladder history as a dated list, each entry with its rung, date, who recorded it, note and source. */
export interface RungHistoryProps {
  finding: Pick<Finding, "rung_history" | "sources">;
  /** The route of each entry, in the history's order (`entryRoutes()`, or `FindingView.routes`); an entry's badge is `routeBadge(rung, route)`. */
  routes: readonly (RungRoute | null)[];
  lang: Lang;
  /**
   * The finding's id: with it each source this list is the first on the page to print gets its anchor `sourceAnchor(id, sourceId)` (SPEC §6
   * "Link formats"; `claimSourceAnchor()` of ./source-anchors.ts decides, since an id is unique on a page). Without it no anchor is set.
   */
  findingId?: string;
  /** The source ids that the lists above this one on the page already anchor (Go deeper: `anchoredBefore()` of ./source-anchors.ts). */
  anchoredElsewhere?: ReadonlySet<string>;
  /**
   * The paths of the finding's `removed` corrections (`FindingView.removedPaths`): a note, or a source's address, title or publisher, that
   * one names shows `REMOVED_TEXT` (a removed address leaves the source as plain text). Default none.
   */
  removedPaths?: readonly string[];
}

// ── The explainer and the finding block ──────────────────────────────────────────────────────────

/** A defined term as the Explainer links it: its id (`/glossary#<id>`) and the term as written in the finding's language (`zh` is null until P6, see `termRefs()`). */
export interface TermRef {
  id: string;
  term: L10n;
}

/**
 * `Explainer`: the `parts` as small labelled rows (`EXPLAINER_PART_INFO` labels, 11 px Plex Sans caps; text in Newsreader), so a
 * reader can skim the labels. `ai_helped` null shows `NO_AI_PART`. Background links each of `terms` found in its text to
 * `glossaryPath(id)`. Go deeper (`GO_DEEPER_LABEL`) lists `goDeeper` as links with `sourceLine(kind, publisher, lang)` and shows
 * only when `goDeeper` is not empty. A path in `removedPaths` (`explainer.<part>`) shows `REMOVED_TEXT` in place of the part.
 */
export interface ExplainerProps {
  explainer: Finding["explainer"];
  /** `EXPLAINER_PARTS` (six: the story and the finding's page) or `ITEM_PARTS` (four: an item), in the order they are shown. */
  parts: readonly ExplainerPart[];
  /** The finding's `go_deeper` sources in that order, or [] to leave Go deeper out (an item). */
  goDeeper: readonly FindingSource[];
  terms: readonly TermRef[];
  removedPaths: readonly string[];
  lang: Lang;
  /** The finding's id: with it each Go deeper source gets its anchor `sourceAnchor(id, sourceId)` (a source listed twice has it once). Without it none is set. */
  findingId?: string;
  /** What goes between the parts and Go deeper: the figure (SPEC §7 "FindingPage": six parts, figure, Go deeper). */
  afterParts?: ReactNode;
}

/**
 * Everything one finding component needs about one finding, resolved from a `Content`: the finding as filed, its Go deeper sources,
 * the terms it defines, its corrections (newest first), its reports, the figures a correction removed, the maker a claimed AI role
 * names, the findings it is related to and the editions that reported it. `findingViewFor()` builds it.
 */
export interface FindingView {
  /** As `filedFinding()` files it on the newest edition's date. */
  finding: Finding;
  /** `finding.go_deeper` resolved to the finding's sources, in order (an id the finding lacks is left out). */
  goDeeper: readonly FindingSource[];
  /** The terms the finding lists that the glossary has (never a hidden one), in the finding's order. */
  terms: readonly Term[];
  /** The loaded corrections of this finding, newest first. */
  corrections: readonly Correction[];
  /** The loaded reports on this finding, in the file's order. */
  reports: readonly Report[];
  /** The paths of the finding's `removed` corrections (`explainer.found`, `figure.image_url`, ...). */
  removedPaths: readonly string[];
  /** `claimedMaker(finding)`. */
  maker: string | null;
  /** The related findings the loader kept, each as `{ id, title }` (the title is `REMOVED_TEXT` when a `removed` correction of that finding names `title`), in the finding's order. */
  related: readonly { id: string; title: L10n }[];
  /** The loaded briefs and day files that reported the finding, newest first, each with its format (SPEC §7 "FindingPage"). */
  editions: readonly { date: IsoDate; edition: Edition; format: Format }[];
  /** The loaded issues whose developments name the finding (`issuesNaming()`), newest first (SPEC §7 "FindingPage"). */
  issues: readonly Pick<Issue, "id" | "date" | "format">[];
  /** The route of the entry that put the finding on its rung, as `routeOf()` reads it from the stored finding (`findingRoute()`); null on a rung with no route. */
  route: RungRoute | null;
  /** The route of each entry of `finding.rung_history`, in its order (`entryRoutes()`): `RungHistory` and `ClimbedOrFell` print them. */
  routes: readonly (RungRoute | null)[];
  /**
   * For a finding whose `catch_up` is true, the date of the special issue that names it (`issuesNaming()`): the "reported" date of
   * `catchUpLine()`; null for any other finding, and for a catch-up finding no loaded special issue names.
   */
  reported: IsoDate | null;
}

/**
 * `FindingBlock` (SPEC §7): the kicker row (`FieldCode`, `SignificancePips`, `AiChip`, `LadderBar`), the title as `h2` (`depth`
 * story) or `h3` (item), the `Explainer` (all six parts and `FigureBlock` for the story; the first four and a "Read the full
 * explainer" link to `findingPath(id)` for an item), "Back with new facts", `update` and the link for a returning finding,
 * `DISCLOSURE` when `finding.disclosure` is true, then `ReportErrorLink`. Its element has `id` = the finding's id (the anchor
 * `#<id>` of §6) and each source it lists has the anchor `sourceAnchor(id, sourceId)`.
 */
export interface FindingBlockProps {
  view: FindingView;
  /** `story` for the story of the day, `item` for every other finding of the brief. */
  depth: "story" | "item";
  /** A returning finding's update (`BriefItem.update`); null on a finding new to this edition. */
  update: L10n | null;
  lang: Lang;
}

/**
 * `FindingPage` (SPEC §7): the title (`h1`), the kicker row, all six parts, `FigureBlock`, Go deeper, `DISCLOSURE` when disclosed,
 * then How sure we are in full (`RungHistory`, the AI evidence quotes, the reactions), Since then, Corrections (`CorrectionBanner`,
 * newest first), Reports (status and reason, no evidence link), terms, related findings, who did the work (names only), the
 * editions that reported it, "Report an error" and the share URL as text.
 */
export interface FindingPageProps {
  view: FindingView;
  /** `findingUrl(id)`: printed as text. */
  shareUrl: string;
  lang: Lang;
}

// ── The selectors ────────────────────────────────────────────────────────────────────────────────

/** The explainer parts a story and a finding's page show, then the four an item shows, are `EXPLAINER_PARTS` and `ITEM_PARTS` of lib/vocab.ts. */

/** The paths of the `removed` corrections among `corrections`: what a page shows as `REMOVED_TEXT` (or leaves out, for a figure). */
export function removedPathsOf(corrections: readonly Pick<Correction, "type" | "path">[]): string[] {
  return corrections.filter((c) => c.type === "removed").map((c) => c.path);
}

/** The `removed` paths of each finding's corrections, by finding id (a finding with no correction at all has no entry, one with only other types has an empty list): what a list of findings reads for each row. */
export function removedPathsByFinding(corrections: readonly Pick<Correction, "type" | "path" | "finding_id">[]): Map<string, string[]> {
  const byFinding = new Map<string, Pick<Correction, "type" | "path" | "finding_id">[]>();
  for (const c of corrections) {
    if (c.finding_id !== null) byFinding.set(c.finding_id, [...(byFinding.get(c.finding_id) ?? []), c]);
  }
  return new Map([...byFinding].map(([id, list]) => [id, removedPathsOf(list)]));
}

/** The `removed` paths of finding `id`'s loaded corrections: what `FindingView.removedPaths` holds, for a page that builds no view. */
export function removedPathsForFinding(content: Pick<Content, "corrections">, id: string): string[] {
  return removedPathsOf(correctionsForFinding(content, id));
}

/** True when `figure` may be shown: there is one and no `removed` correction rewrote its address or credit (SPEC §4.10). The address test is the component's. */
export function figureAllowed(figure: Figure | null, removedPaths: readonly string[]): figure is Figure {
  return figure !== null && !removedPaths.includes("figure.image_url") && !removedPaths.includes("figure.credit");
}

/**
 * The term references the Explainer links: each term's id and its English form as an `L10n`. Its `zh` is null in P4, which builds the
 * English site and reads no stored record's `zh` field (SPEC §0.4 row 345); P6 fills it from `t.zh?.term` when the Chinese pages land.
 */
export function termRefs(terms: readonly Term[]): TermRef[] {
  return terms.map((t) => ({ id: t.id, term: termName(t) }));
}

/** The finding `id` as every finding component reads it, or null when the loader left it out or there is none (the route then renders the 404). */
export function findingViewFor(content: Content, id: string): FindingView | null {
  const finding = filedFindingById(content, id);
  if (finding === undefined) return null;
  const corrections = correctionsForFinding(content, id);
  const sources = new Map(finding.sources.map((s) => [s.id, s]));
  const named = issuesNaming(content, id);
  // The oldest special issue that names a catch-up finding is where it was first reported.
  const special = named.filter((issue) => issue.format === "special").at(-1);
  // The route is read from the stored finding, as the context and the metrics read it, so that a correction that refiles a finding later does not change which setback rule maps an old entry.
  const stored = content.findings.find((f) => f.id === id) ?? finding;
  return {
    finding,
    route: findingRoute(stored, content.corrections),
    routes: entryRoutes(stored, content.corrections),
    issues: named.map(({ id: issueId, date, format }) => ({ id: issueId, date, format })),
    reported: finding.catch_up && special !== undefined ? special.date : null,
    goDeeper: finding.go_deeper.flatMap((sid) => sources.get(sid) ?? []),
    terms: termsOfFinding(content, finding),
    corrections,
    reports: reportsForFinding(content, id),
    removedPaths: removedPathsOf(corrections),
    maker: claimedMaker(finding),
    related: relatedFindings(content, finding).map((f) => ({ id: f.id, title: l10nOrRemoved(f.title, "title", removedPathsForFinding(content, f.id)) })),
    editions: editionsOfFinding(content, finding).map((b) => ({ date: b.date, edition: b.edition, format: b.format })),
  };
}
