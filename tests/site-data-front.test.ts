// The front page's selectors against the R2 sample and copies of it (SPEC §7 "Selectors of the other pages", "FrontPage and the front blocks", "Site tests (R2)": the front page, its non-AI Landmark
// cases (a) to (d) and the Learn rotation): `frontWeek()`, `filedThisWeek()`, `isBusyWeek()`, `frontLead()`, `movesThisWeek()`, `bigClaimsWaiting()`, `aiLandmarks()`,
// `frontLearn()` with `learnRotation()`, `screenedThisWeek()`, `issuesNaming()` and the issue selectors. Every case that picks one thing over another is proved by a
// copy where the next rule would pick differently. The sample (busy) and `fixtures/site-quiet/` are read through tests/helpers; a copy is made in memory, since a
// selector never reads a file. The sample's open week is 2026-11-01 to 2026-11-04 after the issue of 2026-10-31 (R2_IDS). No network, no clock.
//
// New for this project; Cyber has no counterpart.
import { describe, expect, it } from "vitest";
import { loadContent, type Content } from "@/lib/content";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { copyOfSample } from "@/tests/helpers/chat-world";
import { dayFile, learnPiece, withFront } from "@/tests/helpers/front-content";
import { EMPTY_CONTENT_DIR, SITE_QUIET_CONTENT_DIR } from "@/tests/helpers/site-render";
import { addDays } from "@/lib/dates";
import type { Brief, DayFile } from "@/lib/schema/brief";
import type { Finding } from "@/lib/schema/finding";
import type { Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import {
  aiLandmarks, bigClaimsWaiting, filedThisWeek, frontLead, frontLearn, frontWeek, isBusyWeek, issuesNaming, issuesNewestFirst, learnRotation, movesThisWeek,
  newestIssue, newestWeeklyIssue, screenedThisWeek, type FrontWeek,
} from "@/lib/site-data";

// ── Copies ───────────────────────────────────────────────────────────────────────────────────────

const quiet = (): Content => structuredClone(loadContent(SITE_QUIET_CONTENT_DIR, { fresh: true, log: () => {} })) as Content;
const empty = (): Content => loadContent(EMPTY_CONTENT_DIR, { fresh: true, log: () => {} });
const finding = (content: Content, id: string): Finding => {
  const found = content.findings.find((f) => f.id === id);
  if (found === undefined) throw new Error(`the sample has no ${id}`);
  return found;
};
const day = (content: Content, date: string): DayFile => {
  const found = content.briefs.find((b) => b.date === date);
  if (found === undefined || found.format !== "day") throw new Error(`the sample has no day file ${date}`);
  return found;
};
const issue = (content: Content, id: string): Issue => {
  const found = content.issues.find((i) => i.id === id);
  if (found === undefined) throw new Error(`the sample has no issue ${id}`);
  return found;
};
const ids = (list: readonly { id: string }[]): string[] => list.map((f) => f.id);
const week = (content: Content): FrontWeek => frontWeek(content)!;
/** The copy up to `date`: later briefs and day files are gone, later issues too, so `newestDate()` is `date`. */
const upTo = (date: string): Content => {
  const content = copyOfSample();
  content.briefs = content.briefs.filter((b) => b.date <= date);
  content.issues = content.issues.filter((i) => i.date <= date);
  return content;
};
/** A correction that refiles `id` at `path` to `after` on `date` (SPEC §4.10), added to `content`. */
function refile(content: Content, id: string, path: string, after: string, date: string): void {
  (content.corrections as unknown[]).push({
    id: `C-09${String(content.corrections.length).padStart(2, "0")}`, date, finding_id: id, edition_date: null, term_id: null, issue_id: null, learn_id: null,
    type: "correction", path, before: { en: "Before.", zh: null }, after: { en: after, zh: null }, reason: { en: "A made-up reason.", zh: null },
    source_url: null, trigger: "editor", report_id: null,
  } as never);
}

// ── The issues ───────────────────────────────────────────────────────────────────────────────────

describe("the issue selectors", () => {
  it("lists every issue newest first, a weekly and a special alike, and names the newest of each kind", () => {
    const content = copyOfSample();
    expect(issuesNewestFirst(content).map((i) => i.id)).toEqual([...R2_IDS.issues.weekly].reverse().concat(R2_IDS.issues.special));
    expect(newestIssue(content)!.id).toBe("2026-10-31");
    expect(newestWeeklyIssue(content)!.id).toBe("2026-10-31");
  });

  it("never lets a special issue be the newest weekly issue, however new it is", () => {
    const content = copyOfSample();
    issue(content, R2_IDS.issues.special).date = "2026-11-03";
    expect(newestIssue(content)!.id).toBe(R2_IDS.issues.special);
    expect(newestWeeklyIssue(content)!.id).toBe("2026-10-31");
    const onlySpecial = copyOfSample();
    onlySpecial.issues = onlySpecial.issues.filter((i) => i.format === "special");
    expect(newestWeeklyIssue(onlySpecial)).toBeNull();
    expect(newestIssue(onlySpecial)!.id).toBe(R2_IDS.issues.special);
    expect(newestIssue(empty())).toBeNull();
  });

  it("names the issues whose developments name a finding, newest first, and none for a finding no issue names", () => {
    const content = copyOfSample();
    expect(issuesNaming(content, R2_IDS.climbedBigClaim).map((i) => i.id)).toEqual(["2026-10-31", "2026-10-24"]);
    expect(issuesNaming(content, "bio-2026-0154").map((i) => i.id)).toEqual(["2026-10-24"]);
    expect(issuesNaming(content, R2_IDS.catchUp[0]).map((i) => i.id)).toEqual([R2_IDS.issues.special]);
    expect(issuesNaming(content, R2_IDS.openWeekLead)).toEqual([]);
  });
});

// ── The week ─────────────────────────────────────────────────────────────────────────────────────

describe("frontWeek()", () => {
  it("is an open week after the newest weekly issue: from the day after it to the newest date", () => {
    const w = week(copyOfSample());
    expect(w).toMatchObject({ kind: "open", from: "2026-11-01", to: R2_IDS.newestDate });
    expect(w.issue!.id).toBe("2026-10-31");
  });

  it("is the issue's own week on the morning the issue was published, and not an empty week that has not begun", () => {
    const w = week(upTo("2026-10-31"));
    expect(w).toMatchObject({ kind: "issue", from: "2026-10-25", to: "2026-10-31" });
    expect(w.issue!.id).toBe("2026-10-31");
    // The next morning the same issue is the open week's anchor: the rule is the newest date against the issue's date.
    expect(week(upTo("2026-11-01"))).toMatchObject({ kind: "open", from: "2026-11-01", to: "2026-11-01" });
  });

  it("is the 7 days to the newest date when no weekly issue is loaded", () => {
    const content = copyOfSample();
    content.issues = [];
    expect(week(content)).toEqual({ kind: "days", from: "2026-10-29", to: R2_IDS.newestDate, issue: null });
  });

  it("never starts a week at a special issue, even a special issue newer than the weekly one", () => {
    const content = copyOfSample();
    issue(content, R2_IDS.issues.special).date = "2026-11-02";
    // Were the special issue the anchor, the week would run from 2026-11-03.
    expect(week(content)).toMatchObject({ kind: "open", from: "2026-11-01" });
    // With only a special issue loaded the week is the 7 days to the newest date.
    content.issues = content.issues.filter((i) => i.format === "special");
    expect(week(content)).toMatchObject({ kind: "days", from: "2026-10-29", issue: null });
  });

  it("is null when no brief or day file is loaded, an issue alone included", () => {
    expect(frontWeek(empty())).toBeNull();
    const issueOnly = copyOfSample();
    issueOnly.briefs = [];
    expect(frontWeek(issueOnly)).toBeNull();
  });
});

// ── Filed this week ──────────────────────────────────────────────────────────────────────────────

describe("filedThisWeek()", () => {
  it("lists the findings first shown in the open week that have an AI role, and leaves a Landmark made without one in the Ledger", () => {
    const content = copyOfSample();
    expect(ids(filedThisWeek(content, week(content)))).toEqual([R2_IDS.openWeekNotable, R2_IDS.openWeekLead]);
    // The same Landmark with an AI role is filed on the page.
    finding(content, R2_IDS.nonAiLandmark).ai.role = "ai_tool";
    expect(ids(filedThisWeek(content, week(content)))).toEqual([R2_IDS.openWeekNotable, R2_IDS.nonAiLandmark, R2_IDS.openWeekLead]);
  });

  it("reads the AI role as the corrections file it on the newest date, not as stored", () => {
    const content = copyOfSample();
    refile(content, R2_IDS.openWeekNotable, "ai.role", "none", R2_IDS.newestDate);
    expect(ids(filedThisWeek(content, week(content)))).toEqual([R2_IDS.openWeekLead]);
    // A correction dated after the newest edition files nothing yet.
    const later = copyOfSample();
    refile(later, R2_IDS.openWeekNotable, "ai.role", "none", "2026-11-05");
    expect(ids(filedThisWeek(later, week(later)))).toEqual([R2_IDS.openWeekNotable, R2_IDS.openWeekLead]);
  });

  it("keeps a catch-up finding out, though its first brief is dated in the week, and a history entry too", () => {
    const content = copyOfSample();
    const catchUp = finding(content, R2_IDS.catchUp[0]);
    catchUp.first_brief = "2026-11-02";
    expect(catchUp.catch_up).toBe(true);
    expect(filedThisWeek(content, week(content)).map((f) => f.id)).not.toContain(catchUp.id);
    catchUp.catch_up = false;
    expect(filedThisWeek(content, week(content)).map((f) => f.id)).toContain(catchUp.id);
    catchUp.history = true;
    expect(filedThisWeek(content, week(content)).map((f) => f.id)).not.toContain(catchUp.id);
  });

  it("is bounded by the week's two dates, both inclusive", () => {
    const content = copyOfSample();
    expect(ids(filedThisWeek(content, { from: "2026-11-02", to: "2026-11-02" }))).toEqual([R2_IDS.openWeekNotable]);
    expect(ids(filedThisWeek(content, { from: "2026-11-03", to: "2026-11-04" }))).toEqual([R2_IDS.openWeekLead]);
    expect(filedThisWeek(content, { from: "2026-11-05", to: "2026-11-11" })).toEqual([]);
  });
});

// ── Busy and quiet ───────────────────────────────────────────────────────────────────────────────

describe("isBusyWeek()", () => {
  it("is busy in the busy sample's open week and quiet in the quiet sample's", () => {
    const busy = copyOfSample();
    expect(isBusyWeek(busy, week(busy))).toBe(true);
    const calm = quiet();
    expect(isBusyWeek(calm, week(calm))).toBe(false);
  });

  it("counts Notable and above, not Watch: the quiet week's one finding turns it busy exactly when it is Notable", () => {
    const calm = quiet();
    expect(finding(calm, R2_IDS.quietWatch).significance).toBe("watch");
    finding(calm, R2_IDS.quietWatch).significance = "notable";
    expect(isBusyWeek(calm, week(calm))).toBe(true);
  });

  it("is busy on a Breaking finding with an AI role even when it is only Watch, and not when the finding has none or is not loaded", () => {
    const calm = quiet();
    day(calm, R2_IDS.newestDate).breaking = R2_IDS.quietWatch;
    expect(isBusyWeek(calm, week(calm))).toBe(true);
    // A later correction that refiles the Breaking finding with no AI role: neither busy nor Lead.
    refile(calm, R2_IDS.quietWatch, "ai.role", "none", R2_IDS.newestDate);
    expect(isBusyWeek(calm, week(calm))).toBe(false);
    expect(frontLead(calm, week(calm))).toBeNull();
    const unknown = quiet();
    day(unknown, R2_IDS.newestDate).breaking = "phys-2026-0999";
    expect(isBusyWeek(unknown, week(unknown))).toBe(false);
  });

  it("is quiet for a week with no brief or day file in it", () => {
    expect(isBusyWeek(copyOfSample(), { from: "2027-01-01", to: "2027-01-07" })).toBe(false);
  });

  it("(a) is quiet when the week's only filing is a Landmark with no AI role, though a Landmark outranks Notable", () => {
    const calm = quiet();
    const landmark = finding(calm, R2_IDS.quietWatch);
    landmark.significance = "landmark";
    landmark.ai = { role: "none", confidence: null, systems: [], evidence: [] };
    expect(isBusyWeek(calm, week(calm))).toBe(false);
    expect(frontLead(calm, week(calm))).toBeNull();
    expect(filedThisWeek(calm, week(calm))).toEqual([]);
    // With an AI role it is busy and leads.
    landmark.ai.role = "ai_tool";
    expect(isBusyWeek(calm, week(calm))).toBe(true);
    expect(frontLead(calm, week(calm))!.finding.id).toBe(R2_IDS.quietWatch);
  });
});

// ── The Lead ─────────────────────────────────────────────────────────────────────────────────────

describe("frontLead()", () => {
  it("is null in a quiet week", () => {
    const calm = quiet();
    expect(frontLead(calm, week(calm))).toBeNull();
  });

  it("(3) takes the highest significance of the week's filings: the sample's Major beats its Notable", () => {
    const content = copyOfSample();
    const lead = frontLead(content, week(content))!;
    expect(lead).toMatchObject({ kind: "week", day: null, move: null });
    expect(lead.finding.id).toBe(R2_IDS.openWeekLead);
    // Were the Notable one the Major, it would lead.
    finding(content, R2_IDS.openWeekNotable).significance = "landmark";
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekNotable);
  });

  it("(3) puts a counted rung before an uncounted one at the same significance", () => {
    const content = copyOfSample();
    for (const id of [R2_IDS.openWeekNotable, R2_IDS.openWeekLead]) finding(content, id).significance = "notable";
    // Both counted: the newer first brief (2026-11-04) leads.
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekLead);
    // The newer one uncounted: the counted one leads, though it is older.
    finding(content, R2_IDS.openWeekLead).rung = "claimed";
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekNotable);
  });

  it("(3) then takes the newest first brief, then the lower finding id", () => {
    const content = copyOfSample();
    for (const id of [R2_IDS.openWeekNotable, R2_IDS.openWeekLead]) finding(content, id).significance = "notable";
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekLead); // 2026-11-04 over 2026-11-02
    finding(content, R2_IDS.openWeekNotable).first_brief = "2026-11-04";
    // Equal in everything else: `compareFindingIds()` puts chem-2026-0158 before phys-2026-0160.
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekNotable);
  });

  it("(b) takes its Lead from the AI-role findings when a higher-ranked Landmark with no AI role is filed in the week", () => {
    const content = copyOfSample();
    expect(finding(content, R2_IDS.nonAiLandmark).significance).toBe("landmark");
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekLead);
    // Give the Landmark an AI role and it leads, being the highest rank.
    finding(content, R2_IDS.nonAiLandmark).ai.role = "ai_tool";
    expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.nonAiLandmark);
  });

  describe("(1) a Breaking finding", () => {
    it("leads the issue's week though a higher-ranked finding is filed in it", () => {
      const content = upTo("2026-10-31");
      const w = week(content);
      expect(w.kind).toBe("issue");
      const lead = frontLead(content, w)!;
      expect(lead).toMatchObject({ kind: "breaking" });
      expect(lead.finding.id).toBe(R2_IDS.breaking);
      expect(lead.day!.date).toBe(R2_IDS.breakingDate);
      // Rule (3) would pick the Landmark and rule (2) the issue's first development: the Breaking finding leads all the same.
      finding(content, "phys-2026-0157").significance = "landmark";
      const developments = issue(content, "2026-10-31").developments;
      developments.unshift(...developments.splice(developments.findIndex((d) => d.finding_id === "phys-2026-0157"), 1));
      expect(frontLead(content, w)!.finding.id).toBe(R2_IDS.breaking);
      // Without the Breaking day the issue's first development leads.
      day(content, R2_IDS.breakingDate).breaking = null;
      expect(frontLead(content, w)).toMatchObject({ kind: "issue" });
      expect(frontLead(content, w)!.finding.id).toBe("phys-2026-0157");
    });

    it("is the newest day file's, when two day files of the week name one", () => {
      const content = upTo("2026-10-31");
      day(content, "2026-10-29").breaking = "phys-2026-0157";
      expect(frontLead(content, week(content))!.finding.id).toBe("phys-2026-0157");
      expect(frontLead(content, week(content))!.day!.date).toBe("2026-10-29");
    });

    it("is skipped when its finding has no AI role as filed, or is not loaded, and the next rule picks", () => {
      const content = upTo("2026-10-31");
      refile(content, R2_IDS.breaking, "ai.role", "none", "2026-10-31");
      expect(frontLead(content, week(content))).toMatchObject({ kind: "issue" });
      const unloaded = upTo("2026-10-31");
      day(unloaded, R2_IDS.breakingDate).breaking = "earth-2026-0999";
      expect(frontLead(unloaded, week(unloaded))).toMatchObject({ kind: "issue" });
    });

    it("carries the day file's rung change for it: a Breaking fall of an earlier finding", () => {
      const content = upTo("2026-10-31");
      // The sample's day file of 2026-10-30 lists the fall of soc-2026-0155 to Disputed; make that day Breaking and newest in the week.
      const breaking = day(content, "2026-10-30");
      expect(breaking.rung_changes.map((c) => c.finding_id)).toEqual([R2_IDS.fell]);
      breaking.breaking = R2_IDS.fell;
      expect(frontLead(content, week(content))!).toMatchObject({ kind: "breaking", move: { finding_id: R2_IDS.fell, to: "disputed" } });
      // A Breaking finding with no rung change in its day file has no move.
      breaking.rung_changes = [];
      expect(frontLead(content, week(content))!.move).toBeNull();
    });

    it("is not drawn from a day file outside the week", () => {
      const content = copyOfSample();
      // The open week starts on 2026-11-01: the Breaking day of 2026-10-27 is in the issue's week, not this one.
      expect(frontLead(content, week(content))!.kind).toBe("week");
    });
  });

  describe("(2) the issue's first development, in an issue week", () => {
    it("leads when no day file of the week is Breaking and the first development has an AI role, though rule (3) would pick another", () => {
      const content = upTo("2026-10-24");
      expect(week(content)).toMatchObject({ kind: "issue", from: "2026-10-18", to: "2026-10-24" });
      const published = issue(content, "2026-10-24");
      // Put the disputed notable finding first: rule (3) ranks bio-2026-0143 (Major, counted) above it.
      const first = published.developments.findIndex((d) => d.finding_id === "soc-2026-0155");
      expect(frontLead(content, week(content))!.finding.id).toBe("bio-2026-0143");
      published.developments.unshift(...published.developments.splice(first, 1));
      const lead = frontLead(content, week(content))!;
      expect(lead).toMatchObject({ kind: "issue", day: null, move: null });
      expect(lead.finding.id).toBe("soc-2026-0155");
      // Rule (3) alone would pick the Major finding, which the issue ranks first before the reorder.
      expect(finding(content, "bio-2026-0143").significance).toBe("major");
    });

    it("(d) takes the first development that has an AI role: an issue that ranks a Landmark with no AI role first leads with the next", () => {
      const content = upTo("2026-10-24");
      const published = issue(content, "2026-10-24");
      const [first, second] = published.developments;
      finding(content, first!.finding_id).ai = { role: "none", confidence: null, systems: [], evidence: [] };
      const lead = frontLead(content, week(content))!;
      expect(lead.kind).toBe("issue");
      expect(lead.finding.id).toBe(second!.finding_id);
      expect(lead.finding.id).not.toBe(first!.finding_id);
    });

    it("is not used in an open week: the issue ranks nothing for the week after it", () => {
      const content = copyOfSample();
      issue(content, "2026-10-31").developments.unshift({ ...issue(content, "2026-10-31").developments[0]!, finding_id: "bio-2026-0143" });
      expect(frontLead(content, week(content))!.finding.id).toBe(R2_IDS.openWeekLead);
    });
  });
});

// ── On the ladder ────────────────────────────────────────────────────────────────────────────────

describe("movesThisWeek()", () => {
  it("lists the rung changes of the week's editions: the sample's one climb", () => {
    const content = copyOfSample();
    const moves = movesThisWeek(content, week(content));
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ date: "2026-11-03", change: { finding_id: R2_IDS.rungChangeOpenWeek, from: "checked", to: "confirmed" } });
    expect(movesThisWeek(copyOfSample(), { from: "2026-11-04", to: "2026-11-04" })).toEqual([]);
  });

  it("is newest edition first, then each edition's own order", () => {
    const content = copyOfSample();
    const climb = (id: string, to: "checked" | "confirmed") => ({ finding_id: id, from: "preprint", to, date: "2026-11-04", by: "agent", route: null }) as never;
    day(content, "2026-11-04").rung_changes.push(climb("chem-2026-0158", "checked"), climb("phys-2026-0160", "checked"));
    expect(movesThisWeek(content, week(content)).map((m) => `${m.date} ${m.change.finding_id}`)).toEqual([
      "2026-11-04 chem-2026-0158", "2026-11-04 phys-2026-0160", `2026-11-03 ${R2_IDS.rungChangeOpenWeek}`,
    ]);
  });

  it("(c) leaves out the move of a finding with no AI role, and a finding the loader did not keep", () => {
    const content = copyOfSample();
    const move = { finding_id: R2_IDS.nonAiLandmark, from: "preprint", to: "checked", date: "2026-11-04", by: "agent", route: "peer_review" } as never;
    const ghost = { finding_id: "phys-2026-0999", from: "preprint", to: "checked", date: "2026-11-04", by: "agent", route: null } as never;
    day(content, "2026-11-04").rung_changes.push(move, ghost);
    expect(movesThisWeek(content, week(content)).map((m) => m.change.finding_id)).toEqual([R2_IDS.rungChangeOpenWeek]);
    // With an AI role the move is drawn.
    finding(content, R2_IDS.nonAiLandmark).ai.role = "ai_tool";
    expect(movesThisWeek(content, week(content)).map((m) => m.change.finding_id)).toEqual([R2_IDS.nonAiLandmark, R2_IDS.rungChangeOpenWeek]);
  });

  it("reads rung changes, not filings: a move of an earlier finding counts, a filing in a day file without a move does not", () => {
    const content = copyOfSample();
    expect(movesThisWeek(content, week(content)).map((m) => m.change.finding_id)).not.toContain(R2_IDS.openWeekLead);
    expect(movesThisWeek(content, { from: "2026-10-27", to: "2026-10-31" }).map((m) => m.change.finding_id)).toEqual([R2_IDS.fell, R2_IDS.climbedBigClaim]);
  });
});

// ── Big claims and Landmarks ─────────────────────────────────────────────────────────────────────

describe("bigClaimsWaiting()", () => {
  it("is the one waiting preprint of the sample, and not the big claim that climbed", () => {
    const content = copyOfSample();
    expect(ids(bigClaimsWaiting(content))).toEqual([R2_IDS.waitingBigClaim]);
    expect(finding(content, R2_IDS.climbedBigClaim).big_if_holds).not.toBeNull();
  });

  it("is newest `first_published` first, then `compareFindingIds()`", () => {
    const content = copyOfSample();
    const sentence = { en: "A made-up sentence.", zh: null };
    const waiting = finding(content, R2_IDS.waitingBigClaim);
    for (const [id, published] of [["phys-2026-0160", waiting.first_published], ["chem-2026-0158", "2026-11-01"]] as const) {
      const f = finding(content, id);
      f.rung = "preprint";
      f.big_if_holds = sentence;
      f.first_published = published;
    }
    // chem-2026-0158 is newest; phys-2026-0160 ties the sample's claim and sorts after math-2026-0151.
    expect(ids(bigClaimsWaiting(content))).toEqual(["chem-2026-0158", R2_IDS.waitingBigClaim, "phys-2026-0160"]);
    // The loaded list is id-sorted and the sort is stable: with it reversed the higher id of the tie comes first, and only the id clause puts it last.
    (content.findings as Finding[]).reverse();
    expect(ids(bigClaimsWaiting(content))).toEqual(["chem-2026-0158", R2_IDS.waitingBigClaim, "phys-2026-0160"]);
  });

  it("drops a claim that reached Checked, though its sentence is kept", () => {
    const content = copyOfSample();
    finding(content, R2_IDS.waitingBigClaim).rung = "checked";
    expect(bigClaimsWaiting(content)).toEqual([]);
  });
});

describe("aiLandmarks()", () => {
  it("lists Landmarks with an AI role at a counted rung, newest first_published first, and leaves out those made without AI", () => {
    const content = copyOfSample();
    expect(ids(aiLandmarks(content))).toEqual(["hum-2026-0148", "chem-2026-0137"]);
    expect(finding(content, "math-2026-0140").significance).toBe("landmark");
    expect(finding(content, "math-2026-0140").ai.role).toBe("none");
    finding(content, "math-2026-0140").ai.role = "ai_tool";
    expect(ids(aiLandmarks(content))).toEqual(["hum-2026-0148", "math-2026-0140", "chem-2026-0137"]);
  });

  it("leaves out an uncounted rung and a finding that is not a Landmark", () => {
    const content = copyOfSample();
    finding(content, "chem-2026-0137").rung = "claimed";
    finding(content, "hum-2026-0148").significance = "major";
    expect(aiLandmarks(content)).toEqual([]);
  });

  it("breaks a tie of `first_published` by the lower finding id", () => {
    const content = copyOfSample();
    finding(content, "chem-2026-0137").first_published = finding(content, "hum-2026-0148").first_published;
    expect(ids(aiLandmarks(content))).toEqual(["chem-2026-0137", "hum-2026-0148"]);
    // The loaded list is id-sorted and the sort is stable, so the clause only shows when the higher id comes first.
    (content.findings as Finding[]).reverse();
    expect(content.findings.findIndex((f) => f.id === "hum-2026-0148")).toBeLessThan(content.findings.findIndex((f) => f.id === "chem-2026-0137"));
    expect(ids(aiLandmarks(content))).toEqual(["chem-2026-0137", "hum-2026-0148"]);
  });
});

// ── The quiet line's count ───────────────────────────────────────────────────────────────────────

describe("screenedThisWeek()", () => {
  it("sums the newest run's ranked candidates that holds a count over the week's status files that hold one", () => {
    const content = copyOfSample();
    expect(screenedThisWeek(content, week(content))).toEqual({ ranked: 36 + 43 + 50 + 52, mornings: 4 });
    // A status file without a count (the feed-down mornings) is not a morning.
    expect(screenedThisWeek(content, { from: "2026-10-21", to: "2026-10-23" })).toEqual({ ranked: 44 + 35, mornings: 2 });
    expect(screenedThisWeek(content, { from: "2026-10-22", to: "2026-10-22" })).toEqual({ ranked: null, mornings: 0 });
  });

  it("reads the last run of a day, not the first", () => {
    const content = copyOfSample();
    const status = content.status.find((s) => s.date === "2026-11-04")!;
    status.runs.push({ ...structuredClone(status.runs.at(-1)!), candidates: { ...status.runs.at(-1)!.candidates!, ranked: 7 } });
    expect(screenedThisWeek(content, week(content)).ranked).toBe(36 + 43 + 7 + 52);
  });

  it("reads the newest run record that has a count: a later record with no candidates (an issue-only rerun, a skipped Run now) does not drop the morning", () => {
    const content = copyOfSample();
    const status = content.status.find((s) => s.date === "2026-11-04")!;
    const counted = status.runs.at(-1)!;
    status.runs.push({ ...structuredClone(counted), run_id: `${counted.run_id}-b`, candidates: null });
    status.runs.push({ ...structuredClone(counted), run_id: `${counted.run_id}-c`, candidates: null });
    expect(screenedThisWeek(content, week(content))).toEqual({ ranked: 36 + 43 + 50 + 52, mornings: 4 });
    // The newest record that has a count wins over an older one: 7 replaces 50 when it comes after it, whatever follows.
    status.runs.splice(status.runs.length - 2, 0, { ...structuredClone(counted), run_id: `${counted.run_id}-d`, candidates: { ...counted.candidates!, ranked: 7 } });
    expect(screenedThisWeek(content, week(content))).toEqual({ ranked: 36 + 43 + 7 + 52, mornings: 4 });
    // A morning whose every record has no count is still no morning.
    for (const run of status.runs) run.candidates = null;
    expect(screenedThisWeek(content, week(content))).toEqual({ ranked: 36 + 43 + 52, mornings: 3 });
  });

  it("is null with no status file in the week", () => {
    expect(screenedThisWeek(empty(), { from: "2026-11-01", to: "2026-11-04" })).toEqual({ ranked: null, mornings: 0 });
  });
});

// ── The Learn rotation ───────────────────────────────────────────────────────────────────────────

describe("frontLearn() and learnRotation()", () => {
  // A special issue dated Tuesday 2026-10-20 (its Saturday is 2026-10-17), whose two developments are bio-2026-0161 then soc-2026-0162, naming "z-special";
  // six pieces share one `published` date. Rotation order: z-special (the issue's own), then the discoveries of its developments in their order (n-bio, m-soc),
  // then every other piece by id (a-other, b-concept, c-concept), the discovery that no development names among them.
  const PUBLISHED = "2026-10-20";
  function world(newest: string, over: { weekly?: Issue; keepSpecial?: boolean } = {}): Content {
    const special = structuredClone(issue(copyOfSample(), R2_IDS.issues.special));
    special.learn = "z-special";
    special.developments = [special.developments[0]!, special.developments[1]!];
    const learn = [
      learnPiece("c-concept", "concept", { published: PUBLISHED }),
      learnPiece("a-other", "discovery", { published: PUBLISHED, based_on: ["phys-2026-0160"] }),
      learnPiece("m-soc", "discovery", { published: PUBLISHED, based_on: [special.developments[1]!.finding_id] }),
      learnPiece("z-special", "concept", { published: PUBLISHED }),
      learnPiece("b-concept", "concept", { published: PUBLISHED }),
      learnPiece("n-bio", "discovery", { published: PUBLISHED, based_on: [special.developments[0]!.finding_id] }),
    ];
    const days: Brief[] = [];
    for (let date = "2026-11-05"; date <= newest; date = addDays(date, 1)) days.push(dayFile(date));
    return withFront({
      issues: [...(over.keepSpecial === false ? [] : [special]), ...(over.weekly === undefined ? [] : [over.weekly])],
      learn,
      days: days as DayFile[],
      keepBriefs: (b) => b.date <= newest,
    });
  }
  const ORDER = ["z-special", "n-bio", "m-soc", "a-other", "b-concept", "c-concept"];

  it("orders the rotation: the special issue's piece, the discoveries of its developments in their order, then the rest by date and id", () => {
    expect(learnRotation(world("2026-11-04")).map((p) => p.id)).toEqual(ORDER);
  });

  it("puts the concept cards after the discoveries the special issue's developments name, and leaves out a piece that is not loaded", () => {
    const content = world("2026-11-04");
    content.learn = content.learn.filter((p) => p.id !== "z-special");
    // Its own piece is not loaded, so the developments' discoveries lead.
    expect(learnRotation(content).map((p) => p.id)).toEqual(["n-bio", "m-soc", "a-other", "b-concept", "c-concept"]);
  });

  it("shows the special issue's own piece in the special issue's week, then turns on each Saturday", () => {
    // The Saturday before the issue is 2026-10-17: that week runs 10-17 to 10-23 (the weekly rotation turns on Saturdays).
    expect(frontLearn(world("2026-10-20"))!.id).toBe("z-special");
    expect(frontLearn(world("2026-10-23"))!.id).toBe("z-special");
    expect(frontLearn(world("2026-10-24"))!.id).toBe("n-bio");
    expect(frontLearn(world("2026-10-30"))!.id).toBe("n-bio");
    expect(frontLearn(world("2026-10-31"))!.id).toBe("m-soc");
  });

  it("walks the rest of the order, concept cards last, and wraps round to the first", () => {
    expect(frontLearn(world("2026-11-07"))!.id).toBe("a-other");
    expect(frontLearn(world("2026-11-14"))!.id).toBe("b-concept");
    expect(frontLearn(world("2026-11-21"))!.id).toBe("c-concept");
    expect(frontLearn(world("2026-11-28"))!.id).toBe("z-special");
    expect(frontLearn(world("2026-12-05"))!.id).toBe("n-bio");
  });

  it("breaks a tie of `published` by id, whichever order the pieces arrive in", () => {
    // Every piece of `world()` is published on one date, so the id alone orders those no development names; the loader's id order hides a missing clause.
    const content = world("2026-11-04");
    (content.learn as LearnPiece[]).reverse();
    expect(content.learn.map((p) => p.id)).toEqual([...ORDER].sort().reverse());
    expect(learnRotation(content).map((p) => p.id)).toEqual(ORDER);
    const plain = world("2026-11-04", { keepSpecial: false });
    (plain.learn as LearnPiece[]).reverse();
    expect(learnRotation(plain).map((p) => p.id)).toEqual(["a-other", "b-concept", "c-concept", "m-soc", "n-bio", "z-special"]);
    // At 2026-11-07 the rotation is on its fourth piece: `a-other` only when the tie is broken by id (a reversed list would give `c-concept`).
    const week = world("2026-11-07");
    (week.learn as LearnPiece[]).reverse();
    expect(frontLearn(week)!.id).toBe("a-other");
  });

  it("wraps a newest edition that is before the rotation's start to the end of the order (a negative week count, never a multiple of the length)", () => {
    // The special issue's date moves past the newest edition, so the rotation starts on a Saturday after it. 2026-11-04 is a Wednesday.
    const at = (special: string): LearnPiece | null => {
      const content = world("2026-11-04");
      content.issues.find((i) => i.format === "special")!.date = special;
      return frontLearn(content);
    };
    // Start Saturday 2026-11-07: 3 days before it is week -1, and -1 mod 6 wraps to the last piece. An unwrapped `rotation[-1]` is undefined.
    expect(at("2026-11-07")!.id).toBe(ORDER[5]);
    expect(at("2026-11-13")!.id).toBe(ORDER[5]);
    // Start Saturday 2026-11-14: 10 days before it is week -2, which wraps to the fifth piece (an unwrapped `rotation[-2]` is undefined).
    expect(at("2026-11-14")!.id).toBe(ORDER[4]);
    expect(at("2026-11-20")!.id).toBe(ORDER[4]);
    // Start Saturday 2026-12-12: 38 days before it is week -6, a whole turn, which lands on the first piece (the wrap is exact).
    expect(at("2026-12-12")!.id).toBe(ORDER[0]);
    // Start Saturday 2026-12-05: week -5 (wraps to the second piece, `n-bio`).
    expect(at("2026-12-05")!.id).toBe(ORDER[1]);
  });

  it("is the same for the same content, whatever the order of the loaded pieces", () => {
    const content = world("2026-11-14");
    const reversed = structuredClone(content);
    (reversed.learn as unknown[]).reverse();
    expect(frontLearn(reversed)!.id).toBe(frontLearn(content)!.id);
  });

  it("counts from 2026-01-03 when no special issue is loaded, every piece by date then id", () => {
    const content = world("2026-11-04", { keepSpecial: false });
    expect(learnRotation(content).map((p) => p.id)).toEqual(["a-other", "b-concept", "c-concept", "m-soc", "n-bio", "z-special"]);
    // 2026-01-03 to 2026-11-04 is 305 days: 43 whole weeks, and 43 mod 6 is 1.
    expect(frontLearn(content)!.id).toBe("b-concept");
  });

  it("lets the newest weekly issue's piece win over the rotation", () => {
    const weekly = structuredClone(issue(copyOfSample(), "2026-10-31"));
    weekly.learn = "b-concept";
    expect(frontLearn(world("2026-11-04", { weekly }))!.id).toBe("b-concept");
    // The rotation at that date would have shown m-soc.
    expect(frontLearn(world("2026-11-04"))!.id).toBe("m-soc");
  });

  it("falls back to the rotation when the weekly issue's piece is not loaded, and is null with no piece loaded", () => {
    const weekly = structuredClone(issue(copyOfSample(), "2026-10-31"));
    weekly.learn = "not-a-loaded-piece";
    expect(frontLearn(world("2026-11-04", { weekly }))!.id).toBe("m-soc");
    const none = world("2026-11-04");
    none.learn = [];
    expect(frontLearn(none)).toBeNull();
  });
});
