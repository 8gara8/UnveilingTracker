// The validator's entry point for the Saturday issue's draft (SPEC §4.5, §4.12, §8.6): `validateIssueDraft()` and `issueCitedUrls()`.
//
// Seam stub (R3's foundation commit): the types are the contract that the validator lane, the issue loop and the publish lane write
// against; the functions throw until they are built, so that nothing can call them unbuilt.

import type { LoadedConfig } from "./config";
import type { StoredRecords } from "./rules/types";
import type { IssueContext } from "./schema/context";
import type { DraftIssue } from "./schema/draft-issue";
import type { MetricsFile } from "./schema/metrics";
import type { Evidence } from "./schema/misc";
import type { ValidationResult } from "./validate";

/** Everything `validateIssueDraft()` reads besides the draft, from memory (SPEC §8.2 stage 9a) or from files through scripts/validate.ts. */
export interface IssueDraftInputs {
  /** The copy in memory, never `drafts/issue-context.json` (SPEC §4.15). */
  context: IssueContext;
  /** `logs/D.issue-evidence.json`; absent or null skips the rules that need it, with one INPUT_MISSING warning. */
  evidence?: Evidence | null;
  /** The metrics file for D, committed or staged; absent or null skips the rules that need it. */
  metrics?: MetricsFile | null;
  /** The stored records the draft names, which the stage reads from `content/`; null when they could not be read. */
  stored: StoredRecords | null;
  config: LoadedConfig;
  /** The date in a `YYYY-MM-DD.issue.json` file name, when a file is validated. */
  fileDate?: string | null;
}

/** Validates the Saturday issue's draft: SCHEMA (`DraftIssue`) and the invisible characters at the door, then the issue rules (SPEC §4.12). */
export function validateIssueDraft(_input: unknown, _inputs: IssueDraftInputs): ValidationResult & { draft: DraftIssue | null } {
  throw new Error("R3: not built");
}

/** The addresses the validator needs page text for (SPEC §8.2 stage 9a): every source the issue draft cites, the new Learn piece's included. */
export function issueCitedUrls(_draft: DraftIssue, _context: IssueContext, _stored: StoredRecords | null): string[] {
  throw new Error("R3: not built");
}
