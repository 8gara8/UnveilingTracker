// The front page's tests (SPEC §7 "FrontPage and the front blocks", "Site tests (R2)": the front page, its non-AI Landmark cases (a) to (d), its Trends block and its Learn
// rotation; the selectors themselves are in tests/site-data-front.test.ts): `frontPagePropsFor()`, `FrontPage` and its eight blocks, the route's metadata, the heading
// levels and links of the page in both orders, and the client components it reaches. The page is rendered whole with the real finding, chart and Learn components
// over the busy sample (`fixtures/site-content/`, whose open week 2026-11-01 to 2026-11-04 is busy), the quiet sample (`fixtures/site-quiet/`, whose same week holds one
// Watch finding) and copies made in memory for the states they lack; only `StaleBanner`, which draws nothing before a reader's clock runs, is a test double that records
// its props. Each case that picks one thing over another is proved by a copy where the other rule would pick differently. No network, no clock.
//
// New for this project; Cyber has no counterpart.
import fs from "node:fs";
import { createElement } from "react";
import type { CheerioAPI } from "cheerio";
import { afterEach, describe, expect, it, vi } from "vitest";
import TodayRoute, * as todayRoute from "@/app/(en)/page";
import { FindingBlock } from "@/components/finding/FindingBlock";
import { findingViewFor } from "@/components/finding/props";
import { findingRoute } from "@/components/finding/route";
import { TrendBlock } from "@/components/charts/TrendBlock";
import { chartDataFor } from "@/components/charts/props";
import { FindingStory } from "@/components/front/FindingStory";
import { frontMetadata } from "@/components/front/meta";
import { FRONT_LANDMARKS_MAX, FRONT_LIST_MAX, frontPagePropsFor } from "@/components/front/props";
import { FRONT_ORDER, FrontPage } from "@/components/pages/FrontPage";
import { loadContent, type Content } from "@/lib/content";
import { t } from "@/lib/i18n";
import {
  andMore, checkSpeedLine, frontSpan, issueTitle, longDateText, noEditionYet, pageText, quietWeek, staleBanner, waitingSince,
} from "@/lib/page-text";
import { newestMetrics } from "@/lib/site-data";
import type { DayFile } from "@/lib/schema/brief";
import type { Finding } from "@/lib/schema/finding";
import type { Issue } from "@/lib/schema/issue";
import { SITE_TAGLINE, STALE_AFTER } from "@/lib/site";
import { fallbackImage, issueImage, briefImage } from "@/lib/site-meta";
import { frontWeek, screenedThisWeek, frontLearn, issuesNewestFirst } from "@/lib/site-data";
import { splitSentences } from "@/lib/text";
import { ISSUE_FORMAT_INFO, LEARN_KIND_INFO, REMOVED_TEXT, RUNG_INFO, routeBadge } from "@/lib/vocab";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { copyOfSample } from "@/tests/helpers/chat-world";
import { checkSpeedSince, say } from "@/components/charts/labels";
import {
  EMPTY_CONTENT_DIR, SITE_CONTENT_DIR, SITE_QUIET_CONTENT_DIR, dom, html, repoPath, restoreSiteEnv, setSiteEnv, sourceFiles,
} from "@/tests/helpers/site-render";

// `StaleBanner` draws nothing until a reader's clock runs, so a test sees it as a double that records the props the page gave it.
vi.mock("@/components/layout/StaleBanner", async () => {
  const { createElement: h } = await import("react");
  return {
    StaleBanner: (p: { lastDate: string; text: string; staleAfter: string }) =>
      h("div", { "data-stub": "StaleBanner", "data-last-date": p.lastDate, "data-text": p.text, "data-stale-after": p.staleAfter }),
  };
});

afterEach(restoreSiteEnv);

// ── Copies and readers ───────────────────────────────────────────────────────────────────────────

const quiet = (): Content => structuredClone(loadContent(SITE_QUIET_CONTENT_DIR, { fresh: true, log: () => {} })) as Content;
const emptyContent = (): Content => loadContent(EMPTY_CONTENT_DIR, { fresh: true, log: () => {} });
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
/** The busy sample up to `date`: later editions and issues are gone, so `newestDate()` is `date`. */
const upTo = (date: string, from: Content = copyOfSample()): Content => {
  from.briefs = from.briefs.filter((b) => b.date <= date);
  from.issues = from.issues.filter((i) => i.date <= date);
  return from;
};
const renderPage = (content: Content): CheerioAPI => dom(createElement(FrontPage, { props: frontPagePropsFor(content), lang: "en" }));
const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const text = ($: CheerioAPI, selector: string): string => flat($(selector).first().text());
const blockIds = ($: CheerioAPI): string[] => $("[data-front-block]").map((_, e) => $(e).attr("data-front-block")!).get();
const move = (id: string, from: string, to: string, date: string, route: string | null = null) => ({ finding_id: id, from, to, date, by: "agent", route }) as never;
/** A `removed` correction of `path` of finding `id` (SPEC §4.10), added to `content`. */
function remove(content: Content, id: string, path: string): void {
  (content.corrections as unknown[]).push({
    id: `C-08${String(content.corrections.length).padStart(2, "0")}`, date: "2026-11-04", finding_id: id, edition_date: null, term_id: null, issue_id: null,
    learn_id: null, type: "removed", path, before: { en: "Before.", zh: null }, after: { en: REMOVED_TEXT.en, zh: REMOVED_TEXT.zh }, reason: { en: "A made-up reason.", zh: null },
    source_url: null, trigger: "editor", report_id: null,
  } as never);
}
/** A quiet week of each kind: every finding Watch, no Breaking, so only the week's shape differs. */
function calm(kind: "open" | "issue" | "days"): Content {
  const content = kind === "issue" ? upTo("2026-10-31", quiet()) : quiet();
  for (const f of content.findings) f.significance = "watch";
  for (const b of content.briefs) if (b.format === "day") b.breaking = null;
  if (kind === "days") content.issues = [];
  return content;
}

// ── The blocks and their order ───────────────────────────────────────────────────────────────────

describe("the two orders", () => {
  it("draws a busy week as Lead, This week so far, Latest issue, On the ladder, Big claims, Trends, Learn, AI landmarks", () => {
    const $ = renderPage(copyOfSample());
    expect(blockIds($)).toEqual(["lead", "this-week", "latest-issue", "on-the-ladder", "big-claims", "trends", "learn", "landmarks"]);
    expect($("section").map((_, e) => $(e).attr("id")).get()).toEqual(blockIds($));
    expect(blockIds($)).toEqual([...FRONT_ORDER.busy]);
    expect(frontPagePropsFor(copyOfSample())!.order).toBe("busy");
  });

  it("draws a quiet week as the quiet line, Learn, Trends, Big claims, Latest issue, On the ladder, AI landmarks", () => {
    const $ = renderPage(quiet());
    expect(blockIds($)).toEqual(["quiet", "learn", "trends", "big-claims", "latest-issue", "on-the-ladder", "landmarks"]);
    expect($("section").map((_, e) => $(e).attr("id")).get()).toEqual(blockIds($));
    expect(blockIds($)).toEqual([...FRONT_ORDER.quiet]);
    expect(frontPagePropsFor(quiet())!.order).toBe("quiet");
  });

  it("changes only the order: the same seven blocks, without the Lead and This week so far, in a quiet week", () => {
    const busy = [...FRONT_ORDER.busy].filter((id) => id !== "lead" && id !== "this-week").sort();
    const calmIds = [...FRONT_ORDER.quiet].filter((id) => id !== "quiet").sort();
    expect(calmIds).toEqual(busy);
  });

  it.each([["busy", copyOfSample], ["quiet", quiet]] as const)("gives each %s block a section with its id and exactly one h2, and its findings h3", (_, make) => {
    const $ = renderPage(make());
    expect($("section")).toHaveLength(blockIds($).length);
    $("section").each((_, section) => {
      expect($(section).find("h2"), String($(section).attr("id"))).toHaveLength(1);
      expect($(section).find("h1, h4, h5, h6")).toHaveLength(0);
    });
    // A finding's title is an h3 in the block that holds it, never an h2.
    expect($("h3").length).toBeGreaterThan(4);
    expect($("section h3").length).toBe($("h3").length);
  });

  it("has one h1, `front.title`, and no skipped heading level, in both orders", () => {
    for (const make of [copyOfSample, quiet]) {
      const $ = renderPage(make());
      expect($("h1")).toHaveLength(1);
      expect(text($, "h1")).toBe(pageText("front.title", "en"));
      const levels = $("h1, h2, h3, h4, h5, h6").map((_, e) => Number(e.tagName.slice(1))).get();
      expect(levels[0]).toBe(1);
      levels.forEach((level, i) => expect(level - (levels[i - 1] ?? 0), `heading ${i}`).toBeLessThanOrEqual(1));
    }
  });

  it("puts the stale banner first, for the newest edition, then the h1 and the span line", () => {
    const content = copyOfSample();
    const $ = renderPage(content);
    const newest = content.briefs.find((b) => b.date === R2_IDS.newestDate)!;
    const stub = $("[data-stub=StaleBanner]");
    expect(stub).toHaveLength(1);
    expect(stub.attr("data-last-date")).toBe(R2_IDS.newestDate);
    expect(stub.attr("data-text")).toBe(staleBanner(newest.date, newest.published_at).en);
    expect(stub.attr("data-stale-after")).toBe(STALE_AFTER);
    // Document order: banner, h1, span line, then the first block.
    const order = $("[data-stub=StaleBanner], h1, [data-front-block]").map((_, e) => (e.tagName === "h1" ? "h1" : e.tagName === "div" && $(e).attr("data-stub") ? "banner" : "block")).get();
    expect(order.slice(0, 3)).toEqual(["banner", "h1", "block"]);
    expect(flat($("h1").next().text())).toBe(frontSpan(frontWeek(content)!).en);
  });

  it("writes the span line for each kind of week", () => {
    const open = renderPage(copyOfSample());
    expect(flat(open("h1").next().text())).toBe("Since the issue of Saturday 31 October 2026");
    const issueWeek = renderPage(upTo("2026-10-31"));
    expect(flat(issueWeek("h1").next().text())).toBe("The week of the issue of Saturday 31 October 2026");
    const days = copyOfSample();
    days.issues = [];
    expect(flat(renderPage(days)("h1").next().text())).toBe("The 7 days to Wednesday 4 November 2026");
  });
});

// ── The nothing-loaded page ──────────────────────────────────────────────────────────────────────

describe("noEditionYet()", () => {
  it("is all the page shows when no brief, day file or issue is loaded: the h1, one line, no block and no banner", () => {
    const content = emptyContent();
    expect(frontPagePropsFor(content)).toBeNull();
    const $ = dom(createElement(FrontPage, { props: null, lang: "en" }));
    expect($("h1")).toHaveLength(1);
    expect(text($, "h1")).toBe(pageText("front.title", "en"));
    expect(flat($("p").last().text())).toBe(noEditionYet(STALE_AFTER).en);
    expect($("section, [data-front-block], [data-stub]")).toHaveLength(0);
  });

  it("draws the blocks as soon as an issue alone is loaded, each with its own empty line", () => {
    const content = copyOfSample();
    content.briefs = [];
    content.status = [];
    // No finding is loaded either, so no week's filing makes the page busy.
    content.findings = [];
    const props = frontPagePropsFor(content)!;
    expect(props).not.toBeNull();
    expect(props.stale).toBeNull();
    const $ = renderPage(content);
    expect(blockIds($)).toEqual([...FRONT_ORDER.quiet]);
    expect(html(createElement(FrontPage, { props, lang: "en" }))).not.toContain(noEditionYet(STALE_AFTER).en);
    expect($("[data-stub]")).toHaveLength(0);
    expect(text($, "#quiet [role=note]")).toBe(quietWeek(props.week, { ranked: null, mornings: 0 }).en);
  });

  it("is built by the route for an empty folder, and the route shows the blocks for the sample", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    expect(flat(dom(TodayRoute())("p").last().text())).toBe(noEditionYet(STALE_AFTER).en);
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(blockIds(dom(TodayRoute()))).toEqual([...FRONT_ORDER.busy]);
  });
});

// ── The Lead ─────────────────────────────────────────────────────────────────────────────────────

describe("the Lead (#lead)", () => {
  it("is headed `front.lead` and drawn as a FindingBlock item for a Lead that no day file makes Breaking", () => {
    const content = copyOfSample();
    const $ = renderPage(content);
    expect(text($, "#lead h2")).toBe(pageText("front.lead", "en"));
    const lead = $(`#lead article#${R2_IDS.openWeekLead}`);
    expect(lead).toHaveLength(1);
    expect(lead.find("h3").text()).toContain(finding(content, R2_IDS.openWeekLead).title.en);
    // The item form: the first four parts and a link to the full explainer, no Go deeper.
    expect(lead.find("[data-part]").map((_, e) => $(e).attr("data-part")).get()).toEqual(["found", "matters", "ai_helped", "how_sure"]);
    expect(lead.find(`a[href="/findings/${R2_IDS.openWeekLead}"]`).text()).toContain(pageText("finding.readFull", "en"));
    // The item is the block `FindingBlock` draws at depth item.
    const view = findingViewFor(content, R2_IDS.openWeekLead)!;
    expect(flat(lead.html()!)).toBe(flat(dom(createElement(FindingBlock, { view, depth: "item", update: null, lang: "en" }))("article").html()!));
  });

  it("is headed `front.breaking` and drawn as a story for a Breaking finding: six parts, the figure's place and Go deeper, and an h3 title", () => {
    const content = upTo("2026-10-31");
    const $ = renderPage(content);
    expect(text($, "#lead h2")).toBe(pageText("front.breaking", "en"));
    const lead = $(`#lead article#${R2_IDS.breaking}`);
    expect(lead.find("[data-part]").map((_, e) => $(e).attr("data-part")).get()).toEqual(
      ["found", "matters", "ai_helped", "how_sure", "background", "could_lead", "go-deeper"].filter((p) => lead.find(`[data-part=${p}]`).length > 0),
    );
    expect(lead.find("[data-part]").length).toBeGreaterThanOrEqual(6);
    expect(lead.find("h2")).toHaveLength(0);
    expect(lead.find("h3")).toHaveLength(1);
    // A story that is new links nowhere for more: it shows everything its page does.
    expect(lead.find(`a[href="/findings/${R2_IDS.breaking}"]`)).toHaveLength(0);
    expect(lead.find("a").text()).toContain(pageText("finding.report", "en"));
  });

  it("draws the story from the parts FindingBlock's own story draws: the same markup but for the title's level and the block's wrapper", () => {
    const content = upTo("2026-10-31");
    const view = findingViewFor(content, R2_IDS.breaking)!;
    const mine = html(createElement(FindingStory, { view, update: null, lang: "en" }));
    const theirs = html(createElement(FindingBlock, { view, depth: "story", update: null, lang: "en" }));
    const inner = (markup: string, level: "h2" | "h3"): string => markup.replace(/^<article[^>]*>/, "").replace(/<\/article>$/, "").replaceAll(`<${level}`, "<H").replaceAll(`</${level}>`, "</H>");
    expect(inner(mine, "h3")).toBe(inner(theirs, "h2"));
  });

  it("draws the fall of a Breaking finding as a ClimbedOrFell row above the block, and a Breaking climb with no row", () => {
    const content = upTo("2026-10-31");
    day(content, "2026-10-30").breaking = R2_IDS.fell;
    const $ = renderPage(content);
    expect(text($, "#lead h2")).toBe(pageText("front.breaking", "en"));
    const kids = $("#lead").children().toArray().map((e) => e.tagName);
    expect(kids.slice(0, 3)).toEqual(["h2", "div", "article"]);
    const row = $("#lead > div li").first();
    expect(row.find("a").attr("href")).toBe(`/findings/${R2_IDS.fell}`);
    expect(flat(row.text())).toContain(`${RUNG_INFO.checked.en} → ${RUNG_INFO.disputed.en}`);
    // A climb of an earlier finding: the Lead is the story, with no row, and the climb stays on the ladder.
    const climb = upTo("2026-10-31");
    day(climb, "2026-10-29").breaking = R2_IDS.climbedBigClaim;
    const $c = renderPage(climb);
    expect($c("#lead > div")).toHaveLength(0);
    expect($c("#lead article").attr("id")).toBe(R2_IDS.climbedBigClaim);
    expect(flat($c("#on-the-ladder").text())).toContain(`${RUNG_INFO.preprint.en} → Checked`);
  });

  it("shows a returning Breaking finding as 'Back with new facts' with its update, not as a new explainer", () => {
    const content = upTo("2026-10-31");
    const returning = day(content, "2026-10-29");
    returning.breaking = R2_IDS.climbedBigClaim;
    expect(returning.items[0]!.finding_id).toBe(R2_IDS.climbedBigClaim);
    expect(returning.items[0]!.new).toBe(false);
    const $ = renderPage(content);
    const lead = $("#lead article");
    expect(lead.find("[data-part]")).toHaveLength(0);
    expect(lead.text()).toContain(pageText("finding.back", "en"));
    expect(lead.text()).toContain(returning.items[0]!.update!.en);
    expect(lead.find(`a[href="/findings/${R2_IDS.climbedBigClaim}"]`).text()).toContain(pageText("finding.readFull", "en"));
  });

  it("is never drawn in a quiet week", () => {
    const $ = renderPage(quiet());
    expect($("#lead")).toHaveLength(0);
    expect(frontPagePropsFor(quiet())!.lead).toBeNull();
  });
});

// ── This week so far ─────────────────────────────────────────────────────────────────────────────

describe("This week so far (#this-week)", () => {
  it("lists the week's filings but the Lead as rows: the long date it was filed, the title (h3, linked) and the kicker row with its route badge", () => {
    const content = copyOfSample();
    const $ = renderPage(content);
    expect(text($, "#this-week h2")).toBe(pageText("front.thisWeek", "en"));
    const rows = $("#this-week li");
    expect(rows).toHaveLength(1);
    const row = rows.first();
    const f = finding(content, R2_IDS.openWeekNotable);
    expect(row.find("h3 a").attr("href")).toBe(`/findings/${f.id}`);
    expect(row.find("h3").text()).toContain(f.title.en);
    expect(flat(row.find("time").text())).toBe(longDateText("2026-11-02").en);
    expect(row.find("time").attr("datetime")).toBe("2026-11-02");
    const route = findingRoute(f, content.corrections);
    expect(route).not.toBeNull();
    expect(row.text()).toContain(routeBadge(f.rung, route));
    // The Lead is not repeated in the list.
    expect($("#this-week").text()).not.toContain(finding(content, R2_IDS.openWeekLead).title.en);
  });

  it("is headed `front.thisWeekDone` in an issue week and `front.thisWeek` in an open or a days week", () => {
    expect(text(renderPage(upTo("2026-10-31")), "#this-week h2")).toBe(pageText("front.thisWeekDone", "en"));
    expect(text(renderPage(copyOfSample()), "#this-week h2")).toBe(pageText("front.thisWeek", "en"));
    const days = copyOfSample();
    days.issues = [];
    expect(text(renderPage(days), "#this-week h2")).toBe(pageText("front.thisWeek", "en"));
  });

  it("orders the rows by the newest first brief, then significance, then id", () => {
    const content = upTo("2026-10-24");
    const rows = frontPagePropsFor(content)!.thisWeek.map((r) => r.finding.id);
    const firsts = rows.map((id) => finding(content, id).first_brief!);
    expect([...firsts].sort().reverse()).toEqual(firsts);
    // Two filed on one date: the higher significance first, then the lower id.
    const tie = copyOfSample();
    finding(tie, R2_IDS.openWeekNotable).first_brief = "2026-11-04";
    const hum = finding(tie, R2_IDS.nonAiLandmark);
    hum.ai.role = "ai_tool";
    hum.first_brief = "2026-11-04";
    hum.significance = "landmark";
    const order = frontPagePropsFor(tie)!.thisWeek.map((r) => r.finding.id);
    // The Lead is the Landmark; the other two were filed on 2026-11-04 as well, and the Major one is before the Notable one.
    expect(frontPagePropsFor(tie)!.lead!.view.finding.id).toBe(R2_IDS.nonAiLandmark);
    expect(order).toEqual([R2_IDS.openWeekLead, R2_IDS.openWeekNotable]);
    finding(tie, R2_IDS.openWeekNotable).significance = "major";
    // Equal date and significance: the lower id first, in whichever order the loader hands the findings over (the sort is stable, so only a list that
    // arrives with the higher id first can show that the id decides).
    const idOrder = (c: Content) => frontPagePropsFor(c)!.thisWeek.map((r) => r.finding.id);
    expect([R2_IDS.openWeekNotable, R2_IDS.openWeekLead].sort()[0]).toBe(R2_IDS.openWeekNotable);
    expect(idOrder(tie)).toEqual([R2_IDS.openWeekNotable, R2_IDS.openWeekLead]);
    (tie.findings as Finding[]).reverse();
    expect(idOrder(tie)).toEqual([R2_IDS.openWeekNotable, R2_IDS.openWeekLead]);
  });

  it("leaves out a catch-up finding even when its first brief is dated in the week", () => {
    const content = copyOfSample();
    const catchUp = finding(content, R2_IDS.catchUp[0]);
    catchUp.first_brief = "2026-11-03";
    expect(renderPage(content)("#this-week").text()).not.toContain(catchUp.title.en);
    catchUp.catch_up = false;
    expect(renderPage(content)("#this-week").text()).toContain(catchUp.title.en);
  });

  it("says `front.onlyLead` when the week filed nothing but the Lead", () => {
    const content = copyOfSample();
    finding(content, R2_IDS.openWeekNotable).first_brief = "2026-10-20";
    const $ = renderPage(content);
    expect($("#this-week li")).toHaveLength(0);
    expect(text($, "#this-week p")).toBe(pageText("front.onlyLead", "en"));
    // With the other finding back in the week the row returns.
    finding(content, R2_IDS.openWeekNotable).first_brief = "2026-11-02";
    expect(renderPage(content)("#this-week li")).toHaveLength(1);
  });

  it("says `front.onlyLead` when the Lead is a Breaking climb of an earlier finding and the week filed nothing", () => {
    const content = copyOfSample();
    for (const id of [R2_IDS.openWeekNotable, R2_IDS.openWeekLead]) finding(content, id).first_brief = "2026-10-20";
    day(content, "2026-11-04").breaking = R2_IDS.rungChangeOpenWeek;
    const $ = renderPage(content);
    expect(text($, "#lead h2")).toBe(pageText("front.breaking", "en"));
    expect($("#lead article").attr("id")).toBe(R2_IDS.rungChangeOpenWeek);
    expect(text($, "#this-week p")).toBe(pageText("front.onlyLead", "en"));
  });

  it("(a) lists a Landmark with no AI role nowhere: not as a row, not as the Lead", () => {
    const content = copyOfSample();
    expect(finding(content, R2_IDS.nonAiLandmark).ai.role).toBe("none");
    const $ = renderPage(content);
    expect($("#this-week").text()).not.toContain(finding(content, R2_IDS.nonAiLandmark).title.en);
    expect($("#lead").text()).not.toContain(finding(content, R2_IDS.nonAiLandmark).title.en);
    // With an AI role it is the Lead (a Landmark outranks the Major finding).
    finding(content, R2_IDS.nonAiLandmark).ai.role = "ai_tool";
    expect(renderPage(content)("#lead article").attr("id")).toBe(R2_IDS.nonAiLandmark);
  });
});

// ── The quiet line ───────────────────────────────────────────────────────────────────────────────

describe("the quiet line (#quiet)", () => {
  it("says nothing cleared the bar and what was screened, with the clause that a candidate can be counted twice", () => {
    const content = quiet();
    const $ = renderPage(content);
    const week = frontWeek(content)!;
    const screened = screenedThisWeek(content, week);
    expect(screened.ranked).not.toBeNull();
    expect(text($, "#quiet [role=note]")).toBe(quietWeek(week, screened).en);
    expect(text($, "#quiet [role=note]")).toMatch(/^Nothing at Notable or above has been filed since the issue of 31 Oct\./);
    expect(text($, "#quiet [role=note]")).toContain(`Over ${screened.mornings} mornings the run ranked ${screened.ranked} candidates; a candidate can be ranked on more than one morning.`);
    expect(text($, "#quiet h2")).toBe(pageText("front.thisWeek", "en"));
  });

  it("words each kind of week, and drops the second sentence when no status file counts candidates", () => {
    expect(text(renderPage(calm("open")), "#quiet [role=note]")).toContain("has been filed since the issue of 31 Oct.");
    expect(text(renderPage(calm("issue")), "#quiet [role=note]")).toContain("was filed in the week of the issue of 31 Oct.");
    expect(text(renderPage(calm("days")), "#quiet [role=note]")).toContain("has been filed in the 7 days to 4 Nov.");
    const unscreened = calm("open");
    unscreened.status = [];
    expect(text(renderPage(unscreened), "#quiet [role=note]")).toBe("Nothing at Notable or above has been filed since the issue of 31 Oct.");
    // The issue's own week is headed as This week, the others as This week so far.
    expect(text(renderPage(calm("issue")), "#quiet h2")).toBe(pageText("front.thisWeekDone", "en"));
  });

  it("lists the findings filed below Notable under `front.alsoFiled`, as rows", () => {
    const content = quiet();
    const $ = renderPage(content);
    expect(text($, "#quiet .explainer-label")).toBe(pageText("front.alsoFiled", "en"));
    const rows = $("#quiet li");
    expect(rows).toHaveLength(1);
    expect(rows.find("h3 a").attr("href")).toBe(`/findings/${R2_IDS.quietWatch}`);
    expect(flat(rows.find("time").text())).toBe(longDateText("2026-11-03").en);
    // A week that filed nothing has the line alone.
    const none = quiet();
    finding(none, R2_IDS.quietWatch).first_brief = "2026-10-20";
    const $n = renderPage(none);
    expect($n("#quiet li")).toHaveLength(0);
    expect($n("#quiet .explainer-label")).toHaveLength(0);
    expect($n("#quiet [role=note]")).toHaveLength(1);
  });

  it("(a) does not list a Landmark with no AI role under `front.alsoFiled`, and the week stays quiet", () => {
    const content = quiet();
    const landmark = finding(content, R2_IDS.quietWatch);
    landmark.significance = "landmark";
    landmark.ai = { role: "none", confidence: null, systems: [], evidence: [] };
    const $ = renderPage(content);
    expect(blockIds($)).toEqual([...FRONT_ORDER.quiet]);
    expect($("#lead")).toHaveLength(0);
    expect($("#quiet li")).toHaveLength(0);
    expect($("#quiet").text()).not.toContain(landmark.title.en);
    // With an AI role the week turns busy and the Landmark leads.
    landmark.ai.role = "ai_tool";
    const busy = renderPage(content);
    expect(blockIds(busy)).toEqual([...FRONT_ORDER.busy]);
    expect(busy("#lead article").attr("id")).toBe(R2_IDS.quietWatch);
  });
});

// ── The Latest issue ─────────────────────────────────────────────────────────────────────────────

describe("Latest issue (#latest-issue)", () => {
  it("shows the newest issue: its format label, its title (h3, linked), its headline, three developments and the link to read it", () => {
    const content = copyOfSample();
    const published = issue(content, "2026-10-31");
    const $ = renderPage(content);
    const block = $("#latest-issue");
    expect(text($, "#latest-issue h2")).toBe(pageText("front.latestIssue", "en"));
    expect(text($, "#latest-issue .kicker")).toBe(ISSUE_FORMAT_INFO.weekly.en);
    expect(block.find("h3 a").attr("href")).toBe("/issues/2026-10-31");
    expect(flat(block.find("h3").text())).toBe(issueTitle(published).en);
    expect(flat(block.find("p.prose-serif").text())).toBe(splitSentences(published.week.en)[0]);
    expect(block.find("li a").map((_, e) => $(e).attr("href")).get()).toEqual(published.developments.slice(0, 3).map((d) => `/findings/${d.finding_id}`));
    const read = block.find("p > a").last();
    expect(read.attr("href")).toBe("/issues/2026-10-31");
    expect(flat(read.text())).toContain(pageText("front.readIssue", "en"));
  });

  it("lists the first three developments whose findings have an AI role, so a development without one is left out and the fourth moves up", () => {
    const content = copyOfSample();
    const published = issue(content, "2026-10-31");
    expect(published.developments.length).toBeGreaterThanOrEqual(4);
    const [first, , , fourth] = published.developments;
    finding(content, first!.finding_id).ai = { role: "none", confidence: null, systems: [], evidence: [] };
    const links = renderPage(content)("#latest-issue li a").map((_, e) => renderPage(content)(e).attr("href")).get();
    expect(links).toEqual(published.developments.slice(1, 4).map((d) => `/findings/${d.finding_id}`));
    expect(links).toContain(`/findings/${fourth!.finding_id}`);
    expect(links).not.toContain(`/findings/${first!.finding_id}`);
  });

  it("(d) takes its Lead from the first AI-role development in an issue week whose issue ranks a Landmark with no AI role first, and lists that Landmark nowhere in the block", () => {
    const content = upTo("2026-10-24");
    const published = issue(content, "2026-10-24");
    const landmark = finding(content, published.developments[0]!.finding_id);
    landmark.significance = "landmark";
    landmark.ai = { role: "none", confidence: null, systems: [], evidence: [] };
    const $ = renderPage(content);
    expect($("#lead article").attr("id")).toBe(published.developments[1]!.finding_id);
    expect($("#latest-issue").text()).not.toContain(landmark.title.en);
    expect($("#latest-issue li a").map((_, e) => $(e).attr("href")).get()).not.toContain(`/findings/${landmark.id}`);
    expect($("#lead").text()).not.toContain(landmark.title.en);
  });

  it("shows a special issue as the newest, with its own label and title, while the week stays the weekly issue's", () => {
    const content = copyOfSample();
    issue(content, R2_IDS.issues.special).date = "2026-11-03";
    const $ = renderPage(content);
    expect(text($, "#latest-issue .kicker")).toBe(ISSUE_FORMAT_INFO.special.en);
    expect($("#latest-issue h3 a").attr("href")).toBe(`/issues/${R2_IDS.issues.special}`);
    expect(text($, "#latest-issue h3")).toBe("2026 so far");
    expect(frontPagePropsFor(content)!.week).toMatchObject({ kind: "open", from: "2026-11-01" });
  });

  it("prints a development's title as REMOVED_TEXT once a `removed` correction took it, never the stored title", () => {
    const content = copyOfSample();
    const first = issue(content, "2026-10-31").developments[0]!.finding_id;
    const title = finding(content, first).title.en;
    expect(renderPage(content)("#latest-issue").text()).toContain(title);
    remove(content, first, "title");
    const $ = renderPage(content);
    expect($("#latest-issue").text()).not.toContain(title);
    expect($("#latest-issue li a").first().text()).toBe(REMOVED_TEXT.en);
  });

  it("says `front.noIssue` when no issue is loaded", () => {
    const content = copyOfSample();
    content.issues = [];
    const $ = renderPage(content);
    expect(text($, "#latest-issue h2")).toBe(pageText("front.latestIssue", "en"));
    expect(text($, "#latest-issue p")).toBe(pageText("front.noIssue", "en"));
    expect($("#latest-issue a")).toHaveLength(0);
  });
});

// ── On the ladder ────────────────────────────────────────────────────────────────────────────────

describe("On the ladder (#on-the-ladder)", () => {
  it("draws the week's rung changes as rows whose new rung carries its route badge", () => {
    const content = copyOfSample();
    const $ = renderPage(content);
    const rows = $("#on-the-ladder li");
    expect(rows).toHaveLength(1);
    const f = finding(content, R2_IDS.rungChangeOpenWeek);
    expect(rows.find("a").attr("href")).toBe(`/findings/${f.id}`);
    const view = findingViewFor(content, f.id)!;
    expect(flat(rows.text())).toContain(`${RUNG_INFO.checked.en} → ${routeBadge("confirmed", view.route)}`);
    expect(flat(rows.text())).toContain("Confirmed ·");
  });

  it("(c) leaves out the rung change of a finding with no AI role, and draws it with one", () => {
    const content = copyOfSample();
    day(content, "2026-11-04").rung_changes.push(move(R2_IDS.nonAiLandmark, "preprint", "checked", "2026-11-04", "peer_review"));
    const title = finding(content, R2_IDS.nonAiLandmark).title.en;
    expect(renderPage(content)("#on-the-ladder").text()).not.toContain(title);
    expect(renderPage(content)("#on-the-ladder li")).toHaveLength(1);
    finding(content, R2_IDS.nonAiLandmark).ai.role = "ai_tool";
    expect(renderPage(content)("#on-the-ladder").text()).toContain(title);
    expect(renderPage(content)("#on-the-ladder li")).toHaveLength(2);
  });

  it("shows at most 10, newest edition first, and says `andMore(n)` of the rest, linked to the archive", () => {
    const content = copyOfSample();
    const ids = ["chem-2026-0158", "phys-2026-0160", "phys-2026-0157", "earth-2026-0156", "math-2026-0153", "soc-2026-0155", "chem-2026-0142", "bio-2026-0143", "soc-2026-0144", "phys-2026-0147"];
    for (const id of ids) day(content, "2026-11-04").rung_changes.push(move(id, "preprint", "checked", "2026-11-04"));
    day(content, "2026-11-04").rung_changes.push(move("hum-2026-0148", "preprint", "checked", "2026-11-04"), move("math-2026-0132", "preprint", "checked", "2026-11-04"));
    const props = frontPagePropsFor(content)!;
    expect(props.moves.changes).toHaveLength(FRONT_LIST_MAX);
    expect(props.moves.more).toBe(3);
    const $ = renderPage(content);
    expect($("#on-the-ladder li")).toHaveLength(10);
    // The 2026-11-04 changes are the first ten; the 2026-11-03 change is past the cut.
    expect($("#on-the-ladder").text()).not.toContain(finding(content, R2_IDS.rungChangeOpenWeek).title.en);
    const more = $("#on-the-ladder > a, #on-the-ladder p a").last();
    expect(more.attr("href")).toBe("/archive");
    // The visible words are `andMore(3)`; a visually hidden tail completes the link's name (front.allMoves).
    const visible = more.clone();
    visible.find(".sr-only").remove();
    expect(flat(visible.text())).toBe(andMore(3).en);
    expect(flat(more.text())).toBe(`${andMore(3).en} ${pageText("front.allMoves", "en")}`);
    // With ten or fewer there is no such link.
    expect(renderPage(copyOfSample())("#on-the-ladder a[href='/archive']")).toHaveLength(0);
  });

  it("says `front.noMoves` when the week had none", () => {
    const $ = renderPage(quiet());
    expect($("#on-the-ladder li")).toHaveLength(0);
    expect(text($, "#on-the-ladder p")).toBe(pageText("front.noMoves", "en"));
    expect(text($, "#on-the-ladder h2")).toBe(pageText("front.onTheLadder", "en"));
  });
});

// ── Big claims waiting ───────────────────────────────────────────────────────────────────────────

describe("Big claims waiting (#big-claims)", () => {
  it("shows the intro, then each waiting claim: how long it has waited, its title, its kicker row and what would settle it", () => {
    const content = copyOfSample();
    const claim = finding(content, R2_IDS.waitingBigClaim);
    const $ = renderPage(content);
    expect(text($, "#big-claims h2")).toBe(pageText("front.bigClaims", "en"));
    expect(text($, "#big-claims > p, #big-claims section > p")).toBe(pageText("front.bigClaimsIntro", "en"));
    const rows = $("#big-claims li");
    expect(rows).toHaveLength(1);
    expect(flat(rows.find(".kicker").text())).toBe(waitingSince(claim.first_published).en);
    expect(rows.find("h3 a").attr("href")).toBe(`/findings/${claim.id}`);
    expect(flat(rows.text())).toContain(`${pageText("front.bigIfLabel", "en")} ${claim.big_if_holds!.en}`);
    // The claim that climbed is not here, though its file keeps the sentence.
    expect($("#big-claims").text()).not.toContain(finding(content, R2_IDS.climbedBigClaim).title.en);
  });

  it("prints REMOVED_TEXT for a sentence a `removed` correction took, and drops a claim that reached Checked", () => {
    const content = copyOfSample();
    const sentence = finding(content, R2_IDS.waitingBigClaim).big_if_holds!.en;
    remove(content, R2_IDS.waitingBigClaim, "big_if_holds");
    const $ = renderPage(content);
    expect($("#big-claims").text()).not.toContain(sentence);
    expect($("#big-claims li").text()).toContain(REMOVED_TEXT.en);
    const climbed = copyOfSample();
    finding(climbed, R2_IDS.waitingBigClaim).rung = "checked";
    expect(text(renderPage(climbed), "#big-claims li, #big-claims p:last-of-type")).toBe(pageText("front.noClaims", "en"));
  });

  it("shows at most 10 and says `andMore(n)` of the rest", () => {
    const content = copyOfSample();
    let n = 0;
    for (const f of content.findings) {
      if (f.id === R2_IDS.waitingBigClaim || f.catch_up || n >= 11) continue;
      f.rung = "preprint";
      f.big_if_holds = { en: "A made-up sentence.", zh: null };
      n += 1;
    }
    const $ = renderPage(content);
    expect($("#big-claims li")).toHaveLength(10);
    expect($("#big-claims").text()).toContain(andMore(n + 1 - 10).en);
  });

  it("keeps its heading, intro and empty line when nothing waits", () => {
    const content = copyOfSample();
    finding(content, R2_IDS.waitingBigClaim).big_if_holds = null;
    const $ = renderPage(content);
    expect($("#big-claims li")).toHaveLength(0);
    expect($("#big-claims").text()).toContain(pageText("front.bigClaimsIntro", "en"));
    expect($("#big-claims").text()).toContain(pageText("front.noClaims", "en"));
  });
});

// ── Trends ───────────────────────────────────────────────────────────────────────────────────────

describe("Trends (#trends)", () => {
  const blockOf = (content: Content): { $: CheerioAPI; scope: ReturnType<CheerioAPI> } => {
    const $ = renderPage(content);
    return { $, scope: $("#trends") };
  };

  it("wraps the trend block of the newest metrics file, unchanged", () => {
    const content = copyOfSample();
    const { scope } = blockOf(content);
    const data = chartDataFor(content, null);
    expect(data!.metrics.date).toBe(R2_IDS.newestMetrics);
    const block = dom(createElement(TrendBlock, { data, lang: "en" }))("[data-trend-block]");
    expect(flat(scope.find("[data-trend-block]").html()!)).toBe(flat(block.html()!));
  });

  it("draws `trend.paceMeans`, check speed's line then `trend.checkSpeedMeans`, and the counters with their sentences, and not Pace A's stored sentence again", () => {
    const content = copyOfSample();
    const { scope } = blockOf(content);
    const metrics = newestMetrics(content)!;
    const speed = metrics.check_speed!;
    const body = flat(scope.text());
    const paceMeans = body.indexOf(pageText("trend.paceMeans", "en"));
    const line = checkSpeedLine(speed.overall, speed.waiting, speed.overall.at_first_record, checkSpeedSince(speed, metrics.rules_v05_from));
    const speedLine = body.indexOf(say(line, "en"));
    const speedMeans = body.indexOf(pageText("trend.checkSpeedMeans", "en"));
    expect([paceMeans, speedLine, speedMeans].every((i) => i >= 0)).toBe(true);
    // The masthead holds the stored Pace sentence on every page, so the block does not print it a second time (SPEC §0.4 row 731).
    expect(body).not.toContain(metrics.pace.sentence.en);
    expect(paceMeans).toBeLessThan(speedLine);
    expect(speedLine).toBeLessThan(speedMeans);
    for (const id of ["mathlib_theorems", "ai_drugs", "pdb_structures", "ai_retractions", "full_bibles", "ancient_texts_ai"]) {
      expect(scope.find(`li[data-counter=${id}]`).text(), id).toContain(pageText(`trend.counter.${id}` as never, "en"));
    }
    expect(scope.find("li[data-counter=erdos_ai]")).toHaveLength(0);
    expect(scope.find("[data-counter=erdos_ai]")).toHaveLength(0);
  });

  it("prints the dated note once, under check speed, for a file with `rules_v05_from`", () => {
    const content = copyOfSample();
    const { scope } = blockOf(content);
    expect(newestMetrics(content)!.rules_v05_from).toBeTruthy();
    expect(scope.find("[data-rules-note]")).toHaveLength(1);
    expect(scope.find("[data-trend=check-speed] [data-rules-note]")).toHaveLength(1);
  });

  it("leaves out check speed, its meaning and the dated note for a file without them, and keeps the Pace and the counters", () => {
    const content = quiet();
    expect(newestMetrics(content)!.check_speed).toBeUndefined();
    const { scope } = blockOf(content);
    expect(scope.find("[data-trend=check-speed]")).toHaveLength(0);
    expect(scope.find("[data-rules-note]")).toHaveLength(0);
    expect(scope.text()).not.toContain(pageText("trend.checkSpeedMeans", "en"));
    expect(scope.find("[data-trend=pace]")).toHaveLength(1);
    expect(scope.text()).toContain(pageText("trend.paceMeans", "en"));
    expect(scope.find("li[data-counter]").length).toBeGreaterThan(3);
  });

  it("prints the dated note only for a file that holds `rules_v05_from`, whatever else the file holds", () => {
    const content = copyOfSample();
    delete (newestMetrics(content) as { rules_v05_from?: string }).rules_v05_from;
    const { scope } = blockOf(content);
    expect(scope.find("[data-rules-note]")).toHaveLength(0);
    expect(scope.find("[data-trend=check-speed]")).toHaveLength(1);
  });

  it("drops `trend.paceMeans` when the Pace is missing, and keeps check speed and the counters", () => {
    const content = copyOfSample();
    (newestMetrics(content) as { status: string }).status = "missing";
    const { scope } = blockOf(content);
    expect(scope.find("[data-trend=pace]")).toHaveLength(0);
    expect(scope.text()).not.toContain(pageText("trend.paceMeans", "en"));
    expect(scope.find("[data-trend=check-speed]")).toHaveLength(1);
    expect(scope.find("li[data-counter]").length).toBeGreaterThan(3);
  });

  it("adds the newest weekly issue's trend note under `front.issueTrend`, linked to the issue's #trend, and the link `front.toTrends`", () => {
    const content = copyOfSample();
    const { scope } = blockOf(content);
    const note = scope.find("[data-issue-trend]");
    expect(note).toHaveLength(1);
    expect(note.find("a").attr("href")).toBe("/issues/2026-10-31#trend");
    expect(flat(note.find("a").text())).toBe(pageText("front.issueTrend", "en"));
    expect(flat(note.find("p").text())).toBe(issue(content, "2026-10-31").trend.text.en);
    const to = scope.find("a[href='/trends']");
    expect(to).toHaveLength(1);
    expect(flat(to.text())).toContain(pageText("front.toTrends", "en"));
    // A special issue newer than the weekly one gives no note: the note is the weekly issue's.
    issue(content, R2_IDS.issues.special).date = "2026-11-03";
    issue(content, R2_IDS.issues.special).trend.text = { en: "A special note.", zh: null };
    expect(blockOf(content).scope.text()).not.toContain("A special note.");
    // With no weekly issue there is no note, and the link stays.
    content.issues = content.issues.filter((i) => i.format === "special");
    const bare = blockOf(content).scope;
    expect(bare.find("[data-issue-trend]")).toHaveLength(0);
    expect(bare.find("a[href='/trends']")).toHaveLength(1);
  });

  it("is `empty.trends` with the link when no metrics file is loaded", () => {
    const content = copyOfSample();
    content.metrics = [];
    const { scope } = blockOf(content);
    expect(scope.find("[data-trend-block]")).toHaveLength(0);
    expect(scope.text()).toContain(pageText("empty.trends", "en"));
    expect(scope.find("a[href='/trends']")).toHaveLength(1);
  });
});

// ── Learn something ──────────────────────────────────────────────────────────────────────────────

describe("Learn something (#learn)", () => {
  it("shows the piece the newest weekly issue names, as the Learn card, then `front.moreLearn` linked to /learn", () => {
    const content = copyOfSample();
    const piece = content.learn.find((p) => p.id === R2_IDS.learn.byIssue["2026-10-31"])!;
    expect(frontLearn(content)!.id).toBe(piece.id);
    const $ = renderPage(content);
    expect(text($, "#learn h2")).toBe(pageText("front.learn", "en"));
    expect(text($, "#learn .kicker")).toBe(LEARN_KIND_INFO[piece.kind].en);
    expect($("#learn h3 a").attr("href")).toBe(`/learn/${piece.id}`);
    expect(text($, "#learn h3")).toBe(piece.title.en);
    expect(flat($("#learn article p").last().text())).toBe(splitSentences(piece.text.en)[0]);
    const more = $("#learn a[href='/learn']");
    expect(more).toHaveLength(1);
    expect(flat(more.text())).toContain(pageText("front.moreLearn", "en"));
  });

  it("follows the issue: another issue's piece shows when that issue is the newest", () => {
    const $ = renderPage(upTo("2026-10-24"));
    expect($("#learn h3 a").attr("href")).toBe(`/learn/${R2_IDS.learn.byIssue["2026-10-24"]}`);
  });

  it("shows the rotation's piece with no weekly issue, and `empty.learn` with no piece", () => {
    const content = copyOfSample();
    content.issues = content.issues.filter((i) => i.format === "special");
    const piece = frontLearn(content)!;
    // The special issue names malaria; 2026-11-04 is two Saturdays on, so the rotation has moved to the second piece.
    expect(renderPage(content)("#learn h3 a").attr("href")).toBe(`/learn/${piece.id}`);
    content.learn = [];
    const $ = renderPage(content);
    expect($("#learn a")).toHaveLength(0);
    expect(text($, "#learn p")).toBe(pageText("empty.learn", "en"));
  });
});

// ── The claimant on a row ────────────────────────────────────────────────────────────────────────

describe("the AI chip's claimant on a front row (`claimed by <maker>`)", () => {
  /** A row of a block, by its finding's id. */
  const rowOf = ($: CheerioAPI, block: string, id: string) => $(`#${block} li`).filter((_, e) => $(e).find("h3 a").attr("href") === `/findings/${id}`);
  /** One sample row of each block that lists findings as rows, and the maker of its first system (written out, not read from the finding). */
  const ROWS = [
    { block: "this-week", id: R2_IDS.openWeekNotable, maker: "Tamarind Materials Lab" },
    { block: "landmarks", id: "chem-2026-0137", maker: "Tamarind Chemistry Lab" },
  ] as const;

  it.each(ROWS)("prints `claimed by <maker>` on the row of $id in #$block, and carries the maker in its props", ({ block, id, maker }) => {
    const content = copyOfSample();
    expect(finding(content, id).ai.confidence).toBe("claimed");
    const $ = renderPage(content);
    const row = rowOf($, block, id);
    expect(row).toHaveLength(1);
    expect(flat(row.text())).toContain(`claimed by ${maker}`);
    const props = frontPagePropsFor(content)!;
    const data = (block === "this-week" ? props.thisWeek : props.landmarks).find((r) => r.finding.id === id)!;
    expect(data.maker).toBe(maker);
  });

  it.each(ROWS.flatMap((r) => (["ai.systems.0.maker", "ai.systems.0.name"] as const).map((path) => ({ ...r, path }))))(
    "leaves no `claimed by` and no maker on the row of $id in #$block once a removed correction took $path",
    ({ block, id, maker, path }) => {
      const content = copyOfSample();
      remove(content, id, path);
      const $ = renderPage(content);
      const row = rowOf($, block, id);
      expect(row).toHaveLength(1);
      expect(flat(row.text())).not.toContain("claimed by");
      expect(flat(row.text())).not.toContain(maker);
      const props = frontPagePropsFor(content)!;
      expect((block === "this-week" ? props.thisWeek : props.landmarks).find((r) => r.finding.id === id)!.maker).toBeNull();
      // The other block's row, of another finding, still names its maker: the correction is that finding's own.
      const other = ROWS.find((r) => r.id !== id)!;
      expect(flat(rowOf($, other.block, other.id).text())).toContain(`claimed by ${other.maker}`);
    },
  );
});

// ── AI landmarks ─────────────────────────────────────────────────────────────────────────────────

describe("AI landmarks (#landmarks)", () => {
  it("lists the AI Landmarks as rows with the year of first publication, then `front.toLedger` linked to /ledger", () => {
    const content = copyOfSample();
    const $ = renderPage(content);
    expect(text($, "#landmarks h2")).toBe(pageText("front.landmarks", "en"));
    const rows = $("#landmarks li");
    expect(rows.map((_, e) => $(e).find("h3 a").attr("href")).get()).toEqual(["/findings/hum-2026-0148", "/findings/chem-2026-0137"]);
    expect(rows.map((_, e) => flat($(e).find(".kicker").text())).get()).toEqual(["2026", "2026"]);
    // Each row carries the kicker row's badges, the route with the rung.
    const first = finding(content, "hum-2026-0148");
    expect(rows.first().text()).toContain(routeBadge(first.rung, findingRoute(first, content.corrections)));
    const to = $("#landmarks a[href='/ledger']");
    expect(flat(to.text())).toContain(pageText("front.toLedger", "en"));
    // A Landmark made without AI stays in the Ledger.
    expect($("#landmarks").text()).not.toContain(finding(content, R2_IDS.nonAiLandmark).title.en);
  });

  it("shows at most 5, newest first", () => {
    const content = copyOfSample();
    let years = 0;
    for (const f of content.findings) {
      if (f.catch_up || f.significance === "landmark" || years >= 6) continue;
      f.significance = "landmark";
      f.rung = "checked";
      if (f.ai.role === "none") f.ai.role = "ai_tool";
      years += 1;
    }
    const props = frontPagePropsFor(content)!;
    expect(props.landmarks).toHaveLength(FRONT_LANDMARKS_MAX);
    const dates = props.landmarks.map((r) => r.finding.first_published);
    expect([...dates].sort().reverse()).toEqual(dates);
    expect(renderPage(content)("#landmarks li")).toHaveLength(5);
  });

  it("says `front.noLandmarks` and keeps the link to the Ledger when there is none", () => {
    const content = copyOfSample();
    for (const f of content.findings) f.significance = f.significance === "landmark" ? "major" : f.significance;
    const $ = renderPage(content);
    expect($("#landmarks li")).toHaveLength(0);
    expect(text($, "#landmarks p")).toBe(pageText("front.noLandmarks", "en"));
    expect($("#landmarks a[href='/ledger']")).toHaveLength(1);
  });
});

// ── Every block's empty line ─────────────────────────────────────────────────────────────────────

describe("every block keeps its heading and its empty line", () => {
  it("draws the quiet order with each empty line when a day file is all that is loaded", () => {
    const content = quiet();
    content.findings = [];
    content.issues = [];
    content.learn = [];
    content.metrics = [];
    content.corrections = [];
    const $ = renderPage(content);
    expect(blockIds($)).toEqual([...FRONT_ORDER.quiet]);
    const heading = (id: string): string => text($, `#${id} h2`);
    expect(heading("learn")).toBe(pageText("front.learn", "en"));
    expect($("#quiet [role=note]")).toHaveLength(1);
    expect($("#learn").text()).toContain(pageText("empty.learn", "en"));
    expect($("#trends").text()).toContain(pageText("empty.trends", "en"));
    expect($("#big-claims").text()).toContain(pageText("front.noClaims", "en"));
    expect($("#latest-issue").text()).toContain(pageText("front.noIssue", "en"));
    expect($("#on-the-ladder").text()).toContain(pageText("front.noMoves", "en"));
    expect($("#landmarks").text()).toContain(pageText("front.noLandmarks", "en"));
    expect($("section h2")).toHaveLength(FRONT_ORDER.quiet.length);
  });

  it("draws the busy order with its own empty lines: only the Lead filed, and a week with nothing to put on the ladder", () => {
    const content = copyOfSample();
    finding(content, R2_IDS.openWeekNotable).first_brief = "2026-10-20";
    day(content, "2026-11-03").rung_changes = [];
    const $ = renderPage(content);
    expect(blockIds($)).toEqual([...FRONT_ORDER.busy]);
    expect($("#this-week").text()).toContain(pageText("front.onlyLead", "en"));
    expect($("#on-the-ladder").text()).toContain(pageText("front.noMoves", "en"));
    expect($("#lead article")).toHaveLength(1);
  });
});

// ── Corrected words ──────────────────────────────────────────────────────────────────────────────

describe("corrected words", () => {
  it("prints REMOVED_TEXT for a `removed` title wherever the page prints a finding's title, and never the stored words", () => {
    const content = copyOfSample();
    const $before = renderPage(content);
    const watched = [R2_IDS.openWeekLead, R2_IDS.openWeekNotable, R2_IDS.waitingBigClaim, "hum-2026-0148", R2_IDS.rungChangeOpenWeek];
    const titles = watched.map((id) => finding(content, id).title.en);
    for (const title of titles) expect($before("main, body").text()).toContain(title);
    for (const id of watched) remove(content, id, "title");
    const markup = html(createElement(FrontPage, { props: frontPagePropsFor(content), lang: "en" }));
    for (const title of titles) expect(markup).not.toContain(title);
    expect(markup).toContain(REMOVED_TEXT.en);
  });
});

// ── Metadata ─────────────────────────────────────────────────────────────────────────────────────

describe("route /", () => {
  it("sets the title `front.title`, the Lead's first sentence as the description and the newest issue's card as the image", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    const content = copyOfSample();
    const meta = todayRoute.generateMetadata();
    expect(meta.title).toEqual({ absolute: `${pageText("front.title", "en")} · Unveiling Tracker` });
    expect(meta.description).toBe(splitSentences(finding(content, R2_IDS.openWeekLead).explainer.found.en)[0]);
    expect(meta.openGraph).toMatchObject({ url: "/", type: "website", images: [{ url: issueImage({ id: "2026-10-31" }) }] });
    expect(meta).not.toHaveProperty("alternates");
    expect(meta).not.toHaveProperty("other");
  });

  it("describes a quiet week by the newest issue's first sentence", () => {
    setSiteEnv({ dir: SITE_QUIET_CONTENT_DIR });
    const content = quiet();
    expect(todayRoute.generateMetadata().description).toBe(splitSentences(issue(content, "2026-10-31").week.en)[0]);
  });

  it("falls back to the tagline when the Lead's sentence was removed and the week has no issue, and the image to the newest edition's card", () => {
    const content = copyOfSample();
    content.issues = [];
    remove(content, R2_IDS.openWeekLead, "explainer.found");
    const meta = frontMetadata(content, frontPagePropsFor(content));
    expect(meta.description).toBe(SITE_TAGLINE.en);
    expect(meta.openGraph).toMatchObject({ images: [{ url: briefImage({ date: R2_IDS.newestDate }) }] });
    expect(fallbackImage(content)).toBe(briefImage({ date: R2_IDS.newestDate }));
  });

  it("has no image when nothing is loaded, and the tagline and `front.title` as its words", () => {
    setSiteEnv({ dir: EMPTY_CONTENT_DIR });
    const meta = todayRoute.generateMetadata();
    expect(meta.title).toEqual({ absolute: `${pageText("front.title", "en")} · Unveiling Tracker` });
    expect(meta.description).toBe(SITE_TAGLINE.en);
    expect(meta.openGraph).not.toHaveProperty("images");
  });

  it("describes an issue-only site by the issue's first sentence and the issue's card", () => {
    const content = copyOfSample();
    content.briefs = [];
    content.findings = [];
    const meta = frontMetadata(content, frontPagePropsFor(content));
    expect(meta.description).toBe(splitSentences(issuesNewestFirst(content)[0]!.week.en)[0]);
    expect(meta.openGraph).toMatchObject({ images: [{ url: issueImage({ id: "2026-10-31" }) }] });
  });
});

// ── Links, client components and the stale banner's host ─────────────────────────────────────────

describe("the page's links and client components", () => {
  const NAMED_LEADING: Record<string, number> = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 };
  /**
   * The line a link sits in, in px: the nearest block's font size (`text-[Npx]`, else the body's 15) and leading (`leading-[Npx]`, `leading-[N]`, a named leading,
   * else the body's 1.6), each from the first element up that sets it; null for a link with its own 44 px box (`.tap`). A reduced form of the helper of
   * tests/site.test.tsx, which reads every page of the sample; this one reads the front page's classes only.
   */
  function lineOf($: CheerioAPI, a: Parameters<CheerioAPI>[0]): number | null {
    if (($(a).attr("class") ?? "").split(/\s+/).includes("tap")) return null;
    let size: number | null = null;
    let leading: string | null = null;
    for (let at = $(a).parent(); at.length > 0 && !at.is("body"); at = at.parent()) {
      const classes = (at.attr("class") ?? "").split(/\s+/);
      if (classes.includes("tap")) return null;
      for (const c of classes) {
        const px = /^text-\[(\d+(?:\.\d+)?)px\]$/.exec(c)?.[1];
        if (px !== undefined && size === null) size = Number(px);
        const lead = /^leading-\[([\d.]+(?:px)?)\]$/.exec(c)?.[1] ?? (c.startsWith("leading-") && c.slice(8) in NAMED_LEADING ? String(NAMED_LEADING[c.slice(8)]) : undefined);
        if (lead !== undefined && leading === null) leading = lead;
        if (c === "prose-serif" && size === null) size = 17;
        if (c === "prose-serif" && leading === null) leading = "1.55";
      }
    }
    const fontPx = size ?? 15;
    return leading === null ? fontPx * 1.6 : leading.endsWith("px") ? Number(leading.slice(0, -2)) : Number(leading) * fontPx;
  }

  it.each([["busy", copyOfSample], ["quiet", quiet]] as const)("gives every link of the %s page a 24 px line or its own 44 px box", (_, make) => {
    const $ = renderPage(make());
    const links = $("a").toArray();
    expect(links.length).toBeGreaterThan(10);
    const short = links.filter((a) => (lineOf($, a) ?? 24) < 24).map((a) => `${lineOf($, a)} ${$(a).attr("href")} ${$(a).text().slice(0, 30)}`);
    expect(short).toEqual([]);
  });

  it("measures the helper itself: a 13 px line at 1.6 is short, a 24 px line and a 44 px box are enough", () => {
    const $ = dom(createElement("div", null,
      createElement("p", { className: "text-[13px] leading-[1.6]" }, createElement("a", { href: "/a" }, "a")),
      createElement("p", { className: "text-[13px] leading-[24px]" }, createElement("a", { href: "/b" }, "b")),
      createElement("p", { className: "text-[13px]" }, createElement("a", { href: "/c", className: "tap" }, "c")),
    ));
    expect($("a").map((_, a) => lineOf($, a)).get().map((n) => (n === null ? null : Math.round(n * 100) / 100))).toEqual([20.8, 24]);
  });

  it("links to the site's own pages from the blocks, and outside only from the Lead (its sources and the report form) and the trend block", () => {
    const $ = renderPage(copyOfSample());
    const hrefs = $("section a").map((_, a) => $(a).attr("href")!).get();
    const outside = hrefs.filter((h) => !h.startsWith("/"));
    // The Lead's story links the sources of Go deeper and the report form; every other block is local.
    $("section a").each((_, a) => {
      const href = $(a).attr("href")!;
      if (!href.startsWith("/")) expect($(a).closest("#lead, #trends").length, href).toBe(1);
    });
    // The busy sample has an outside link to check (the report form of the Lead), so the loop above is not vacuous.
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((h) => h.startsWith("https://"))).toBe(true);
  });

  it("imports no client component but StaleBanner: no file of the front page is a client file, and only FrontPage names the banner", () => {
    const files = sourceFiles("components/front");
    expect(files.length).toBeGreaterThanOrEqual(12);
    for (const [name, source] of [...files, ["app/(en)/page.tsx", fs.readFileSync(repoPath("app/(en)/page.tsx"), "utf8")], ["components/pages/FrontPage.tsx", fs.readFileSync(repoPath("components/pages/FrontPage.tsx"), "utf8")]]) {
      expect(source, name).not.toMatch(/^"use client"/m);
      expect(source, name).not.toMatch(/components\/layout\/TabBar/);
    }
    const banner = [...files].filter(([, source]) => /layout\/StaleBanner/.test(source!)).map(([name]) => name);
    expect(banner).toEqual([]);
    expect(fs.readFileSync(repoPath("components/pages/FrontPage.tsx"), "utf8")).toMatch(/import \{ StaleBanner \} from "@\/components\/layout\/StaleBanner"/);
  });

  it("is the one page that draws the banner besides the newest edition: the route's markup holds it once", () => {
    setSiteEnv({ dir: SITE_CONTENT_DIR });
    expect(dom(TodayRoute())("[data-stub=StaleBanner]")).toHaveLength(1);
  });
});

// ── The props ────────────────────────────────────────────────────────────────────────────────────

describe("the props", () => {
  it("builds the same lists the selectors give, cut to the lengths the blocks show", () => {
    const content = copyOfSample();
    const props = frontPagePropsFor(content)!;
    expect(props.lang).toBe("en");
    expect(props.week).toEqual(frontWeek(content));
    expect(props.alsoFiled).toEqual([]);
    expect(props.lead!.depth).toBe("item");
    expect(props.lead!.update).toBeNull();
    expect(props.thisWeek.map((r) => r.finding.id)).toEqual([R2_IDS.openWeekNotable]);
    expect(props.latest!.developments.length).toBeLessThanOrEqual(3);
    expect(props.trend.data!.metrics.date).toBe(R2_IDS.newestMetrics);
    expect(props.trend.issue!.id).toBe("2026-10-31");
    // A row's route is the finding's own, read from the stored entry.
    const row = props.thisWeek[0]!;
    expect(row.route).toBe(findingRoute(finding(content, row.finding.id), content.corrections));
  });

  it("reads no clock: the same content gives the same props twice", () => {
    expect(frontPagePropsFor(copyOfSample())).toEqual(frontPagePropsFor(copyOfSample()));
  });

  it("never changes the content it is given", () => {
    const content = copyOfSample();
    const before = JSON.stringify(content);
    frontPagePropsFor(content);
    expect(JSON.stringify(content)).toBe(before);
  });
});

