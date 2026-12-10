# KC1: the catch-up longlist read (SPEC §12.7)

Run on Kobol on 2026-12-10 from 10:25 to about 11:45 Taipei (02:25 to 03:45 UTC), in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/catchup-2026`, on a local branch `catchup-2026` cut from `origin/main` at
`aa586c0`. The main checkout was not touched.

## The rules this run worked under

| Rule (SPEC §12.7) | What happened |
|---|---|
| Kobol only, in a session JL starts | JL typed "longlist go" at 10:21 Taipei |
| Evenings, from 18:00 | **Changed by JL.** JL asked at 10:12 Taipei why it had to wait, and said go at 10:21. The reason for the evening slot is the shared usage window, not the mornings; everything else held |
| Nothing from 03:00 to 05:30, reads over by 01:40 | Held: every read fell between 10:25 and 11:45 |
| Start only under 80 per cent usage, stop at 80 | Held, and never approached. The morning run's record showed the seven-day window at 69 per cent; the account showed weekly usage at 71 per cent at the start and the same at the end. **Changed by JL for the batches that follow:** JL wrote at 10:22 Taipei, "don't stop at 79%, stop at 85% it's ok". The message reached this session after the reading was over, so KC1 ran under 80; KC2 stops at 85 |
| At most 1,000 OpenAlex credits a day | 120 used (two list requests of 100 and 10 pages, 10 credits each) |
| Primary records only | Held: every row cites a journal page, a maker's own post or a curator's record. No press, no explainer |
| No dangerous detail | One qualifying result was left out on purpose (below) |
| No agent, no change to `routine/` or the task | Held |

## What was read

- **Place 1, the labs' own posts:** the sitemaps of DeepMind, OpenAI, Anthropic, Isomorphic Labs, Lila Sciences, Arc Institute,
  Allen Institute, FutureHouse, Sakana and Periodic were listed, and 51 posts of 2026 were read in full. FutureHouse, Sakana and
  Periodic publish no sitemap this reader could use, so their posts were not swept; that is for KC2.
- **Place 2, OpenAlex:** the §5.1 `leading_ai` filter over 2026-01-01 to 2026-12-07 found **902 works**. The top 320 by citation
  count were listed, and 46 were read through their DOIs with Crossref and Europe PMC behind them.
- **Place 3, curators:** the Erdős problems list, its data file (1,221 problems, 236 marked proved, disproved or solved during
  2026) and its own AI record, which holds 209 dated entries naming the system and the outcome.
- **Place 4, preprints with named outside reactions:** **not swept.** arXiv's interface answered HTTP 429 to this session, so no
  sweep was possible. KC2 runs it.
- **Place 5, the five candidates P2 could not write:** three were read cleanly (Erdős 90, 728 and 1196). Two were not: the gluon
  amplitude paper, which Crossref does not find by its subject, and the sphere-packing formalisation, whose page sits on
  `math.inc`, a host no allowlist admits, so the fetch was refused unread. Keeping that one needs a `checkers.json` entry, which
  is a config PR after a Kobol read.

Every page was fetched through the morning run's own snapshot code (`scripts/lib/snapshot.ts`), so the same rules held: the run's
user agent, no credentials, a 15 second timeout, at most five redirects, a 3 MB cap and one request a second to a host. Page text
is kept outside the repo in `/Users/kobol/.unveiling/catchup/snapshots`. The 97 cards are in `docs/reports/catchup/cards/`.

## The result

**68 rows**, every one inside the span, in `docs/reports/catchup/longlist.md`:

| | Count |
|---|---|
| Rows in all | 68 |
| At Checked, through peer review, a machine-checked proof or a curator's record | 55 |
| Falls (walked back, wrong, or a result that did not hold) | 9 |
| Big claims waiting, with nothing outside the maker | 4 |
| Landmark if it holds | 1 |
| Rows resting on Anthropic's own systems | 4, and a fifth in part |

The shortlist that went to JL holds the top 40, then the 2 falls below that line, then the 4 big claims as close calls: 46 rows
for a Keep or Drop mark, with the other 22 below them.

## Two things left out on purpose

1. **A Science paper of 2026-08-06 on AI-designed bacteriophage genomes.** It would rank high. Writing it up means describing how
   whole working genomes were generated, which AGENTS.md rule 10 and SPEC §0.2 keep out of this repo. It is off the shortlist, and
   the Doc tells JL it can be written by its significance alone if JL wants it.
2. **Anthropic's dwarf-planet find of 2026-12-08**, one day past the span's end of 2026-12-07.

## Deduplication

No row shares a DOI, an arXiv id or a near title with any of the 59 stored findings (the Ledger's 57 and the two the mornings have
filed, `bio-2026-0002` and `earth-2026-0001`). The check runs again on the PR day and on the push day, since the mornings keep
filing.

## What KC2 must do

1. Run place 4 when arXiv answers.
2. Read the three labs whose sitemaps this reader could not use.
3. Settle the two P2 candidates: find the gluon paper by its record, and decide whether `math.inc` gets a `checkers.json` entry.
4. Read each kept row's own paper or preprint where the row cites a post, so the rung rests on the record and not the maker's word:
   the rare-disease work in NEJM AI, the co-scientist fibrosis paper, and AlphaGenome 2's preprint.
5. Read the correction Crossref records on the replication study (L-033), dated 2026-07-06.
6. Save JL's answers to `docs/reports/catchup/decided.md`.
