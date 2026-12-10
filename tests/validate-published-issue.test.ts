// `validateAll()` with the second form of `publishing`, `{ issue: "<id>" }` (SPEC §12.7 "The publish path", §4.12 "Stored records"): the target the 2026
// catch-up's push and its dry run validate with. The records being published are the special issue, each catch-up finding it lists (judged whole), the
// push's catch-up findings with no AI role, the terms and Learn pieces that go with them; no brief is being published, and every other record is judged as
// one published before. Each case runs a folder built by a real dry run of the catch-up's sample files over the stored world (tests/helpers/catchup-world.ts),
// so the tree is the one a push commits; the rules that read `config/` are probes or one safety rule, so another group's change cannot turn them red.
// The date form's own cases are in tests/validate-all.test.ts and tests/validate-published.test.ts; the two here that name it show it is unchanged.
// New for this project; Cyber has no catch-up.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadConfig } from "@/lib/config";
import { catchUpSet, FILE_BIO, FILE_PHYS, LEARN_SLUG } from "@/fixtures/src/catchup";
import { beingPublishedByIssue, beingPublishedOf, isPublishingIssue } from "@/lib/rules/run";
import { defineRule, error, type PublishedInput, type Rule, type ValidationIssue } from "@/lib/rules/types";
import { validateAll, type AllOptions, type AllResult } from "@/lib/validate";
import { copyOf, dryRunTree, removeCatchUpRoots } from "./helpers/catchup-world";
import { readJson, removeTempDirs, tempDir, writeJson, type Json } from "./helpers/stored-world";

vi.setConfig({ testTimeout: 60_000 });

const cfg = loadConfig(path.join(__dirname, "..", "config"));
const ISSUE = { issue: "2026-so-far" } as const;
/** The two findings of the sample set, as stored: ids the catch-up gave them. */
const BIO = "bio-2026-0004";
const PHYS = "phys-2026-0005";
const TERM = "antimicrobial-resistance";

let tree: string;
beforeAll(async () => {
  tree = await dryRunTree();
});
afterAll(() => {
  removeCatchUpRoots();
  removeTempDirs();
});

/** `validateAll()` on a folder with the issue as the target, the whole registry unless `rules` says otherwise. */
const check = (dir: string, over: Partial<AllOptions> = {}): AllResult => validateAll(dir, { config: cfg, publishing: ISSUE, ...over });

/** A rule that records each input it is given and reports nothing. */
function probe(): { rule: Rule; seen: PublishedInput[] } {
  const seen: PublishedInput[] = [];
  const rule = defineRule({
    code: ["DUAL_USE"],
    scope: "published",
    check: (input) => {
      if (input.mode === "published") seen.push(input);
      return [];
    },
  });
  return { rule, seen };
}

/** A rule that reports `code` as an error at each of `paths`, in every run. */
const reporting = (code: string, paths: string[]): Rule =>
  defineRule({ code, scope: "published", check: (input) => (input.mode === "published" ? paths.map((p) => error(code, p, `${code} at ${p}`)) : []) });

/** The run over the folder as a whole: the one with no brief. */
const folderRun = (seen: PublishedInput[]): PublishedInput => {
  const run = seen.filter((i) => i.published.brief === null);
  expect(run).toHaveLength(1);
  return run[0]!;
};

const severities = (result: AllResult): Record<string, string> => Object.fromEntries(result.issues.map((i) => [i.path, i.severity]));
const noIssue = (id: string): string[] => [
  "XREF", "(publishing)",
  `publishing names the issue ${id}, but issues/${id}.json is not in the folder, so no record is being published and each is judged as one published before.`,
];
const triples = (issues: readonly ValidationIssue[]): string[][] => issues.map((i) => [i.code, i.path, i.message]);

/** A copy of the tree with `change` applied to it. */
function edited(change: (dir: string) => void): string {
  const dir = copyOf(tree);
  change(dir);
  return dir;
}

/** An archived pair beside the push's own: a special issue and a Learn piece that an earlier day published, copied from the tree's and dated `date`. */
const OLD_ISSUE = "2026-recap";
const OLD_LEARN = "an-older-piece";
const withOlder = (date: string): string =>
  edited((d) => {
    const issue = readJson<Json>(d, "issues/2026-so-far.json");
    writeJson(d, `issues/${OLD_ISSUE}.json`, { ...issue, id: OLD_ISSUE, date });
    const piece = readJson<Json>(d, `learn/${LEARN_SLUG}.json`);
    writeJson(d, `learn/${OLD_LEARN}.json`, { ...piece, id: OLD_LEARN, published: date, updated: date, first_used: null });
  });

describe("validateAll() with { issue }: a tree a push would commit", () => {
  it("passes the tree of a dry run of the sample set, with the whole registry and no warning", () => {
    const result = check(tree);
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("holds the catch-up's records and the stored world together, so the check is on the tree as it will stand", () => {
    const files = fs.readdirSync(tree, { recursive: true, encoding: "utf8" }).map((f) => f.split(path.sep).join("/"));
    for (const rel of [`findings/${BIO}.json`, `findings/${PHYS}.json`, `issues/2026-so-far.json`, `learn/${LEARN_SLUG}.json`, "glossary.json", "archive-index.json", "briefs/2026-11-19.json"]) {
      expect(files, rel).toContain(rel);
    }
  });

  it("is the same answer on a copy, whatever the order the files are listed in", () => {
    expect(triples(check(copyOf(tree)).issues)).toEqual(triples(check(tree).issues));
  });
});

describe("validateAll() with { issue }: which records are being published", () => {
  it("gives the folder's run the issue, the findings it lists, the terms and the Learn piece that go with them, and no brief", () => {
    const { rule, seen } = probe();
    check(tree, { rules: [rule] });
    const being = folderRun(seen).published.being;
    expect([...being.issues]).toEqual(["2026-so-far"]);
    expect([...being.findings].sort()).toEqual([BIO, PHYS]);
    expect([...being.learn]).toEqual([LEARN_SLUG]);
    expect([...being.terms]).toEqual([TERM]);
    expect(being.brief).toBe(false);
    expect([...being.parts.keys()]).toEqual([]);
    expect([...being.corrections]).toEqual([]);
    expect([...being.reports]).toEqual([]);
    expect(folderRun(seen).published.publishing).toBe(false);
  });

  it("gives each stored brief's own run nothing to publish: no brief is being published", () => {
    const { rule, seen } = probe();
    check(tree, { rules: [rule] });
    const briefs = seen.filter((i) => i.published.brief !== null);
    expect(briefs.map((i) => i.published.brief!.date)).toEqual(["2026-11-18", "2026-11-19", "2026-11-20"]);
    for (const run of briefs) {
      expect(run.published.publishing).toBe(false);
      expect(run.published.being.brief).toBe(false);
      expect(run.published.being.findings.size + run.published.being.terms.size + run.published.being.issues.size + run.published.being.learn.size).toBe(0);
    }
  });

  it("leaves a brief that is dated on the issue's own day a stored brief, not the one being published", () => {
    const dir = edited((d) => {
      const brief = readJson<Json>(d, "briefs/2026-11-20.json");
      writeJson(d, "briefs/2026-12-10.json", {
        ...brief, date: "2026-12-10", pace: { ...brief.pace, metrics_file: "metrics/2026-12-10.json" }, provenance: { ...brief.provenance, data_cutoff: "2026-12-06" },
      });
    });
    const { rule, seen } = probe();
    check(dir, { rules: [rule] });
    const sameDay = seen.find((i) => i.published.brief?.date === "2026-12-10");
    expect(sameDay).toBeDefined();
    expect(sameDay!.published.publishing).toBe(false);
    expect(sameDay!.published.being.brief).toBe(false);
    expect(folderRun(seen).published.being.brief).toBe(false);
  });

  it("does not take a stored finding that is no catch-up finding, or a stored term or Learn piece of another day", () => {
    const { rule, seen } = probe();
    check(tree, { rules: [rule] });
    const being = folderRun(seen).published.being;
    for (const id of ["bio-2026-0001", "math-2026-0002", "phys-2026-0003"]) expect(being.findings.has(id), id).toBe(false);
    for (const id of ["lattice", "proof-assistant", "protein-folding"]) expect(being.terms.has(id), id).toBe(false);
  });

  it("takes a catch-up finding with no AI role whose catch_up entry is recorded on the issue's day, though no issue lists it", () => {
    const dir = edited((d) => {
      const f = readJson<Json>(d, `findings/${BIO}.json`);
      writeJson(d, "findings/earth-2026-0006.json", {
        ...f, id: "earth-2026-0006", field: "earth", subfield: "water", significance: "landmark", terms: [],
        explainer: { ...f.explainer, ai_helped: null },
        ai: { role: "none", confidence: null, systems: [], evidence: [] },
        ledger_frame: "science-boty-2026",
      });
    });
    const { rule, seen } = probe();
    const result = check(dir, { rules: [rule] });
    expect(result.issues.filter((i) => i.code === "SCHEMA")).toEqual([]);
    const being = folderRun(seen).published.being;
    expect([...being.findings].sort()).toEqual([BIO, "earth-2026-0006", PHYS]);
    expect(being.parts.size).toBe(0);
  });

  it("does not take that finding when its catch_up entry is recorded on another day: it is a record published before", () => {
    const dir = edited((d) => {
      const f = readJson<Json>(d, `findings/${BIO}.json`);
      writeJson(d, "findings/earth-2026-0006.json", {
        ...f, id: "earth-2026-0006", field: "earth", subfield: "water", significance: "landmark", terms: [],
        explainer: { ...f.explainer, ai_helped: null },
        ai: { role: "none", confidence: null, systems: [], evidence: [] },
        ledger_frame: "science-boty-2026",
        rung_history: f.rung_history.map((e: Json) => ({ ...e, recorded: "2026-12-09" })),
      });
    });
    const { rule, seen } = probe();
    check(dir, { rules: [rule] });
    expect([...folderRun(seen).published.being.findings].sort()).toEqual([BIO, PHYS]);
  });

  it("takes a term that a Learn piece of the issue's day first defined (first_learn), and not one that an older piece defined", () => {
    const dir = withOlder("2026-11-20");
    const card = (id: string, learn: string, firstDate: string) => ({
      ...readJson<{ terms: Json[] }>(dir, "glossary.json").terms.find((t) => t.id === "lattice")!,
      id, first_finding: null, first_learn: learn, first_date: firstDate,
    });
    const glossary = readJson<{ terms: Json[] }>(dir, "glossary.json");
    const terms = [...glossary.terms, card("a-card-term", LEARN_SLUG, "2026-12-10"), card("z-older-card-term", OLD_LEARN, "2026-11-20")]
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    writeJson(dir, "glossary.json", { ...glossary, terms });
    const at = (id: string): string => `glossary.json: terms[${terms.findIndex((t) => t.id === id)}].en.definition`;

    const { rule, seen } = probe();
    const result = check(dir, { rules: [rule] });
    expect(result.issues.filter((i) => i.code === "SCHEMA")).toEqual([]);
    const being = folderRun(seen).published.being;
    // The finding-defined term is still there, and the card's term of the push's day is, and the older card's is not.
    expect([...being.terms].sort()).toEqual(["a-card-term", TERM]);

    // What that means for a safety hit: an error at the term the issue's own piece defined, a warning at the older piece's and at a stored term.
    const hits = severities(check(dir, { rules: [reporting("DUAL_USE", [at("a-card-term"), at("z-older-card-term"), at("lattice")])] }));
    expect(hits).toEqual({ [at("a-card-term")]: "error", [at("z-older-card-term")]: "warning", [at("lattice")]: "warning" });
  });

  it("publishes nothing for an issue the folder does not hold, and the date form is a different function", () => {
    const empty = { findings: [], terms: [], corrections: [], reports: [], issues: [], learn: [] };
    const none = beingPublishedByIssue(empty, "2026-so-far");
    expect(none.brief).toBe(false);
    for (const set of [none.findings, none.terms, none.corrections, none.reports, none.issues, none.learn]) expect(set.size).toBe(0);
    expect(none.parts.size).toBe(0);
    expect(beingPublishedOf(null, empty, { issue: "2026-so-far" })).toEqual(none);
    expect(isPublishingIssue({ issue: "x" })).toBe(true);
    expect(isPublishingIssue("2026-11-19")).toBe(false);
    expect(isPublishingIssue(null)).toBe(false);
    expect(isPublishingIssue(undefined)).toBe(false);
  });
});

describe("validateAll() with { issue }: what each record is judged as", () => {
  /** The path of the first term of `glossary.json` that is `id`, as the safety rules name it. */
  const termPath = (id: string): string => {
    const terms = readJson<{ terms: { id: string }[] }>(tree, "glossary.json").terms;
    return `glossary.json: terms[${terms.findIndex((t) => t.id === id)}].en.definition`;
  };

  it("makes the safety codes errors at the catch-up's records and warnings at every other, brief included", () => {
    const published = [`findings/${BIO}.json: title.en`, `findings/${PHYS}.json: title.en`, "issues/2026-so-far.json: week.en", `learn/${LEARN_SLUG}.json: title.en`, termPath(TERM)];
    const archived = [
      "findings/bio-2026-0001.json: title.en", "findings/math-2026-0002.json: title.en", "findings/phys-2026-0003.json: title.en",
      "briefs/2026-11-19.json: pace.sentence.en", termPath("lattice"), "corrections.json: corrections[0].after.en", "reports.json: reports[0].reason.en",
    ];
    for (const code of ["DUAL_USE", "BLOCKED_HOST", "SOURCE_URL"]) {
      const result = check(tree, { rules: [reporting(code, [...published, ...archived])] });
      const got = severities(result);
      for (const p of published) expect(got[p], `${code} ${p}`).toBe("error");
      for (const p of archived) expect(got[p], `${code} ${p}`).toBe("warning");
      expect(result.ok).toBe(false);
    }
  });

  it("makes them warnings everywhere when the issue is not the target, so the target is what makes the catch-up's findings errors", () => {
    const paths = [`findings/${BIO}.json: title.en`, `findings/${PHYS}.json: title.en`];
    const result = validateAll(tree, { config: cfg, rules: [reporting("DUAL_USE", paths)] });
    expect(result.ok).toBe(true);
    expect(result.issues.map((i) => i.severity)).toEqual(["warning", "warning"]);
    const target = check(tree, { rules: [reporting("DUAL_USE", paths)] });
    expect(target.ok).toBe(false);
    expect(target.issues.map((i) => i.severity)).toEqual(["error", "error"]);
  });

  describe("an issue and a Learn piece of another day are archived records (SPEC §4.12 \"Stored records\")", () => {
    const published = ["issues/2026-so-far.json: week.en", `learn/${LEARN_SLUG}.json: title.en`];
    const archived = [`issues/${OLD_ISSUE}.json: week.en`, `learn/${OLD_LEARN}.json: title.en`];

    it("holds the two extra records as loaded records, so the cases below are not vacuous", () => {
      const { rule, seen } = probe();
      check(withOlder("2026-11-20"), { rules: [rule] });
      const run = folderRun(seen).published;
      expect(run.folder!.issues.map((i) => i.id).sort()).toEqual([OLD_ISSUE, "2026-so-far"]);
      expect(run.folder!.learn.map((p) => p.id).sort()).toEqual([OLD_LEARN, LEARN_SLUG].sort());
      expect([...run.being.issues]).toEqual(["2026-so-far"]);
      expect([...run.being.learn]).toEqual([LEARN_SLUG]);
    });

    it("makes the safety codes errors at the issue and the piece being published and warnings at the older two, under { issue }", () => {
      const dir = withOlder("2026-11-20");
      for (const code of ["DUAL_USE", "BLOCKED_HOST", "SOURCE_URL"]) {
        const got = severities(check(dir, { rules: [reporting(code, [...published, ...archived])] }));
        for (const p of published) expect(got[p], `${code} ${p}`).toBe("error");
        for (const p of archived) expect(got[p], `${code} ${p}`).toBe("warning");
      }
    });

    it("makes them warnings at every issue and piece when nothing is being published, as validate:all runs", () => {
      const dir = withOlder("2026-11-20");
      for (const code of ["DUAL_USE", "BLOCKED_HOST", "SOURCE_URL"]) {
        const result = validateAll(dir, { config: cfg, rules: [reporting(code, [...published, ...archived])] });
        expect(severities(result), code).toEqual(Object.fromEntries([...published, ...archived].map((p) => [p, "warning"])));
        expect(result.ok, code).toBe(true);
      }
    });

    it("judges an issue as being published on its own date and a Learn piece on the day it was published, in a morning's date form", () => {
      const dir = withOlder("2026-11-20");
      const paths = [...archived];
      const on = (date: string) => severities(validateAll(dir, { config: cfg, rules: [reporting("DUAL_USE", paths)], publishing: date }));
      expect(on("2026-11-20")).toEqual({ [archived[0]!]: "error", [archived[1]!]: "error" });
      expect(on("2026-11-19")).toEqual({ [archived[0]!]: "warning", [archived[1]!]: "warning" });
    });

    it("still makes the same hit an error at a path that names no record, and at an issue or piece the folder does not hold", () => {
      const result = check(tree, { rules: [reporting("DUAL_USE", ["issues/2099-nothing.json: week.en", "learn/not-a-piece.json: title.en", "notes.json: text"])] });
      // A file the content does not hold is a record not being published (SPEC §4.12 "Stored records"): its hit is a warning; an unknown file stays an error.
      expect(severities(result)).toEqual({
        "issues/2099-nothing.json: week.en": "warning", "learn/not-a-piece.json: title.en": "warning", "notes.json: text": "error",
      });
    });
  });

  it("never makes SECRET_LIKE or CANARY a warning, at any record", () => {
    const all = [`findings/${BIO}.json: title.en`, "findings/bio-2026-0001.json: title.en", "briefs/2026-11-19.json: pace.sentence.en", "issues/2026-so-far.json: week.en"];
    for (const code of ["SECRET_LIKE", "CANARY"]) {
      for (const issue of check(tree, { rules: [reporting(code, all)] }).issues) expect(issue.severity, `${code} ${issue.path}`).toBe("error");
    }
  });

  it("files each warning and each error under its own file in the per-file results", () => {
    const result = check(tree, {
      rules: [reporting("DUAL_USE", [`findings/${BIO}.json: title.en`, "findings/bio-2026-0001.json: title.en"])], perFile: true,
    });
    const entry = (file: string) => result.files.find((f) => f.file === file)!;
    expect(entry(`findings/${BIO}.json`).errors.map((i) => i.path)).toEqual(["title.en"]);
    expect(entry("findings/bio-2026-0001.json").errors).toEqual([]);
    expect(entry("findings/bio-2026-0001.json").warnings.map((i) => i.path)).toEqual(["title.en"]);
  });
});

describe("validateAll() with { issue }: a tree that must fail", () => {
  it("fails a catch-up finding that no issue lists, and does not judge it as one being published", () => {
    const dir = edited((d) => {
      const f = readJson<Json>(d, `findings/${BIO}.json`);
      writeJson(d, "findings/bio-2026-0006.json", { ...f, id: "bio-2026-0006" });
    });
    const result = check(dir);
    const xref = result.errors.filter((i) => i.code === "XREF" && i.path.startsWith("findings/bio-2026-0006.json"));
    expect(xref.length).toBeGreaterThan(0);
    expect(result.ok).toBe(false);
    const { rule, seen } = probe();
    check(dir, { rules: [rule] });
    expect([...folderRun(seen).published.being.findings].sort()).toEqual([BIO, PHYS]);
  });

  it("fails an issue that lists a finding the folder does not hold, and judges the finding that is there alone", () => {
    const dir = edited((d) => fs.rmSync(path.join(d, `findings/${PHYS}.json`)));
    const result = check(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.some((i) => i.code === "XREF" && i.path.startsWith("issues/2026-so-far.json") && i.message.includes(PHYS))).toBe(true);
    const { rule, seen } = probe();
    check(dir, { rules: [rule] });
    expect([...folderRun(seen).published.being.findings]).toEqual([BIO]);
  });

  it("fails when the issue file is not in the folder: one XREF at (publishing), whatever rules run", () => {
    const dir = edited((d) => fs.rmSync(path.join(d, "issues/2026-so-far.json")));
    for (const rules of [undefined, [probe().rule], []]) {
      const result = check(dir, rules === undefined ? {} : { rules });
      expect(result.issues.filter((i) => i.path === "(publishing)").map((i) => triples([i])[0])).toEqual([noIssue("2026-so-far")]);
    }
    const bare = check(dir, { rules: [] });
    expect(bare.ok).toBe(false);
    expect(bare.errors.map((i) => i.path)).toEqual(["(publishing)"]);
    expect(bare.errors[0]!.hint).toBe("Pass the id of the special issue publish wrote: its file is in the folder.");
  });

  it("names the id it was given, and asks for issues/<id>.json, never for a brief", () => {
    for (const id of ["2026-so-far", "2027-recap", "nonsense"]) {
      const result = check(tree, { rules: [], publishing: { issue: id } });
      if (id === "2026-so-far") {
        expect(result.issues).toEqual([]);
      } else {
        expect(triples(result.issues), id).toEqual([noIssue(id)]);
        expect(result.issues[0]!.message).not.toContain("briefs/");
      }
    }
  });

  it("reports a missing or an empty folder as the same one XREF", () => {
    for (const dir of [path.join(tempDir("issue-missing"), "not-there"), tempDir("issue-empty")]) {
      for (const perFile of [false, true]) {
        expect(triples(check(dir, { perFile }).issues), `${dir} ${perFile}`).toEqual([noIssue("2026-so-far")]);
      }
    }
  });

  it("is not a quiet downgrade: with the issue missing, a safety error in the folder is a warning and the run still fails", () => {
    const dir = edited((d) => fs.rmSync(path.join(d, "issues/2026-so-far.json")));
    const result = check(dir, { rules: [reporting("DUAL_USE", [`findings/${BIO}.json: title.en`])] });
    expect(result.ok).toBe(false);
    expect(result.errors.map((i) => i.code)).toEqual(["XREF"]);
    expect(result.warnings.map((i) => i.code)).toEqual(["DUAL_USE"]);
  });

  it("fails a file that does not read as the record its name says, as any other run does", () => {
    const dir = edited((d) => fs.writeFileSync(path.join(d, `findings/${BIO}.json`), "{ not json"));
    const result = check(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.some((i) => i.path.startsWith(`findings/${BIO}.json`))).toBe(true);
  });
});

describe("validateAll() with a date: unchanged by the second form", () => {
  it("still asks for the brief of a date that no record of the folder is dated on, and never for an issue", () => {
    const result = validateAll(tree, { config: cfg, rules: [], publishing: "2026-12-31" });
    expect(result.ok).toBe(false);
    expect(triples(result.issues)).toEqual([[
      "XREF", "(publishing)",
      "publishing names 2026-12-31, but briefs/2026-12-31.json is not in the folder, so no record is being published and each is judged as one published before.",
    ]]);
  });

  it("gives a date's brief its own sets, with none of the catch-up's records among them", () => {
    const { rule, seen } = probe();
    validateAll(tree, { config: cfg, rules: [rule], publishing: "2026-11-19" });
    const run = seen.find((i) => i.published.brief?.date === "2026-11-19")!;
    expect(run.published.publishing).toBe(true);
    expect(run.published.being.brief).toBe(true);
    for (const id of [BIO, PHYS]) expect(run.published.being.findings.has(id), id).toBe(false);
    expect(run.published.being.issues.size).toBe(0);
  });

  it("passes the same tree with no target, the catch-up's records then archived", () => {
    const result = validateAll(tree, { config: cfg });
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });
});

describe("the sample set's own ids", () => {
  it("are the ones these cases name", () => {
    const set = catchUpSet();
    expect(Object.keys(set.findings).sort()).toEqual([FILE_BIO, FILE_PHYS].sort());
    expect(set.issue.developments.map((d: { ref: string }) => d.ref)).toEqual([`cu:${FILE_BIO}`, `cu:${FILE_PHYS}`]);
    const issue = readJson<Json>(tree, "issues/2026-so-far.json");
    expect(issue.developments.map((d: Json) => d.finding_id)).toEqual([BIO, PHYS]);
    expect(readJson<Json>(tree, "learn/" + LEARN_SLUG + ".json").id).toBe(LEARN_SLUG);
  });
});
