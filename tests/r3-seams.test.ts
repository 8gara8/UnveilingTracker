// The seams of the R3 weekly pipeline that the foundation commit fixes for every lane (SPEC §4.5, §4.15, §8.2, §8.5, §8.6, §8.7): the names
// and kinds each lane writes against. Each is a function today whose body throws "R3: not built"; this file pins only that the name is
// exported and callable, so a lane that builds its body changes nothing here, and a lane that renames or drops a seam fails here first.

import { describe, expect, expectTypeOf, it } from "vitest";
import * as applyIssue from "@/lib/apply-issue";
import * as context from "@/lib/context";
import * as issueWindow from "@/lib/issue-window";
import * as validate from "@/lib/validate";
import type { DraftIssue } from "@/lib/schema/draft-issue";
import * as validateIssue from "@/lib/validate-issue";
import * as buildContext from "@/scripts/build-context";
import * as issueLoop from "@/scripts/lib/issue-loop";
import type { IssueStageCause, IssueStageFailed, IssueStageInput, IssueStageOk, IssueStageResult } from "@/scripts/lib/issue-loop";
import * as publish from "@/scripts/publish";

describe("the R3 seams (SPEC §8.7, §8.5, §8.6)", () => {
  const seams: [string, Record<string, unknown>, string][] = [
    ["lib/validate.ts", validate, "validateDay"],
    ["lib/validate-issue.ts", validateIssue, "validateIssueDraft"],
    ["lib/validate-issue.ts", validateIssue, "issueCitedUrls"],
    ["lib/issue-window.ts", issueWindow, "issueWindowFacts"],
    ["lib/apply-issue.ts", applyIssue, "applyIssue"],
    ["lib/apply-issue.ts", applyIssue, "rollbackIssue"],
    ["scripts/publish.ts", publish, "publishIssue"],
    ["lib/context.ts", context, "buildIssueContext"],
    ["scripts/build-context.ts", buildContext, "readIssueContextInput"],
    ["scripts/lib/issue-loop.ts", issueLoop, "runIssueStage"],
  ];

  it.each(seams)("%s exports the function %s", (_file, mod, name) => {
    expect(typeof mod[name], name).toBe("function");
  });

  it("keeps the legacy entry points beside the day file's: validateDraft and buildContext are still there", () => {
    expect(typeof validate.validateDraft).toBe("function");
    expect(typeof context.buildContext).toBe("function");
    expect(typeof publish.publishFull).toBe("function");
    expect(typeof publish.publishDataOnly).toBe("function");
  });
});

// The issue stage's seam (SPEC §8.2 stage 9a): lane D's daily.ts codes against these types and lane C2 fills the body, so a rename or a loosened
// type fails here before it fails in two lanes. The checks are of types only and cost nothing at run time; `tsc --noEmit -p .` is what runs them.
describe("the issue stage seam (SPEC §8.2 stage 9a)", () => {
  it("takes one input and gives a promise of a result that is a draft or a cause, never both", () => {
    expectTypeOf(issueLoop.runIssueStage).parameters.toEqualTypeOf<[IssueStageInput]>();
    expectTypeOf(issueLoop.runIssueStage).returns.toEqualTypeOf<Promise<IssueStageResult>>();
    expectTypeOf<IssueStageResult>().toEqualTypeOf<IssueStageOk | IssueStageFailed>();
    expectTypeOf<IssueStageOk["ok"]>().toEqualTypeOf<true>();
    expectTypeOf<IssueStageOk["cause"]>().toEqualTypeOf<null>();
    expectTypeOf<IssueStageOk["draft"]>().toEqualTypeOf<DraftIssue>();
    expectTypeOf<IssueStageFailed["ok"]>().toEqualTypeOf<false>();
    expectTypeOf<IssueStageFailed["draft"]>().toEqualTypeOf<null>();
    expectTypeOf<IssueStageFailed["cause"]>().toEqualTypeOf<IssueStageCause>();
  });

  it("names exactly the causes SPEC §8.2 stage 9a and the run's error codes know", () => {
    expectTypeOf<IssueStageCause>().toEqualTypeOf<
      "E_SANDBOX" | "E_AUTH" | "E_LIMIT" | "E_TIMEOUT" | "E_AGENT" | "E_VALIDATION" | "E_SIMULATED" | "E_INTERNAL"
    >();
    // A result narrows on `ok`: the draft, the evidence and the report are there only for a stage that succeeded.
    const use = (r: IssueStageResult): number => {
      if (r.ok) {
        expectTypeOf(r.evidence.urls).toBeArray();
        expectTypeOf(r.validation.errors).toBeArray();
        return r.draft.developments.length;
      }
      return r.cause.length;
    };
    expectTypeOf(use).returns.toBeNumber();
  });

  it("leaves every clock number to the caller", () => {
    expectTypeOf<IssueStageInput["clock"]["issueEnd"]>().toBeNumber();
    expectTypeOf<IssueStageInput["clock"]["firstCallMs"]>().toBeNumber();
    expectTypeOf<IssueStageInput["clock"]["repairBudgetMs"]>().toEqualTypeOf<() => number>();
    expectTypeOf<IssueStageInput["clock"]["snapshotDeadline"]>().toEqualTypeOf<() => number>();
    expectTypeOf<IssueStageInput["deps"]["scrubToken"]>().toEqualTypeOf<(transcriptFile: string) => void>();
  });
});
