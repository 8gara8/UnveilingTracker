# KC3 on Kobol, part one

Run on 2026-12-10, from about 19:58 to 20:45 Taipei, on branch `catchup-2026` at `cbaff60` in the worktree
`UnveilingTracker-worktrees/catchup-2026`. The main checkout was not touched and stays clean on main.

`package-lock.json` has not changed since the worktree's own install, and `node_modules` is a real directory, so no
fresh `npm ci` was needed.

## The verify run found one error

`npm run catchup -- --in seed/catchup --verify` exited 1 with no warnings and this error:

> ERROR QUOTE_VERBATIM findings/2026-11-05-01.json: ai.evidence[0].quote: The quote is not in the fetched text of s1
> (https://doi.org/10.1126/science.aeh9311). Copy it word for word from that page, or cite the source it comes from.

Nothing was written, so the dry-run tree was not produced and the validate and the build wait on this.

The cause is the one KC2d wrote down for this item. Science's page answers 403 to our reader, so the only text we hold
for that paper is its abstract, fetched from Europe PMC and Crossref. The quote in the finding,

> "We built a separate learning model for each child, with no prior knowledge of speech or words."

is not in that abstract. The abstract's own nearest lines are "We trained cognitively feasible, child-specific models
on longitudinal home recordings from eight children across their first 1000 days of life" and "Each model learned
incrementally from a single child's ordered speech input without prior linguistic knowledge". The quote reads like a
fair paraphrase of those two sentences, which is exactly what the check exists to catch: it is not the source's own
words. Either quote one of the abstract's sentences as printed, or drop the quotation and state the method plainly.

## The sweep: thirteen findings are filed under the wrong first date

Codex found one case. It is not one case. See `KC3-preprint-sweep.md` for the full table, the five preprint pages read
on Kobol with their own submission lines, and the eight whose dates come from their DOIs because bioRxiv and the
university repositories refuse this reader.

## What was not done, and why

The build, the screenshots at 375 and 1280 px and the look at them were left for after the weekly usage reset. The
verify error blocks the dry-run tree the build needs, so they could not have run tonight in any case.

The snapshots were not copied into the main checkout and `--push` was not run. Both wait for JL's merge and JL's own
word.

## Re-run on 601d89a

Run in the worktree on 2026-12-10 from about 21:25 Taipei, weekly usage at 87 per cent (stop line 90, resets
2026-12-11 at 21:00 Taipei). Merged `origin/catchup-2026` at `601d89a`; `package-lock.json` unchanged, so no install.
`config/source-tiers.json` is at version 5.

**Both runs pass.**

`npm run catchup -- --in seed/catchup --verify` exited 0:

> Valid: 31 findings, 10 Learn pieces, 64 new terms, the special issue (2001 words).

No QUOTE_VERBATIM, PRIMARY_ONLY, ARTEFACT_FORMAT or INPUT_MISSING error, and no warning. The L-054 quote that was
the one error in part one now passes, as expected: the sentence is from the Science abstract this reader holds.

`npm run catchup -- --in seed/catchup --verify --dry-run` exited 0:

> Dry run for 2026-12-10: 31 findings, 10 Learn pieces, 64 new terms, the special issue (2001 words).
> Wrote the tree to logs/dry-run/catchup/ and validateAll() found no error on it.

The commit would hold 44 files under `content/`: 31 findings, 10 Learn pieces, the special issue, the glossary and the
archive index. `npm run validate:all` on the dry-run tree: **0 errors, 0 warnings**.

### How each refused page behaved

The fallback works exactly as intended, and the log says so for every one:

- **Eight bioRxiv and medRxiv pages.** Each was refused `not read (http_403, HTTP 403)` and then `read as the
  abstract from crossref`. The cited address stays the `/content/<DOI>v1` form, and the text behind it is the
  publisher's abstract.
- **SSRN.** `papers.ssrn.com/sol3/papers.cfm not read (http_403, HTTP 403)`, then `read as the abstract from
  crossref`. Same shape.
- **EarthArXiv.** No log line at all, which here means the page read plainly: the reader logs only a refusal or a
  fallback. The finding is now `2025-07-27-01.json`, its `first_published` is 2025-07-27 and its preprint source is
  `https://eartharxiv.org/repository/view/9742/`, so the version 5 config entry is doing its work.

So of the ten records, one is cited to a page we read and nine to an abstract we read under the page's address, which
is what the evidence actually supports.

### Not done, and why

The site build from the dry-run tree, the screenshots at 375 and 1280 px and the looks wait for the usage reset on
2026-12-11 at 21:00 Taipei. `--push` was not run and no snapshot was copied into the main checkout: both wait for JL's
merge and JL's own typed go. The main checkout was not touched.
