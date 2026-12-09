// What the site tests share (SPEC §7 "Site tests"): a page or an element rendered to markup (`renderToStaticMarkup`) and read with
// cheerio, a page inside the real root layout with `usePathname()` reading its route as it does at build time, the `next/font/google`
// mock (its functions exist only under Next's compiler), a setter of the content folder that restores `UT_CONTENT_DIR`
// afterwards, the two sample folders, and a temporary copy of a content folder for a state the sample lacks. No
// network, no clock; every folder is read, never edited.
//
// Cyber's tests/site.test.tsx at the fork commit 3ced1fb, adapted: its inline helpers (`html`, `params`, `inLayout`, the font mock,
// the saved variable) are moved here so that every site test file takes the same ones.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load, type CheerioAPI } from "cheerio";
import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { afterAll } from "vitest";

/** The repository root: tests run from it. */
export const ROOT = path.resolve(__dirname, "..", "..");

/**
 * The sample content, busy variant (the briefs of 2026-10-12 to 2026-10-18, then R2's day files 2026-10-19 to 2026-11-04, issues and Learn pieces,
 * all marked as a sample), the quiet variant (the same with no development in the newest week; SPEC §12.5) and the empty content folder, relative to the root.
 */
export const SITE_CONTENT_DIR = "fixtures/site-content";
export const SITE_QUIET_CONTENT_DIR = "fixtures/site-quiet";
export const EMPTY_CONTENT_DIR = "fixtures/empty-content";

/** The absolute path of a repository file. */
export const repoPath = (...parts: string[]): string => path.join(ROOT, ...parts);

/** `renderToStaticMarkup` of an element. */
export const html = (el: ReactElement): string => renderToStaticMarkup(el);

/** An element's markup read with cheerio. */
export const dom = (el: ReactElement): CheerioAPI => load(html(el));

/** A deep copy: a test changes the copy, never a loaded record. */
export const clone = <T,>(value: T): T => structuredClone(value);

/** The `props` argument of an async route, as Next.js 16 passes it: `params` is a Promise. */
export const params = <T,>(value: T): { params: Promise<T> } => ({ params: Promise.resolve(value) });

/**
 * The mock of `next/font/google` for `vi.mock("next/font/google", () => nextFontMock())` (written in a test file as
 * `vi.mock("next/font/google", async () => (await import("@/tests/helpers/site-render")).nextFontMock())`, since a mock is hoisted
 * above the file's imports). Each font function gives plain class and variable names, which the layout puts on `<html>`.
 */
export function nextFontMock() {
  const font = (name: string) => () => ({ className: `font-${name}`, variable: `font-${name}-var`, style: { fontFamily: name } });
  return { Newsreader: font("newsreader"), IBM_Plex_Sans: font("plex-sans"), IBM_Plex_Mono: font("plex-mono") };
}

/** A page's element inside a root layout component, with `usePathname()` reading `route`, then read with cheerio. */
export function inLayout(Layout: (props: { children: ReactNode }) => ReactElement, route: string, children: ReactNode): CheerioAPI {
  return load(html(createElement(PathnameContext.Provider, { value: route }, createElement(Layout, null, children))));
}

/** The environment variables the site reads, as they were when this file loaded. */
const SITE_VARIABLES = ["UT_CONTENT_DIR"] as const;
const saved: Record<string, string | undefined> = Object.fromEntries(SITE_VARIABLES.map((name) => [name, process.env[name]]));

/** Puts `UT_CONTENT_DIR` where a case needs it; `undefined` removes the variable. Call `restoreSiteEnv()` after. */
export function setSiteEnv(env: { dir?: string | undefined }): void {
  if ("dir" in env) setVariable("UT_CONTENT_DIR", env.dir);
}

function setVariable(name: string, value: string | undefined): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

/** The variable as it was when the file loaded. */
export function restoreSiteEnv(): void {
  for (const name of SITE_VARIABLES) setVariable(name, saved[name]);
}

// A test file that sets a variable gets it restored when the file ends, so no later file in the same worker sees it.
afterAll(restoreSiteEnv);

const copies: string[] = [];

/**
 * A temporary copy of a content folder (default the sample), for a state the sample does not have: the caller edits the copy's JSON
 * and loads it with `loadContent(dir, { fresh: true, log: () => {} })`. Removed when the file's tests end.
 */
export function copyContent(from: string = SITE_CONTENT_DIR): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ut-site-"));
  copies.push(dir);
  fs.cpSync(repoPath(from), dir, { recursive: true });
  return dir;
}

afterAll(() => {
  for (const dir of copies.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** A weekday brief's fields that a data-only edition leaves empty (`DATA_ONLY_EMPTY` of lib/schema/brief.ts, SPEC §4.5), as lists and as nulls. */
const DATA_ONLY_LISTS = ["lead", "items", "ideas", "also", "corrections", "sources", "disclosure"] as const;
const DATA_ONLY_NULLS = ["story", "deep_dive", "review"] as const;
/** A day file's (`DAY_DATA_ONLY_EMPTY` of lib/schema/brief.ts, SPEC §4.5): it files nothing and holds no note, correction or source. */
const DAY_DATA_ONLY_LISTS = ["items", "corrections", "sources"] as const;
const DAY_DATA_ONLY_NULLS = ["note"] as const;

/**
 * A temporary copy of the sample whose newest edition is a data-only edition: `edition` is `data_only` and every field a data-only edition
 * leaves empty is emptied. The newest edition of the busy sample is the day file of 2026-11-04 (SPEC §12.5), so it gets the day file's empty
 * fields (`items`, `corrections`, `sources`, `note`), not the weekday brief's (a strict day file refuses those keys); a folder whose newest
 * edition is a weekday brief gets the weekday ones. The loader may warn about the findings that edition no longer lists (XREF); the copy loads.
 * Removed when the file's tests end.
 */
export function copyContentDataOnlyNewest(): { dir: string; date: string } {
  const dir = copyContent();
  const briefs = fs.readdirSync(path.join(dir, "briefs")).filter((f) => f.endsWith(".json")).sort();
  const file = path.join(dir, "briefs", briefs.at(-1)!);
  const brief = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  brief.edition = "data_only";
  const day = brief.format === "day";
  for (const key of day ? DAY_DATA_ONLY_LISTS : DATA_ONLY_LISTS) brief[key] = [];
  for (const key of day ? DAY_DATA_ONLY_NULLS : DATA_ONLY_NULLS) brief[key] = null;
  fs.writeFileSync(file, `${JSON.stringify(brief, null, 2)}\n`);
  return { dir, date: brief.date as string };
}

/** The text of every file under `dir` (relative to the root) whose name matches `pattern`, as `[relative path, text]`, in path order. */
export function sourceFiles(dir: string, pattern: RegExp = /\.(?:ts|tsx|css|mjs)$/): [string, string][] {
  const found = (fs.readdirSync(repoPath(dir), { recursive: true }) as string[])
    .map((f) => f.split(path.sep).join("/"))
    .filter((f) => pattern.test(f) && fs.statSync(repoPath(dir, f)).isFile())
    .sort();
  return found.map((f) => [`${dir}/${f}`, fs.readFileSync(repoPath(dir, f), "utf8")]);
}
