// The worlds the issue's pure parts are tested in (SPEC §4.16, §8.7): a `StoredWorld` of lib/apply.ts built from tests/helpers/stored-world.ts's
// hand-built records, or from a content folder (the sample, the quiet sample or `content/`) read through `loadContent()`.
// New for this project; Cyber has no issue.

import type { StoredWorld as ApplyWorld } from "@/lib/apply";
import { loadContent } from "@/lib/content";
import { storedWorld, type StoredWorld } from "./stored-world";

/** The world of lib/apply.ts over the test helper's world (the helper calls the glossary `terms`). The records are shared, not copied. */
export function applyWorldOf(world: StoredWorld): ApplyWorld {
  return {
    findings: world.findings,
    glossary: world.terms,
    corrections: world.corrections,
    reports: world.reports,
    briefs: world.briefs,
    archive: world.archive,
    issues: world.issues,
    learn: world.learn,
  };
}

/** The world of lib/apply.ts as a content folder holds it, read fresh and without its log lines. */
export function applyWorldOfFolder(dir: string): ApplyWorld {
  const c = loadContent(dir, { fresh: true, log: () => {} });
  return {
    findings: c.findings, glossary: c.terms, corrections: c.corrections, reports: c.reports, briefs: c.briefs, archive: c.archive,
    issues: c.issues, learn: c.learn,
  };
}

/** A fresh base world of the helper (three editions, 2026-11-18 to 11-20), as lib/apply.ts reads it. */
export const baseApplyWorld = (): ApplyWorld => applyWorldOf(storedWorld());
