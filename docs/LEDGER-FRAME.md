# The 2026 Landmark frame

> Internal working notes in a public repo. Times are Asia/Taipei, with UTC labelled where a time is given. `SPEC.md` governs: §8.15 is the tool, §10 "The 2026 Landmark frame" is the phase, §0.4 rows 870 to 877 say why. This file is the recipe, the record of each list read, the overlaps with the catch-up and the table that each push fills. Where this file and the spec differ, the spec wins and this file is fixed in the same PR.

**In short.** Pace C is AI's share of the Landmarks, year by year (SPEC §5.5). Its 2015 to 2025 rows come from the Ledger's 57 seeds, which were chosen from lists that do not select by AI (`docs/LEDGER.md`, "The frame"). The 2026 row has no such set yet. The frame fills it the same way: Kobol reads the Ledger's own 2026 lists, a writer files each result a list honours as a Landmark, and `npm run ledger:frame` checks the batch and, once for each batch, publishes it as one commit, `ledger-frame: <batch>`. A frame finding is stored as a history finding in the form of the 57 seeds, so Pace C counts it as it counts a seed.

The decided file is `docs/reports/frame-2026/decided.md`. It does not exist until the first batch is written: that batch's PR creates it (SPEC §8.15, "The decided file").

## What the frame is not

- **It is not a list that selects by AI.** A frame list must honour results whatever their AI role. AI-centred contests (the protein-structure prediction contest CASP17 and the Vesuvius Challenge, both of which honour 2026 work) select by AI, so counting their winners would raise 2026's share by selection. They are not frame lists. They may belong to a later catch-up batch, which is a separate decision and never a frame batch (SPEC §0.4 rows 875 and 876).
- **It is not the catch-up.** The 2026 catch-up's 31 findings stay uncounted by Pace C (JL answered Drop on counting them, SPEC §8.14). None of them is filed as a Landmark, so nothing is lost by that today. A frame batch never edits, re-files or replaces one of them.
- **It is not a count of what AI did in 2026.** An AI-blind list may honour no result with an AI role. Pace C's 2026 row can then read zero AI Landmarks of some number. That is what the lists give, not an error, and each push records it in the table below.
- **It is not complete, and it is not final.** A batch is pushed once, and a later list is a new batch. C's 2026 row takes in the Landmarks of the Ledger's own 2026 lists as they are added, so it can still change. The page text says so (SPEC §7, `methodology.paceCD`). A Landmark that a morning files and that is on no list counts too.
- **It does count Landmarks made without AI.** The decided file's line `Non-AI Landmarks answer: Keep` makes C's 2026 row a share of every Landmark of the lists, as the 2015 to 2025 rows are. JL's Drop of 2026-12-10 was about the catch-up's own files, and no card has asked JL about the frame, so this is a default that JL may overrule (SPEC §0.4 row 875).
- **It does not touch other years.** A result first public in 2025 or earlier is refused from the 2026 frame, whatever a 2026 list says (below).
- **It is not selected by AI role.** The AI role is a column of every row of the decided file, a drop reason never names it, and each dry run prints the kept and dropped counts by role. See "The decided file" in the recipe.

## The lists read

Each list is read from its own publisher's page. Press is never a list's record (AGENTS.md, rule 11). A list's own page is allowed as its record; a press story that points to a paper is used only to find the paper and is never cited.

Kobol's sizing read ran on 2026-12-13 at about 00:20 Taipei (2026-12-12, about 16:20 UTC). It read pages and changed nothing. The milestone read (SPEC §10) replaces this table's "Read" column with its own day when it reads each page again.

| List | Frame name | Its own page | Read | What it gave |
|---|---|---|---|---|
| Physics World, Top 10 Breakthroughs of the Year 2026 | `physics-world-top10-2026` | `https://physicsworld.com/a/revealed-the-physics-world-top-10-breakthroughs-of-the-year-for-2026/` | 2026-12-13, about 00:20 Taipei (page dated 2026-12-10) | The ten, below. They are the shortlist for the Breakthrough of the Year, which the page says will be revealed on Thursday 2026-12-17. So the winner is not known yet. |
| Science, Breakthrough of the Year 2026 | `science-boty-2026` | not recorded: the page was not readable | 2026-12-13, about 00:20 Taipei | Not readable to our reader: science.org answered HTTP 403 with a challenge from its publisher's Cloudflare on all three addresses tried. It was not retried. Whether the list is published is unknown. Its rows are dropped as `list_not_readable` unless a later read, by a route the project allows, can read it. The Kobol milestone records the address and the day it tries. |
| CASP17 (protein-structure prediction contest) | none: not a frame list | `https://predictioncenter.org/casp17/` | 2026-12-13, about 00:20 Taipei | Answered 200. It ran in 2026 (registration opened 2026-03-31, the last targets were 2026-07-10, the conference was in Rome from 2026-12-01 to 2026-12-05) and its results tables are reachable. It selects by AI, so it is no frame list (above). |
| Vesuvius Challenge (reading sealed scrolls) | none: not a frame list | its own site, `scrollprize.org` | 2026-12-13, about 00:20 Taipei | Answered 200. Its news list shows a First Title Prize awarded on 2026-05-05 and a first letters announcement on 2026-02-05, with no years on the list itself. It selects by AI, so it is no frame list (above). |
| The prize bodies of `config/checkers.json`: Nobel, Breakthrough Prize, Fields, Abel, Wolf, Kavli, Lasker | `checker:<id>` | each body's own page for its 2026 prizes | 2026-12-13, about 00:20 Taipei | Every item read honours work that was public long before 2026. None adds to the 2026 row, since a frame file's first public record must be dated in 2026. Two addresses that the earlier lists used are 404 now: the Kavli Prize's live page is the `/2026-kavli-prize-laureates-announced` path on `kavliprize.org`, and the Wolf Foundation's is its home page on `wolffund.org.il`. |

**Physics World's ten**, each in one neutral line, in the page's own order (the page is the only record of this list; no paper is linked from it):

1. A record-size Schrödinger cat state in metallic nanoparticles (Vienna and Duisburg-Essen).
2. Fluid gears (New York University).
3. A puzzle about static electricity (Institute of Science and Technology Austria).
4. Miniature 40 tesla magnets (ETH Zurich).
5. The proton charge radius debate settled by two independent teams.
6. The first nuclear clocks, from two teams, using thorium (PTB and TU Wien).
7. Multiplexed magnetic resonance imaging (Illinois).
8. A metasurface polarimeter for solar telescopes (University of California San Diego).
9. The first exosatellite, orbiting a substellar companion (Universidad Diego Portales).
10. The strongest evidence yet for glueballs, from BESIII (Institute of High Energy Physics, Beijing).

The sizing read is a list of what a page said, not a decision. Each item is a candidate: it gets a row in the decided file, and it is kept or dropped there with a reason.

## The recipe for a batch

One batch, one PR, one push. Each step says who does it.

1. **Kobol reads the lists and saves the pages.** Kobol reads each list's own page with the project's reader, and the primary records behind each candidate it keeps: the paper's page, the registry or journal record, the later records that show a rung (a check, a confirmation, a fall) and the reaction pages the Landmark bar may rest on. Kobol saves each as passages with the page's address and the day it was read, never as page text, as the catch-up's cards are (`docs/reports/catchup/cards/`; the frame's go in `docs/reports/frame-2026/`). A page that cannot be read is recorded as unread, and its candidate is dropped as `no_primary_page` or `list_not_readable`.
2. **A list that links no paper.** Physics World's page links no paper. The paper is one hop down: each item's own earlier Physics World story links the paper. That story is press, so it is used only to find the paper's address, and it is never cited in a finding. A finding cites the paper and the other primary records only (SPEC §0.2). An item whose paper cannot be found this way is dropped as `no_primary_page`.
3. **Writers write the files from the saved pages only.** Each file is one `CatchUpFinding` (SPEC §8.14, "The files"), named `findings/<first_published>-<nn>.json` in `seed/ledger-frame/<batch>/`, with `significance` set to `landmark`, `ledger_frame` set to the list's frame name, and `longlist_id` set to the candidate's row in the decided file (`L-101` and up). The first public record must be dated in 2026. Every sentence rests on a saved passage; a claim no passage carries is left out. Rung entries are dated by their own records. The AI role is `none` when the result was made without AI. No ids are written: the push gives them.
4. **The decided file.** The same PR adds one row for every candidate the list put up, kept or dropped: `| L-NNN | list | item | first public record | ai or none | Keep or Drop (reason) |`. The line `Non-AI Landmarks answer: Keep` stands once at the top (the first batch's PR writes it). The reason of a drop is one of `no_primary_page`, `bar_not_met`, `first_record_before_2026`, `dangerous_detail`, `duplicate_of_stored`, `list_not_readable` and `not_a_result`; none names the AI role. A file's `longlist_id` names a row marked Keep, and each row is used by one file; the tool errors on a file with no Keep row and on two files for one row. A Keep row with no file is only a warning (it may belong to an earlier or a later batch), so the independent reader checks it. A kept row agrees with its file in list, date and AI role.
5. **An independent reader checks every fact against the saved page.** A reader who did not write the file reads each sentence, number, name and date against the saved passages, and checks the rung history and the reactions against the Landmark bar (SPEC §4.12, LANDMARK_BASIS). The reader also reads the decided file's counts by reason and role, which the dry run prints: the drop-rate notice is the prompt to look. The notice cannot see three things, so the reader checks them by hand: (a) the rows of each list equal the list's own size on its page (nothing compares a list's row count with the list, so a candidate left out of the table passes silently); (b) each dropped row's AI role against its page (only kept rows are cross-checked against their file, and a dropped row's role is the writer's word); (c) the Keep rows no file names, which the dry run lists in one warning and which may belong to another batch (the Batches table below says which rows each pushed batch used).
6. **Offline check, then the pages.** `npm run ledger:frame -- --in seed/ledger-frame/<batch>` checks the files and the decided file with no page read. On Kobol, from 05:30 to 01:40 Taipei, `--verify` reads every page, and `--verify --dry-run` writes the records into a copy of the content folder under `logs/dry-run/ledger-frame/<batch>/` and runs `validateAll()` on it. A `--verify --dry-run` also writes page snapshots under `cache/snapshots/` and takes, then frees, `logs/.lock`. It leaves `content/` and `seed/` as they were.
7. **The data PR.** Branch `ledger-frame-<batch>`, opened ready for review. It holds `seed/ledger-frame/<batch>/`, the new rows of `docs/reports/frame-2026/decided.md`, a section of this file (the lists read, kept and dropped with reasons, the overlaps) and any `config/` entry a read found; it holds no file of `content/`. Name no commit exactly `ledger-frame: <batch>`: the push refuses a batch whose subject is already in `main`'s history, so a rebase merge that kept such a subject would stop the push. Codex reviews (at most three rounds). **JL merges.** Claude never merges.
8. **Kobol fast-forwards the main checkout** the same day (AGENTS.md, rule 4: `git pull --ff-only origin main`, only when it is clean on `main`, outside 03:00 to 04:30, never while `logs/.lock` is held).
9. **Check that no rerun is expected.** On the push day, read that morning's `logs/DATE.summary.md` and the tail of `logs/runs.jsonl`. If the morning failed, was data-only, or a rerun is planned, do not push that day: a rerun and the push both read `content/`.
10. **The dry run, immediately before the push.** In the main checkout, from 05:30, on the push day: `PATH=/opt/homebrew/bin:$PATH npm run ledger:frame -- --in seed/ledger-frame/<batch> --verify --dry-run`. A term that a morning defined since the last dry run refuses the push with TERM_DEFINED and writes nothing (the catch-up's push met this on 2026-12-11, SPEC §0.4 row 758). The dry run on the push day catches it first, and it stamps the records with the push day's date, so its report is the push's. Read the report: Pace C's 2026 row before and after, check speed before and after and the cases the batch adds, each file counted or not and why, and the decided file's counts. JL reads it before typing the go.
11. **The CI rehearsal on the dry-run tree.** A content-only push skips CI (SPEC §9.2), so a test that reads `content/` and fails on the new findings would show up in the next code PR's CI, with `main` already red. Rehearse it first. In a scratch worktree of `main` (`/Users/kobol/Projects/UnveilingTracker-worktrees/frame-rehearsal`), after its own real `/opt/homebrew/bin/npm ci` (Turbopack refuses a `node_modules` that is a symlink), replace `content/` with a copy of the dry-run tree, then run `npm run check` (its steps include the tests that read `content/`), `npm run validate:all` on its own, so that its result is read alone, and `npm run build` (the site from that content). All must pass. Remove the worktree after (`git worktree remove --force`, since its `content/` is changed on purpose). `main` is never the first place a content pin fails.
12. **The push, on JL's typed go.** In the main checkout, from 05:30 to before 11:00 Taipei: `PATH=/opt/homebrew/bin:$PATH npm run ledger:frame -- --in seed/ledger-frame/<batch> --verify --push`. The first push is on or after Sunday 2026-12-20 from 05:30 Taipei (21:30 UTC on 2026-12-19), after the first supervised Saturday issue (2026-12-19). That is the default JL may overrule (SPEC §0.4 row 875). The CLI prints the warnings and the report before it writes a file. A refusal prints `REFUSED <reason>` and writes nothing; the runbook's "ledger-frame refused" section says what each line means. A signal (SIGTERM, SIGINT, SIGHUP) undoes the push and exits 128 plus the signal's number.
13. **What to look at after the push.**
    - The commit: `git log --oneline -1` reads `ledger-frame: <batch>`, and `npm run validate:all` in the main checkout gives 0 errors.
    - The deploy: Vercel's production deploy of that commit is READY.
    - The site: `/ledger` and one new finding page (`/findings/<id>`) answer 200 with the five security headers. A finding page shows a frame finding as it shows a seed.
    - The next morning's metrics file (`content/metrics/<next day>.json`) reads C's 2026 row as the report said. An entry recorded on the push day first counts in the metrics file of the day after.
    - The front page: an AI-role frame Landmark leads the AI-landmarks block; a Landmark without an AI role stays in the Ledger and off the front page.
14. **Fill the table below** (the stem to id map, the commit, C's row before and after) in a small docs PR, since only `scripts/publish.ts` pushes to `main`.

A pushed batch folder is never edited. A mistake after the push goes in a new batch (new files), or as a correction record (SPEC §4.10), or as a revert PR that JL merges. It is never a force-push and never an edited stored file.

## The overlaps with the catch-up's stored findings

A 2026 result that the catch-up already stored as Notable or Major, with a null frame, cannot be counted by Pace C, and a second finding for it is blocked by DUPLICATE (SPEC §8.14, §8.15, §0.4 row 875). Such a result stays uncounted, and it is listed here.

Read on 2026-12-13 from `content/findings/` and `seed/catchup/findings/`: no stored finding of 2026 is known to overlap a list read. All 31 catch-up findings, and every other stored finding of 2026, are results of AI work (a protein or materials design, a proof, a model or an agent). None has a subject among Physics World's ten, and no prize body read honours a 2026 result. Science's list was not readable, so its overlaps cannot be named yet. Each data PR lists the overlaps it finds, with the stored finding's id and the list's item, in its section below.

| Batch | List | Item | Stored finding | Status |
|---|---|---|---|---|

## Outside the row: results first public in 2025

A result first public in 2025 that a 2026 list honours (a 2026 prize for 2025 work, or a 2026 list's pick of an older paper) is refused from the 2026 frame. C's 2025 row is closed and is compared with earlier years, and a later batch must not grow it. The tool refuses such a file (CATCHUP_SPAN, in the frame's own words), and the decided file drops the candidate as `first_record_before_2026`. This note lists each such result a batch met, so that it is on record that it was seen and left out.

JL decided this on a card; JL may overrule it before the first push, and after a push only by a new batch (SPEC §0.4 row 875). No result is listed yet.

## Limits

- **A list's page links no paper.** Physics World's Top 10 page links people's pages and labs but no paper. The paper is one hop down through the list body's own earlier pages, and press is used only to find the paper, never cited. A paper that cannot be found that way is dropped.
- **Science's list is unreadable to our reader.** It may be out by about 2026-12-17. A route other than our reader may be used to learn which results it names; the findings cite their papers and never the list's page as a source of a claim. This is a decision for Kobol and JL when the list is out.
- **The set is small and late.** The Landmark bar asks for two reactions from different affiliations, none of them the finding's own makers, together with an entry at Checked or above, or for a Confirmed or Applied rung (SPEC §4.12, LANDMARK_BASIS). Pace C also applies the pre-v0.5 bar, which leaves a Landmark out when no counted entry has an old route or its basis rests on a post (SPEC §5.5). Expect a handful of findings, and a drop with its reason to be the normal outcome. The lists keep growing until about 2026-12-18.
- **A Landmark that C does not count yet is stored, not refused.** One case only: a Landmark at a counted rung whose basis the pre-v0.5 bar does not accept (a check by `experts`, `rerun` or `two_routes`, or a basis that rests on a post). The dry run prints it with its reason. A Landmark that rests on a preprint alone is refused (SPEC §8.15, "A Landmark below the bar is refused, not stored").
- **Check speed may gain cases.** A frame finding whose first counted entry is dated on or after 2026-12-10 can be a case in the check-speed table, possibly a long one. The dry run prints the change, and Claude and JL read it before the go.
- **The morning's title-only re-filing gap.** The morning's DUPLICATE sees a stored history finding by a DOI, an arXiv id or a trial id at any age, but not by a title alone. It is the gap the 57 seeds have, and it belongs to the morning's collect, not to this tool (SPEC §0.4 row 877). A batch's own DUPLICATE check does refuse a title that a morning already filed.
- **English only.** Every `zh` is null, so a frame finding joins the Chinese backlog with the Ledger's seeds (P6).

## Batches

Fill one row after each push (step 14). The stem to id map names each file's stem (`<first_published>-<nn>`) and the id the push gave it. C's 2026 row is as the report printed it, "N of M Landmarks with an AI role", or "no row".

| Batch | Push day | Files | The stem to id map | C's 2026 row before | C's 2026 row after |
|---|---|---|---|---|---|
