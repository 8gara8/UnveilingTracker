# Writing one Learn piece of the 2026 catch-up (writer and reviewer brief)

The Unveiling Tracker is a public brief on what AI is helping humanity discover, linked to primary sources only. The 2026 catch-up
("2026 so far") publishes about 20 results of 2026 as findings and about 12 short Learn pieces so that the front page's Learn block never
starts empty. You write ONE Learn piece as a `CatchUpLearn` file. You work offline: the stored findings, the Kobol cards and the rules are
all you know. Read `/home/user/cu-out/BRIEF.md` sections "Where things are" (the same repo rules: READ-ONLY repo, no git, no web, foreground
commands only) and "The evidence rule" first: it holds for a Learn piece exactly as for a finding.

## Where things are

- Repo (READ-ONLY): `/home/user/unveilingtracker`. Your one output file goes in `/home/user/cu-out/learn/<slug>.json` (create the folder if
  it is missing), and, only if you cannot write the piece, `/home/user/cu-out/learn/<slug>.unwritable.json` with
  `{ "reason": ..., "what_would_fix": ... }`. `<slug>` is the piece's English title as lowercase words joined by hyphens (letters, digits and
  hyphens only, at most 57 characters): `why-a-preprint-is-not-yet-checked`.
- The findings the piece rests on: `seed/catchup/findings/<stem>.json` (read the whole file: `explainer`, `how_sure`, `sources`,
  `rung_history`, `ai`, `terms`). The longlist id to file map is `docs/reports/catchup/file-map.json`; the card of an id is under
  `items.<id>` of `docs/reports/catchup/kept-map.json`; the cards are in `docs/reports/catchup/cards/`. The card's `later_records` block says what
  was looked for since the result and what was found. The concept cards are `docs/reports/catchup/cards/learn-concepts.json` (`concepts.<name>`:
  each page Kobol read, with its saved passages).
- The checker (run it until it says OK for your file):
  `cd /home/user/unveilingtracker && npx tsx /tmp/claude-0/-home-user/8017d9f9-d622-5e85-882c-d3d9bb3f1cdd/scratchpad/cu/tools/cu-assemble.ts --learn /home/user/cu-out/learn/<slug>.json`
  It judges your piece inside the whole catch-up folder (the 22 written findings and a placeholder issue): the schema, every `based_on` ref,
  SOURCE_IDS, SOURCE_URL, PRIMARY_ONLY, SEED_SOURCES (each source page must be one a card read, status 200, cited by `url` or `final_url`),
  TERM_DEFINED, LEARN_BASIS, the word budgets, HYPE_WORDS, NO_EM_DASH, READING_LEVEL and DUAL_USE. It prints each problem with the rule's own
  message and fix. It takes about a minute: run it when the draft is whole, then after each fix.
- Read first: `routine/STYLE.md` sections 8 (plain words) and 9 (dangerous detail); `lib/schema/catchup.ts` (the `CatchUpLearn` block) and
  `lib/schema/draft-issue.ts` (`DraftLearn`); SPEC.md section 12.7 "Learn pieces" (`grep -n 'Learn pieces' SPEC.md`) and section 4.16 "Learn pieces"; the
  form and voice of the three sample pieces in `fixtures/site-content/learn/` (INVENTED samples: copy their form and plain voice, never their words).

## The file

```json
{ "kind": "discovery" | "concept", "title": "...", "text": "...", "based_on": ["cu:<stem>", ...], "sources": [ {l1...} ], "terms": [ ... ] }
```

- `kind` and the length: a **discovery** retells one finding in 400 to 500 words; a **concept card** explains one idea in 200 to 300 words (the WORDS
  rule counts words: stay inside the range with a margin of ten). `text` is one string: short paragraphs separated by a blank line (`\n\n`).
- `title`: at most 12 plain words, no hype word, nothing the sources do not say; a discovery's title says what was found, a concept's what it explains.
- `based_on`: refs `cu:<stem>` (the stem is the finding's file name without `.json`). A discovery has 1 to 3, **the first the finding it retells**,
  which must be Checked or above on 2026-12-11 and not a setback (LEARN_BASIS); the others only if the text truly uses them. A concept has 0 to 5
  examples from the 22 written findings, only ones the text really uses.
- `sources`: `l1`, `l2`, ... in order with no gaps: `id`, `kind`, `title`, `publisher`, `affiliation` (null unless a post), `url`, `doi`,
  `published_at`. These are the pages the text cites **beyond** the findings it is based on, or those same pages again where the text leans on them
  (a discovery cites the finding's own paper page as `l1` so the reader can open it; copy the finding's source entry and change only the id). Every
  source must be a card source with status 200 and passages: use its `url` or `final_url`. A discovery needs at least `l1`; a concept needs the pages
  that carry its explanation.
- `terms`: every technical word of `config/jargon.json` that the text uses, listed as `{ "new": true, "term": ..., "definition": ... }` (a plain-words
  definition that uses no undefined jargon) or `{ "new": false, "id": "<id>" }` to reuse a term. **A term another catch-up file or the glossary
  already defines must be reused by id** (`content/glossary.json`, and the `terms` of the 22 findings: `grep -h '"id"\|"term"' seed/catchup/findings/*.json`
  shows them). Each listed term must be used in the text; each jargon word the text uses must be listed. Avoid jargon where a plain word does.
- No `disclosure`, `id`, dates or `first_used`: a script writes them.

## How a discovery reads (400 to 500 words)

It tells the story of one result for a curious generalist who has not read the finding: what the question was and why it was hard; what was
found and who found it (name the people, team or lab as the sources do); what AI did and what people did, as plainly as the finding says it
and no more; how sure we are today and exactly what that rests on (who checked, by which route, on what date), saying in a sentence what the
rung means; what has happened since (from the card's `later_records` and the finding's `rung_history`: say plainly that we looked and found
no later record, if that is what the card says, and never say more than "we found none"); what is still missing or limited; and what a reader
can take from it. Short sentences. A reader at about grade 7. Explain a term the first time it appears. Numbers only those a cited page or the
finding shows (a number must also appear in the finding or a source passage). A maker never lifts its own result: say who outside the makers
checked it, or that none did. Falls and limits get as many words as climbs. No hype ("breakthrough", "revolutionary", "game-changing", "first of
its kind" unless a source says exactly that and the finding already carries it); no verdict a source does not give; no em dash (U+2014); an en
dash only between digits; no `?` headline tricks. Biology and chemistry: significance only, no methods, sequences, quantities or steps (rule 10).
Never write a sentence about Anthropic's authorship or about the tracker's own systems.

## How a concept card reads (200 to 300 words)

One idea, explained from the pages Kobol read (and the written findings as examples): what it is, why it matters for judging an AI result, what a
reader should look for, and one or two real cases from the written findings by name. Every claim about the idea must be shown by a passage of a source
you cite (for example, that arXiv's moderation "is not a peer-review process" is a passage of arXiv's own page: quote or paraphrase only what the
passage says). Say plainly where a page does not say something (for example, if no read page states what "accepted outside the team" means for a
proof, do not invent a definition: say what the page does show, and say what the tracker means by it in the tracker's own words, marked as such).
Concept ideas:
- `preprint`: what a preprint is and why it is not yet checked (arXiv's submit and moderation pages, medRxiv's FAQ; bioRxiv's page was refused, so cite
  only what the other pages show); example findings at the Preprint rung (L-059's file `2026-09-24-01`).
- `machine-checked`: what Lean is and what a proof checked by a machine does and does not show (Lean's about and documentation pages, mathlib's page),
  and what "accepted outside the team" means in this tracker (the Verification Ladder in `routine/STYLE.md` section 3; say it is the tracker's rule).
- `benchmarks`: how a benchmark can mislead. Only one read page is a candidate (the curator's list of AI contributions to Erdős problems). If the card's
  passages (and at most one search of `docs/reports/catchup/cards/*.json` for passages that show a benchmark being gamed, contaminated or saturated)
  do not show the idea, write the unwritable file at once: do not stretch.
- `walked-back`: how a claim is walked back, with a real case from the records (the Erdős problem 11 page and the curator's list). State only what the
  passages show about what was claimed, by whom, and what the page now says. Say that the tracker's ladder has two rungs for this, Disputed and
  Retracted (STYLE.md section 3).

## The reviewer

An independent reviewer who has not seen your reasoning reads the stored finding(s) and the cards FIRST and writes down what they establish, then reads
the piece against that, and fixes the file in place (small edits: a wrong or unsupported claim comes out, a number the sources do not show comes out, a
missing "who checked" goes in, hype comes out), reruns the checker until OK, and returns a verdict (`ok` or `fixed` or `unwritable`) with a list of what was
changed and why. The reviewer also checks: the word count is inside the budget, the piece says what has happened since (or says none was found), the first
sentence of the text stands alone, nothing is said about the finding that its file does not show, and nothing dangerous in biology or chemistry.

## Be quick to say unwritable

If the sources and the finding cannot carry the piece, write the unwritable file and stop: say exactly which page or record a new read would have to save.
Do not widen your search beyond what is named above.
