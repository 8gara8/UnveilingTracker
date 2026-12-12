// R3 folded the old SPEC section 12 (the v0.5 redesign) into the main sections and deleted it
// (SPEC section 0.4, row 761). These checks keep it deleted: no heading, no cite of it outside the
// dated record of section 0.4, no leftover pointer line, no unfilled PR token, and the rows R3 added
// numbered without a gap.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.join(__dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");
const spec = read("SPEC.md");
const specLines = spec.split("\n");

/** The line numbers (0-based) of SPEC.md's section 0.4, from its heading to the next top-level heading. */
function section04(): { from: number; to: number } {
  const from = specLines.findIndex((l) => /^#{2,3} 0\.4\b/.test(l));
  if (from < 0) throw new Error("SPEC.md has no section 0.4");
  let to = specLines.findIndex((l, i) => i > from && /^## /.test(l));
  if (to < 0) to = specLines.length;
  return { from, to };
}

/** Folders and files whose text may cite the spec: everything but frozen history (docs/DESIGN.md, docs/reports/, docs/CATCHUP.md). */
const FOLDERS = ["lib", "scripts", "components", "app", "routine", "config", "fixtures/src", "tests"];
const FILES = ["AGENTS.md", "README.md", "docs/RUNBOOK.md", "docs/PROVENANCE.md", "docs/SOURCES.md", "docs/LEDGER.md"];
const EXT = /\.(ts|tsx|mjs|md|json|yaml|yml|sh)$/;

function walk(rel: string, out: string[]): void {
  const dir = path.join(root, rel);
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".next") continue;
    const sub = path.join(rel, e.name);
    if (e.isDirectory()) walk(sub, out);
    else if (EXT.test(e.name)) out.push(sub);
  }
}

function checkedFiles(): string[] {
  const out: string[] = [...FILES];
  for (const f of FOLDERS) walk(f, out);
  return out.filter((f) => f !== path.join("tests", "spec-fold.test.ts"));
}

/** A cite of the deleted section: a dotted cite ("§12.6", "section 12.6"), or "SPEC section 12" and "section 12 of the spec". */
const DELETED_CITE = /(§ ?|section )12\.[1-8]\b|\bSPEC(\.md)? (§ ?|section )12\b|section 12 of (the )?(SPEC|spec)\b/i;

describe("the old section 12 is gone (SPEC section 0.4, row 761)", () => {
  it("SPEC.md has no heading numbered 12", () => {
    const heads = specLines.filter((l) => /^#{1,4} 12(\.\d)?\b/.test(l));
    expect(heads).toEqual([]);
  });

  it("SPEC.md cites it nowhere outside section 0.4, whose rows are a dated record", () => {
    const { from, to } = section04();
    const bad = specLines
      .map((l, i) => ({ l, n: i + 1 }))
      .filter(({ n }) => n - 1 < from || n - 1 >= to)
      .filter(({ l }) => DELETED_CITE.test(l))
      .map(({ l, n }) => `SPEC.md:${n}: ${l.trim().slice(0, 120)}`);
    expect(bad).toEqual([]);
  });

  it("the other files cite it nowhere", () => {
    const bad: string[] = [];
    for (const f of checkedFiles()) {
      read(f)
        .split("\n")
        .forEach((l, i) => {
          if (DELETED_CITE.test(l)) bad.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
        });
    }
    expect(bad).toEqual([]);
  });

  it("no pointer line of the redesign is left in a main section", () => {
    const left = specLines.map((l, i) => ({ l, n: i + 1 })).filter(({ l }) => /^> \*\*Redesign v0\.5:\*\*/.test(l));
    expect(left.map(({ n }) => n)).toEqual([]);
  });

  it("the header is version 1.5", () => {
    expect(spec).toMatch(/^\*\*Version:\*\* 1\.5\b/m);
  });
});

describe("the rows R3 added to section 0.4", () => {
  const { from, to } = section04();
  const numbers = specLines
    .slice(from, to)
    .map((l) => /^\| (\d+) \|/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => Number(m[1]));
  const r3 = numbers.filter((n) => n >= 761);

  it("start at 761, are in order and leave no gap", () => {
    expect(r3.length).toBeGreaterThan(0);
    expect(r3[0]).toBe(761);
    r3.forEach((n, i) => expect(n).toBe(761 + i));
  });

  it("row 761 says where the old section 12 went", () => {
    const row = specLines.slice(from, to).find((l) => l.startsWith("| 761 |"));
    expect(row).toMatch(/12\.1/);
    expect(row).toMatch(/12\.8/);
  });

  it("the intro of section 0.4 says its rows are a dated record", () => {
    const intro = specLines.slice(from, from + 12).join("\n");
    expect(intro).toMatch(/dated record/);
  });

  it("no row, no spec line and no doc keeps an unfilled PR token", () => {
    const bad: string[] = [];
    for (const f of ["SPEC.md", "AGENTS.md", "README.md", "docs/RUNBOOK.md", "docs/PROVENANCE.md"]) {
      read(f)
        .split("\n")
        .forEach((l, i) => {
          if (/(^|[^\w])#PR\b/.test(l)) bad.push(`${f}:${i + 1}`);
        });
    }
    expect(bad).toEqual([]);
  });
});
