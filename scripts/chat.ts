// npm run chat -- --date D [--reply] or --issue ID: prints D's chat edition from the content folder alone (SPEC §8.8, §10 P1 step 6). It
// loads the folder as the site does (`loadContent()`, §6), reads the last run's records in status/D.json (the last schedule, manual or
// dry_run record and any retry after it), rebuilds every note from them through `chatInputFor()`, the same function daily.ts calls at
// finish, and prints `renderChat()`'s text: the day line (or the weekday formats' edition for a stored old brief), a Breaking morning's
// block, and on a Saturday the weekly issue when it is stored. It equals logs/D.summary.md except "status not saved", the seed notes and,
// for a failed run, the paths in First errors (the status file keeps codes only). With --reply it prints the reply file, `renderReply()`'s
// text for D's committed brief, which equals logs/D.reply.md. With --issue ID it prints the stored issue (a weekly issue's date or a special
// issue's id) as its chat edition alone: the header, the issue and its link, with no Today part, Notes or Run line.
//
//   tsx scripts/chat.ts --date YYYY-MM-DD [--reply]
//   tsx scripts/chat.ts --issue ID
//
// The content folder is `contentDir()`: UT_CONTENT_DIR, else run.json paths.content_dir, read from the working folder (or `io.root`).
// Exit 0 printed, 1 no status file (or, with --reply, no brief) for D, an issue that is not stored, or a folder that cannot be loaded,
// 2 usage (--issue with --date or --reply, or an id that is no issue id). Nothing is written anywhere but standard output and standard
// error; the lines `loadContent()` prints for what it skipped go to standard error.
//
// Cyber's scripts/chat.ts at the fork commit 3ced1fb, adapted: the `--date` form, `newestEdition()` for the failed format's "Site
// shows" line, the exit codes and the `isMain` guard are Cyber's pattern. The `Io` seam (`main()` returns the exit code and never exits,
// a test passes its own `out`, `err` and root, as scripts/validate.ts does), `--reply`, and the read through `loadContent()` instead of
// a file by file read with Cyber's schemas are this project's: the brief, the findings, the terms and the reports reach the renderers
// exactly as the site gets them.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chatInputFor, lastRunRecords, renderChat, renderReply } from "../lib/chat";
import { loadConfig } from "../lib/config";
import { loadContent, type Content } from "../lib/content";
import { isValidDate } from "../lib/dates";
import type { Checker } from "../lib/schema/config";
import { ID_PATTERNS, ISSUE_ID_MAX, type Edition } from "../lib/schema/common";
import { contentDir, siteUrl } from "../lib/site";
import { failedFeedNames } from "./lib/status";

/** Where the text goes: `out` takes the text as it is (it ends in its own newline), `err` one line. */
export interface Io {
  out: (text: string) => void;
  err: (line: string) => void;
  /** The repository root the content folder and `config/` are read from; default the working directory. */
  root?: string;
}

const DEFAULT_IO: Io = { out: (text) => process.stdout.write(text), err: (line) => process.stderr.write(`${line}\n`) };

const USAGE = "Usage: npm run chat -- --date YYYY-MM-DD [--reply]   or   npm run chat -- --issue ID";

/** What the printed edition reads besides the content folder: the checkers (a day file's route badges) and the failed feeds' labels (a partial day line). */
export interface ChatExtras { checkers?: readonly Checker[]; failedFeeds?: readonly string[] }

/**
 * The newest loaded brief dated on or before `date`, a weekday brief or a day file: what the site shows for the failed format's "Site shows"
 * line. Null when none. (Until R3 this read weekday briefs only, since the site did; it reads both now that it draws day files.)
 */
export function newestEdition(content: Pick<Content, "briefs">, date: string): { date: string; edition: Edition } | null {
  const dated = content.briefs.filter((b) => b.date <= date);
  const newest = dated.at(-1);
  return newest === undefined ? null : { date: newest.date, edition: newest.edition };
}

/**
 * D's chat edition from the loaded content, as daily.ts's finish builds it from the last run's records: a day file's one line (or its
 * Breaking block), a Saturday's weekly issue when it is stored, an old brief's format as it was. Throws an Error with a plain message when
 * D has no status file or the file holds no run record.
 */
export function chatFromContent(content: Content, date: string, site: string = siteUrl(), o: ChatExtras = {}): string {
  const status = content.status.find((s) => s.date === date);
  if (status === undefined) throw new Error(`No status file for ${date} in ${content.dir}.`);
  const runs = lastRunRecords(status.runs);
  if (!runs.length) throw new Error(`status/${date}.json holds no run record.`);
  return renderChat(chatInputFor({
    date, content, runs, siteShows: newestEdition(content, date), siteUrl: site,
    ...(o.checkers === undefined ? {} : { checkers: o.checkers }), ...(o.failedFeeds === undefined ? {} : { failedFeeds: o.failedFeeds }),
  }), site);
}

/**
 * A stored issue's chat edition alone (SPEC §8.8): the issue as `renderIssueChat()` draws it with no day file, no run and no notes, so no Today
 * part, Notes or Run line, for a weekly or a special issue. Null when no issue with this id is stored.
 */
export function issueChatFromContent(content: Content, id: string, site: string = siteUrl(), o: ChatExtras = {}): string | null {
  const issue = content.issues.find((i) => i.id === id);
  if (issue === undefined) return null;
  return renderChat({
    kind: "issue", issue, day: null, issueRepairs: 0, dataOnly: null, content, runs: [], notes: [], dryRun: false,
    checkers: o.checkers ?? [], failedFeeds: o.failedFeeds ?? [],
  }, site);
}

/** D's reply file from the loaded content. Throws an Error with a plain message when D has no brief. */
export function replyFromContent(content: Content, date: string, site: string = siteUrl(), o: ChatExtras = {}): string {
  const brief = content.briefs.find((b) => b.date === date);
  if (brief === undefined) throw new Error(`No brief for ${date} in ${content.dir}.`);
  return renderReply(brief, content, site, o.checkers === undefined ? {} : { checkers: o.checkers });
}

/** The command. Returns the exit code and never exits: 0 printed, 1 nothing to print, 2 usage. */
export function main(argv: string[] = process.argv.slice(2), io: Io = DEFAULT_IO): number {
  let date: string | undefined;
  let issue: string | undefined;
  let reply = false;
  try {
    const { values } = parseArgs({ args: argv, options: { date: { type: "string" }, reply: { type: "boolean" }, issue: { type: "string" } }, strict: true });
    date = values.date;
    issue = values.issue;
    reply = values.reply === true;
  } catch {
    date = undefined;
    issue = undefined;
  }
  const byIssue = issue !== undefined;
  const validIssue = issue !== undefined && issue.length <= ISSUE_ID_MAX && ID_PATTERNS.issue.test(issue);
  if (byIssue ? date !== undefined || reply || !validIssue : !date || !isValidDate(date)) {
    io.err(USAGE);
    return 2;
  }
  try {
    const root = path.resolve(io.root ?? process.cwd());
    const config = loadConfig(path.join(root, "config"));
    const content = loadContent(path.resolve(root, contentDir()), { fresh: true, config, log: io.err });
    const extras: ChatExtras = { checkers: config.checkers.checkers, failedFeeds: failedFeedsOf(content, date, config) };
    if (byIssue) {
      const text = issueChatFromContent(content, issue!, siteUrl(), extras);
      if (text === null) throw new Error(`No issue ${issue} in ${content.dir}.`);
      io.out(text);
    } else {
      io.out(reply ? replyFromContent(content, date!, siteUrl(), extras) : chatFromContent(content, date!, siteUrl(), extras));
    }
    return 0;
  } catch (err) {
    io.err(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

/** The labels of the feeds the newest record with feed rows could not read (a start record holds none), for a partial day file's line. */
function failedFeedsOf(content: Content, date: string | undefined, config: ReturnType<typeof loadConfig>): string[] {
  const runs = date === undefined ? [] : lastRunRecords(content.status.find((s) => s.date === date)?.runs ?? []);
  const rec = [...runs].reverse().find((r) => r.feeds.length > 0);
  return rec === undefined ? [] : failedFeedNames(rec.feeds, config);
}

/** True when this file is the script that was started, not one that imported it: the two are compared by their real paths. */
function startedAsScript(): boolean {
  const started = process.argv[1];
  if (started === undefined) return false;
  try {
    return fs.realpathSync(started) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (startedAsScript()) process.exitCode = main();
