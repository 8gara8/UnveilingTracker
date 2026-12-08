// What R1 adds to scripts/publish.ts that needs no stored sample (SPEC §4.16 "Files, ids and the layout"): the layout the publish script's git layer
// accepts now holds the stored issues and Learn pieces, as the validator's own list (`classifyPath()`) does.
//
// The runs of publish itself (the files it writes, the refusal over an unreadable issue, the default archive index) are in tests/publish.test.ts,
// which reads the fixture world the redesign has still to rebuild.
//
// New for this project.

import { describe, expect, it } from "vitest";
import { classifyPath } from "../lib/rules/published";
import { CONTENT_LAYOUT } from "../scripts/publish";

describe("the content layout and the stored issues and Learn pieces (SPEC §4.16)", () => {
  it("accepts a weekly issue's file (a Saturday's date), a special issue's file and a Learn piece's file", () => {
    for (const ok of ["content/issues/2026-12-12.json", "content/issues/2026-so-far.json", "content/learn/what-is-a-preprint.json"]) {
      expect(CONTENT_LAYOUT(ok), ok).toBe(true);
    }
  });

  it("refuses an issue file named for a weekday, an id of the other kind, a deeper path and another extension", () => {
    for (const bad of [
      "content/issues/2026-12-11.json", "content/issues/what-is-a-preprint.json", "content/issues/2026-12-12.json.bak", "content/issues/sub/2026-so-far.json",
      "content/issues/", "content/learn/Bad_Id.json", "content/learn/2026-12-12.json.txt", "content/learn/sub/x.json", "content/learn/", "content/issue/2026-so-far.json",
    ]) expect(CONTENT_LAYOUT(bad), bad).toBe(false);
  });

  it("still accepts the files it accepted before R1", () => {
    for (const ok of ["content/briefs/2026-10-14.json", "content/findings/bio-2026-0143.json", "content/archive-index.json", "content/glossary.json"]) {
      expect(CONTENT_LAYOUT(ok), ok).toBe(true);
    }
  });

  it("is the validator's own list: a path is in the layout exactly when classifyPath() classifies it", () => {
    for (const p of ["issues/2026-12-12.json", "issues/2026-so-far.json", "issues/2026-12-11.json", "learn/what-is-a-preprint.json", "learn/Bad_Id.json", "learn/x/y.json"]) {
      expect(CONTENT_LAYOUT(`content/${p}`), p).toBe(classifyPath(p) !== null);
    }
  });
});
