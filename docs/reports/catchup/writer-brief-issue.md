# Writing the text of the special issue "2026 so far" (writer and reviewer brief)

The Unveiling Tracker is a public brief on what AI is helping humanity discover, linked to primary sources only. The 2026 catch-up publishes the
written findings in `seed/catchup/findings/` at once, as one special issue, with Learn pieces. You write the issue's own words, `issue.json`
(a `CatchUpIssue`), from the written findings and the Learn pieces. You work offline. Repo rules as in `/home/user/cu-out/BRIEF.md` "Where things are"
(READ-ONLY repo, no git, no web, foreground commands) and its "The evidence rule": the issue says nothing a finding's file does not show.

## Where things are

- Findings: `/home/user/unveilingtracker/seed/catchup/findings/<stem>.json` (22 files). Learn pieces: the eight discovery pieces in `/home/user/cu-out/learn-disc/<slug>.json`
  (concept cards are being written elsewhere and are not yours to name). Output: `/home/user/cu-out/issue.json`.
- The schema is `CatchUpIssue` in `lib/schema/catchup.ts` (`id` is `"2026-so-far"`), the table of fields is in SPEC.md section 12.7 "The special issue
  '2026 so far'" (`grep -n 'special issue "2026 so far"' SPEC.md`), the rules for words are STYLE.md section 8 and SPEC.md section 4.12 "Word budgets"
  (Issue week 150, Development text 70, Trend note 120, Didn't hold entry 40).
- The checker (run until it says OK for the issue):
  `cd /home/user/unveilingtracker && npx tsx /tmp/claude-0/-home-user/8017d9f9-d622-5e85-882c-d3d9bb3f1cdd/scratchpad/cu/tools/cu-assemble.ts --learn-dir /home/user/cu-out/learn-disc --issue /home/user/cu-out/issue.json`
  (add `--all` to see every issue of the whole folder, not only the issue's and the Learn pieces' own). It checks the shape, that every written finding
  with an AI role is a development exactly once and ranked by significance (ISSUE_ORDER), the word budgets, HYPE_WORDS, READING_LEVEL, the figure rule
  (below) and ISSUE_SECTIONS.

## The file

```json
{ "id": "2026-so-far", "week": "...", "developments": [ { "ref": "cu:<stem>", "text": "..." } ], "trend": { "text": "...", "chart": "pace" },
  "learn": "<slug>", "didnt_hold": [ { "ref": "cu:<stem>", "text": "..." } ] }
```

- `week`: one paragraph, at most 150 words, plain: what 2026 brought (by field, in words), what was checked and by whom (the routes: a journal's review, a
  curator's record), and **what fell or could not be written up**. It states **no count and no figure** (no digit at all: the page prints the count). It
  must say, in one or two sentences, these four things truthfully: (1) the issue lists results found from the makers' and curators' own public records and
  from journal papers, not everything AI did in 2026; (2) no result in the list has been walked back since it was reported, as far as the records read
  show, and that is a limit of what could be recorded, not a sign that none fell (a fall needs a notice, a paper, a statement or two outside researchers'
  words, and the places where 2026's falls are recorded did not give us one that meets those rules); (3) a result its makers announced and nobody
  outside has checked is shown as a claim, apart from the counted ones; (4) preprints that outside researchers have answered in posts were not swept: the
  reader could not search the posts. Say these in plain words, short sentences; do not name the dropped items.
- `developments`: one for every finding with an AI role (all 22), ranked from the highest significance down (landmark, major, notable, watch), and within
  a level in the order you judge strongest first: counted results (Checked or above) before the Preprint and the Claimed ones. Each `text` is 2 or 3
  sentences, at most 70 words, **new words, never the finding's own sentences**: what was found, in one clear sentence, then how sure we are and who says
  so (the route in words), then, if it helps, one limit. Plain English, grade 7. No figure the finding does not show; a number only if the finding shows
  it. Name makers and systems as the finding does. A big claim (a rung of Claimed with `big_if_holds` set) says it is a claim by its makers, counted nowhere.
- `trend`: `{ "text": ..., "chart": "pace" }` (or `"landmarks"`). At most 120 words, **no digit and no figure of any kind** (the Pace figures move each
  week; the push prints the newest sentence beside this note and Claude checks the words still hold). Say in words what the chart shows (the share of papers in
  the leading journals that use AI, compared with 2015 to 2019, the newest weeks provisional) and what to look for, and that the catch-up's own 2026
  Landmarks are not counted in the Landmark measure yet (Pace C counts none of them until a later update adds the whole 2026 frame). Read `lib/page-text.ts`
  and `content/metrics/` (the newest file) for how the Pace is described, never to copy a number.
- `learn`: the slug (the file name without .json) of the strongest discovery in `/home/user/cu-out/learn-disc/` (the one retelling the highest-significance, best-checked finding), or
  null if there is no discovery.
- `didnt_hold`: one entry for each development whose last rung is `disputed` or `retracted` (at most 40 words each: what fell and who says so). If none of the
  written findings is at those rungs, `[]`.

## Style

Short sentences. No em dash (U+2014); an en dash only between digits. No hype word (`config/hype-words.json`). Every claim has who says it. No sentence about
Anthropic's authorship: the disclosure is added by a script. A fall or a limit gets the same weight as a climb. Dangerous detail: none (rule 10).

## The reviewer

An independent reviewer reads the written findings first, notes for each its rung, route, significance and what it shows, then reads `issue.json` against that:
every sentence of every development must be true of its finding's file (a rung, a route, who says so, what the AI did); the week and trend say nothing the
findings do not show and state the four honesty points; the ranking is right; nothing is hyped, nothing is a figure. The reviewer fixes the file in place,
reruns the checker until OK and returns a verdict (`ok` or `fixed`) with what was changed and why.
