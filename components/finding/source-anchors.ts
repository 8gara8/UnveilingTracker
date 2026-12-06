// Who carries a source's anchor on a finding page (SPEC §6 "Link formats": a source is `#src-<finding id>-<source id>`; SPEC §7 "FindingPage"):
// every source the page cites, in any list, has exactly one element with the id `src-<finding id>-<source id>`, because an `id` is unique on a page.
// The page prints its source lists in one order: Go deeper (the explainer's last block), then How sure we are (the ladder history, the AI evidence
// quotes, the reactions), then Since then. The anchor goes on the first place that prints the source, so a link to it lands at the top-most mention.
// `anchoredBefore()` collects, before anything renders, the ids that the lists above each list already anchor, and each list calls
// `claimSourceAnchor()` with that set, which also keeps a list from anchoring one source twice. Pure: no JSX, no React, no file and no clock.
//
// New for this project; Cyber has no counterpart (Cyber's source anchors are the brief's numbered list, `src-b<k>`).
import type { FindingSource } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import { sourceDomId } from "./parts";

/** The part of a finding whose lists cite sources (the ladder history, the AI evidence, the reactions and Since then). */
export type CitingFinding = Pick<Finding, "rung_history" | "reactions" | "since_then"> & { ai: Pick<Finding["ai"], "evidence"> };

/** For each list of the page, the source ids that the lists above it already anchor. */
export interface AnchoredBefore {
  rungHistory: ReadonlySet<string>;
  aiEvidence: ReadonlySet<string>;
  reactions: ReadonlySet<string>;
  sinceThen: ReadonlySet<string>;
}

/** The source ids cited by a list, in its order. */
const rungIds = (f: CitingFinding): string[] => f.rung_history.map((e) => e.source_id);
const evidenceIds = (f: CitingFinding): string[] => f.ai.evidence.map((e) => e.source_id);
const reactionIds = (f: CitingFinding): string[] => f.reactions.map((r) => r.source_id);

/**
 * For each list of the page in its printing order, the ids anchored above it: Go deeper's (`goDeeperIds`, which the explainer prints and
 * anchors first), then each earlier list's. A list passes its set as `claimSourceAnchor()`'s start, so a source gets its id once on the page,
 * at its first mention.
 */
export function anchoredBefore(finding: CitingFinding, goDeeperIds: Iterable<string>): AnchoredBefore {
  const seen = new Set<string>(goDeeperIds);
  const rungHistory = new Set(seen);
  for (const id of rungIds(finding)) seen.add(id);
  const aiEvidence = new Set(seen);
  for (const id of evidenceIds(finding)) seen.add(id);
  const reactions = new Set(seen);
  for (const id of reactionIds(finding)) seen.add(id);
  return { rungHistory, aiEvidence, reactions, sinceThen: new Set(seen) };
}

/**
 * The id the element that prints source `sourceId` carries: `src-<findingId>-<sourceId>` the first time the id is claimed in `claimed` (the set is
 * updated), else undefined. Undefined too when the caller names no finding, and for an id that `sources` (the finding's own list) lacks, since
 * there is nothing to print there and no link target to keep.
 */
export function claimSourceAnchor(
  claimed: Set<string>, findingId: string | undefined, sources: readonly Pick<FindingSource, "id">[], sourceId: string,
): string | undefined {
  if (claimed.has(sourceId) || !sources.some((s) => s.id === sourceId)) return undefined;
  claimed.add(sourceId);
  return findingId === undefined ? undefined : sourceDomId(findingId, sourceId);
}
