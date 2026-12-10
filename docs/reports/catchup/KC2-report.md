# KC2: the 44 kept items read again, for the writers (SPEC §12.7)

Run on Kobol on 2026-12-10 from 11:35 to about 12:30 Taipei (03:35 to 04:30 UTC), in the worktree
`/Users/kobol/Projects/UnveilingTracker-worktrees/catchup-2026`, on branch `catchup-2026`. The main checkout was not
touched.

## Why this batch ran

KC1's cards held one source and about two passages each, which is enough to rank an item and not enough to write one.
A six-part explainer needs what was found, how, each number with its source, who says so, which systems and makers, the
limits the paper itself states, and a rung history dated by its own records. The cloud writers work from the cards
alone, so anything the cards do not show is left out of the writing. This batch reads each kept item again and writes a
richer card in its place. Git keeps the KC1 card in the branch's history.

## The rules this batch worked under

| Rule | What happened |
|---|---|
| Usage | **85 per cent, JL's own line** (2026-12-10, 10:22 Taipei). Weekly usage was 71 per cent throughout, so it never bound |
| No reads 03:00 to 05:30 Taipei, over by 01:40 | Held: every read fell between 11:35 and 12:30 |
| Primary records only | Held: journal pages, makers' own posts, curators' records, code repositories |
| One request a second to a host, no credentials, 15 s timeout, 3 MB cap | The morning run's own snapshot code (`scripts/lib/snapshot.ts`) did every fetch |
| No dangerous detail, no personal details in passages | Held; the one dual-use paper stays off the list |
| Write no findings | Held: this batch writes cards, not records. The cloud writers write the findings |
| Touch no code | Held: only `docs/reports/catchup/` changed |

## What a KC2 card holds

For each kept item: its id, slug, field, proposed rung and route, AI role, would-be significance, whether it is a fall or
a big claim, the one-line case, and then

- **every source read**, each with its final URL, status, how it was fetched, the time in Taipei, the article types the
  page declares, how many characters were read, whether a login wall or an empty page was hit, the dates found on the
  page, and up to six passages quoted word for word;
- **the Crossref record** where the item has a DOI: type, container, publisher, the issued, online, print and posted
  dates, every author with the affiliations as printed, the author count, `update-to` and `updated-by` (so a correction
  or retraction notice shows itself), the relations, and whether a licence is recorded;
- **the paper's own abstract**, broken into passages, where Crossref carries one;
- **the links followed** from the item's own record, so a reader can see what was and was not chased.

## What came out

| | KC1 | KC2 |
|---|---|---|
| Cards for the kept items | 44 | 44 |
| Sources a card, on average | 1.0 | 2.2 |
| Passages a card, on average | about 2 | 11.9 |
| Cards with the full Crossref record | 0 | 29 |
| Cards with every author and the affiliations as printed | 0 | 29 |
| Cards carrying the paper's own abstract | 0 | 21 |
| Cards naming a correction or notice | 0 | 1 |

`kept-map.json` maps each kept id to its card, with the field, rung, route, AI role and dates beside it.

## Doubts the shortlist raised, and what KC2 found

- **L-033, the replication study's correction: settled.** Crossref records a correction of **2026-07-06**
  (`10.1073/pnas.2621051123`). The writer must read it and say in the finding what it changes.
- **L-031 (the co-scientist's fibrosis result) and L-037 (rare-disease diagnosis): a problem.** Both are proposed at
  Checked by peer review, and the only record this batch could read is the maker's own post. A Crossref search by
  subject did not find either paper, and the posts are rendered in the browser, so their own links cannot be followed.
  **Unless the writer finds the journal paper, both must be written at Claimed, not Checked.** The cards say so.
- **L-060 (AlphaGenome 2): the preprint was not found**, so the row stays a big claim at Claimed, counted in no number.
- **L-026 (Erdős 1196) and L-002 (the ten wrong proofs): read cleanly**, the curator's record and the problem pages
  together, 7 and 8 sources.
- **L-018 and L-021:** Crossref carries no abstract for these two (APS and ACS), so their cards hold the journal page
  and the Crossref record alone.

## What is thin, and why

- **Journal pages give one page each.** A publisher's page is rendered in the browser and carries no plain links to the
  preprint or the data, so following links from it yields nothing. What fills the gap is the Crossref record and the
  paper's own abstract, which together give the authors as printed, every date, any correction notice, and the paper's
  own words on what was found and what it does not show.
- **Reactions: none were recorded.** A reaction counts only as a verbatim quote of 25 words or fewer from a named
  outside researcher's own page or post, with name, affiliation, URL and date. None was found for any kept item in this
  batch, so every card's `reactions` is empty. Place 4 (preprints with named outside reactions) is still unswept, and it
  is the place where they would be.

## The Learn pieces: what was read and what a config PR needs

Read cleanly: mathlib4's own repository page, the Erdős problems' "defining machine" page, and the curator's
AI-contributions record, which carries both the benchmark concept and a real 2026 walked-back case (problem 11, marked
incorrect by the curator). The card is `cards/learn-concepts.json`.

Six pages were refused because no list admits them. The exact entries a config PR needs:

| Concept | Host | Paths | Why it is refused today |
|---|---|---|---|
| What a preprint is | `info.arxiv.org` | `/help/` | the arXiv entry admits `arxiv.org/abs/` only |
| What a preprint is | `biorxiv.org`, `medrxiv.org` | `/about/` | their entries admit `/content/` only |
| Machine-checked proof | `lean-lang.org` | `/about/`, `/documentation/` | the host is on no list |
| Machine-checked proof | `leanprover-community.github.io` | `/` | its entry admits `/mathlib4_docs/` only |

Also still waiting on a config entry, from KC1: `math.inc` for the sphere-packing formalisation.

## What is still unread

1. **Place 4**, preprints with two or more named outside reactions. arXiv refused this session's requests in the morning
   and answered again by noon, but the place was not swept in this batch. It is the one place that would give the
   reactions the cards now lack.
2. **The gluon amplitude paper**, which Crossref does not find by its subject.
3. **The sphere-packing formalisation** on `math.inc`.
4. **Three labs' posts**, FutureHouse, Sakana and Periodic, whose sitemaps this reader could not use.
