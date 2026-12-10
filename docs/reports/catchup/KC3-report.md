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
