// The share-preview card (SPEC section 7 "Share previews", §12.5): the 1200 x 630 element the four routes under app/og/ (finding, brief, issues, learn)
// hand to `next/og`'s `ImageResponse`, the two fonts it draws with, and the choice of an edition's lead finding. A route file may export only what
// Next.js names, so the shared part lives here; this file is not a route. An edition's, an issue's and a Learn piece's card are one drawing.
//
// Language-neutral, since a page and its Chinese counterpart share one image: the wordmark, the field code (MATH, BIO ...), the
// significance pips, the ladder bar as the page draws it (A.3: five steps filled up to the rung, Disputed and Retracted a brick block) but
// without its word, and the date as YYYY-MM-DD. No title, label or other word: the page's Open Graph title and description carry the words.
// The card is plain host elements only (no component, no hook), so a test reads its tree as data, and no element carries an image, a link or
// text from a stored record: the date, the field's code and the pips come from validated fields and fixed tables.
//
// Colours: `next/og` cannot read CSS variables, so the card names literal hex values, each EQUAL to one of Appendix A.1's tokens in `:root`
// of app/globals.css (the paper's): --bg #f3eee3 (the ground), --ink #1f1b16 (the wordmark, the field code, the rules, the filled pips),
// --ink-mute #5b5348 (the date), --rule-soft #c9bfa8 (an empty ladder step's border and the footer rule), --rung-0 to --rung-4 (the ladder's
// steps, grey to deep green: #d8d2c4, #b9c4b5, #8fae99, #5f8f73, #2f6f4f) and --fell #a23b2a (the fell block). `OG_TOKEN` maps each to its
// token and tests/site-og.test.tsx compares every value with the stylesheet, so a change to A.1 fails a test until this file follows. The
// accent is left out: the card shows no AI role, and gold means AI and nothing else (A.1). This file sits under app/og/, where the colour
// test allows hex values.
//
// Fonts (SPEC section 7): Newsreader 600 for the wordmark and IBM Plex Mono 500 for the code and the date, as TTF files under assets/og/
// (README.md there gives their source and licence), read with `readFile` once and kept. IBM Plex Mono has no U+25CF or U+25CB, so each
// pip is a shape and not a character. The ladder bar's geometry (five steps, the step and gap sizes, which steps are filled, which rungs
// are off the ladder) comes from components/finding/ladder-geometry.ts, the file the page's LadderBar reads too, scaled up for the card.
//
// New for this project; Cyber has no counterpart.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import type { CSSProperties, ReactElement } from "react";
import type { Content } from "@/lib/content";
import { isDayFile, type Brief } from "@/lib/schema/brief";
import type { FieldId, Rung, Significance } from "@/lib/schema/common";
import type { Finding } from "@/lib/schema/finding";
import type { Issue } from "@/lib/schema/issue";
import type { LearnPiece } from "@/lib/schema/learn";
import { LADDER_GAP_PX, LADDER_STEP_COUNT, LADDER_STEP_PX, LADDER_STEP_TOKENS, ladderSteps } from "@/components/finding/ladder-geometry";
import { SITE_NAME } from "@/lib/site";
import { filedFindingById } from "@/lib/site-data";
import { FIELD_CODE_OF, SIGNIFICANCE_INFO } from "@/lib/vocab";

/** The share preview's size: the Open Graph image every platform takes (SPEC section 7, section 6 "Metadata"). */
export const OG_SIZE = { width: 1200, height: 630 } as const;

/** The card's colours: literal hex values, each equal to the Appendix A.1 token `OG_TOKEN` names (see the header). */
export const OG_COLOURS = {
  bg: "#f3eee3",
  ink: "#1f1b16",
  inkMute: "#5b5348",
  ruleSoft: "#c9bfa8",
  rung0: "#d8d2c4",
  rung1: "#b9c4b5",
  rung2: "#8fae99",
  rung3: "#5f8f73",
  rung4: "#2f6f4f",
  fell: "#a23b2a",
} as const;
export type OgColour = keyof typeof OG_COLOURS;

/** The A.1 token each colour equals: tests/site-og.test.tsx reads `:root` of app/globals.css and compares. */
export const OG_TOKEN: Readonly<Record<OgColour, string>> = {
  bg: "--bg",
  ink: "--ink",
  inkMute: "--ink-mute",
  ruleSoft: "--rule-soft",
  rung0: "--rung-0",
  rung1: "--rung-1",
  rung2: "--rung-2",
  rung3: "--rung-3",
  rung4: "--rung-4",
  fell: "--fell",
};

/** The literal colour of each ladder step's token (the geometry file names the tokens; a card cannot read a custom property). */
const STEP_COLOUR: Readonly<Record<(typeof LADDER_STEP_TOKENS)[number], string>> = {
  "--rung-0": OG_COLOURS.rung0,
  "--rung-1": OG_COLOURS.rung1,
  "--rung-2": OG_COLOURS.rung2,
  "--rung-3": OG_COLOURS.rung3,
  "--rung-4": OG_COLOURS.rung4,
};

// ── Fonts ────────────────────────────────────────────────────────────────────────────────────────

/** The font names the card's styles use, as `ImageResponse` is given them. */
export const FONT_WORDMARK = "Newsreader";
export const FONT_MONO = "Plex Mono";

export interface OgFont {
  name: string;
  data: ArrayBuffer;
  weight: 500 | 600;
  style: "normal";
}

/** The two committed TTF files, in `assets/og/`. */
export const OG_FONT_FILES = [
  { name: FONT_WORDMARK, file: "Newsreader-SemiBold.ttf", weight: 600 },
  { name: FONT_MONO, file: "IBMPlexMono-Medium.ttf", weight: 500 },
] as const;

let fonts: Promise<OgFont[]> | null = null;

/** Reads the two fonts from `assets/og/` under the working folder (the repository root, in a build and in a test) once. */
export function ogFonts(): Promise<OgFont[]> {
  fonts ??= Promise.all(
    OG_FONT_FILES.map(async ({ name, file, weight }): Promise<OgFont> => {
      const bytes = await readFile(path.join(process.cwd(), "assets", "og", file));
      return { name, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, weight, style: "normal" };
    }),
  ).catch((error: unknown) => {
    fonts = null; // a failed read is tried again, not kept
    throw error;
  });
  return fonts;
}

// ── What a card shows ────────────────────────────────────────────────────────────────────────────

/** A finding's preview: the finding as filed (its field, significance and rung) and the date shown, its `first_published`. */
export interface FindingPreview {
  field: FieldId;
  significance: Significance;
  rung: Rung;
  /** YYYY-MM-DD. */
  date: string;
}

/** An edition's preview: its date and its lead finding's field and significance, or null when the edition has none. */
export interface BriefPreview {
  /** YYYY-MM-DD. */
  date: string;
  lead: { field: FieldId; significance: Significance } | null;
}

/** An issue's preview (SPEC §12.5 "Share previews"): the same shape as an edition's, its `lead` the first development's snapshot. */
export type IssuePreview = BriefPreview;

/** A Learn piece's preview (SPEC §12.5 "Share previews"): the same shape, its `date` the piece's `published` and its `lead` the first `based_on` finding as filed. */
export type LearnPreview = BriefPreview;

/** The preview of a filed finding. */
export function findingPreview(finding: Pick<Finding, "field" | "significance" | "rung" | "first_published">): FindingPreview {
  return { field: finding.field, significance: finding.significance, rung: finding.rung, date: finding.first_published };
}

/**
 * The edition's lead finding, as the newest edition files it (`filedFindingById()`); the first of these ids the loader kept. A stored brief: the story's
 * finding, else the first finding the Lead cites, else the first item. A day file (SPEC §12.5 "Routes added or changed"): the Breaking finding, else the
 * first of its items. Null for an edition with none (a data-only edition, a day that filed nothing).
 */
export function leadFinding(content: Pick<Content, "briefs" | "corrections" | "findings">, brief: Brief): Finding | null {
  const ids: (string | null | undefined)[] = isDayFile(brief)
    ? [brief.breaking, ...brief.items.map((item) => item.finding_id)]
    : [brief.story?.finding_id, ...brief.lead.flatMap((line) => line.finding_ids), ...brief.items.map((item) => item.finding_id)];
  for (const id of ids) {
    const finding = id === null || id === undefined ? undefined : filedFindingById(content, id);
    if (finding) return finding;
  }
  return null;
}

/** The preview of an edition, a stored brief or a day file. */
export function briefPreview(content: Pick<Content, "briefs" | "corrections" | "findings">, brief: Brief): BriefPreview {
  const lead = leadFinding(content, brief);
  return { date: brief.date, lead: lead === null ? null : { field: lead.field, significance: lead.significance } };
}

/** The preview of an issue, weekly or special: its `date` and its first development's field and significance from the development's own snapshot (SPEC §12.5 "Share previews"). */
export function issuePreview(issue: Pick<Issue, "date" | "developments">): IssuePreview {
  const first = issue.developments[0];
  return { date: issue.date, lead: first === undefined ? null : { field: first.field, significance: first.significance } };
}

/**
 * The preview of a Learn piece: its `published` date and its first `based_on` finding's field and significance as `filedFindingById()` files it. A concept
 * card with no `based_on`, or a first finding the loader left out, has none (SPEC §12.5 "Share previews").
 */
export function learnPreview(content: Pick<Content, "briefs" | "corrections" | "findings">, piece: Pick<LearnPiece, "published" | "based_on">): LearnPreview {
  const id = piece.based_on[0];
  const finding = id === undefined ? undefined : filedFindingById(content, id);
  return { date: piece.published, lead: finding === undefined ? null : { field: finding.field, significance: finding.significance } };
}

// ── Drawing ──────────────────────────────────────────────────────────────────────────────────────

const PAD_X = 72;
const PAD_Y = 56;
const RULE = 4;

type Style = CSSProperties;

/** The significance pips (A.3: ●●●○ for Major) as `size` px circles: a filled ink disc for ●, an ink ring for ○. A shape each, never a character. */
function pips(significance: Significance, size: number): ReactElement {
  const row = [...SIGNIFICANCE_INFO[significance].pips];
  const ring = Math.max(3, Math.round(size / 10));
  return (
    <div style={{ display: "flex", gap: Math.round(size / 3) }}>
      {row.map((pip, i) => (
        <div
          key={i}
          data-pip={pip === "●" ? "filled" : "empty"}
          style={{ width: size, height: size, borderRadius: size, border: `${ring}px solid ${OG_COLOURS.ink}`, background: pip === "●" ? OG_COLOURS.ink : "transparent" }}
        />
      ))}
    </div>
  );
}

/**
 * The ladder bar as the page draws it (A.3), without its word: five square steps in --rung-0 to --rung-4, filled up to the current rung and
 * left open above it. A filled step's border is its own rung colour (the page's `border-rung-N`, which wins over `.ladder-step`'s --rule-soft),
 * so it reads as one solid square; an empty step is a --rule-soft outline. Disputed and Retracted replace the bar with one --fell block as wide
 * as the bar.
 */
function ladder(rung: Rung, step: number): ReactElement {
  const gap = Math.round((LADDER_GAP_PX * step) / LADDER_STEP_PX);
  const steps = ladderSteps(rung);
  if (steps === null) return <div data-ladder="fell" style={{ width: step * LADDER_STEP_COUNT + gap * (LADDER_STEP_COUNT - 1), height: step, background: OG_COLOURS.fell }} />;
  const border = Math.max(2, Math.round(step / 12));
  return (
    <div data-ladder="steps" style={{ display: "flex", gap }}>
      {steps.map((s) => (
        <div
          key={s.index}
          data-step={s.filled ? "filled" : "empty"}
          style={{
            width: step,
            height: step,
            border: `${border}px solid ${s.filled ? STEP_COLOUR[s.token] : OG_COLOURS.ruleSoft}`,
            background: s.filled ? STEP_COLOUR[s.token] : "transparent",
          }}
        />
      ))}
    </div>
  );
}

/** The frame both cards share: the paper ground, the wordmark over an ink rule, then `children` in the body. */
function frame(children: ReactElement[]): ReactElement {
  const root: Style = {
    display: "flex",
    flexDirection: "column",
    width: OG_SIZE.width,
    height: OG_SIZE.height,
    padding: `${PAD_Y}px ${PAD_X}px`,
    background: OG_COLOURS.bg,
    color: OG_COLOURS.ink,
    fontFamily: FONT_MONO,
    fontWeight: 500,
  };
  const wordmark: Style = { display: "flex", fontFamily: FONT_WORDMARK, fontWeight: 600, fontSize: 56, lineHeight: 1.1, letterSpacing: "-0.015em", paddingBottom: 24, borderBottom: `${RULE}px solid ${OG_COLOURS.ink}` };
  return (
    <div style={root}>
      <div style={wordmark}>{SITE_NAME}</div>
      {children}
    </div>
  );
}

const body: Style = { display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center" };

/**
 * A finding's card: the field code large, the significance pips and the ladder bar on one row beneath it, and the date, in digits, in the
 * foot. Text on it: the wordmark, the field code and the date.
 */
export function findingCard(preview: FindingPreview): ReactElement {
  return frame([
    <div key="body" style={body}>
      <div style={{ display: "flex", fontSize: 190, lineHeight: 1, letterSpacing: "0.02em" }}>{FIELD_CODE_OF[preview.field].toUpperCase()}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 64, marginTop: 40 }}>
        {pips(preview.significance, 44)}
        {ladder(preview.rung, 44)}
      </div>
    </div>,
    <div key="foot" style={{ display: "flex", fontSize: 48, color: OG_COLOURS.inkMute, paddingTop: 20, borderTop: `2px solid ${OG_COLOURS.ruleSoft}` }}>
      {preview.date}
    </div>,
  ]);
}

/**
 * An edition's card: the date, in digits, large, and beneath it the lead finding's field code and pips (none of the two when the edition has
 * no lead finding). Text on it: the wordmark, the date and the lead's field code. An issue's and a Learn piece's card are this drawing too.
 */
export function briefCard(preview: BriefPreview): ReactElement {
  return frame([
    <div key="body" style={body}>
      <div style={{ display: "flex", fontSize: 128, lineHeight: 1, letterSpacing: "0.02em" }}>{preview.date}</div>
      {preview.lead === null ? null : (
        <div style={{ display: "flex", alignItems: "center", gap: 40, marginTop: 44 }}>
          <div style={{ display: "flex", fontSize: 64, lineHeight: 1, letterSpacing: "0.04em", color: OG_COLOURS.inkMute }}>{FIELD_CODE_OF[preview.lead.field].toUpperCase()}</div>
          {pips(preview.lead.significance, 36)}
        </div>
      )}
    </div>,
  ]);
}

/** An issue's card (SPEC §12.5 "Share previews"): `briefCard()` of the issue's preview, so the wordmark, the date, and the first development's field code and pips. */
export function issueCard(preview: IssuePreview): ReactElement {
  return briefCard(preview);
}

/** A Learn piece's card (SPEC §12.5 "Share previews"): `briefCard()` of the piece's preview, so the wordmark, the published date, and the first `based_on` finding's field code and pips. */
export function learnCard(preview: LearnPreview): ReactElement {
  return briefCard(preview);
}

/** The card as a PNG response: 1200 x 630 with the two fonts. In a static route handler `next build` renders it once. */
export async function cardResponse(card: ReactElement): Promise<Response> {
  return new ImageResponse(card, { ...OG_SIZE, fonts: await ogFonts() });
}
