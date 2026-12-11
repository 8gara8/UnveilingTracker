// The stored issues and Learn pieces a run reads from `content/` (SPEC §4.16 "Files, ids and the layout"), beside the readers of `lib/run-inputs.ts`
// for briefs, findings and the lists. R1 built the schemas and these readers before any phase wrote one of the records (the catch-up and the Saturday run
// were the first to), so publish, the validator's stored-records reader and the re-check can read, rewrite and flag them from the first day.
//
// Pure reads, as run-inputs.ts: nothing writes, and a file that is missing, is not JSON or breaks its schema is `null` (or left out of a list,
// with a line to the optional `log`). `contentDir` is an absolute folder (`RunPaths.content`). A file is named for its record's id
// (`issues/<id>.json`, `learn/<id>.json`); one that holds another id is left out as a finding file that holds another id is.

import fs from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { byCodeUnit } from "./ids";
import { classifyPath } from "./rules/published";
import { Issue } from "./schema/issue";
import { LearnPiece } from "./schema/learn";

/** The ids a folder's file names give: `<id>.json` where `<id>` is an id of that record kind. */
const idsIn = (dir: string, valid: (id: string) => boolean): string[] => {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.sort(byCodeUnit).flatMap((name) => {
    const id = name.endsWith(".json") ? name.slice(0, -".json".length) : "";
    return valid(id) ? [id] : [];
  });
};

/** Whether `id` can name an issue's file: a Saturday's date or a special issue's id (`classifyPath()` of SPEC §4.16 decides, so the layout check and this agree). */
export const isIssueFileId = (id: string): boolean => classifyPath(`issues/${id}.json`)?.kind === "issue";
/** Whether `id` can name a Learn piece's file: the kebab case of a title, at most 60 characters (`classifyPath()` decides). */
export const isLearnFileId = (id: string): boolean => classifyPath(`learn/${id}.json`)?.kind === "learn";

type Read<S extends z.ZodType> = { ok: true; value: z.output<S> } | { ok: false; why: "missing" | "unreadable" | "not JSON" | "breaks its schema" };

function readFile<S extends z.ZodType>(file: string, schema: S): Read<S> {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    return { ok: false, why: (err as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable" };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, why: "not JSON" };
  }
  const r = schema.safeParse(json);
  return r.success ? { ok: true, value: r.data } : { ok: false, why: "breaks its schema" };
}

/** issues/<id>.json; null when `id` cannot name one, or the file is missing, invalid, or holds another id. */
export function readIssue(contentDir: string, id: string): Issue | null {
  if (!isIssueFileId(id)) return null;
  const r = readFile(path.join(contentDir, "issues", `${id}.json`), Issue);
  return r.ok && r.value.id === id ? r.value : null;
}

/** learn/<id>.json; null when `id` cannot name one, or the file is missing, invalid, or holds another id. */
export function readLearnPiece(contentDir: string, id: string): LearnPiece | null {
  if (!isLearnFileId(id)) return null;
  const r = readFile(path.join(contentDir, "learn", `${id}.json`), LearnPiece);
  return r.ok && r.value.id === id ? r.value : null;
}

/** Every file of `issues/` or `learn/` that names a record but cannot be read as one, as `<folder>/<name>`: publish refuses to write over what it cannot read. */
export function unreadableRecords(contentDir: string): string[] {
  const out: string[] = [];
  for (const id of idsIn(path.join(contentDir, "issues"), isIssueFileId)) if (readIssue(contentDir, id) === null) out.push(`issues/${id}.json`);
  for (const id of idsIn(path.join(contentDir, "learn"), isLearnFileId)) if (readLearnPiece(contentDir, id) === null) out.push(`learn/${id}.json`);
  return out;
}

/** Every readable issue, newest `date` first and then by id (the order `Content.issues` and the archive index have); a file left out is reported to `log`. */
export function readIssues(contentDir: string, log?: (line: string) => void): Issue[] {
  const out: Issue[] = [];
  for (const id of idsIn(path.join(contentDir, "issues"), isIssueFileId)) {
    const issue = readIssue(contentDir, id);
    if (issue === null) log?.(`run-inputs: left out issues/${id}.json (it cannot be read as the issue ${id})`);
    else out.push(issue);
  }
  return out.sort((a, b) => byCodeUnit(b.date, a.date) || byCodeUnit(a.id, b.id));
}

/** Every readable Learn piece, by id; a file left out is reported to `log`. */
export function readLearnPieces(contentDir: string, log?: (line: string) => void): LearnPiece[] {
  const out: LearnPiece[] = [];
  for (const id of idsIn(path.join(contentDir, "learn"), isLearnFileId)) {
    const piece = readLearnPiece(contentDir, id);
    if (piece === null) log?.(`run-inputs: left out learn/${id}.json (it cannot be read as the Learn piece ${id})`);
    else out.push(piece);
  }
  return out.sort((a, b) => byCodeUnit(a.id, b.id));
}

/**
 * The date a catch-up finding counts as briefed on for DUPLICATE (SPEC §4.16 "Duplicates on later mornings"): the `date` of the special issue
 * whose developments name it (the earliest, when more than one does), by finding id. A catch-up finding has no brief, so no `briefs` date.
 */
export function catchUpDates(issues: readonly Pick<Issue, "format" | "date" | "developments">[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const issue of issues) {
    if (issue.format !== "special") continue;
    for (const d of issue.developments) {
      const have = out.get(d.finding_id);
      if (have === undefined || issue.date < have) out.set(d.finding_id, issue.date);
    }
  }
  return out;
}
