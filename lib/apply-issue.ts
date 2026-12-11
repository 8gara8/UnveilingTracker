// Builds the Saturday issue's records in memory (SPEC §4.10, §4.16, §8.7): `applyIssue()` turns a validated `DraftIssue` and the stored world
// into the issue, its Learn piece, the glossary and the archive index, and `rollbackIssue()` takes a day's issue back out of the world (a
// forced rerun, or a day file replaced by a full edition). Pure like lib/apply.ts: it reads no file and no clock, and scripts/publish.ts
// writes what it returns.
//
// Seam stub (R3's foundation commit): the types are the contract that the publish lane and the issue loop write against; the functions throw
// until the publish lane builds them.

import type { LoadedConfig } from "./config";
import type { SnapshotHashes, StoredWorld } from "./apply";
import type { IssueContext } from "./schema/context";
import type { IsoDate } from "./schema/common";
import type { DraftIssue } from "./schema/draft-issue";
import type { GlossaryFile } from "./schema/glossary";
import type { Issue } from "./schema/issue";
import type { LearnPiece } from "./schema/learn";
import type { ArchiveIndex, Evidence } from "./schema/misc";
import type { ValidationResult } from "./validate";

/** Everything `applyIssue()` reads: the draft and its context, the stored world, and the run's own facts. */
export interface ApplyIssueInput {
  date: IsoDate;
  draft: DraftIssue;
  context: IssueContext;
  /** How the run saw each cited address (`seen_as`), from `logs/D.issue-evidence.json`. */
  evidence?: Pick<Evidence, "seen_as"> | null;
  world: StoredWorld;
  config: LoadedConfig;
  publishedAt: string;
  runId: string;
  codeCommit: string;
  snapshots: SnapshotHashes;
  /** Replace an issue that is already stored (the hand `--issue --force`). */
  force?: boolean;
}

/** What `applyIssue()` returns: the records to write and what the replaced issue's rollback dropped. */
export interface IssueChanges {
  issue: Issue;
  /** The Learn piece the issue names: a new one, or a stored one that gains `first_used`. */
  learn: LearnPiece;
  /** True when `learn` is a new piece, so it is written; false when the stored piece is untouched. */
  learnIsNew: boolean;
  /** The glossary after the new piece's terms, or null when it did not change. */
  glossary: GlossaryFile | null;
  archiveIndex: ArchiveIndex;
  /** The world with the issue and its Learn piece applied. */
  world: StoredWorld;
  issuesDropped: string[];
  learnDropped: string[];
  learnRewritten: LearnPiece[];
  validation: ValidationResult;
}

/** What `rollbackIssue()` returns: the world without the day's issue, and what it removed. */
export interface RollbackIssueResult {
  world: StoredWorld;
  issuesDropped: string[];
  learnDropped: string[];
  learnRewritten: LearnPiece[];
  termsDropped: string[];
}

/** Builds the issue of Saturday `date` from a validated draft. Throws an `ApplyError` when the day file is absent or the date is no Saturday. */
export function applyIssue(_i: ApplyIssueInput): IssueChanges {
  throw new Error("R3: not built");
}

/** Takes the issue of `date` out of the world, with the Learn piece and glossary terms only it introduced. A no-op when no issue is stored. */
export function rollbackIssue(_world: StoredWorld, _date: IsoDate): RollbackIssueResult {
  throw new Error("R3: not built");
}
