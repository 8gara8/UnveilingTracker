// The valid day draft and its filing context (SPEC §4.5 `DraftDay`, §4.15 "FilingContext"), built over the weekday edition of the fixture
// world (`world.ts`, Wednesday 2026-10-14) for the tests of `validateDay()`. The day draft is that edition's draft with what a day file
// does not hold taken out (no Lead, no story, no ideas, no Also noted lines, no deep dive, no review) and with every finding an item:
// its new findings are the weekday's three item findings, renumbered `new-1` to `new-3`, the weekday's one returning entry, one agent
// rung change on a finding the items do not show, the two corrections that answer the weekday's two reports and the decision that
// answers the open one. The story of the weekday, a Landmark with a story-length explainer, is left out, because a day file has no
// story and its findings are items, whose explainer has the item budget (SPEC §4.12 Word budgets).
// The filing context is the weekday's context with its weekday-only keys gone and one open claim: a stored finding the context lists
// under `open_claims` and no other list, so that a draft may name it (REF_UNKNOWN, SPEC §4.12).
// `dayDraftInputs()` is `validateDay()`'s whole input. Nothing here is written to `fixtures/`: the builders are for tests, and the
// context fixtures (SPEC §4.15, `fixtures/context/day*.json`) are written by their own builder, `fixtures/src/day-inputs.ts`.

import { isOpen } from "../../lib/items";
import type { Finding } from "../../lib/schema/finding";
import { FilingContext, OpenClaim, type LegacyAgentContext } from "../../lib/schema/context";
import { DraftDay } from "../../lib/schema/draft";
import type { DayInputs } from "../../lib/validate";
import { weekdayDraft } from "./drafts";
import { editionContext, editionEvidence, editionMetrics, editionPack, fixtureConfig } from "./inputs";
import { EDITIONS, storedFinding, type FindingKey } from "./world";

/** The stored finding the day context lists as an open claim: a Preprint of the weekday's world whose AI role is claimed. */
export const DAY_OPEN_CLAIM: FindingKey = "survey";

/** The valid day draft of the weekday's world: it passes `validateDay()` with no error and no warning against `dayContext()`. */
export function dayDraft(): DraftDay {
  const weekday = weekdayDraft();
  const story = weekday.story;
  const kept = weekday.new_findings.filter((f) => f.ref !== story);
  const refOf = new Map(kept.map((f, i) => [f.ref, `new-${i + 1}`] as const));
  const cited = new Set([
    ...weekday.returning.flatMap((r) => r.source_ids),
    ...weekday.rung_changes.map((c) => c.rung.source_id),
  ]);
  return DraftDay.parse({
    schema_version: 2,
    date: weekday.date,
    generated_at: weekday.generated_at,
    items: weekday.items.map((r) => refOf.get(r) ?? r),
    new_findings: kept.map((f) => ({ ...f, ref: refOf.get(f.ref)! })),
    returning: weekday.returning,
    rung_changes: weekday.rung_changes,
    corrections: weekday.corrections,
    report_decisions: weekday.report_decisions,
    sources: weekday.sources.filter((s) => cited.has(s.id)),
  });
}

/** The filing context of the weekday's world: the weekday context without `week`, `ledger_for_sunday` and `field_cap`, with one open claim. */
export function dayContext(): FilingContext {
  const legacy: LegacyAgentContext = editionContext("weekday");
  const { ledger_for_sunday: _sunday, week: _week, format: _format, config, ...rest } = legacy;
  const { field_cap: _cap, ...filingConfig } = config;
  return FilingContext.parse({ ...rest, format: "day", open_claims: [openClaimOf(storedFinding(DAY_OPEN_CLAIM, EDITIONS.weekday.date))], config: filingConfig });
}

/** A stored finding as the filing context lists it under `open_claims` (SPEC §4.15); `over` changes keys, such as the id of a claim no other list holds. */
export function openClaimOf(f: Finding, over: Partial<OpenClaim> = {}): OpenClaim {
  return OpenClaim.parse({
    id: f.id, title: f.title.en, field: f.field, kind: f.kind, significance: f.significance, rung: f.rung, big_if_holds: f.big_if_holds?.en ?? null,
    first_published: f.first_published, ai: f.ai,
    artefacts: { doi: f.artefacts.doi, arxiv: f.artefacts.arxiv, lean: f.artefacts.lean, released: f.artefacts.released },
    open: isOpen(f), sources: f.sources.map((s) => ({ kind: s.kind, publisher: s.publisher, url: s.url })), ...over,
  });
}

/** Everything `validateDay()` reads besides the draft, as fresh copies: the filing context, the weekday's evidence, metrics and pack, the repo's config. */
export function dayDraftInputs(): DayInputs {
  return {
    context: dayContext(), evidence: editionEvidence("weekday"), metrics: editionMetrics("weekday"), pack: editionPack("weekday"),
    config: fixtureConfig(), fileDate: null,
  };
}
