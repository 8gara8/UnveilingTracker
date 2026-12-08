// The records of SPEC §4.16 (issues, Learn pieces, the catch-up mark), §4.7's check speed keys and §4.10's removable paths
// against the code (AGENTS.md rule 6: the spec governs). The type blocks of these sections are compared with lib/schema by
// schema-spec.test.ts; this file pins what that test cannot read: the limits and ids the prose states, the layout the
// table names and the lists of removable paths. New for this project.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyPath } from "@/lib/rules/published";
import { REMOVABLE_PATHS } from "@/lib/schema/draft";
import { CATCHUP_COVERS, CATCHUP_ISSUE_ID, ISSUE_DEVELOPMENTS_MAX, ISSUE_WAITING_MAX, SPECIAL_DEVELOPMENTS_MAX } from "@/lib/schema/issue";
import { ISSUE_ID_MAX, TERM_ID_MAX } from "@/lib/schema/common";
import { CHECK_SPEED_GROUPS } from "@/lib/schema/metrics";

const spec = fs.readFileSync(path.join(__dirname, "..", "SPEC.md"), "utf8");
const part = (from: string, to: string): string => spec.slice(spec.indexOf(from), spec.indexOf(to));
const records = part("### 4.16 Issues, Learn pieces and the catch-up mark", "## 5. The Pace and the other metrics").replace(/\s+/g, " ");
const corrections = part("### 4.10 Corrections, reports and the archive index", "### 4.11 Config files");
const metrics = part("### 4.7 Metrics file, inputs and state", "### 4.8 Status").replace(/\s+/g, " ");

describe("SPEC §4.16 states the limits of the code", () => {
  it("holds the section between §4.15 and §5", () => {
    expect(spec.indexOf("### 4.15 Agent contexts")).toBeLessThan(spec.indexOf("### 4.16 Issues, Learn pieces and the catch-up mark"));
    expect(spec.indexOf("### 4.16 Issues, Learn pieces and the catch-up mark")).toBeLessThan(spec.indexOf("## 5. The Pace and the other metrics"));
  });

  it("the development, waiting and id limits", () => {
    expect(records).toContain(`a weekly issue holds 0 to ${ISSUE_DEVELOPMENTS_MAX} (\`ISSUE_DEVELOPMENTS_MAX\`)`);
    expect(records).toContain(`(1 to ${SPECIAL_DEVELOPMENTS_MAX}, \`SPECIAL_DEVELOPMENTS_MAX\``);
    expect(records).toContain(`at most ${ISSUE_WAITING_MAX} (\`ISSUE_WAITING_MAX\`)`);
    expect(records).toContain(`≤ ${ISSUE_ID_MAX} chars`);
    expect(records).toContain(`\`ISSUE_ID_MAX\` = ${ISSUE_ID_MAX}`);
    expect(records).toContain(`has at most ${TERM_ID_MAX} characters`);
  });

  it("the catch-up's issue and the span it covers", () => {
    expect(records).toContain(`\`${CATCHUP_ISSUE_ID}\``);
    expect(records).toContain(`{ from: ${CATCHUP_COVERS.from}, to: ${CATCHUP_COVERS.to} }`);
  });

  it("the layout table and classifyPath() agree", () => {
    for (const rel of ["briefs/2026-12-08.json", "issues/2026-12-12.json", "issues/2026-so-far.json", "learn/what-is-a-preprint.json"]) {
      expect(classifyPath(rel), rel).not.toBeNull();
    }
    // a weekly issue is a Saturday; a special id is never date-shaped; a Learn id is at most 60 characters
    expect(classifyPath("issues/2026-12-11.json")).toBeNull();
    expect(classifyPath("issues/2026-12-33.json")).toBeNull();
    expect(classifyPath(`learn/${"a".repeat(TERM_ID_MAX + 1)}.json`)).toBeNull();
    expect(classifyPath("issues/x/y.json")).toBeNull();
    for (const row of ["`content/briefs/D.json`", "`content/issues/<id>.json`", "`content/learn/<id>.json`"]) expect(records).toContain(row);
  });
});

describe("SPEC §4.10 lists the removable paths of the code", () => {
  const listed = (label: string): string[] => {
    const at = corrections.indexOf(`- ${label}`);
    expect(at, label).toBeGreaterThan(-1);
    const end = corrections.indexOf("\n  - ", at + 1);
    const text = corrections.slice(at, end < 0 ? undefined : end);
    return [...text.matchAll(/`([a-z_.*]+)`/g)].map((m) => m[1]!);
  };

  it.each([
    ["a finding:", "finding"],
    ["an edition's brief:", "edition"],
    ["a glossary term:", "term"],
    ["an issue:", "issue"],
    ["a Learn piece:", "learn"],
  ] as const)("%s names every path of REMOVABLE_PATHS.%s", (label, record) => {
    const names = listed(label);
    for (const p of REMOVABLE_PATHS[record]) expect(names, `${record}: ${p}`).toContain(p);
  });
});

describe("SPEC §4.7 names check speed's groups and ids", () => {
  it("refers to every group through CHECK_SPEED_GROUPS and states the two id lists", () => {
    expect(metrics).toContain("CHECK_SPEED_GROUPS");
    expect(CHECK_SPEED_GROUPS.length).toBeGreaterThan(0);
    expect(metrics).toContain("`check_speed_ids`");
    expect(metrics).toContain("`check_speed_waiting_ids`");
    expect(metrics).toContain("`rules_v05_from`");
  });
});
