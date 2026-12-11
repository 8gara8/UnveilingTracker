// The seams of the R3 weekly pipeline that the foundation commit fixes for every lane (SPEC §4.5, §4.15, §8.2, §8.5, §8.6, §8.7): the names
// and kinds each lane writes against. Each is a function today whose body throws "R3: not built"; this file pins only that the name is
// exported and callable, so a lane that builds its body changes nothing here, and a lane that renames or drops a seam fails here first.

import { describe, expect, it } from "vitest";
import * as applyIssue from "@/lib/apply-issue";
import * as context from "@/lib/context";
import * as issueWindow from "@/lib/issue-window";
import * as validate from "@/lib/validate";
import * as validateIssue from "@/lib/validate-issue";
import * as buildContext from "@/scripts/build-context";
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
