# KC2c: the concept pages read, and the eight discoveries' later records

Run on Kobol on 2026-12-10 from 12:55 to 13:15 Taipei (04:55 to 05:15 UTC), in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/catchup-2026`, on branch `catchup-2026` after merging the config
commits (`source-tiers.json` version 4). `package-lock.json` did not change, so no install was needed. The main checkout
was not touched. Weekly usage: **73 per cent** at the start and at the end, inside JL's 85.

## The concept pages

All six were read through the ordinary snapshot reader, on the entries the config PR added. No page was fetched around
the allowlist, and no user agent was changed. Nine of ten pages read; the tenth is a finding.

| Concept | Page | Result |
|---|---|---|
| What a preprint is | `info.arxiv.org/help/submit/` | 200, 8 passages |
| What screening is and is not | `info.arxiv.org/help/moderation/` | 200, 8 passages |
| What a preprint server is | `medrxiv.org/about/FAQ` | 200, 8 passages |
| What a preprint server is | `biorxiv.org/about/FAQ` | **403, not read** (below) |
| What Lean is | `lean-lang.org/about/` | 200, 8 passages |
| What a machine-checked proof is | `lean-lang.org/documentation/` | 200, 8 passages |
| What mathlib is | `github.com/leanprover-community/mathlib4` | 200, 8 passages |
| How a benchmark can mislead | the Erdős curator's AI-contributions record | 200, 8 passages |
| How a claim is walked back | `erdosproblems.com/11`, the 2026 case | 200, 8 passages |

Every passage is quoted word for word in `cards/learn-concepts.json`, with the final URL, the status, how it was
fetched and the time in Taipei.

### bioRxiv's about pages answer 403

`https://www.biorxiv.org/about/FAQ` and the bare-domain form both answer **403** to this run's user agent, with a 5 KB
block page. medRxiv, which runs on the same platform, answers **200** on the same path. The config entry is right and
the reader is right; the host refuses us. Nothing was done about it: changing the user agent to get past a block is
exactly what AGENTS.md forbids, and a server that refuses our reader is a fact about the source, not a problem to route
around.

**Nothing is lost for the Learn pieces.** medRxiv's FAQ answers the same question in the same words, and arXiv's own
submission and moderation pages carry the screening point. The concept card on preprints can be written from the three
pages that read.

For a later config PR: the entry `biorxiv-about` admits a page that cannot currently be fetched. It does no harm, since
a page that is never read is never cited, but whoever maintains the list should know it is inert while the 403 stands.

## The eight Learn discoveries: later records

Each of L-001, L-003, L-007, L-008, L-012, L-013, L-016 and L-018 was checked for a later record: through Crossref's
`update-to` and `updated-by` on the paper's DOI for the six with one, and through the curator's own record and the
problem page for the two maths items that rest on it.

**None has a later record.** No correction, no retraction, no expression of concern, no change to a curator's entry.
Each card now carries a `later_records` block saying when the check ran, how, and what it found, so a writer can state
plainly that these eight have stood as published rather than leaving the question open.

The walked-back case for the concept card is carded: Erdős problem 11, the claim the curator marks incorrect in 2026,
read from the problem's own page and from the curator's AI-contributions record.
