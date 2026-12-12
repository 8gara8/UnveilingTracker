// The day file's test world (SPEC §4.5, §8.7): what a weekday edition of the sample world becomes when a NEW run files it.
//
// The sample builder (`fixtures/src/site.ts`) is the oracle of the findings, the glossary, the corrections and the reports a filing writes,
// and it still writes weekday briefs. `dayDraftOf()` turns the draft of one of its editions into the day draft (`DraftDay`) the agent
// writes from R3 on, and `dayView()` and `weekdayView()` put a day file and the oracle's weekday brief into the one shape in which their
// shared parts can be compared: the findings filed (the story first, then the items), the rung lines without their route, the corrections
// with the five targets, the reports and the fixed fields. What a day file does not have (the lead, the ideas, the deep dive, the review)
// and what only it has (`route`, `breaking`, `note`) are asserted by the tests that name them.

import type { DayFile, WeekdayBrief } from "@/lib/schema/brief";
import type { DraftBrief, DraftDay } from "@/lib/schema/draft";
import type { Finding } from "@/lib/schema/finding";
import type { StoredWorld } from "@/lib/apply";
import { termIdOf } from "@/lib/ids";

const clone = <T>(v: T): T => structuredClone(v);

/** The `b` ids a draft's returning notes and rung entries cite, in the order of its `sources` list. */
function citedBriefSources(d: DraftBrief): string[] {
  const cited = new Set<string>();
  const take = (id: string): void => void (id.startsWith("b") && cited.add(id));
  for (const r of d.returning) {
    r.source_ids.forEach(take);
    if (r.rung !== null) {
      take(r.rung.source_id);
      r.rung.checks.forEach((c) => take(c.source_id));
    }
  }
  for (const c of d.rung_changes) {
    take(c.rung.source_id);
    c.rung.checks.forEach((x) => take(x.source_id));
  }
  return d.sources.map((s) => s.id).filter((id) => cited.has(id));
}

/** The four parts an item shows, and the words each keeps when a story's part is cut to an item's size (70 to 100 words in all). */
const ITEM_SIZED = ["found", "matters", "ai_helped", "how_sure"] as const;
const ITEM_CAP = { found: 22, matters: 22, ai_helped: 28, how_sure: 22 } as const;

const wordCount = (text: string): number => text.split(/\s+/).filter((w) => w !== "").length;

/** True when `sentence` holds the term whose id is `id` (the kebab-case form of its words, SPEC §4.6). */
const holdsTerm = (sentence: string, id: string): boolean => `-${sentence.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-`.includes(`-${id}-`);

/**
 * The first sentences of a story's long part that fit `cap` words (always the first one), then each sentence that holds a listed term
 * that the others do not (TERM_DEFINED reads the text for it): the size an item's part has.
 */
function firstSentences(text: string, cap: number, termIds: readonly string[]): string {
  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept = new Set<number>([0]);
  for (let i = 1; i < sentences.length; i++) {
    if (wordCount([...kept, i].map((k) => sentences[k]!).join(" ")) > cap) break;
    kept.add(i);
  }
  for (const id of termIds) {
    if ([...kept].some((k) => holdsTerm(sentences[k]!, id))) continue;
    const at = sentences.findIndex((x) => holdsTerm(x, id));
    if (at >= 0) kept.add(at);
  }
  return [...kept].sort((x, y) => x - y).map((k) => sentences[k]!).join(" ");
}

type Four = Record<(typeof ITEM_SIZED)[number], string | null>;

/**
 * A story's first four explainer parts cut to an item's size, 70 to 100 words in all (the caps start at `ITEM_CAP` and grow by 4 words a
 * part until the four hold at least 74 words, so a short story is not cut below the item's floor).
 */
function itemExplainer(parts: Four, termIds: readonly string[]): Four {
  const cut = (bump: number): Four => Object.fromEntries(ITEM_SIZED.map((part) => {
    const text = parts[part];
    return [part, text === null ? null : firstSentences(text, ITEM_CAP[part] + bump, termIds)];
  })) as Four;
  const total = (x: Four): number => ITEM_SIZED.reduce((n, part) => n + (x[part] === null ? 0 : wordCount(x[part]!)), 0);
  for (let bump = 0; bump <= 40; bump += 4) {
    const out = cut(bump);
    if (total(out) >= 74) return out;
  }
  return cut(40);
}

/**
 * The day draft of a weekday draft: its story and items as one `items` list (the story first), no lead, ideas, also-noted lines, deep dive
 * or review, and only the brief-level sources that a returning note or a rung entry cites, numbered again from b1 (SPEC §4.5: a day file's
 * brief-level sources are those of its returning entries and rung changes).
 */
export function dayDraftOf(d: DraftBrief): DraftDay {
  const kept = citedBriefSources(d);
  const rename = new Map(kept.map((id, i) => [id, `b${i + 1}`]));
  const re = (id: string): string => rename.get(id) ?? id;
  // A day file has no story: the story's finding is filed as an item, whose first four explainer parts are 70 to 100 words in all.
  const storyRef = d.story;
  const newFindings = clone(d.new_findings);
  for (const f of newFindings) {
    if (f.ref !== storyRef) continue;
    const cut = itemExplainer(f.explainer, f.terms.map((t) => (t.new ? termIdOf(t.term ?? "") : t.id) ?? ""));
    for (const part of ITEM_SIZED) (f.explainer as Record<string, string | null>)[part] = cut[part] ?? f.explainer[part];
  }
  const out: DraftDay = {
    schema_version: 2,
    date: d.date,
    generated_at: d.generated_at,
    items: [...(d.story === null ? [] : [d.story]), ...d.items],
    new_findings: newFindings,
    returning: clone(d.returning),
    rung_changes: clone(d.rung_changes),
    corrections: clone(d.corrections),
    report_decisions: clone(d.report_decisions),
    sources: d.sources.filter((s) => rename.has(s.id)).map((s) => ({ ...clone(s), id: re(s.id) })),
  };
  for (const r of out.returning) {
    r.source_ids = r.source_ids.map(re);
    if (r.rung !== null) {
      r.rung.source_id = re(r.rung.source_id);
      for (const c of r.rung.checks) c.source_id = re(c.source_id);
    }
  }
  for (const c of out.rung_changes) {
    c.rung.source_id = re(c.rung.source_id);
    for (const x of c.rung.checks) x.source_id = re(x.source_id);
  }
  return out;
}

/** The fields a day file and a weekday brief share, in one shape: what the two are compared on. */
export interface SharedView {
  date: string;
  edition: string;
  languages: { en: true; zh: boolean };
  published_at: string;
  late: boolean;
  pace: { status: string; metrics_file: string };
  items: { finding_id: string; new: boolean; update: unknown }[];
  rung_changes: { finding_id: string; from: string; to: string; date: string; by: string }[];
  corrections: unknown[];
  reports: unknown[];
  provenance: unknown;
}

const targets = <T extends { finding_id: string | null; edition_date: string | null; term_id: string | null; issue_id?: string | null; learn_id?: string | null }>(c: T) => ({
  ...c, issue_id: c.issue_id ?? null, learn_id: c.learn_id ?? null,
});

/** A day file in the shared shape: the rung lines without their route. */
export function dayView(b: DayFile): SharedView {
  return {
    date: b.date, edition: b.edition, languages: b.languages, published_at: b.published_at, late: b.late,
    pace: b.pace, items: clone(b.items),
    rung_changes: b.rung_changes.map(({ route: _route, ...c }) => c),
    corrections: b.corrections.map(targets), reports: clone(b.reports), provenance: clone(b.provenance),
  };
}

/** The oracle's weekday brief in the shared shape: the story and the items as one list, the Pace without its sentence. */
export function weekdayView(b: WeekdayBrief): SharedView {
  const { sentence: _sentence, ...pace } = b.pace;
  return {
    date: b.date, edition: b.edition, languages: b.languages, published_at: b.published_at, late: b.late,
    pace, items: [...(b.story === null ? [] : [b.story]), ...b.items].map((x) => clone(x)),
    rung_changes: clone(b.rung_changes), corrections: b.corrections.map(targets), reports: clone(b.reports), provenance: clone(b.provenance),
  };
}

/**
 * The oracle's story finding as a day file writes it: the story of a weekday brief is a new finding at `depth` "story" with the six-part
 * explainer, which a day file never has (every filed finding is an item with the first four parts at 70 to 100 words, SPEC §4.5), so
 * `dayDraftOf()` cuts that explainer and this cuts the oracle's the same way.
 */
export function asItem(f: Finding): Finding {
  const copy = clone(f);
  if (copy.depth !== "story") return copy;
  copy.depth = "item";
  const cut = itemExplainer(
    Object.fromEntries(ITEM_SIZED.map((part) => [part, copy.explainer[part]?.en ?? null])) as Four, copy.terms,
  );
  for (const part of ITEM_SIZED) {
    const held = copy.explainer[part];
    if (held !== null) copy.explainer[part] = { ...held, en: cut[part]! };
  }
  return copy;
}
