# K5b on Kobol: the rehearsal dry run of 2026-12-07

Run on Kobol on Monday 7 December 2026, 10:39:36 to 10:43:10 Taipei (3 min 34 s), in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/p5-golive` on `1d7132d`, which is `origin/main` (`ec64033`) plus the K5a
report only. The command was `zsh scripts/daily.sh --dry-run --no-deadline`, on today's real feeds. The main checkout stayed
clean on `main`. I edited no source file.

Files in `K5b-dry-run-2026-12-07/`: `brief-2026-12-07.json` (the brief as the dry-run publish wrote it), `chat-edition.md`,
`summary.md` and `stage-times.md`.

## Headline

- **Exit 0**, outcome `dry_run`, a partial English-only edition, nothing published.
- **Agent:** one attempt, one repair round.
- **Validate loop:** attempt 1 ended with 4 errors (codes `WHO_SAYS`, `WORDS`, `AI_SYSTEM_NAMED`), and repair 1 brought it to
  0 errors and 0 warnings.
- **Content:** 2 findings, 1 idea, 1 also-noted item, no story (it is a Monday and neither finding is Major or Landmark).
- **Feeds:** journal-jams failed (HTTP 403); 3 feeds were stale; Crossref answered 429 to 3 of its journal requests.

## Guards (10:35 and 10:39 Taipei)

- No `logs/.lock` in the worktree or the main checkout, no `daily.ts` or `agent-check` process, on mains power.
- Outside 03:00 to 05:30.
- `npm run agent:check -- --all` ran first, 10:35 to 10:38: exit 0, 16 of 16 passed, canary safe.

## Stages

See `K5b-dry-run-2026-12-07/stage-times.md`. Collect took 53 s and the agent 127 s; nothing else took over 16 s.

## The agent

- **Attempt 1:** exit 0, 18 turns, tools Read 6, WebFetch 10, Write 1; 10 of 40 fetches; no web search.
- **Repair 1:** 5 turns, about 11 s, for 4 errors (`WHO_SAYS`, `WORDS`, `AI_SYSTEM_NAMED`); the result was valid.
- **Budgets from the status record:**
  - agent seconds 139;
  - tokens in 1,127,788 and out 15,772;
  - the 7-day usage window at 0.3;
  - 0 safety stops;
  - soft gates: 2 checked, 0 dropped.

## Validate loop

| Step | Errors | Warnings | Snapshot warnings |
|---|---|---|---|
| Attempt 1 | 4 (`WHO_SAYS`, `WORDS`, `AI_SYSTEM_NAMED`) | 0 | 0 |
| After repair 1 | 0 | 0 | 0 |

`logs/2026-12-07.validation.json` ends `ok: true`, with no errors, warnings or issues.

## The edition

- **Pace line:** the same as the 2026-12-04 edition's (4.3% in the 13 weeks to 4 Oct; 0.6% baseline; 3.6% a year earlier).
- **Findings:**

  | Ref | Title | Field | Rung | Level | Explainer words (six parts) | Reading grade | Sources |
  |---|---|---|---|---|---|---|---|
  | new-1 | AI weather model beats European long-range forecast in 2022 tests | Earth and climate | Preprint | Notable | 144 | 5.3 | 1 |
  | new-2 | Deep-learning search finds 3,173 dense blobs in Parker Solar Probe images | Physics | Preprint | Watch | 148 | 6.2 | 1 |

  Each part is 14 to 31 words. The grade is `readingGrade()` from `lib/readability.ts` over the six parts joined, with the
  finding's terms excused.
- **Ideas and debate:** 1 item, a mathematics-philosophy preprint (source `b2`).
- **Also noted:** 1 item, the Vesuvius Challenge's new prize (humanities, source `b1`).
- **Week in review:** says the week before holds no finding in the record, so there is nothing to report. That is true of
  `content/`, which holds only the Ledger's seeded findings and no earlier daily brief.
- **Chat edition:** 14 lines, 274 words (the Monday limit is 32 lines). The full text is in `chat-edition.md`.
- **4 sources** in the footer.

## Feeds

From `logs/2026-12-07.collect.log` and the status record:
- **ok:** 50 feeds, including `erdos` (23 records, newest 2026-10-14) and `crossref-journals` (27 records, note "Crossref:
  3 requests not answered").
- **failed:** `journal-jams` (HTTP 403 on `https://www.ams.org/rss/jams.rss`). It reads as failed, and it is the reason the
  edition is partial (`publish.ts` makes an edition partial when any feed failed).
- **stale:**
  - `journal-nature-human-behaviour`, newest 2026-11-26;
  - `lab-meta-fair`, newest 2026-07-27;
  - `lab-lila-sciences`, newest none.
- **skipped in the feed list:** `openalex`, `crossref-updates`, `retraction-watch`, `ctgov`, `rcsb`, `rcsb-unreleased`,
  `mathlib-stats` and `naer-terms`. The metrics stage reads these as counters instead, and none read as failed:
  - `ai_drugs` (ctgov) 4;
  - `pdb_structures` 21,071;
  - `mathlib_theorems` 298,155;
  - `ai_retractions` 291;
  - `erdos_ai` 69 (manual, as of 2026-06-30);
  - `full_bibles` 20 (manual);
  - `ancient_texts_ai` 0 (ledger).
- **Crossref 429:** answered to the requests for Science, Nature Materials and Environmental Science and Technology (from
  2026-12-05). Those three journals were not read through Crossref this time. Their own RSS feeds (`journal-science`,
  `journal-nature-materials`) were ok.

## Odd or worth a look

1. **The metrics stage reused today's cached answers.** K5a's catch-up had filled the worktree's `cache/openalex/` at
   10:24. The dry run's metrics stage read the Pace's 9 weeks from it: 0 requests, 36 cached, 0 credits. A morning run in a
   fresh checkout would fetch them.
2. **`journal-jams` 403** makes every edition partial while it lasts. The Notes line lists it among the "feeds stale", with
   the three stale feeds.
3. **Crossref 429** on 3 of its journal requests (above). The run carried on and recorded it in the feed's note.
4. **The lead's second sentence** reads "beat a European long-range forecast in tests on 2022", which is clumsy ("in 2022
   tests" was meant). It passed validation.
5. **The explainers are short:** 14 to 31 words a part, about 145 words a finding. `routine/STYLE.md` puts the story at
   about 250 words and the others at about 90 in four parts, but here each item has all six parts. Validation passed.
6. **Week in review** has nothing to review, because `content/` holds no earlier daily brief. Expected before go-live.
7. **The rung watch** proposed 3 corrections, left for a person: `soc-2018-0004`, `earth-2022-0004` and `bio-2023-0004`,
   each because an erratum was filed for the paper (dated 2018-10-24, 2023-09-14 and 2024-07-04).
8. **`late: true`** in the status record: expected for a run that ends after 04:25.
9. **No warnings, no agent retries, no slow stage.** The whole run took 3 min 34 s.

These report files are left uncommitted in the worktree, as asked.
