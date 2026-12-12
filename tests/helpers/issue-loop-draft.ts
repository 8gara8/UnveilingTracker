// A schema-valid Saturday issue draft built from an issue context, for the tests of the issue stage loop and the issue prompts (SPEC section 8.2 stage 9a, section 4.5). It is
// valid to the shape `DraftIssue` only: the issue rules (word budgets, ISSUE_SECTIONS, NUMBER_SOURCED and the rest) are `validateIssueDraft()`s, and the loop's
// tests give the loop a stand-in for it. The sample-world builders of the validator's tests are tests/helpers/issue-draft.ts. New for this project; Cyber has no issue.

import fs from "node:fs";
import path from "node:path";
import { taipeiTimestamp } from "@/lib/dates";
import { DraftIssue, type DraftLearn } from "@/lib/schema/draft-issue";
import { IssueContext } from "@/lib/schema/context";

const root = path.join(__dirname, "..", "..");

/** `fixtures/context/issue-<name>.json` as the schema reads it. */
export function issueFixtureContext(name: "busy" | "quiet" | "old-week" | "no-stored" = "busy"): IssueContext {
  return IssueContext.parse(JSON.parse(fs.readFileSync(path.join(root, "fixtures", "context", `issue-${name}.json`), "utf8")));
}

/** A new Learn piece of the draft's shape: a concept card with one `l1` source on an example address and one new term. */
export function newLearn(over: Partial<DraftLearn> = {}): DraftLearn {
  return {
    kind: "concept",
    title: "SAMPLE: What a preprint is",
    text: "A preprint is a paper that its authors share before other scientists have reviewed it. Readers can see the work early.\n\nIt is not yet checked, so the paper is a claim and nothing more.",
    based_on: [],
    sources: [{
      id: "l1", kind: "preprint", title: "A sample preprint", publisher: "arXiv", affiliation: null, url: "https://arxiv.org/abs/2610.00001", doi: null, published_at: "2026-10-01",
    }],
    terms: [{ new: true, term: "Preprint", definition: "A paper shared before it has been reviewed by other scientists." }],
    ...over,
  };
}

/**
 * A draft that fits the context's shape: a development for each finding of the week, the first stored Learn piece (else a new concept card), the
 * first quotable figure in the trend note and a `didnt_hold` line for each fall in the ladder, in the ladder's order. `generated_at` is the
 * context's `deadline` less one minute. `over` replaces any key.
 */
export function issueDraftFor(context: IssueContext, over: Partial<DraftIssue> = {}): DraftIssue {
  const stored = context.learn.stored[0];
  const figure = Object.values(context.trend.quotable)[0];
  const falls = context.ladder.filter((m) => m.to === "disputed" || m.to === "retracted");
  const deadline = Date.parse(context.deadline);
  return DraftIssue.parse({
    schema_version: 1,
    date: context.date,
    generated_at: taipeiTimestamp(new Date(deadline - 60_000)),
    week: context.findings.length === 0 ? "A quiet week: nothing new was filed." : "A busy week: several results were filed, and one fell.",
    developments: context.findings.map((f) => ({ finding_id: f.id, text: `A new result in ${f.field}. Its makers say what they found. Nobody has checked it yet.` })),
    trend: { text: figure === undefined ? "The trend data is missing." : `The share of papers that name AI methods is ${figure}.`, chart: context.trend.charts[0] ?? null },
    learn: stored === undefined ? { id: null, new: newLearn() } : { id: stored.id, new: null },
    didnt_hold: falls.map((m) => ({ finding_id: m.finding_id, text: "This result fell. Its checkers say the claim did not hold." })),
    ...over,
  });
}
