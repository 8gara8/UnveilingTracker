// The fixes of R2's review (the confirmed findings of the eight lenses): one case or more for each, in one file so that no other test file is touched.
// Route badges read from the stored finding in every list; a day file's description and the feed's titles skip a finding the loader left out; a special
// issue's last section is not "this week"; the released list honours removed addresses and refuses blocked ones; the Learn page's other findings have their
// own heading; the issue pager, the "and N more" link and the check speed table's region have names of their own; a speed cell with no case is too few.
//
// New for this project.
import { createElement } from "react";
import type { CheerioAPI } from "cheerio";
import { describe, expect, it } from "vitest";
import { OnTheLadder } from "@/components/front/OnTheLadder";
import { frontPagePropsFor } from "@/components/front/props";
import { CheckSpeedTable } from "@/components/charts/CheckSpeedTable";
import { chartDataFor } from "@/components/charts/props";
import { findingViewFor } from "@/components/finding/props";
import { ReleasedList, releasedShown } from "@/components/finding/page-lines";
import { findingMetaText, rungBadge } from "@/components/finding/text";
import { IssueView } from "@/components/issue/IssueView";
import { issuePropsFor } from "@/components/issue/props";
import { learnPropsFor } from "@/components/learn/props";
import { DidntHoldUpPage } from "@/components/pages/DidntHoldUpPage";
import { dayFileFirst } from "@/components/pages/edition-meta";
import { FindingList } from "@/components/pages/FindingList";
import { FindingPage } from "@/components/pages/FindingPage";
import { LearnPage } from "@/components/pages/LearnPage";
import { LedgerPage } from "@/components/pages/LedgerPage";
import { feedXml } from "@/components/pages/feed";
import { PAGE_TEXT_KEYS, andMore, pageText } from "@/lib/page-text";
import { SpeedCell } from "@/lib/schema/metrics";
import { isDayFile, type DayFile } from "@/lib/schema/brief";
import type { Correction } from "@/lib/schema/misc";
import { REMOVED_TEXT } from "@/lib/vocab";
import { normalizeUrl } from "@/lib/urls";
import { R2_IDS } from "@/fixtures/src/site-r2";
import { copyOfSample } from "@/tests/helpers/chat-world";
import { dom, html } from "@/tests/helpers/site-render";

const flat = (s: string): string => s.replace(/\s+/g, " ").trim();
const dayFiles = (content: ReturnType<typeof copyOfSample>): DayFile[] => content.briefs.filter(isDayFile);

/** A `kind` correction of `id` dated `date`, to `to`, for the filing rule. */
function kindCorrection(id: string, date: string, from: string, to: string): Correction {
  const base = copyOfSample().corrections[0]!;
  return {
    ...base, id: "C-9001", date, finding_id: id, edition_date: null, term_id: null, issue_id: null, learn_id: null, type: "correction", path: "kind",
    before: { en: from, zh: null }, after: { en: to, zh: null }, source_url: null, trigger: base.trigger, report_id: null,
  } as Correction;
}

describe("route badges read the stored finding in every list (finding 0)", () => {
  const RECORD = R2_IDS.routes.record;

  /** The sample with the record finding's entry stored as a legacy entry (no `route` key), and a later correction that refiles it as a result. */
  function refiledLater() {
    const content = copyOfSample();
    const finding = content.findings.find((f) => f.id === RECORD)!;
    delete (finding.rung_history[0] as { route?: unknown }).route;
    (content.corrections as Correction[]).push(kindCorrection(RECORD, "2026-10-20", "setback", "result"));
    return content;
  }

  it("the Ledger row has the badge the finding's own page has (publisher's record), though the filed copy is a result", () => {
    const content = refiledLater();
    const view = findingViewFor(content, RECORD)!;
    expect(view.route).toBe("record");
    const row = dom(createElement(LedgerPage, { content, lang: "en" }))(`a[href='/findings/${RECORD}']`).closest("li");
    expect(flat(row.text())).toContain(rungBadge("checked", "record", "en"));
  });

  it("FindingList reads the route from the stored copy it is given, and from the finding itself when it is given none", () => {
    const content = refiledLater();
    const filed = findingViewFor(content, RECORD)!.finding;
    expect(filed.kind).toBe("result");
    const stored = content.findings.filter((f) => f.id === RECORD);
    const withStored = dom(createElement(FindingList, { findings: [filed], corrections: content.corrections, stored, lang: "en" }));
    expect(flat(withStored.root().text())).toContain(rungBadge("checked", "record", "en"));
    const without = dom(createElement(FindingList, { findings: [filed], corrections: content.corrections, lang: "en" }));
    expect(flat(without.root().text())).not.toContain(rungBadge("checked", "record", "en"));
  });

  it("What didn't hold up reads the history's routes from the stored finding", () => {
    const content = copyOfSample();
    const id = R2_IDS.fell;
    const finding = content.findings.find((f) => f.id === id)!;
    // The first entry cites the notice and has no stored route; a correction after it refiles the finding as a setback.
    const first = finding.rung_history[0] as { route?: unknown; source_id: string };
    delete first.route;
    first.source_id = finding.sources.find((s) => s.kind === "notice")!.id;
    (content.corrections as Correction[]).push(kindCorrection(id, "2026-11-01", "result", "setback"));
    expect(findingViewFor(content, id)!.routes[0]).toBeNull();
    const text = flat(dom(createElement(DidntHoldUpPage, { content, lang: "en" }))(`#${id}`).text());
    expect(text).not.toContain(rungBadge("checked", "record", "en"));
  });
});

describe("a day file's description reads the first item the loader kept (finding 1)", () => {
  it("falls through an unloaded Breaking finding to the first loaded item", () => {
    const content = copyOfSample();
    const day = dayFiles(content).find((d) => d.items.length > 0)!;
    const loaded = day.items[0]!.finding_id;
    day.breaking = "bio-2099-9999";
    const view = findingMetaText({ finding: content.findings.find((f) => f.id === loaded)!, removedPaths: [] });
    expect(view.first).not.toBeNull();
    expect(dayFileFirst(content, day)).toBe(view.first);
    expect(dayFileFirst(content, day)).not.toBe(day.note?.en ?? null);
  });
});

describe("the feed names three loaded titles, then 'and N more' (finding 20)", () => {
  it("skips an unloaded finding among the first three and still counts every filed finding", () => {
    const content = copyOfSample();
    const day = dayFiles(content).find((d) => d.items.length > 0)!;
    day.breaking = null;
    const ids = content.findings.map((f) => f.id).slice(0, 4);
    const template = day.items[0]!;
    day.items = ["bio-2099-9999", ...ids].map((finding_id) => ({ ...structuredClone(template), finding_id }));
    expect(day.items).toHaveLength(5);
    const xml = feedXml(
      { briefs: [day], issues: [], findings: content.findings, corrections: content.corrections },
      "https://made-up.example", "Name", "Tagline",
    );
    const title = (id: string): string => content.findings.find((f) => f.id === id)!.title.en;
    expect(xml).toContain(`${title(ids[0]!)}; ${title(ids[1]!)}; ${title(ids[2]!)}; ${andMore(2).en}`);
    expect(xml).not.toContain(title(ids[3]!));
  });
});

describe("a special issue's last section is not 'this week' (finding 2)", () => {
  const heading = (id: string): string => {
    const content = copyOfSample();
    const props = issuePropsFor(content, id, "en", () => {})!;
    return flat(dom(createElement(IssueView, { ...props, lang: "en" }))("#didnt-hold h2").first().text());
  };

  it("headed 'What didn't hold up' for the special issue and 'this week' for a weekly one", () => {
    expect(heading(R2_IDS.issues.special)).toBe(pageText("issue.didntHold", "en"));
    expect(heading(R2_IDS.issues.special)).toBe("What didn't hold up");
    expect(heading(R2_IDS.issues.weekly[1])).toBe(pageText("review.fell", "en"));
  });

  it("names the older and newer issue pager by 'Other issues', not by the tab's own word", () => {
    const content = copyOfSample();
    const props = issuePropsFor(content, R2_IDS.issues.weekly[1], "en", () => {})!;
    const $ = dom(createElement(IssueView, { ...props, lang: "en" }));
    const labels = $("nav").map((_, el) => $(el).attr("aria-label")).toArray();
    expect(labels).toContain(pageText("issue.otherIssues", "en"));
    expect(labels).not.toContain(pageText("nav.issues", "en"));
  });
});

describe("the released list honours removed and refused addresses (finding 4)", () => {
  const view = () => structuredClone(findingViewFor(copyOfSample(), R2_IDS.open)!);

  it("prints the sample's released address as a link", () => {
    const { finding } = view();
    const $ = dom(createElement(ReleasedList, { finding, lang: "en" }));
    expect($("li a").attr("href")).toBe(finding.artefacts.released[0]);
  });

  it("prints nothing for an address whose source a removed correction took, named by its path", () => {
    const { finding } = view();
    const url = finding.artefacts.released[0]!;
    const at = finding.sources.findIndex((s) => normalizeUrl(s.url) === normalizeUrl(url));
    expect(at).toBeGreaterThanOrEqual(0);
    const out = html(createElement(ReleasedList, { finding, removedPaths: [`sources.${at}.url`], lang: "en" }));
    expect(out).toBe("");
  });

  it("prints nothing when the source's address already holds the removed text, and the whole page prints no such address", () => {
    const v = view();
    const url = v.finding.artefacts.released[0]!;
    const at = v.finding.sources.findIndex((s) => normalizeUrl(s.url) === normalizeUrl(url));
    v.finding.sources[at]!.url = REMOVED_TEXT.en;
    expect(html(createElement(ReleasedList, { finding: v.finding, lang: "en" }))).toBe("");
    v.removedPaths = [`sources.${at}.url`];
    const page = html(createElement(FindingPage, { view: v, shareUrl: "https://made-up.example/findings/x", lang: "en" }));
    expect(page).not.toContain(url);
  });

  it("keeps an address that another, unremoved source still matches", () => {
    const { finding } = view();
    const url = finding.artefacts.released[0]!;
    const at = finding.sources.findIndex((s) => normalizeUrl(s.url) === normalizeUrl(url));
    const other = finding.sources.findIndex((_, i) => i !== at);
    finding.artefacts.released = [url, finding.sources[other]!.url];
    expect(releasedShown(finding, [`sources.${at}.url`])).toEqual([finding.sources[other]!.url]);
  });

  it("never prints a refused or blocked address, as a link or as plain text", () => {
    const { finding } = view();
    finding.artefacts.released = ["https://pastebin.com/abc123", "http://example.org/not-https"];
    expect(releasedShown(finding, [])).toEqual([]);
    expect(html(createElement(ReleasedList, { finding, lang: "en" }))).toBe("");
  });
});

describe("a Learn page's other findings have their own heading (finding 5)", () => {
  it("heads the findings after the retold one 'Also based on', apart from 'The finding it retells'", () => {
    const content = copyOfSample();
    const piece = content.learn.find((p) => p.id === R2_IDS.learn.discoveryMalaria)!;
    const extra = content.findings.find((f) => !piece.based_on.includes(f.id))!;
    piece.based_on = [...piece.based_on, extra.id];
    const $ = dom(createElement(LearnPage, learnPropsFor(content, piece.id)!));
    const headings = $("#based-on h3").map((_, el) => flat($(el).text())).toArray();
    expect(headings).toEqual([pageText("learn.retells", "en"), pageText("learn.alsoBasedOn", "en")]);
    const also = $("#based-on h3").eq(1).next("ol");
    expect(also.find("li")).toHaveLength(1);
    expect(also.find(`a[href='/findings/${extra.id}']`)).toHaveLength(1);
  });

  it("gives a piece with one finding no 'Also based on' heading", () => {
    const content = copyOfSample();
    const $ = dom(createElement(LearnPage, learnPropsFor(content, R2_IDS.learn.discoveryMalaria)!));
    expect($("#based-on h3").map((_, el) => flat($(el).text())).toArray()).toEqual([pageText("learn.retells", "en")]);
  });
});

describe("the 'and N more' link says where it goes (finding 7)", () => {
  it("starts its name with the visible words and hides the rest from sight", () => {
    const content = copyOfSample();
    const ids = ["chem-2026-0158", "phys-2026-0160", "phys-2026-0157", "earth-2026-0156", "math-2026-0153", "soc-2026-0155", "chem-2026-0142", "bio-2026-0143", "soc-2026-0144", "phys-2026-0147", "hum-2026-0148", "math-2026-0132"];
    const day = dayFiles(content).find((d) => d.date === R2_IDS.newestDate)!;
    for (const id of ids) {
      day.rung_changes.push({ finding_id: id, from: "preprint", to: "checked", date: day.date, route: "peer_review" } as never);
    }
    const props = frontPagePropsFor(content)!;
    expect(props.moves.more).toBeGreaterThan(0);
    const $ = dom(createElement(OnTheLadder, { moves: props.moves, lang: "en" }));
    const link = $("a[href='/archive']");
    expect(link).toHaveLength(1);
    const visible = andMore(props.moves.more).en;
    expect(link.clone().children(".sr-only").remove().end().text()).toBe(visible);
    expect(flat(link.text())).toBe(`${visible} ${pageText("front.allMoves", "en")}`);
    expect(flat(link.text()).startsWith(visible)).toBe(true);
  });
});

describe("the check speed table's region has a name of its own (finding 8)", () => {
  const data = (): ReturnType<typeof chartDataFor> => chartDataFor(copyOfSample(), R2_IDS.newestMetrics);

  it("does not repeat the page heading when the caller prints it", () => {
    const $: CheerioAPI = dom(createElement(CheckSpeedTable, { data: data()!, lang: "en", title: null }));
    expect($("[role='region']").attr("aria-label")).toBe(pageText("charts.checkSpeedTableName", "en"));
    expect($("[role='region']").attr("aria-label")).not.toBe(pageText("charts.checkSpeed", "en"));
  });

  it("keeps a title that the caller gives as the name", () => {
    const $ = dom(createElement(CheckSpeedTable, { data: data()!, lang: "en", title: "Own title" }));
    expect($("[role='region']").attr("aria-label")).toBe("Own title");
  });
});

describe("a speed cell with no case is too few (finding 11)", () => {
  const cell = (over: object = {}) => ({ cases: 7, median_days: 12, at_first_record: 2, too_few: false, ...over });

  it("refuses no case, no median and not too few, and any cell with no median that is not too few", () => {
    expect(SpeedCell.safeParse(cell({ cases: 0, median_days: null, at_first_record: 0, too_few: false })).success).toBe(false);
    expect(SpeedCell.safeParse(cell({ median_days: null })).success).toBe(false);
  });

  it("accepts a cell with no case that is too few, and a cell with a median", () => {
    expect(SpeedCell.safeParse(cell({ cases: 0, median_days: null, at_first_record: 0, too_few: true })).success).toBe(true);
    expect(SpeedCell.safeParse(cell()).success).toBe(true);
  });
});

describe("the new page text keys (findings 2, 5, 6, 7 and 8)", () => {
  it("holds each key, in both languages", () => {
    for (const key of ["issue.didntHold", "issue.otherIssues", "learn.alsoBasedOn", "front.allMoves", "charts.checkSpeedTableName"] as const) {
      expect(PAGE_TEXT_KEYS).toContain(key);
      expect(pageText(key, "en")).toMatch(/\S/);
      expect(pageText(key, "zh")).toMatch(/\S/);
    }
  });
});
