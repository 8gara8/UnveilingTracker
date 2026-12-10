# Writing one item of the 2026 catch-up (writer and reviewer brief)

The Unveiling Tracker is a public brief on what AI is helping humanity discover, linked to primary sources only. The 2026 catch-up
("2026 so far") publishes about 44 results of 2026 at once. You write ONE of them as a `CatchUpFinding` file, from an evidence
card that a real machine (Kobol) read on 2026-12-10, and a short basis note. You work offline: the card is all you know.

## Where things are

- The repo (READ-ONLY for you): `/home/user/unveilingtracker`. Never run git there, never edit it, never write a file in it.
- Your two output files go in `/home/user/cu-out/`: `findings/<LONGLIST ID>.json` (the file) and `basis/<LONGLIST ID>.json`
  (the basis note). Nothing else is yours to write (scratch files under `/tmp/cu-scratch/` are fine).
- The card: `/home/user/unveilingtracker/docs/reports/catchup/cards/<slug>.json` (the slug is in `kept-map.json`, same folder, under
  `items.<LONGLIST ID>`). The marks and the reason each row was kept: `docs/reports/catchup/decided.md`.
- The checker (run it until it says OK):
  `cd /home/user/unveilingtracker && npx tsx /tmp/claude-0/-home-user/8017d9f9-d622-5e85-882c-d3d9bb3f1cdd/scratchpad/cu/tools/cu-check.ts /home/user/cu-out/findings/<ID>.json`
  It runs the real validator on your file (schema, every finding rule in draft mode, the page-text checks over the card's passages,
  CATCHUP_SPAN, the Drop answer) and prints each problem with the rule's own message and fix. It cannot read the web.
- No WebSearch, no WebFetch, no git, no hearthbot tool, no background process. Run every command in the foreground.

## Read first (in full unless marked)

1. `AGENTS.md` section 5 (the rules; 10 dangerous detail, 11 primary sources only, 12 no model identifiers, 14 times and plain English).
2. `routine/STYLE.md` (all of it: the ladder in section 3, the AI role in 4, significance in 5, the six parts in 6, sources in 7,
   plain words in 8, dangerous detail in 9). `routine/STYLE.md` is how every finding is written.
3. `lib/schema/catchup.ts` (the file's keys), `lib/schema/draft.ts` (what each part is), `lib/vocab.ts` (the allowed words: KINDS,
   AI_ROLES, SIGNIFICANCE, RUNGS, RUNG_ROUTES, SOURCE_KINDS).
4. `SPEC.md`: section 12.7 "Writing each kept item" and "Honesty"; in section 4.12 the rules RUNG_EVIDENCE, LANDMARK_BASIS,
   CLAIMED_CAP, BIG_IF_HOLDS, WHO_SAYS, QUOTE_VERBATIM, NUMBER_SOURCED, PRIMARY_ONLY, ARTEFACT_FORMAT, TERM_DEFINED, WORDS,
   READING_LEVEL, HYPE_WORDS, DUAL_USE (`grep -n 'RUNG_EVIDENCE' SPEC.md`, and so on). The checker prints the same rules' messages,
   so read the spec for what you do not understand, not to learn every rule up front.
5. A valid example of the FORM (never copy its words: it is an invented SAMPLE): `fixtures/src/catchup.ts`, functions `findingBio`,
   `findingPhys` and `findingFall`. For the VOICE, two real stored findings in your field: `content/findings/` (read two with a
   similar rung), and `docs/LEDGER.md`.
6. `config/fields.json` (use a `subfield` id of your field), and `content/glossary.json` (reuse a term that is already there with
   `{ "new": false, "id": "<id>" }` instead of defining it again).

## The evidence rule (the most important one)

THE CARD'S PASSAGES, TITLES, DATES AND CROSSREF BLOCKS ARE ALL YOU KNOW. A claim, a number, a name or a quote that no passage of a
source you cite shows does not go in the file, however sure you are of it from memory. The validator reads the passages (it will
fail a quote that is not verbatim in one, and a number no source shows). A passage may start or end with a joined heading
("OpenAIResearch"): trim only such a join when you quote. If the card cannot carry a claim, leave the claim out; if it cannot carry
the item, say so (see "Unwritable").

- Cite only a source the card lists with `status` 200 and at least one passage; use its `url` or its `final_url`, never another
  address. A source of a kind the page is: `paper` (a journal's page), `preprint`, `lab_post` (the lab's or maker's own post),
  `proof`, `dataset`, `registry`, `statement`, `post`, `checker` (a curator's or checker's record) and so on (SOURCE_KINDS), the one
  that fits what the page IS, and the `publisher` as the page names it.
- Quotes: at most 25 words, verbatim from a passage, in `ai.evidence[].quote`, a reaction's `quote`, a rung entry's `checks[].quote`.
- Numbers: write only a number a cited passage shows (one to ten may be words).
- Dates: every rung entry is dated by the record that shows it (a paper's publication date, a merge commit, a curator's entry, a post's
  timestamp, a notice's date), never by the day you write. A record that shows no day is not an entry: write the item at the rung its
  dated records support. No entry is dated after 2026-12-11. `first_published` is the earliest public date of the result among the
  cited sources (the card's `first_record` is Kobol's reading of it: check it against the sources' dates).
- A maker never lifts its own result: a lab's own post is a Claimed record of its own result, whatever the lab says. `peer_review` is
  a journal's own publication after review; `curator` is a named curator's or organiser's own record (read the route rules in
  RUNG_EVIDENCE and `lib/rungs.ts`); `machine_proof` needs the proof accepted outside the team; `experts` needs two named outside
  researchers of different affiliations who each say they checked it (praise is not a check); `rerun` needs another team's report.
  The card's `proposed_rung` and `proposed_route` are Kobol's reading, not a ruling: decide from what the cited records show.
- Reactions (`reactions`, at most 4) only as verbatim quotes of at most 25 words from a named OUTSIDE researcher's own published
  words, with their affiliation, from a source you cite. The cards found none: leave `reactions` as `[]` unless your card has one.
- The AI role: what the sources say AI did, no more, no less (`ai.role`; read STYLE.md section 4). Name every AI system a cited source
  names with its maker (`ai.systems`). A result made with Anthropic's systems is written under exactly the same rules, neither
  preferred nor left out, and you write NO sentence about Anthropic's authorship (a script adds the disclosure line).
- Dangerous detail (rule 10, STYLE.md section 9): a biology or chemistry result that touches a pathogen, toxin, or weapon is described
  by its significance only: no methods, sequences, quantities or steps.

## The file (every key is required; use null or [] where nothing applies)

`longlist_id` your id (e.g. `L-003`); `field`, `subfield`, `kind` (`result` for a result, `setback` for a fall or a harm, see the
kept-map: `setback: true`); `title` (at most 12 plain words, no hype word, nothing the sources do not say); `explainer` with its six
parts (`found` at most 55 words, `matters` 50, `ai_helped` 60, `how_sure` 60, the first four together 70 to 100 words at item depth;
`background` and `could_lead` at most 40 words each; STYLE.md section 6 and the WORDS rule hold the budgets; `ai_helped` is null
exactly when `ai.role` is none; the first sentence of `found` must stand alone); `go_deeper` (1 to 3 source ids); `ai`; `significance` (`notable` unless the records support
more: STYLE.md section 5; `claimed` and `preprint` rungs are at most `notable`; a Landmark needs LANDMARK_BASIS, so file `major` or
`notable` honestly where the bar is not shown; the card's `would_be` is a hint, not a ruling); `big_if_holds` (null except on a big
claim waiting: then one or two sentences of at most 30 words naming what would settle it, STYLE.md section 5); `ledger_frame`
**null always** (JL's Drop answer); `rung_history` (at least one entry, oldest first: `rung`, `date`, `source_id`, `route`, `checks`
as the route needs, `note` at most 25 words or null); `sources` (`s1`, `s2`, ... in order, no gaps: `id`, `kind`, `title`, `publisher`,
`affiliation` (a post names its person's affiliation, else null), `url`, `doi`, `published_at`); `reactions`; `artefacts` (`doi`,
`arxiv`, `lean`, `trial`, `pdb`, `released`: only ids that a cited page's text shows); `figure` **null**; `who` (the people, teams
or labs who say the result holds: `{ "name": ..., "ror": null }`); `terms` (every technical word you could not avoid, defined in plain
words as `{ "new": true, "term": ..., "definition": ... }`, or reused by id); `related` **[]** (the integration pass links related
items); `first_published`.

`how_sure` starts with the rung's label (Claimed, Preprint, Checked, Confirmed, Applied, Disputed or Retracted) and says plainly
WHO says so and what checked it, or that nothing outside the team has. For a fall or a dispute the rung and the words say so as
plainly as a climb is said: falls are as prominent as climbs. For a big claim waiting say it is a claim by its makers, uncounted.

Plain English, short sentences, no em dash (U+2014) anywhere, an en dash only between digits, no word of `config/jargon.json`
undefined, no word of `config/hype-words.json`. Write for a curious generalist: what was found, why it matters, what AI did, how sure we
are, what a term means, what could follow. Never "revolutionary", never "groundbreaking", never a verdict the sources do not give.

## The basis note (`/home/user/cu-out/basis/<ID>.json`)

```json
{ "frame": null, "route_basis": "one or two plain sentences: what shows the rung and the route",
  "who_says": "who says the result holds, by name and affiliation",
  "independence": "the author lists compared, if a second team or a curator is the check (names and institutions of both sides), else null",
  "ai_role_basis": "what the sources say AI did, and which source says it",
  "disclosure": "true if a cited source names an Anthropic system, else false",
  "caveats": "what could not be read, why the rung stops where it does, disputes, limits, out-of-span parts you left out; or null",
  "card_notes_used": ["each fact of the card's note, open_questions and later_records that you used or deliberately did not use, and why"] }
```

## Unwritable

If the card cannot carry a defensible item (no readable primary record of the result, or none that shows the rung), do not invent:
write `/home/user/cu-out/findings/<ID>.unwritable.json` with `{ "reason": ..., "what_would_fix": ... }` and report status `unwritable`.
Decide that after reading the card and the rules you need, not before.

## The reviewer

An independent reviewer, who has not seen your reasoning, reads the card first and writes down what its passages establish, then reads
your file against that, then fixes the file in place, reruns the checker, and returns a verdict. Write so that review finds nothing.

## Be quick to say unwritable (lesson of the pilot)

The pilot's two unwritable items each cost a long search. When the card's saved passages do not show (a) what the AI did and which system, and
(b) a dated record of the result at a rung the rules take, stop searching after you have read the whole card once and the rules you need:
write the unwritable file and report. Do not widen your search to other cards or the rest of the repository for facts the card lacks. In
`what_would_fix` say exactly which page, which lines and which dated record a new read would have to save, so Kobol can do it in one pass.
Two cases that cannot be written under today's rules whatever the card holds: a result whose only record is a curator's list or wiki and which
is a fall (Disputed takes only a notice, a paper, a statement or two outside researchers' posts), and a Landmark made without AI.

A card whose source is a journal paper read through OpenAlex (its slug starts `oa-`) holds the paper's abstract as its passages and the
Crossref record: that is enough for a Checked item by peer review when the abstract states the result and the AI method in words; use only what
the abstract says, and say plainly in `caveats` that the full text was not read.
