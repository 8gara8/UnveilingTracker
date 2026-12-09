// Site-wide settings (SPEC §6 "Content loading", §9.7): the site's name and tagline, its address and the content folder, and what
// only the pages read: the theme colour, the stale-banner hour, the repository and sibling links and the address builders of the
// routes (§6 "Link formats"). Names and addresses come from config/run.json, which is imported as a module so that the site bundles
// it (lib/config.ts parses the same file with its schema). The one variable read is `UT_CONTENT_DIR`, never a secret; no variable
// overrides the address. Reading the process environment and working folder is all this file does: no clock, no network and no file.
// Server code only: it imports `node:path`, so a client component takes what it needs as props.
//
// Cyber's lib/site.ts at the fork commit 3ced1fb, adapted: `siteUrl()`, `contentDir()`, `isSampleData()`, `THEME_COLOR` and the
// issue-form builder are Cyber's, with this project's variables, a tagline in both languages (run.json holds an `en` and a `zh`
// one), a form that names a finding, and the sibling list of four. The address builders are new; P6 adds the Chinese forms of the
// builders beside them (`hrefFor()` of lib/i18n.ts maps a path).

import path from "node:path";
import run from "../config/run.json";
import type { Bilingual } from "./i18n";
import type { Facet } from "./page-text";
import { ID_PATTERNS } from "./schema/common";

/** run.json `site.name`. */
export const SITE_NAME: string = run.site.name;

/** run.json `site.tagline`, in both languages. */
export const SITE_TAGLINE: Bilingual = run.site.tagline;

/** run.json `site.url`, trailing slashes removed. No variable overrides it. */
export function siteUrl(): string {
  return run.site.url.replace(/\/+$/, "");
}

/** The content folder: `UT_CONTENT_DIR`, else run.json `paths.content_dir` ("content"), as given (relative to the repository root). */
export function contentDir(): string {
  return process.env.UT_CONTENT_DIR || run.paths.content_dir;
}

/**
 * True only when `dir` is a folder under `fixtures/` (the sample and the empty folder): the layout then shows the sample banner
 * (§6). `fixtures/` itself and every folder outside it (`content/`, `logs/dry-run/tree`, a temporary copy) are not. Relative paths
 * are read from `root`, the working folder by default.
 */
export function isSampleData(dir: string = contentDir(), root: string = process.cwd()): boolean {
  const rel = path.relative(path.resolve(root, "fixtures"), path.resolve(root, dir));
  return rel !== "" && rel.split(path.sep)[0] !== "..";
}

/** The layout's `themeColor` (SPEC §7 "Page frame", Appendix A.1): the paper's `--bg`. */
export const THEME_COLOR = "#f3eee3";

// ── Settings the pages read ──────────────────────────────────────────────────────────────────────

/** run.json `schedule.stale_after` ("08:00", Taipei): the hour after which the newest edition's date being before today is stale (§7). */
export const STALE_AFTER: string = run.schedule.stale_after;

const GITHUB = "https://github.com";

/** The repository's address: `https://github.com/<repos.repo>`. */
export function repoUrl(): string {
  return `${GITHUB}/${run.repos.repo}`;
}

/** The address of a file of the repository on its default branch (`docs/SOURCES.md`). Throws on a path that leaves the repository. */
export function repoFileUrl(file: string): string {
  if (!/^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[A-Za-z0-9_./-]+$/.test(file)) throw new Error(`Not a repository path: ${JSON.stringify(file)}`);
  return `${repoUrl()}/blob/${run.repos.branch}/${file}`;
}

/**
 * The error-report form (SPEC §6 "Report an error", §9.2): `https://github.com/<repos.repo>/issues/new?template=error-report.yml`,
 * with `&finding_id=<id>` pre-filling the form's first field when a finding is given.
 */
export function issueFormUrl(findingId?: string): string {
  const base = `${repoUrl()}/issues/new?template=error-report.yml`;
  return findingId === undefined ? base : `${base}&finding_id=${encodeURIComponent(findingId)}`;
}

/** The ids of the masthead's sibling tabs, in order (SPEC §7): the first three are keys of run.json `siblings`. */
export const SIBLING_IDS = ["me", "europe", "cyber", "unveiling"] as const;
export type SiblingId = (typeof SIBLING_IDS)[number];

/** One sibling tab's link. */
export interface SiblingLink {
  id: SiblingId;
  /** The sibling's address (run.json `siblings`), or `/` for this site. */
  href: string;
  /** True for this site's own tab. */
  current: boolean;
}

/** The four sibling tabs in order: ME, Europe and Cyber link to run.json `siblings`, this site to `/` and is the current one. */
export function siblingLinks(): SiblingLink[] {
  return SIBLING_IDS.map((id) => (id === "unveiling" ? { id, href: "/", current: true } : { id, href: run.siblings[id], current: false }));
}

// ── Addresses (SPEC §6 "Link formats") ───────────────────────────────────────────────────────────

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FINDING_ID = ID_PATTERNS.finding;
const SOURCE_ID = ID_PATTERNS.source;
const TERM_ID = ID_PATTERNS.term;

function need(re: RegExp, value: string, what: string): string {
  if (!re.test(value)) throw new Error(`Not ${what}: ${JSON.stringify(value)}`);
  return value;
}

/** An edition's path, `/brief/YYYY-MM-DD`. Throws on anything but a date written as ten characters. */
export function editionPath(date: string): string {
  return `/brief/${need(DATE, date, "a date")}`;
}

/** A finding's path, `/findings/<id>`. */
export function findingPath(id: string): string {
  return `/findings/${need(FINDING_ID, id, "a finding id")}`;
}

/** An issue's path, `/issues/<id>` (SPEC §6 "Link formats"): a weekly issue's date or a special id (`2026-so-far`). */
export function issuePath(id: string): string {
  return `/issues/${need(ID_PATTERNS.issue, id, "an issue id")}`;
}

/** A Learn piece's path, `/learn/<id>` (SPEC §6 "Link formats"). */
export function learnPath(id: string): string {
  return `/learn/${need(ID_PATTERNS.learn, id, "a Learn piece id")}`;
}

/** A glossary term's place on the Glossary, `/glossary#<term id>` (an Explainer's Background links each defined term there). */
export function glossaryPath(termId: string): string {
  return `/glossary#${need(TERM_ID, termId, "a term id")}`;
}

/** A Ledger facet page's path, `/ledger/<facet>/<value>` (SPEC §6): `field/<id>`, `rung/<id>`, `role/<id>` or `year/<yyyy>`. */
export function ledgerFacetPath(facet: Facet, value: string): string {
  return `/ledger/${facet}/${need(/^[a-z0-9][a-z0-9_-]*$/, value, "a facet value")}`;
}

/** The anchor of a finding's block inside a brief, `#<finding id>`. */
export function findingAnchor(id: string): string {
  return `#${need(FINDING_ID, id, "a finding id")}`;
}

/** The anchor of a finding's source in a brief or on its page, `#src-<finding id>-<source id>`. */
export function sourceAnchor(findingId: string, sourceId: string): string {
  return `#src-${need(FINDING_ID, findingId, "a finding id")}-${need(SOURCE_ID, sourceId, "a source id")}`;
}

/** The anchor of a brief's own source, `#src-<b id>` (`b1`, `b2`, ...), which no finding's anchor can equal. */
export function briefSourceAnchor(sourceId: string): string {
  return `#src-${need(ID_PATTERNS.briefSource, sourceId, "a brief source id")}`;
}

/** The anchor of a Learn piece's own source, `#src-<l id>` (`l1`, `l2`, ...), which no finding's anchor and no brief's can equal (SPEC §6 "Link formats"). */
export function learnSourceAnchor(sourceId: string): string {
  return `#src-${need(ID_PATTERNS.learnSource, sourceId, "a Learn source id")}`;
}

/** A share preview's path (SPEC §7 "Share previews"): `/og/findings/<id>`, `/og/brief/<date>`, `/og/issues/<id>` or `/og/learn/<id>`. */
export function ogPath(kind: "findings" | "brief" | "issues" | "learn", id: string): string {
  switch (kind) {
    case "findings": return `/og/findings/${need(FINDING_ID, id, "a finding id")}`;
    case "brief": return `/og/brief/${need(DATE, id, "a date")}`;
    case "issues": return `/og/issues/${need(ID_PATTERNS.issue, id, "an issue id")}`;
    case "learn": return `/og/learn/${need(ID_PATTERNS.learn, id, "a Learn piece id")}`;
  }
}

/** The RSS feed's path (SPEC §6). */
export const FEED_PATH = "/feed.xml";

/** `siteUrl()` followed by a site path: an edition's, a finding's or the feed's address as the chat edition, the feed and the previews print it. */
export function absoluteUrl(path: string): string {
  if (!/^\/(?![/\\])[^\s\u0000-\u001f\u007f]*$/.test(path)) throw new Error(`Not a site path: ${JSON.stringify(path)}`);
  return `${siteUrl()}${path}`;
}

/** An edition's address, `${siteUrl()}/brief/YYYY-MM-DD`. */
export function editionUrl(date: string): string {
  return absoluteUrl(editionPath(date));
}

/** A finding's address, `${siteUrl()}/findings/<id>`. */
export function findingUrl(id: string): string {
  return absoluteUrl(findingPath(id));
}

/** An issue's address, `${siteUrl()}/issues/<id>` (SPEC §6 "Link formats"): the chat edition, the feed and the share previews print it. */
export function issueUrl(id: string): string {
  return absoluteUrl(issuePath(id));
}

/** A Learn piece's address, `${siteUrl()}/learn/<id>` (SPEC §6 "Link formats"). */
export function learnUrl(id: string): string {
  return absoluteUrl(learnPath(id));
}
