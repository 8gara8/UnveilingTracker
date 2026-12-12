// The issue page and the issues list's tests (SPEC §7 "IssueView and the issue pages", §6 "Route table", "Site tests (R2)",
// the Issue page bullet): `IssueView` and its parts, `issuePropsFor()`, the list `IssuesPage`, the three routes that render them and the metadata. Everything is drawn by the
// real components and read from the markup. The sample is `fixtures/site-content/`, never edited: its two weekly issues (2026-10-24 and 2026-10-31) and its special
// issue `2026-so-far` are read through `R2_IDS`, and each state the sample lacks (a finding that moved since, more waiting than the list, a skipped metrics file, a
// disclosed path, a removed title) is a deep copy of the sample made in memory, edited and read, so every failing case is proved by a copy where the other rule would
// pick differently. No network, no clock.
//
// New for this project; Cyber has no counterpart (tests/site-brief.test.tsx is the pattern).
import type { CheerioAPI } from "cheerio";
import fs from "node:fs";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import IssueRoute, * as issueRoute from "@/app/(en)/issues/[id]/page";
import IssuesRoute, * as issuesRoute from "@/app/(en)/issues/page";
import TrendsRoute from "@/app/(en)/trends/page";
import { IssueView, LADDER_GROUPS, TREND_ANCHORS } from "@/components/issue/IssueView";
import { IssueMasthead } from "@/components/issue/IssueMasthead";
import { movedSince } from "@/components/issue/parts";
import { findingIdsOfIssue, issuePropsFor, issueRowsFor, metricsDateOf, type IssueViewProps } from "@/components/issue/props";
import { IssuesPage } from "@/components/pages/IssuesPage";
import { findingViewFor } from "@/components/finding/props";
import { rungBadge } from "@/components/finding/text";
import type { Content } from "@/lib/content";
import { t } from "@/lib/i18n";
import {
  andMore, correctionWord, editionTime, findingCount, firstRecord, issueCovers, issueTitle, pageText,
} from "@/lib/page-text";
import { isFellRung } from "@/lib/rungs";
import type { Correction } from "@/lib/schema/misc";
import type { Issue } from "@/lib/schema/issue";
import type { TrendChart } from "@/lib/schema/common";
import { ogPath } from "@/lib/site";
import { findingFiledOn, issuesNewestFirst } from "@/lib/site-data";
import { issueImage } from "@/lib/site-meta";
import {
  AI_ROLE_INFO, DISCLOSURE, ISSUE_FORMAT_INFO, LEARN_KIND_INFO, NONE_FOUND, REMOVED_TEXT, RUNG_INFO, SIGNIFICANCE_INFO, TREND_CHARTS, routeBadge,
} from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { copyOfSample, sample } from "@/tests/helpers/chat-world";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, SITE_QUIET_CONTENT_DIR, dom, params, repoPath, setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

const [WEEK_1, WEEK_2] = R2_IDS.issues.weekly;
const SPECIAL = R2_IDS.issues.special;
const IDS = [WEEK_1, WEEK_2, SPECIAL] as const;

// ── Helpers ──────────────────────────────────────────────────────────────────────────────────────

/** An element's text with its white space collapsed. */
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const text = ($: CheerioAPI, selector: string): string => flat($(selector).first().text());

type Editable = Content & { issues: Issue[]; corrections: Correction[] };

/** The props of issue `id` over `content`, with no build warning printed. */
function props(content: Content, id: string, log: (line: string) => void = () => {}): IssueViewProps {
  const built = issuePropsFor(content, id, "en", log);
  if (built === null) throw new Error(`no issue ${id}`);
  return built;
}

/** The page of issue `id` over `content` (the sample by default), read with cheerio. */
function page(id: string, content: Content = sample(), lang: "en" | "zh" = "en"): CheerioAPI {
  const built = props(content, id);
  return dom(createElement(IssueView, { ...built, lang }));
}

/** A deep copy of the sample with `edit` applied to the issue `id` of the copy, and the copy. */
function withIssue(id: string, edit: (issue: Issue, content: Editable) => void): Editable {
  const content = copyOfSample() as Editable;
  edit(content.issues.find((i) => i.id === id)!, content);
  return content;
}

/** The ids of the top-level sections of the page, in order. */
const sectionIds = ($: CheerioAPI): string[] => $("article > section").toArray().map((el) => $(el).attr("id") ?? "");

/** The development articles' ids, in order. */
const developmentIds = ($: CheerioAPI): string[] => $("#developments article").toArray().map((el) => $(el).attr("id") ?? "");

/** A correction naming `issue` (and no finding), in the sample's shape. */
function issueCorrection(over: Partial<Correction>): Correction {
  const base = structuredClone(sample().corrections.find((c) => c.id === R2_IDS.correction.id)!);
  return { ...base, ...over };
}

afterEach(() => vi.restoreAllMocks());

// ── The sections, in order, with their ids ───────────────────────────────────────────────────────

describe("The sections of an issue, in SPEC §7's order and with its ids", () => {
  it("the newest weekly issue has all eight, in order (the sample's correction names it)", () => {
    expect(sectionIds(page(WEEK_2))).toEqual(["week", "developments", "ladder", "waiting", "trend", "learn", "didnt-hold", "corrections"]);
  });

  it("the first weekly issue has no corrections section, and the page ends with the links to the issues either side", () => {
    const $ = page(WEEK_1);
    expect(sectionIds($)).toEqual(["week", "developments", "ladder", "waiting", "trend", "learn", "didnt-hold"]);
    expect($("article > .column:last-child nav")).toHaveLength(1);
  });

  it("the special issue has no ladder, whatever its ladder holds", () => {
    expect(sectionIds(page(SPECIAL))).toEqual(["week", "developments", "waiting", "trend", "learn", "didnt-hold"]);
    const damaged = withIssue(SPECIAL, (issue) => {
      issue.ladder = structuredClone(sample().issues.find((i) => i.id === WEEK_2)!.ladder);
    });
    expect(sectionIds(page(SPECIAL, damaged))).not.toContain("ladder");
    // The same moves on a weekly issue do draw it, so the omission is the format's.
    const weekly = withIssue(WEEK_2, () => {});
    expect(sectionIds(page(WEEK_2, weekly))).toContain("ladder");
  });

  it("leaves out a section with nothing to show, but never the week, the trend or what didn't hold up", () => {
    const bare = withIssue(WEEK_2, (issue, content) => {
      issue.developments = [];
      issue.ladder = [];
      issue.waiting = [];
      issue.waiting_total = 0;
      issue.learn = null;
      issue.didnt_hold = [];
      issue.disclosure = [];
      content.corrections = content.corrections.filter((c) => c.issue_id !== WEEK_2);
    });
    expect(sectionIds(page(WEEK_2, bare))).toEqual(["week", "trend", "didnt-hold"]);
  });

  it("has an issue's one h1, no sources of its own and no closed details", () => {
    for (const id of IDS) {
      const $ = page(id);
      expect($("h1"), id).toHaveLength(1);
      expect($("#sources"), id).toHaveLength(0);
      expect($("details"), id).toHaveLength(0);
    }
  });

  it("headings never skip a level: h1, then h2 sections, then h3 inside them", () => {
    for (const id of IDS) {
      const $ = page(id);
      const levels = $("h1, h2, h3, h4, h5, h6").toArray().map((el) => Number(el.tagName.slice(1)));
      expect(levels[0], id).toBe(1);
      for (let i = 1; i < levels.length; i++) expect(levels[i]! - levels[i - 1]!, `${id} heading ${i}`).toBeLessThanOrEqual(1);
      expect(Math.max(...levels), id).toBeLessThanOrEqual(3);
    }
  });

  it("heads a special issue's first section 'About this issue' and a weekly issue's 'The week', on the same #week anchor", () => {
    expect(text(page(SPECIAL), "#week > h2")).toBe(pageText("issue.special", "en"));
    expect(text(page(SPECIAL), "#week > h2")).not.toBe(pageText("issue.week", "en"));
    expect(text(page(WEEK_1), "#week > h2")).toBe(pageText("issue.week", "en"));
    expect(text(page(WEEK_2), "#week > h2")).toBe(pageText("issue.week", "en"));
  });

  it("labels each section with its page-text key", () => {
    const $ = page(WEEK_2);
    const heading = (id: string): string => text($, `#${id} > h2`);
    expect(heading("week")).toBe(pageText("issue.week", "en"));
    expect(heading("developments")).toBe(pageText("issue.developments", "en"));
    expect(heading("ladder")).toBe(pageText("issue.ladder", "en"));
    expect(heading("waiting")).toBe(pageText("issue.waiting", "en"));
    expect(text($, "#trend h2")).toBe(pageText("issue.trend", "en"));
    expect(heading("learn")).toBe(pageText("issue.learn", "en"));
    expect(heading("didnt-hold")).toBe(pageText("review.fell", "en"));
    expect(heading("corrections")).toBe(pageText("brief.corrections", "en"));
  });
});

// ── The masthead ─────────────────────────────────────────────────────────────────────────────────

describe("IssueMasthead", () => {
  const issueOf = (id: string): Issue => sample().issues.find((i) => i.id === id)!;

  it("prints the format's dateline, the title as the one h1, the span and the publish time", () => {
    for (const id of IDS) {
      const issue = issueOf(id);
      const $ = dom(createElement(IssueMasthead, { issue, lang: "en" }));
      expect(text($, "p").startsWith("▮")).toBe(true);
      expect(text($, "p")).toContain(ISSUE_FORMAT_INFO[issue.format].en);
      expect(text($, "h1")).toBe(issueTitle(issue).en);
      expect($("h1")).toHaveLength(1);
      expect($.text()).toContain(issueCovers(issue).en);
      expect($.text()).toContain(editionTime(issue.published_at, issue.late).en);
    }
    expect(text(dom(createElement(IssueMasthead, { issue: issueOf(WEEK_2), lang: "en" })), "h1")).toBe("Issue of Saturday 31 October 2026");
    expect(text(dom(createElement(IssueMasthead, { issue: issueOf(SPECIAL), lang: "en" })), "h1")).toBe("2026 so far");
  });

  it("marks a late issue and not an on-time one", () => {
    const late = { ...issueOf(WEEK_2), late: true };
    expect(dom(createElement(IssueMasthead, { issue: late, lang: "en" })).text()).toContain("(late)");
    expect(dom(createElement(IssueMasthead, { issue: issueOf(WEEK_2), lang: "en" })).text()).not.toContain("(late)");
  });

  it("prints the issue's own notice as a role=note, and nothing when it has none", () => {
    const issue = issueOf(WEEK_2);
    expect(issue.status_note).not.toBeNull();
    const $ = dom(createElement(IssueMasthead, { issue, lang: "en" }));
    expect($("[role=note]")).toHaveLength(1);
    expect(text($, "[role=note]")).toBe(flat(issue.status_note!.en));
    expect(dom(createElement(IssueMasthead, { issue: { ...issue, status_note: null }, lang: "en" }))("[role=note]")).toHaveLength(0);
  });

  it("draws no stale banner: an issue is a weekly record, and staleness is the front page's", () => {
    for (const [file, code] of sourceFiles("components/issue", /\.tsx?$/)) {
      const lines = code.split("\n").filter((line) => !line.trimStart().startsWith("//"));
      expect(lines.join("\n"), file).not.toMatch(/StaleBanner|staleBannerPropsFor/);
    }
  });
});

// ── The week ─────────────────────────────────────────────────────────────────────────────────────

describe("#week", () => {
  it("prints the week's paragraph as stored, one p for each block between blank lines", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    expect(text(page(WEEK_2), "#week p")).toBe(flat(issue.week.en));
    const two = withIssue(WEEK_2, (i) => { i.week = { en: "First block.\n\nSecond block.", zh: null }; });
    const $ = page(WEEK_2, two);
    expect($("#week p").toArray().map((el) => flat($(el).text()))).toEqual(["First block.", "Second block."]);
  });
});

// ── The developments ─────────────────────────────────────────────────────────────────────────────

describe("#developments", () => {
  it("is one article for each development, in the issue's order, anchored by the finding's id", () => {
    for (const id of IDS) {
      const issue = sample().issues.find((i) => i.id === id)!;
      expect(developmentIds(page(id)), id).toEqual(issue.developments.map((d) => d.finding_id));
    }
  });

  it("draws the kicker row from the development's snapshot: its field, significance and rung with its route", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_1)!;
    const $ = page(WEEK_1);
    for (const d of issue.developments) {
      const row = flat($(`#${d.finding_id}`).text());
      expect(row, d.finding_id).toContain(SIGNIFICANCE_INFO[d.significance].en.toUpperCase());
      expect(row, d.finding_id).toContain(routeBadge(d.rung, d.route));
    }
  });

  it("proves the snapshot, not today's rung: a copy whose snapshot says Claimed shows Claimed in the kicker row and today's Checked after Now", () => {
    const earth = R2_IDS.breaking; // Checked by peer review today and in the 2026-10-31 issue
    const copy = withIssue(WEEK_2, (issue) => {
      const d = issue.developments.find((x) => x.finding_id === earth)!;
      d.rung = "claimed";
      d.route = null;
    });
    const $ = page(WEEK_2, copy);
    const article = $(`#${earth}`);
    expect(flat(article.text())).toContain(RUNG_INFO.claimed.en);
    expect(flat(article.text())).toContain(`${pageText("issue.nowAt", "en")} ${routeBadge("checked", "peer_review")}`);
    // The sample itself says the same thing as the finding today, so it prints no Now line for it.
    expect(flat(page(WEEK_2)(`#${earth}`).text())).not.toContain(pageText("issue.nowAt", "en"));
  });

  it("draws no Open badge: a snapshot has no artefacts", () => {
    for (const id of IDS) expect(page(id)("#developments [aria-label*=Open], #developments [role=img][aria-label=Open]").length, id).toBe(0);
    const $ = page(WEEK_1);
    // `earth-2026-0136` is Open and not in the issue; `phys-2026-0157` is, and is not Open.
    expect(R2_IDS.open).not.toBe(R2_IDS.noRoute);
    expect($("#developments").text()).not.toMatch(/\bOpen\b/);
  });

  it("draws the AI chip as the finding is filed on the issue's date, not as it is filed today", () => {
    const id = R2_IDS.breaking;
    const finding = sample().findings.find((f) => f.id === id)!;
    const other = finding.ai.role === "ai_proposed" ? "ai_tool" : "ai_proposed";
    const correction = (date: string): Correction => issueCorrection({
      id: "C-0090", date, finding_id: id, issue_id: null, edition_date: null, type: "correction", path: "ai.role",
      before: { en: finding.ai.role, zh: null }, after: { en: other, zh: null },
    });
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    // Dated after the issue: the issue's chip keeps the role it was filed with, the finding's own page shows the new one.
    const later = copyOfSample() as Editable;
    later.corrections = [...later.corrections, correction("2026-11-04")];
    const chipsLater = flat(page(WEEK_2, later)(`#${id}`).text());
    expect(chipsLater).toContain(AI_ROLE_INFO[finding.ai.role].en);
    expect(chipsLater).not.toContain(AI_ROLE_INFO[other].en);
    expect(findingViewFor(later, id)!.finding.ai.role).toBe(other);
    // Dated on or before the issue's date: the chip shows the corrected role.
    const earlier = copyOfSample() as Editable;
    earlier.corrections = [...earlier.corrections, correction(issue.date)];
    const chipsEarlier = flat(page(WEEK_2, earlier)(`#${id}`).text());
    expect(chipsEarlier).toContain(AI_ROLE_INFO[other].en);
    expect(findingFiledOn(earlier, id, issue.date)!.ai.role).toBe(other);
  });

  it("links the title to the finding's page as an h3 and prints the development's own words", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    const $ = page(WEEK_2);
    for (const d of issue.developments) {
      const article = $(`#${d.finding_id}`);
      expect(article.find("h3 a").attr("href")).toBe(`/findings/${d.finding_id}`);
      expect(flat(article.find("p.prose-serif").text())).toBe(flat(d.text.en));
    }
  });

  it("prints the title a `removed` correction left, never the stored one", () => {
    const id = R2_IDS.breaking;
    const copy = copyOfSample() as Editable;
    const stored = copy.findings.find((f) => f.id === id)!.title.en;
    copy.corrections = [...copy.corrections, issueCorrection({
      id: "C-0091", date: "2026-11-04", finding_id: id, issue_id: null, edition_date: null, type: "removed", path: "title",
      before: { en: "[removed text]", zh: "[removed text]" }, after: { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh },
    })];
    const $ = page(WEEK_2, copy);
    expect(text($, `#${id} h3`)).toBe(REMOVED_TEXT.en);
    expect($.text()).not.toContain(stored);
    expect(page(WEEK_2)(`#${id} h3`).text()).toContain(stored);
  });

  it("leaves out a development whose finding the loader did not keep", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    const gone = issue.developments[1]!.finding_id;
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== gone);
    const $ = page(WEEK_2, copy);
    expect(developmentIds($)).toEqual(issue.developments.map((d) => d.finding_id).filter((id) => id !== gone));
    expect($(`#${gone}`)).toHaveLength(0);
    expect($.text()).not.toContain(gone);
  });

  it("in a special issue prints each finding's first record, and in a weekly issue none", () => {
    const special = page(SPECIAL);
    for (const d of sample().issues.find((i) => i.id === SPECIAL)!.developments) {
      const finding = sample().findings.find((f) => f.id === d.finding_id)!;
      expect(special(`#${d.finding_id}`).text()).toContain(firstRecord(finding.first_published).en);
    }
    expect(page(WEEK_2).text()).not.toContain("First record");
    // The rule is the format's, not the date's: the same development on a weekly issue prints none.
    const asWeekly = withIssue(SPECIAL, () => {});
    expect(page(SPECIAL, asWeekly).text()).toContain("First record");
  });
});

describe("#developments, a finding that moved since the issue", () => {
  it("prints Now and today's badge for a finding whose rung changed after the issue", () => {
    const moved = R2_IDS.climbedBigClaim; // a preprint in the 2026-10-24 issue, Checked by a curator's record since
    const $ = page(WEEK_1);
    const article = $(`#${moved}`);
    expect(article).toHaveLength(1);
    expect(flat(article.text())).toContain(`${pageText("issue.nowAt", "en")} ${routeBadge("checked", "curator")}`);
    // Its kicker row is the snapshot (a preprint), not today's rung.
    expect(flat(article.text())).toContain(RUNG_INFO.preprint.en);
  });

  it("prints it for a finding that was Checked and is Confirmed now (the open week's rung change)", () => {
    const $ = page(WEEK_1);
    const id = R2_IDS.rungChangeOpenWeek;
    expect(flat($(`#${id}`).text())).toContain(pageText("issue.nowAt", "en"));
    // The later issue holds none of these: nothing in the 2026-10-31 issue moved since.
    expect(page(WEEK_2)("#developments").text()).not.toContain(pageText("issue.nowAt", "en"));
  });

  it("movedSince() is true for a different rung and for a different route alone, and false for neither", () => {
    const view = findingViewFor(sample(), R2_IDS.breaking)!;
    expect(view.finding.rung).toBe("checked");
    expect(view.route).toBe("peer_review");
    expect(movedSince({ rung: "checked", route: "peer_review" }, view)).toBe(false);
    expect(movedSince({ rung: "preprint", route: null }, view)).toBe(true);
    expect(movedSince({ rung: "checked", route: "rerun" }, view)).toBe(true);
    expect(movedSince({ rung: "checked", route: null }, view)).toBe(true);
  });

  it("on a copy that changes only the snapshot's route, prints Now; on a copy that matches today, it does not", () => {
    const id = R2_IDS.breaking;
    const routeOnly = withIssue(WEEK_2, (issue) => { issue.developments.find((d) => d.finding_id === id)!.route = "rerun"; });
    expect(flat(page(WEEK_2, routeOnly)(`#${id}`).text())).toContain(`${pageText("issue.nowAt", "en")} ${routeBadge("checked", "peer_review")}`);
    expect(flat(page(WEEK_2)(`#${id}`).text())).not.toContain(pageText("issue.nowAt", "en"));
  });
});

// ── The ladder ───────────────────────────────────────────────────────────────────────────────────

describe("#ladder", () => {
  const labelOf = (key: (typeof LADDER_GROUPS)[number]["key"]): string => pageText(key, "en");
  const groups = ($: CheerioAPI): { label: string; ids: string[] }[] =>
    $("#ladder h3").toArray().map((h) => ({
      label: flat($(h).text()),
      ids: $(h).next("ul").find("li a").toArray().map((a) => ($(a).attr("href") ?? "").replace("/findings/", "")),
    }));

  it("groups the sample's moves by the new rung: Checked, and Disputed or retracted, the others left out", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    expect(issue.ladder.map((m) => m.to).sort()).toEqual(["checked", "disputed"]);
    expect(groups(page(WEEK_2))).toEqual([
      { label: labelOf("issue.ladderChecked"), ids: [R2_IDS.climbedBigClaim] },
      { label: labelOf("issue.ladderFell"), ids: [R2_IDS.fell] },
    ]);
  });

  it("has the four groups in order, each holding the rungs SPEC §7 names", () => {
    expect(LADDER_GROUPS.map((g) => g.key)).toEqual(["issue.ladderChecked", "issue.ladderConfirmed", "issue.ladderFell", "issue.ladderOther"]);
    expect(LADDER_GROUPS.map((g) => [...g.to])).toEqual([["checked"], ["confirmed", "applied"], ["disputed", "retracted"], ["claimed", "preprint"]]);
    const ids = ["phys-2026-0135", "chem-2026-0142", "bio-2026-0143", "soc-2026-0144", "earth-2026-0136", "math-2026-0132", "phys-2026-0157"];
    const moves = (rows: [string, string, string][]): Issue["ladder"] => rows.map(([finding_id, from, to]) => ({
      finding_id, from, to, date: "2026-10-28", recorded: "2026-10-28", by: "script", route: null,
    })) as Issue["ladder"];
    const copy = withIssue(WEEK_2, (issue) => {
      issue.ladder = moves([
        [ids[0]!, "preprint", "checked"], [ids[1]!, "checked", "confirmed"], [ids[2]!, "confirmed", "applied"],
        [ids[3]!, "checked", "retracted"], [ids[4]!, "checked", "claimed"], [ids[5]!, "checked", "preprint"], [ids[6]!, "checked", "disputed"],
      ]);
    });
    expect(groups(page(WEEK_2, copy))).toEqual([
      { label: labelOf("issue.ladderChecked"), ids: [ids[0]!] },
      { label: labelOf("issue.ladderConfirmed"), ids: [ids[1]!, ids[2]!] },
      { label: labelOf("issue.ladderFell"), ids: [ids[3]!, ids[6]!] },
      { label: labelOf("issue.ladderOther"), ids: [ids[4]!, ids[5]!] },
    ]);
  });

  it("leaves a group out when it is empty, and the whole section when there is no move", () => {
    const only = withIssue(WEEK_2, (issue) => { issue.ladder = issue.ladder.filter((m) => m.to === "checked"); });
    expect(groups(page(WEEK_2, only)).map((g) => g.label)).toEqual([labelOf("issue.ladderChecked")]);
    const none = withIssue(WEEK_2, (issue) => { issue.ladder = []; });
    expect(page(WEEK_2, none)("#ladder")).toHaveLength(0);
  });

  it("prints each move as a Climbed-or-fell row with the stored move's route, and the fell one in the fell colour", () => {
    const $ = page(WEEK_2);
    const rows = $("#ladder li");
    expect(rows).toHaveLength(2);
    const climb = rows.filter((_, el) => $(el).find(`a[href="/findings/${R2_IDS.climbedBigClaim}"]`).length > 0);
    expect(flat(climb.text())).toContain(`${RUNG_INFO.preprint.en} → ${routeBadge("checked", "curator")}`);
    const fell = rows.filter((_, el) => $(el).find(`a[href="/findings/${R2_IDS.fell}"]`).length > 0);
    expect(flat(fell.text())).toContain(`${RUNG_INFO.checked.en} → ${RUNG_INFO.disputed.en}`);
    expect(fell.find(".text-fell")).toHaveLength(1);
    expect(isFellRung("disputed")).toBe(true);
  });

  it("leaves out a move whose finding the loader did not keep", () => {
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== R2_IDS.fell);
    expect(groups(page(WEEK_2, copy)).map((g) => g.label)).toEqual([labelOf("issue.ladderChecked")]);
  });
});

// ── Waiting ──────────────────────────────────────────────────────────────────────────────────────

describe("#waiting", () => {
  it("is a row for each waiting finding with its title, its kicker row and the big_if_holds sentence", () => {
    const finding = sample().findings.find((f) => f.id === R2_IDS.waitingBigClaim)!;
    const $ = page(WEEK_2);
    expect($("#waiting li")).toHaveLength(1);
    expect($("#waiting li a").first().attr("href")).toBe(`/findings/${R2_IDS.waitingBigClaim}`);
    expect(flat($("#waiting li").text())).toContain(flat(finding.big_if_holds!.en));
    expect(flat($("#waiting li").text())).toContain(routeBadge(finding.rung, null));
    expect(flat($("#waiting li").text())).not.toContain(pageText("issue.nowAt", "en"));
  });

  it("has no 'and N more' when waiting_total equals the list, and 'and N more' when it exceeds it", () => {
    expect(page(WEEK_2)("#waiting").text()).not.toMatch(/\band \d+ more\b/);
    const more = withIssue(WEEK_2, (issue) => { issue.waiting_total = issue.waiting.length + 3; });
    const $ = page(WEEK_2, more);
    expect(flat($("#waiting").text())).toContain(andMore(3).en);
    expect($("#waiting li")).toHaveLength(1);
    const one = withIssue(WEEK_2, (issue) => { issue.waiting_total = issue.waiting.length + 1; });
    expect(flat(page(WEEK_2, one)("#waiting").text())).toContain("and 1 more");
  });

  it("shows Now and today's badge in place of the sentence for a finding that has since climbed", () => {
    // `2026-10-24` lists the climbed big claim as waiting.
    const issue = sample().issues.find((i) => i.id === WEEK_1)!;
    expect(issue.waiting).toContain(R2_IDS.climbedBigClaim);
    const $ = page(WEEK_1);
    const row = $("#waiting li").filter((_, el) => $(el).find(`a[href="/findings/${R2_IDS.climbedBigClaim}"]`).length > 0);
    const big = sample().findings.find((f) => f.id === R2_IDS.climbedBigClaim)!.big_if_holds!.en;
    expect(flat(row.text())).toContain(`${pageText("issue.nowAt", "en")} ${routeBadge("checked", "curator")}`);
    expect(flat(row.text())).not.toContain(flat(big));
    // The one still waiting keeps its sentence.
    const still = $("#waiting li").filter((_, el) => $(el).find(`a[href="/findings/${R2_IDS.waitingBigClaim}"]`).length > 0);
    expect(flat(still.text())).toContain(flat(sample().findings.find((f) => f.id === R2_IDS.waitingBigClaim)!.big_if_holds!.en));
    expect(flat(still.text())).not.toContain(pageText("issue.nowAt", "en"));
  });

  it("shows Now for a finding that has since fallen, too", () => {
    const copy = copyOfSample() as Editable;
    const claim = copy.findings.find((f) => f.id === R2_IDS.waitingBigClaim)!;
    claim.rung = "disputed";
    const $ = page(WEEK_2, copy);
    expect(flat($("#waiting li").text())).toContain(`${pageText("issue.nowAt", "en")} ${RUNG_INFO.disputed.en}`);
    expect($("#waiting li").text()).not.toContain(claim.big_if_holds!.en);
  });

  it("leaves out a waiting finding the loader did not keep, and the whole section when none is left", () => {
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== R2_IDS.waitingBigClaim);
    expect(page(WEEK_2, copy)("#waiting")).toHaveLength(0);
  });
});

// ── The trend ────────────────────────────────────────────────────────────────────────────────────

describe("#trend", () => {
  const chartOf = (chart: TrendChart | null): Editable =>
    withIssue(WEEK_2, (issue) => { issue.trend.chart = chart; });

  it("prints the trend text, then the chart in the one dark panel, then the link to the matching part of Trends", () => {
    const $ = page(WEEK_2);
    const trend = sample().issues.find((i) => i.id === WEEK_2)!.trend;
    expect(flat($("#trend p.prose-serif").text())).toBe(flat(trend.text.en));
    expect(trend.chart).toBe("check_speed");
    const panel = $("#trend section.night.night-panel.column");
    expect(panel).toHaveLength(1);
    expect(panel.attr("data-trend-chart")).toBe("check_speed");
    expect(panel.attr("aria-label")).toBe(pageText("review.charts", "en"));
    const link = $("#trend a").last();
    expect(flat(link.text())).toContain(pageText("issue.toTrends", "en"));
    expect(link.attr("href")).toBe("/trends#check-speed");
    // Text, then panel, then link, in the document's order.
    const order = $("#trend").find("p.prose-serif, section.night-panel, a[href^='/trends']").toArray().map((el) => (el.tagName === "section" ? "panel" : el.tagName === "a" ? "link" : "text"));
    expect(order).toEqual(["text", "panel", "link"]);
  });

  /** Where each chart's link goes, written out here (SPEC §7): not read from `TREND_ANCHORS`, which is the value under test. */
  const TREND_HREFS: Record<TrendChart, string> = {
    pace: "/trends#pace",
    check_speed: "/trends#check-speed",
    landmarks: "/trends#landmarks-section",
    hold: "/trends#hold-section",
    counters: "/trends#counters-section",
  };

  it("names a place on /trends for each of the five charts, and each place is an element of the rendered Trends page", () => {
    expect(Object.keys(TREND_HREFS).sort()).toEqual([...TREND_CHARTS].sort());
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const trends = dom(TrendsRoute());
    for (const chart of TREND_CHARTS) {
      const href = TREND_HREFS[chart];
      expect(`/trends${TREND_ANCHORS[chart]}`, chart).toBe(href);
      expect(trends(`[id='${href.split("#")[1]}']`), `${chart}: ${href} is on the Trends page`).toHaveLength(1);
    }
  });

  it.each(TREND_CHARTS)("draws the %s chart for a chart of that name, and links to its own place on /trends", (chart) => {
    const $ = page(WEEK_2, chartOf(chart));
    const panels = $("#trend [data-trend-chart]");
    expect(panels).toHaveLength(1);
    expect(panels.attr("data-trend-chart")).toBe(chart);
    expect($("#trend a[href^='/trends']").attr("href")).toBe(TREND_HREFS[chart]);
    // Each chart is its own drawing: the others' marks are not in the panel.
    expect($("#trend #check-speed-table").length).toBe(chart === "check_speed" ? 1 : 0);
    expect($("#trend #counters").length).toBe(chart === "counters" ? 1 : 0);
  });

  it("draws no panel when the issue names no chart, and still links to Trends", () => {
    const $ = page(WEEK_2, chartOf(null));
    expect($("#trend [data-trend-chart]")).toHaveLength(0);
    expect($("#trend .night")).toHaveLength(0);
    expect($("#trend a[href='/trends']")).toHaveLength(1);
    expect(flat($("#trend p.prose-serif").text())).toBe(flat(sample().issues.find((i) => i.id === WEEK_2)!.trend.text.en));
  });

  it("leaves the chart out and logs one build warning when the metrics file was skipped, keeping the text and the link", () => {
    const copy = chartOf("hold");
    const file = copy.issues.find((i) => i.id === WEEK_2)!.trend.metrics_file;
    copy.metrics = copy.metrics.filter((m) => m.date !== metricsDateOf(file));
    const log = vi.fn();
    const built = issuePropsFor(copy, WEEK_2, "en", log)!;
    expect(built.chart).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]![0]).toContain(WEEK_2);
    expect(log.mock.calls[0]![0]).toContain(file);
    const $ = dom(createElement(IssueView, built));
    expect($("#trend [data-trend-chart]")).toHaveLength(0);
    expect($("#trend p.prose-serif")).toHaveLength(1);
    expect($("#trend a[href='/trends#hold-section']")).toHaveLength(1);
    // With the file loaded the same issue draws it, and logs nothing.
    const quiet = vi.fn();
    expect(issuePropsFor(chartOf("hold"), WEEK_2, "en", quiet)!.chart).not.toBeNull();
    expect(quiet).not.toHaveBeenCalled();
    // An issue that names no chart never warns, whether or not its file is loaded.
    const none = chartOf(null);
    none.metrics = none.metrics.filter((m) => m.date !== metricsDateOf(file));
    const silent = vi.fn();
    expect(issuePropsFor(none, WEEK_2, "en", silent)!.chart).toBeNull();
    expect(silent).not.toHaveBeenCalled();
  });

  it("warns on the console by default, as the loader's own skip lines do", () => {
    const copy = chartOf("pace");
    copy.metrics = copy.metrics.filter((m) => m.date !== WEEK_2);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    issuePropsFor(copy, WEEK_2);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("reads the chart from the issue's own metrics file, not the newest one", () => {
    const copy = chartOf("check_speed");
    const file = copy.issues.find((i) => i.id === WEEK_2)!.trend.metrics_file;
    expect(metricsDateOf(file)).toBe(WEEK_2);
    expect(props(copy, WEEK_2).chart!.metrics.date).toBe(WEEK_2);
    expect(props(copy, WEEK_2).chart!.metrics.date).not.toBe(R2_IDS.newestMetrics);
    const special = props(copy, SPECIAL).chart;
    expect(special?.metrics.date ?? null).toBe(metricsDateOf(copy.issues.find((i) => i.id === SPECIAL)!.trend.metrics_file));
  });

  it("follows Hold, counters and check speed with the dated note once, and Pace and Landmarks with none, and none without a rules date", () => {
    const withDate = (chart: TrendChart): number => page(WEEK_2, chartOf(chart))("#trend [data-rules-note]").length;
    expect(sample().metrics.find((m) => m.date === WEEK_2)!.rules_v05_from).toBeTruthy();
    expect(withDate("hold")).toBe(1);
    expect(withDate("counters")).toBe(1);
    expect(withDate("check_speed")).toBeGreaterThanOrEqual(1);
    expect(withDate("pace")).toBe(0);
    expect(withDate("landmarks")).toBe(0);
    const undated = chartOf("hold");
    for (const m of undated.metrics) { delete (m as { rules_v05_from?: string }).rules_v05_from; delete (m as { check_speed?: unknown }).check_speed; }
    expect(page(WEEK_2, undated)("#trend [data-rules-note]")).toHaveLength(0);
  });

  it("draws a check_speed chart over a file with no check speed as nothing, keeping the link", () => {
    const copy = chartOf("check_speed");
    for (const m of copy.metrics) delete (m as { check_speed?: unknown }).check_speed;
    const $ = page(WEEK_2, copy);
    expect($("#trend [data-trend-chart]")).toHaveLength(0);
    expect($("#trend a[href='/trends#check-speed']")).toHaveLength(1);
  });
});

// ── The Learn card ───────────────────────────────────────────────────────────────────────────────

describe("#learn", () => {
  it("is the named piece's card, as the front page draws it: its kind, its title linked and its first sentence", () => {
    for (const id of IDS) {
      const issue = sample().issues.find((i) => i.id === id)!;
      const piece = sample().learn.find((p) => p.id === issue.learn)!;
      const $ = page(id);
      const card = $("#learn article");
      expect(card, id).toHaveLength(1);
      expect(flat(card.find(".kicker").text()), id).toBe(LEARN_KIND_INFO[piece.kind].en);
      expect(card.find("h3 a").attr("href"), id).toBe(`/learn/${piece.id}`);
      expect(flat(card.find("h3").text()), id).toBe(flat(piece.title.en));
      expect(flat(card.text()), id).toContain(flat(piece.text.en.split(/(?<=\.)\s/)[0]!));
    }
  });

  it("is left out when the issue names none, and when the piece it names is not loaded", () => {
    expect(page(WEEK_2, withIssue(SPECIAL, () => {}))("#learn")).toHaveLength(1);
    const none = withIssue(SPECIAL, (issue) => { issue.learn = null; });
    expect(page(SPECIAL, none)("#learn")).toHaveLength(0);
    const missing = copyOfSample() as Editable;
    missing.learn = [];
    expect(page(WEEK_2, missing)("#learn")).toHaveLength(0);
  });
});

// ── What didn't hold up ──────────────────────────────────────────────────────────────────────────

describe("#didnt-hold", () => {
  it("lists each entry: the finding's title linked, its brick chip with the fall's word and its text", () => {
    const issue = sample().issues.find((i) => i.id === WEEK_2)!;
    const entry = issue.didnt_hold[0]!;
    expect(entry.finding_id).toBe(R2_IDS.fell);
    const $ = page(WEEK_2);
    const row = $("#didnt-hold li");
    expect(row).toHaveLength(1);
    expect(row.find("a").first().attr("href")).toBe(`/findings/${R2_IDS.fell}`);
    expect(flat(row.text())).toContain(RUNG_INFO.disputed.en);
    expect(flat(row.text())).toContain(flat(entry.text.en));
    expect(flat(row.find("a").first().text())).toBe(flat(sample().findings.find((f) => f.id === R2_IDS.fell)!.title.en));
    expect($("#didnt-hold").text()).not.toContain(NONE_FOUND.en);
  });

  it("says NONE_FOUND when nothing fell", () => {
    const $ = page(WEEK_1);
    expect(sample().issues.find((i) => i.id === WEEK_1)!.didnt_hold).toEqual([]);
    expect(flat($("#didnt-hold").text())).toContain(NONE_FOUND.en);
    expect($("#didnt-hold li")).toHaveLength(0);
    // And not when something did: the sentence is for the empty list alone.
    expect(page(WEEK_2)("#didnt-hold").text()).not.toContain(NONE_FOUND.en);
  });

  it("draws the chip of the fall the issue records: Retracted for a move to Retracted, whatever the finding stands at now", () => {
    const copy = withIssue(WEEK_2, (issue) => {
      issue.ladder.find((m) => m.finding_id === R2_IDS.fell && m.to === "disputed")!.to = "retracted";
    });
    expect(flat(page(WEEK_2, copy)("#didnt-hold li").text())).toContain(RUNG_INFO.retracted.en);
    expect(flat(page(WEEK_2)("#didnt-hold li").text())).not.toContain(RUNG_INFO.retracted.en);
  });

  it("leaves out an entry whose finding the loader did not keep, and then says NONE_FOUND", () => {
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== R2_IDS.fell);
    const $ = page(WEEK_2, copy);
    expect($("#didnt-hold li")).toHaveLength(0);
    expect($("#didnt-hold").text()).toContain(NONE_FOUND.en);
  });
});

// ── Corrections ──────────────────────────────────────────────────────────────────────────────────

describe("#corrections", () => {
  it("is a banner for the correction that names the issue, and nothing on the issues it does not name", () => {
    const $ = page(WEEK_2);
    expect($("#corrections [role=note]")).toHaveLength(1);
    expect($("#corrections [role=note]").attr("id")).toBe(R2_IDS.correction.id);
    expect(flat($("#corrections").text())).toContain(correctionWord("correction").en);
    expect(R2_IDS.correction.issue).toBe(WEEK_2);
    expect(page(WEEK_1)("#corrections")).toHaveLength(0);
    expect(page(SPECIAL)("#corrections")).toHaveLength(0);
  });

  it("lists several newest first, and leaves out one that names a different issue", () => {
    const copy = copyOfSample() as Editable;
    copy.corrections = [
      ...copy.corrections,
      issueCorrection({ id: "C-0092", date: "2026-11-04", issue_id: WEEK_2 }),
      issueCorrection({ id: "C-0093", date: "2026-11-04", issue_id: WEEK_1 }),
    ];
    const newest = page(WEEK_2, copy);
    expect(newest("#corrections [role=note]").toArray().map((el) => newest(el).attr("id"))).toEqual(["C-0092", R2_IDS.correction.id]);
    const older = page(WEEK_1, copy);
    expect(older("#corrections [role=note]").toArray().map((el) => older(el).attr("id"))).toEqual(["C-0093"]);
  });
});

// ── Disclosure ───────────────────────────────────────────────────────────────────────────────────

describe("DISCLOSURE", () => {
  const lines = ($: CheerioAPI, selector: string): number => $(selector).find("p").filter((_, el) => flat($(el).text()) === DISCLOSURE.en).length;

  it("follows each section whose path the issue lists, and no other", () => {
    const sampleIssue = sample().issues.find((i) => i.id === WEEK_2)!;
    expect(sampleIssue.disclosure).toEqual([]);
    expect(page(WEEK_2).text()).not.toContain(DISCLOSURE.en);
    const copy = withIssue(WEEK_2, (issue) => { issue.disclosure = ["week", "trend", "developments.1", "didnt_hold.0"]; });
    const $ = page(WEEK_2, copy);
    expect(lines($, "#week")).toBe(1);
    expect(lines($, "#trend")).toBe(1);
    expect(lines($, "#didnt-hold")).toBe(1);
    expect(lines($, "#developments")).toBe(1);
    const second = sampleIssue.developments[1]!.finding_id;
    expect(lines($, `#${second}`)).toBe(1);
    expect(lines($, `#${sampleIssue.developments[0]!.finding_id}`)).toBe(0);
    expect($.text().split(DISCLOSURE.en)).toHaveLength(5);
  });

  it("reads a development's path by its stored place, so a development left out leaves its neighbours' lines in place", () => {
    const first = sample().issues.find((i) => i.id === WEEK_2)!.developments[0]!.finding_id;
    const second = sample().issues.find((i) => i.id === WEEK_2)!.developments[1]!.finding_id;
    const copy = copyOfSample() as Editable;
    copy.issues.find((i) => i.id === WEEK_2)!.disclosure = ["developments.1"];
    copy.findings = copy.findings.filter((f) => f.id !== first);
    const $ = page(WEEK_2, copy);
    expect(lines($, `#${second}`)).toBe(1);
    expect($.text().split(DISCLOSURE.en)).toHaveLength(2);
  });
});

// ── The links to the older and newer issue ───────────────────────────────────────────────────────

describe("The links to the older and newer issue", () => {
  const links = ($: CheerioAPI): { older: string | null; newer: string | null } => {
    const nav = $("article nav").last();
    const hrefOf = (label: string): string | null => {
      const a = nav.find("a").filter((_, el) => $(el).text().includes(label));
      return a.length === 0 ? null : (a.attr("href") ?? null);
    };
    return { older: hrefOf(pageText("issue.older", "en")), newer: hrefOf(pageText("issue.newer", "en")) };
  };

  it("runs across both formats by date: the special issue is the oldest, then the two weekly issues", () => {
    expect(issuesNewestFirst(sample()).map((i) => i.id)).toEqual([WEEK_2, WEEK_1, SPECIAL]);
    expect(links(page(WEEK_2))).toEqual({ older: `/issues/${WEEK_1}`, newer: null });
    expect(links(page(WEEK_1))).toEqual({ older: `/issues/${SPECIAL}`, newer: `/issues/${WEEK_2}` });
    expect(links(page(SPECIAL))).toEqual({ older: null, newer: `/issues/${WEEK_1}` });
  });

  it("names each neighbour by its title", () => {
    const $ = page(WEEK_1);
    const nav = flat($("article nav").last().text());
    expect(nav).toContain(issueTitle({ format: "special", id: SPECIAL, date: R2_IDS.issues.specialDate }).en);
    expect(nav).toContain("Issue of Saturday 31 October 2026");
  });

  it("follows the date and not the id: a special issue dated after a weekly one is its newer neighbour", () => {
    const copy = withIssue(SPECIAL, (issue) => { issue.date = "2026-11-02"; });
    expect(links(page(WEEK_2, copy))).toEqual({ older: `/issues/${WEEK_1}`, newer: `/issues/${SPECIAL}` });
    expect(links(page(SPECIAL, copy))).toEqual({ older: `/issues/${WEEK_2}`, newer: null });
  });

  it("is labelled as the other issues' navigation, not with the main tab's word", () => {
    expect(page(WEEK_1)("article nav").last().attr("aria-label")).toBe(pageText("issue.otherIssues", "en"));
  });
});

// ── The special issue ────────────────────────────────────────────────────────────────────────────

describe("The special issue's page", () => {
  it("has the special dateline, the title '2026 so far', the catch-up span and each development's first record", () => {
    const $ = page(SPECIAL);
    expect(text($, "p").startsWith("▮")).toBe(true);
    expect($("p").first().text()).toContain(ISSUE_FORMAT_INFO.special.en);
    expect(text($, "h1")).toBe("2026 so far");
    expect($.text()).toContain("Results of 1 January to 7 December 2026");
    expect($("#developments article")).toHaveLength(sample().issues.find((i) => i.id === SPECIAL)!.developments.length);
    expect($("#developments").text().match(/First record/g)).toHaveLength(2);
  });
});

// ── The builder ──────────────────────────────────────────────────────────────────────────────────

describe("issuePropsFor", () => {
  it("is null for an id no loaded issue has, whatever shape it takes", () => {
    for (const id of ["2026-11-07", "2026-so-far-2", "constructor", "__proto__", "", "../x"]) expect(issuePropsFor(sample(), id), id).toBeNull();
  });

  it("holds every finding the issue names that the loader kept, and an entry for nothing else", () => {
    for (const id of IDS) {
      const issue = sample().issues.find((i) => i.id === id)!;
      const built = props(sample(), id);
      expect(Object.keys(built.findings).sort(), id).toEqual(findingIdsOfIssue(issue).sort());
      expect(Object.keys(built.filed).sort(), id).toEqual(issue.developments.map((d) => d.finding_id).sort());
    }
    const gone = props(sample(), WEEK_2).issue.waiting[0]!;
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== gone);
    expect(props(copy, WEEK_2).findings).not.toHaveProperty(gone);
  });

  it("reads each finding as it stands today (its route) and the chip's finding as filed on the issue's date", () => {
    const built = props(sample(), WEEK_1);
    expect(built.findings[R2_IDS.climbedBigClaim]!.route).toBe("curator");
    expect(built.filed[R2_IDS.climbedBigClaim]!.id).toBe(R2_IDS.climbedBigClaim);
  });

  it("gives the issue's corrections newest first, its Learn piece and its two neighbours", () => {
    const built = props(sample(), WEEK_2);
    expect(built.corrections.map((c) => c.id)).toEqual([R2_IDS.correction.id]);
    expect(built.learn!.id).toBe(R2_IDS.learn.byIssue[WEEK_2]);
    expect(built.older!.id).toBe(WEEK_1);
    expect(built.older!.title.en).toBe("Issue of Saturday 24 October 2026");
    expect(built.newer).toBeNull();
  });

  it("builds nothing that changes the content it is given", () => {
    const before = JSON.stringify(sample().issues);
    for (const id of IDS) props(sample(), id);
    expect(JSON.stringify(sample().issues)).toBe(before);
  });

  it("metricsDateOf() reads the date out of a metrics file's name", () => {
    expect(metricsDateOf("metrics/2026-10-31.json")).toBe("2026-10-31");
  });
});

// ── Chinese ──────────────────────────────────────────────────────────────────────────────────────

describe("The Chinese page", () => {
  it("keeps every section and prints the fixed words in Chinese, the English prose where the Chinese is null", () => {
    const $ = page(WEEK_2, sample(), "zh");
    expect(sectionIds($)).toEqual(["week", "developments", "ladder", "waiting", "trend", "learn", "didnt-hold", "corrections"]);
    expect(text($, "h1")).toBe(issueTitle({ format: "weekly", id: WEEK_2, date: WEEK_2 }).zh);
    expect(text($, "#week > h2")).toBe(pageText("issue.week", "zh"));
    expect(flat($("#week p").text())).toBe(flat(t(sample().issues.find((i) => i.id === WEEK_2)!.week, "zh")));
  });
});

// ── The list ─────────────────────────────────────────────────────────────────────────────────────

describe("/issues", () => {
  const listPage = (content: Content = sample()): CheerioAPI => dom(createElement(IssuesPage, { content, lang: "en" }));

  it("has the h1 Issues and one row for each issue, newest first", () => {
    const $ = listPage();
    expect($("h1")).toHaveLength(1);
    expect(text($, "h1")).toBe(pageText("nav.issues", "en"));
    expect($("li").toArray().map((li) => $(li).find("a").first().attr("href"))).toEqual([`/issues/${WEEK_2}`, `/issues/${WEEK_1}`, `/issues/${SPECIAL}`]);
  });

  it("gives each row the title, the format label, the span, the development count, the time and the first development's title", () => {
    const $ = listPage();
    for (const issue of sample().issues) {
      const row = $("li").filter((_, li) => $(li).find("a").first().attr("href") === `/issues/${issue.id}`);
      const first = sample().findings.find((f) => f.id === issue.developments[0]!.finding_id)!;
      expect(flat(row.find("a").first().text())).toBe(issueTitle(issue).en);
      const line = flat(row.find(".kicker").text());
      expect(line).toContain(ISSUE_FORMAT_INFO[issue.format].en);
      expect(line).toContain(issueCovers(issue).en);
      expect(line).toContain(findingCount(issue.developments.length).en);
      expect(flat(row.text())).toContain(editionTime(issue.published_at, issue.late).en);
      expect(flat(row.text())).toContain(flat(first.title.en));
    }
  });

  it("marks Corrected on the issue a stored correction names and on no other", () => {
    const $ = listPage();
    const corrected = $("li").filter((_, li) => flat($(li).find(".kicker").text()).includes(pageText("correction.corrected", "en")));
    expect(corrected).toHaveLength(1);
    expect(corrected.find("a").first().attr("href")).toBe(`/issues/${WEEK_2}`);
    const copy = copyOfSample() as Editable;
    copy.corrections = copy.corrections.filter((c) => c.issue_id === null);
    expect(listPage(copy)("li .kicker").text()).not.toContain(pageText("correction.corrected", "en"));
  });

  it("names the first development whose finding is loaded, with a removed title as REMOVED_TEXT", () => {
    const first = sample().issues.find((i) => i.id === WEEK_2)!.developments[0]!.finding_id;
    const second = sample().issues.find((i) => i.id === WEEK_2)!.developments[1]!.finding_id;
    const copy = copyOfSample() as Editable;
    copy.findings = copy.findings.filter((f) => f.id !== first);
    const rows = issueRowsFor(copy);
    expect(t(rows.find((r) => r.issue.id === WEEK_2)!.first!, "en")).toBe(copy.findings.find((f) => f.id === second)!.title.en);
    const bare = copyOfSample() as Editable;
    bare.findings = bare.findings.filter((f) => !sample().issues.find((i) => i.id === WEEK_2)!.developments.some((d) => d.finding_id === f.id));
    expect(issueRowsFor(bare).find((r) => r.issue.id === WEEK_2)!.first).toBeNull();
    const removed = copyOfSample() as Editable;
    removed.corrections = [...removed.corrections, issueCorrection({
      id: "C-0094", date: "2026-11-04", finding_id: first, issue_id: null, type: "removed", path: "title",
      before: { en: "[removed text]", zh: "[removed text]" }, after: { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh },
    })];
    expect(t(issueRowsFor(removed).find((r) => r.issue.id === WEEK_2)!.first!, "en")).toBe(REMOVED_TEXT.en);
  });

  it("says empty.issues with no issue loaded, under the one h1", () => {
    const empty = copyOfSample() as Editable;
    empty.issues = [];
    const $ = listPage(empty);
    expect($("h1")).toHaveLength(1);
    expect($("li")).toHaveLength(0);
    expect(flat($("p").last().text())).toBe(pageText("empty.issues", "en"));
  });

  it("keeps the sections and links of the quiet sample's issues too", () => {
    setSiteEnv({ dir: SITE_QUIET_CONTENT_DIR });
    const $ = dom(IssuesRoute());
    expect($("li")).toHaveLength(3);
  });
});

// ── The routes ───────────────────────────────────────────────────────────────────────────────────

describe("route /issues/[id]", () => {
  it("is static for exactly the loaded issues, none with no issue loaded, and refuses every other id", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(issueRoute.generateStaticParams().map((p) => p.id).sort()).toEqual([...IDS].sort());
    expect(issueRoute.dynamicParams).toBe(false);
    for (const id of ["2026-11-07", "nope", "constructor"]) {
      await expect(IssueRoute(params({ id }))).rejects.toThrow();
      expect(await issueRoute.generateMetadata(params({ id }))).toEqual({});
    }
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(issueRoute.generateStaticParams()).toEqual([]);
    await expect(IssueRoute(params({ id: WEEK_2 }))).rejects.toThrow();
  });

  it("renders each loaded issue", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const id of IDS) {
      const $ = dom(await IssueRoute(params({ id })));
      expect($("h1"), id).toHaveLength(1);
      expect($("article > section[id]").length, id).toBeGreaterThanOrEqual(6);
    }
  });

  it("titles a page by the issue's title and takes the description from the first sentence of the week, with the issue's own share image", async () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    for (const id of IDS) {
      const issue = sample().issues.find((i) => i.id === id)!;
      const meta = await issueRoute.generateMetadata(params({ id }));
      expect(meta.title, id).toEqual({ absolute: `${issueTitle(issue).en} · Unveiling Tracker` });
      expect(meta.description, id).toBe(issue.week.en.split(/(?<=[.!?])\s/)[0]);
      expect(meta.openGraph, id).toMatchObject({ url: `/issues/${id}`, type: "article", images: [{ url: `/og/issues/${id}`, width: 1200, height: 630 }] });
      expect(issueImage(issue)).toBe(ogPath("issues", id));
      expect(meta, id).not.toHaveProperty("alternates");
    }
  });
});

describe("route /issues", () => {
  it("renders the list and names its page and its fallback share image", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(dom(IssuesRoute())("li")).toHaveLength(3);
    const meta = issuesRoute.generateMetadata();
    expect(meta.title).toEqual({ absolute: `${pageText("nav.issues", "en")} · Unveiling Tracker` });
    expect(meta.openGraph).toMatchObject({ url: "/issues", images: [{ url: `/og/issues/${WEEK_2}` }] });
  });

  it("says empty.issues with nothing loaded", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(flat(dom(IssuesRoute())("p").last().text())).toBe(pageText("empty.issues", "en"));
  });
});

// ── Static and server only ───────────────────────────────────────────────────────────────────────

describe("The issue code is static and server only", () => {
  const read = (file: string): string => fs.readFileSync(repoPath(file), "utf8");
  const files: [string, string][] = [
    ...sourceFiles("components/issue", /\.tsx?$/),
    ...["components/pages/IssuesPage.tsx", "app/(en)/issues/page.tsx", "app/(en)/issues/[id]/page.tsx"].map((file): [string, string] => [file, read(file)]),
  ];

  it("has no client component", () => {
    expect(files.length).toBe(7);
    for (const [file, code] of files) expect(code, file).not.toMatch(/^\s*["']use client["']/m);
  });

  it("the dynamic route awaits its params, declares its static params and sets dynamicParams to false", () => {
    const code = read("app/(en)/issues/[id]/page.tsx");
    expect(code).toMatch(/export\s+const\s+dynamicParams\s*=\s*false/);
    expect(code).toMatch(/export\s+function\s+generateStaticParams/);
    expect(code).toMatch(/await\s+params/);
  });

  it("prints no stored text as markup and no stored address but through ExternalLink", () => {
    for (const [file, code] of files) {
      expect(code, file).not.toMatch(/dangerouslySetInnerHTML/);
      expect(code, file).not.toMatch(/<(?:a|Link)\b[^>]*href=\{[^}]*\.url\b/);
    }
  });
});
