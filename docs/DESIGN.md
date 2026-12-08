# Unveiling Tracker design v0.5

2026-12-08 · JL · Replaces v0.4 in part · **Approved by JL on 2026-12-08 at 11:31 Taipei (03:31 UTC)**

> This is a frozen copy of the approved redesign plan, a Claude Doc
> (https://claude.ai/artifact/MjYpJSAX3rnNkDgCzyJ7VE). Change it only through a pull request. Where
> `SPEC.md` differs, the spec wins and lists the difference in its §0.4; the spec's §12 holds the v0.5
> redesign phase by phase.
>
> **Approved on 2026-12-08:** after answering the plan's eight questions on decision cards between 11:21
> and 11:23 Taipei (03:21 to 03:23 UTC), JL tapped "Go: freeze design, rewrite spec" on the card "Start
> the redesign with the design and spec rewrite?" at 11:31 Taipei (03:31 UTC).
>
> Design v0.4, settled by JL on 2026-11-22, follows below under "Design v0.4 (superseded in part by v0.5)"
> as history. Where the two differ, v0.5 wins. v0.4 keeps its section numbers, because the spec and its
> §0.4 rows cite them ("design v0.4 §5"); each part that v0.5 retires or changes is marked there.

| Version | Date | Changes |
|---|---|---|
| v0.5 | 8 Dec 2026 | The redesign after the first real morning (8 Dec) ranked 194 candidates and published no finding: a weekly issue on Saturday, with a scan every morning and a one-line chat reply between issues; a front page that is never empty, in a busy and a quiet order; five public routes to Checked with a badge naming the route, researchers' own posts as primary records of their own view, a "big if it holds" mark and a new measure, check speed; Learn pieces in place of the Sunday deep dive; a curated "2026 so far" catch-up of about 40 results; the daily brief, the Monday review and the Sunday deep dive retire; JL's eight answers of 8 Dec; the Chinese pass (P6) after the redesign ships |
| v0.4 | 22 Nov 2026 | JL's answers to eight more questions: written for JL and the people JL shares it with; the story of the day is the most significant finding; a Sunday deep dive; a Ledger of every Landmark since 2015; major harms to science reported as Setback items; primary sources only, with no outside explainers; Chinese terms in everyday Taiwan usage; the tagline. The daily Pace line also compares with a year earlier. |
| v0.3 | 22 Nov 2026 | Purpose reset by JL: stay up to date from sources JL can trust, understand each finding, stay inspired. Thesis Scoreboard dropped; a six-part explainer for every finding; the headline number now counted from outside our own picks; trust and safety rules; and JL's answers to six more questions |
| v0.2 | 22 Nov 2026 | JL's answers from the Q&A folded in: claims shown but only checked results counted, rung 3 renamed Checked, theology split into scored scholarship and an unscored Ideas and debate line, baseline 2015 to 2019, no regional angle, a Traditional Chinese edition |
| v0.1 | 22 Nov 2026 | First draft with eight open questions |

## Summary

**The tracker moves from a daily brief to a weekly issue, with daily scanning behind it and a front page that is never empty.** Results also reach the tracker sooner: a result climbs the ladder through any public outside check, not only journal peer review.

- **Rhythm.** The 03:15 run still scans every morning and files what it finds on the site. The product is one weekly issue on Saturday morning, which is also the chat edition.
- **Front page.** It leads with this week's developments when there are some. When there are none, it teaches: a Learn piece drawn from a real discovery, the trends and what they mean, and the big claims waiting for a check.
- **Evidence.** Checked means checked by someone outside the team, with a public record: peer review, a machine-checked proof, an independent rerun, named outside experts, or a curator's record. Each finding shows which route it took. Primary sources only, as before.
- **Catch-up.** A one-off "2026 so far": about 40 of the year's biggest AI-aided results at their honest rungs, published after JL approves the list.

**Why.** The first real morning (8 December) ranked 194 candidates and published no finding, and the site shows no 2026 result. The fastest AI-aided results, in mathematics especially, are checked by proof assistants and outside experts long before a journal prints them, and v0.4's rules accept only a few of those checks (mathlib and the Erdős problems list).

The purpose of v0.4 stands: keep JL, and the people JL shares it with, up to date on what AI is helping humanity discover, explained in plain words, drawn from primary sources, and honest about how sure we are.

## The rhythm: scan daily, publish weekly

**The Saturday issue is the product; the daily run feeds it and keeps the site current.**

| When | What runs | What JL sees |
|---|---|---|
| Every morning, 03:15 | Collect, rank and deep-read, as in v0.4. New developments are filed as findings with their rung and route. The rung watch looks for outside checks on open claims. | The front page's "This week so far" grows. The task's reply is one line: what was filed, or "nothing filed today". |
| Saturday, 03:15 | The same scan, then the weekly issue for Saturday to Friday: the week ranked, rung moves, big claims waiting, one trend note, one Learn piece. | The issue on the site by about 04:25, and in full as the task's reply (the chat edition). |
| Any morning, rarely | A Breaking development (below) is filed with its full explainer the same morning. | It leads the front page, and the reply that morning carries it in full. Still no alert. |

**The weekly issue,** in this order:

1. The week in one paragraph: what moved, and whether it was a busy or a quiet week.
2. The developments, ranked, each in two or three sentences with its rung and check route, linking to its finding page (the six-part explainer stays there). At most three come from one field (the cap in the plan's What stays table).
3. On the ladder: results that were checked, confirmed, disputed or fell this week.
4. Big claims waiting: unchecked claims that would matter a lot if they hold, and what would settle each.
5. The trend note: one number or chart from the Pace and counters, and what it means.
6. Learn: one explainer (this replaces the Sunday deep dive).

*Spec addition, not in the approved plan:* the issue also ends with "What didn't hold up this week" when anything fell (SPEC §4.16, `didnt_hold`), following the plan's rule that Disputed and Retracted are as prominent as the successes.

**Breaking** is for a development that would be a Landmark or a Major result under the new rules, or a famous result that falls. Expect about one a month at most; JL's own examples, if JL gives some, would set the bar.

**Time.** The first real morning (8 December 2026) took about 3 minutes, as the full dry runs before it did, of a 70-minute window (03:15 to 04:25), so the Saturday issue fits without moving the task or touching CyberTracker's 04:30 start. The issue's Pace figures come from the newest full Pace week, which ends on the Sunday before.

## The front page

**The front page always has something worth reading: news when there is news, and a lesson or a trend when there is not.** The blocks are the same every week; their order changes. The Claude Doc shows the two orders as a picture; this copy describes them in words.

A week is **busy** when at least one finding at Notable or above has been filed since the last issue, or a Breaking item is out. Every other week is **quiet**.

| Order | A busy week | A quiet week |
|---|---|---|
| 1 | **Lead:** the week's biggest result, or the Breaking item | **One honest line:** what was screened, and that nothing cleared the bar |
| 2 | **This week so far:** every finding filed since the last issue, each with its rung and route badge | **Learn something:** the Learn piece leads |
| 3 | **Latest weekly issue:** its headline and three lines | **Trends,** with the issue's trend note |
| 4 | **On the ladder:** rung moves since the last issue | **Big claims waiting** |
| 5 | **Big claims waiting** | **Latest weekly issue** |
| 6 | **Trends:** Pace A with its line, check speed and the counters, each with one plain sentence on what it means, and the issue's trend note | **On the ladder** |
| 7 | **Learn something** | **AI landmarks:** from the Ledger, newest first |
| 8 | **AI landmarks:** from the Ledger, newest first | |

- **A busy week** leads with the week's biggest result, then everything filed so far, the latest issue and the rung moves.
- **A quiet week** says so in one honest line (what was screened, and that nothing cleared the bar), and the Learn piece leads. *Spec addition:* the line never says "nothing happened" (SPEC §12.5).
- **Big claims waiting** gives the quiet days something to watch: each unchecked claim names the check that would settle it.
- **Trends** gives each number one plain sentence on what it means, and the issue's trend note stays there all week.
- **Learn** draws on our findings and the Ledger, so every lesson is a real discovery with primary sources, plus short concept cards (what a preprint is, what Lean is, how a benchmark can mislead). About a dozen pieces are written before the weekly pipeline goes live, so no week starts empty.
- The finding pages, the Ledger, Trends, the Glossary, What didn't hold up and the Archive stay, with route badges added. Past daily briefs stay readable in the Archive.

## Evidence for the AI age

**Report fast, label honestly, and count what someone outside the team has checked, wherever that check happens.** The five rungs stay (Claimed, Preprint, Checked, Confirmed, Applied, plus Disputed and Retracted); what changes is what lifts a result to Checked.

**Admit early.** Any primary record can open a finding at Claimed or Preprint: a preprint, a lab's technical report or model card, released code, data or weights, a formal proof, or a benchmark result anyone can rerun. As in v0.4, such a finding is at most Notable and counts in no number.

**Five routes to Checked,** each needing a public record by someone outside the team:

| Route | What counts | What we link |
|---|---|---|
| Peer review | A paper in a journal or a refereed conference, as in v0.4 | The paper |
| Machine-checked proof | A Lean, Coq or Isabelle proof accepted outside the team: merged into mathlib, recorded by a curator, or confirmed by a named outside mathematician to state the right theorem | The proof, the merge or the curator's entry |
| Independent rerun | Another team reports reproducing the result with the released code, data or weights | Their repository, preprint or post |
| Named outside experts | Two or more named researchers from different institutions, outside the team, say on their own page or account that they checked it; praise alone is not a check | Their posts, with a snapshot kept |
| Curator or organizer | A problem-list curator, competition or benchmark organizer, or prize body records the result (v0.4's checker list, widened) | The curator's page |

**Confirmed** stays as in v0.4: an independent paper, or a trial meeting its endpoint, and now also two Checked routes from different parties. **Applied** is unchanged.

**Route badges.** Each finding shows how it got its rung, such as "Checked · Lean proof" or "Checked · rerun by another team". An "Open" badge marks a result whose code, data or weights are public, which is what makes a fast check possible.

**Big if it holds.** An unchecked claim that would be Major or a Landmark if it holds gets that mark and one line on what would settle it. It stays at most Notable and uncounted, and shows in "Big claims waiting" until it is checked or falls.

**Landmarks** need Checked through an outside route plus two named outside experts saying it matters, or Confirmed or Applied. A researcher's own post now counts as a reaction; in v0.4 only listed hosts did.

**What counts in the numbers:** Checked and above, as in v0.4, with the wider Checked. The counters mark the date the rules changed. Pace C (AI's share of the Landmarks) keeps the old Landmark bar, so its trend against the 2015 to 2019 baseline stays fair. Pace A and B are journal shares from OpenAlex and do not change.

**A new measure, check speed:** the median days from a result's first public record to its first outside check, by route. It tests JL's point that the old process is too slow, with data rather than opinion.

**What stays strict:**

- Primary sources only. No press, magazines or outside explainers; a researcher's own post is a primary record of that researcher's own view. *Spec addition:* a post never lifts the poster's own result (SPEC §4.12).
- A maker's own claim never lifts its own result. For example, in October 2025 a lab said its model had solved ten open Erdős problems, and the list's curator answered that it had found existing solutions in the literature. *(This account is recalled in the plan and not yet cited; the catch-up will cite the records before it is used anywhere on the site.)*
- Disputed and Retracted lead "What didn't hold up", as prominent as the successes.
- Every claim says who says so, and the dangerous-detail rule is unchanged.
- X often cannot be read without a login, so a post there counts only when the run can read it and keep a snapshot. Bluesky, Mastodon (Mathstodon) and personal pages can be read.

## The curated catch-up: 2026 so far

**A one-off set of about 40 of 2026's biggest AI-aided results, written as findings under the new rules and published after JL approves the list.**

**Span and size.** 1 January 2026 to launch, about 40 items (30 to 60), no per-field quota. Each is dated by its own records, so the site never pretends it was reported live; a "Catch-up" mark says so.

**How items are chosen:**

1. A longlist of about 100 from five places: the labs' own posts and model cards since January; OpenAlex's 2026 papers in the leading journals that name an AI role; curators' records (the Erdős problems list, mathlib, benchmark organizers, prize bodies); preprints with named outside reactions; and the five 2026 candidates the Ledger build could not write (the unit-distance conjecture disproof, Erdős problems 728 and 1196, the gluon amplitudes conjecture and the sphere-packing formalisation).
2. Ranked by how much it matters times how well it is checked, with a one-line case and a proposed rung for each.
3. JL reviews a shortlist of about 40 in one table: keep, drop or add JL's own.
4. Each kept item gets the six-part explainer, its rung history from its own records, and the validator's checks.
5. It publishes as a "2026 so far" special issue, and the strongest items feed the front page's Learn piece for the first weeks.

**Honesty.** Claims that were walked back or disputed are included, so "What didn't hold up" starts with real cases. A result that passes the new Landmark bar may also join the Ledger.

**Cost.** The reading runs on Kobol, since the cloud container cannot reach many publishers' pages. It is spread over a few evenings, never from 03:00 to 05:30 (this morning and CyberTracker's), so no morning run is crowded. OpenAlex use is small next to the Pace backfill. JL's part is the shortlist review, about 15 minutes.

## What stays and what changes

**The purpose, the honesty rules and most of the machinery stay; the publishing rhythm, the front page and the route to Checked change.**

| Part | v0.4, as built through P5 | After the redesign (v0.5) |
|---|---|---|
| Daily run at 03:15, done by 04:25 | Publishes a daily brief | Same run; files findings on the site, one-line reply |
| Daily brief as the product | The front page and the chat edition | Retired; past briefs stay in the Archive |
| Monday week in review | One of three edition types | Becomes the Saturday weekly issue and the chat edition |
| Sunday deep dive | A Ledger finding retold | Folded into the weekly Learn piece |
| Front page | The newest brief, empty on a quiet day | Never empty: this week, the issue, Learn, trends, rung moves, big claims waiting |
| Verification Ladder | Five rungs; Checked mostly means a journal | Five rungs; Checked through any of five outside routes, with a route badge |
| Numbers | Checked and above | Checked and above, with the wider Checked; Pace C keeps the old bar |
| Primary sources only | Enforced | Unchanged; researchers' own posts allowed as their own view |
| Six-part explainer | Every finding | Unchanged, on the finding page |
| Seven fields, field cap | At most two per field a day | At most three per field in the issue's ranked list |
| The Pace A to D | One sentence a day, charts on Mondays | The trend block on the front page; charts in the issue and on Trends |
| Landmark Ledger | 57 entries, none from 2026 | Stays the long-run archive; new Landmarks under the new bar |
| No alerts, morning only, before 08:00 | Yes | Unchanged |
| No predictions scored | Yes | Unchanged |
| Paper look, dawn gold | Yes | Unchanged |
| Chinese pass (P6) | After go-live | After the redesign ships |

## Settled with JL on 8 Dec

JL answered the plan's eight questions on decision cards between 11:21 and 11:23 Taipei (03:21 to 03:23 UTC), then approved the plan at 11:31 Taipei (03:31 UTC).

| # | Question | JL's answer | What it changes |
|---|---|---|---|
| 1 | Which day does the weekly issue come out? | Saturday, ready by about 04:25, covering Saturday to Friday | The Saturday run adds the issue after its scan; the task keeps 03:15 |
| 2 | What reaches JL in chat between issues? | One line a day, the full issue on Saturday, and a Breaking item in full on its morning | The task's reply shrinks to one line on other mornings; still no alert |
| 3 | Which records may count, beyond journals and preprints? | Lab reports, model cards, released code and weights, formal proofs, curators' records, and researchers' own posts (their pages, Bluesky, Mastodon, or X when readable) | More primary records open a finding; a post counts only when read and snapshotted |
| 4 | How do the new checks show on the ladder? | Five rungs as now, five routes to Checked, a badge naming the route | A route on every Checked step and a route badge on every finding |
| 5 | What do the numbers count? | Checked and above with the wider Checked; big unchecked claims shown apart and uncounted | "Big claims waiting" on the front page and in the issue; the counters carry the date the rules widened |
| 6 | What span and size for the catch-up? | 2026 so far, about 40, after JL reviews the shortlist | A longlist of about 100, a shortlist table for JL, then the "2026 so far" special issue |
| 7 | What may a Learn piece draw on? | Our findings and the Ledger, plus short concept cards (what Lean is, what a preprint is, how a benchmark can mislead), all primary-sourced | Learn pieces of two kinds, about a dozen written before the weekly pipeline goes live |
| 8 | When does the Chinese pass (P6) come? | After the redesign ships | P6 follows the weekly pipeline and is built on the new design |

## Defaults JL can overrule

JL can overrule any of these in a pull request, without a new card:

- The Pace A share stays the headline of the trend block, with check speed beside it.
- Landmarks made without AI stay in the Ledger as background for Pace C, off the front page.
- Breaking is expected about once a month.

The spec's §12 makes the build choices the plan leaves open (the names of the routes, records and rules, the busy test and the publishing path), each with its reason in §0.4.

## Order of work

**Nothing was built before JL approved this plan. Then four pull requests, each reviewed by Codex and merged by JL, with the catch-up's reading running beside them.**

1. **Sign-off (R0, `r0-redesign`, PR #9).** JL answered the cards; this design is frozen as v0.5 and the spec rewritten to match, in one pull request that changes no code. The P5 report shrinks to a short close-out in the same pull request.
2. **Evidence and records (R1, `r1-evidence`).** The five routes to Checked, route badges, the "big if it holds" mark, researchers' posts as sources, check speed, and the new records (the weekly issue, Learn pieces) in the validator.
3. **Catch-up longlist,** alongside R1 and R2: about 100 candidates read on Kobol, then the shortlist table for JL's review. No pull request.
4. **Site (R2, `r2-site`).** The new front page, the issue page, Learn, Big claims waiting and route badges, checked with screenshots on Kobol at phone and desktop widths.
5. **Catch-up publish (`catchup-2026`).** The approved items written, checked and published as "2026 so far". From here the front page has a full year behind it.
6. **Weekly pipeline (R3, `r3-weekly`).** Daily filing, the Saturday issue, Breaking and the new chat replies, with dry runs on Kobol before the first real Saturday.
7. **Then P6,** the Chinese pass, on the new design, and Calibration about four weeks after the weekly pipeline goes live.

**Meanwhile** the 03:15 task keeps publishing the daily brief as built, so the Pace state stays current and the shared machinery (collect, the agent, publish, the task's reply) keeps being tested. The supervised mornings go on (Wednesday 9, Sunday 13 and Monday 14 December) and are watched as part of the R phases.

**Cost.** Build work runs in the cloud container. Kobol runs the live reads, the screenshots, the dry runs and the catch-up, each started from a message JL types. The daily filing costs about what the daily brief costs, and the Saturday issue adds one longer agent pass a week.

---

## Design v0.4 (superseded in part by v0.5)

2026-11-22 · JL · Replaced v0.3 · **Settled by JL on 2026-11-22 at 15:07 Taipei (07:07 UTC)**

> Kept as history. It was the frozen copy of the settled design doc, a Claude Doc
> (https://claude.ai/artifact/Tx43w33Ygf52wVXpSprt1B, revision 95), settled after three rounds of
> questions on decision cards, when JL tapped "Settled, write the spec" on the card "Is the design settled
> now, so we can start to build?" at 15:07 Taipei. P0 to P5 built it.
>
> **What v0.5 retires or changes here** (each spot is marked below): the daily brief as the product and the
> chat edition, the story of the day, the Monday week in review and the Sunday deep dive (§5), the daily Pace
> sentence (§4), two items per field a day (§2), the Brief record (§6), Checked as mostly a journal and the
> Landmark bar (§2), and the build phases (§9). The explainer, the fields, the kinds, the AI role, the Pace
> A to D, the Ledger, the trust and safety rules, the visual design and the decisions in §9 stand unless
> marked. English first (JL, 2026-12-03) moved the Chinese pass and the `/zh/` pages to P6, after the
> redesign ships (v0.5, answer 8).

### Summary (v0.4)

**The Unveiling Tracker is a morning brief, on Taipei time, that keeps JL, and the people JL shares it with, up to date on what AI is helping humanity discover, explained in plain words, drawn from primary sources, and honest about how sure we are.** It covers science, mathematics, the social sciences, theology and the humanities. JL does not trust traditional media, so every item links the paper, proof or official record it rests on.

Each morning it answers three questions. What was found? What does it mean, in words a curious generalist understands? And how sure are we? Over the weeks it also answers JL's hunch: are AI-driven discoveries picking up?

Two ideas carry the design. The **explainer** tells every finding in the same six short parts, so JL can understand it and be inspired by it without a specialist's training. The **Verification Ladder** moves every finding from Claimed to Preprint, Checked, Confirmed and, later, Applied, and only Checked and above count in the numbers. Its top rung is the doorway to the application layer JL wants later.

It runs the way the siblings do: one public repo, a Kobol desktop task, Vercel, no alerts, done well before 08:00 Taipei.

#### Settled with JL on 22 Nov

| Question | JL's answer | What it changes |
|---|---|---|
| Purpose | Keep me up to date from sources I can trust, clearly, in words I understand, and keep me inspired | Explanation and trust come before measurement |
| Predictions | Not important, and not fully formed | No Thesis Scoreboard; the Pace answers whether discoveries are picking up |
| Cadence | A daily brief, plus a Monday week in review | Monday carries the week's big picture and the charts *(v0.5: retired from R3; a Saturday weekly issue, with a scan every morning)* |
| What counts | Claims shown, only checked results counted | Claimed and Preprint items appear, marked; only Checked and above count |
| Fields | Seven fields, AI research out | AI progress appears only as Capability items |
| Theology | Both, with scholarship scored | Texts and translation are counted; new ideas run in an unscored Ideas and debate line |
| Before-AI period | 2015 to 2019 | Every baseline and trend chart starts in 2015 |
| Regional angle | None | No Taiwan line or country count; findings on merit alone |
| Language | English plus Traditional Chinese | The site has both with a switch; the morning message stays in English; the name stays "Unveiling Tracker" *(English first, JL, 2026-12-03: the Chinese pass is P6, after the redesign ships)* |
| Explanation depth | Like the sample | The story of the day runs about 250 words in six parts; other items about 90 words in four *(v0.5: the story of the day retires from R3; the six parts stay on every finding page)* |
| Morning message | Story in full, others as one-liners | The Claude app message carries the story of the day in full and one line per other item; about three minutes *(v0.5: retired from R3; one line a day, the issue in full on Saturday, a Breaking item in full on its morning)* |
| Findings made without AI | Only Landmark ones | They appear, marked "no AI role", only when they change a field; every other item involves AI |
| Numbers | One line daily, charts on Monday | Each brief carries the Pace sentence; the charts appear in the Monday review and on the Trends page *(v0.5: the daily sentence retires from R3; the front page's trend block, the issue's trend note and Trends)* |
| Field balance | Best stories, two per field at most | Merit first, but no field gets more than two items a day *(v0.5: at most three per field in the issue's ranked list)* |
| Pictures | The paper's own figure, if allowed | The site shows the key figure with credit when the licence allows; the morning message stays text |
| Audience | Me and people I share it with | Each finding gets its own link and share preview; readers can report errors, which Claude checks against the sources |
| Story of the day | Most significant first | Landmark, then Major, then Notable; among equals, the one a generalist will find most striking *(v0.5: retired from R3; the front page's Lead is the week's biggest result or the Breaking item)* |
| Sunday | A Sunday deep dive | One past finding from the Ledger retold in about 500 words, with what has happened since *(v0.5: retired from R3; folded into the weekly Learn piece)* |
| History | Landmarks since 2015 | About 100 of the biggest findings since 2015, with or without AI, checked in the build; the baseline for AI's share of the big news |
| AI harming science | Yes, when it is major | Fake papers, flawed AI results and mass retractions run as Setback items; the Monday review gathers them *(v0.5: the weekly issue carries them)* |
| Outside explainers | None, primary sources only | Go deeper links the paper, its data or proof, and the lab's own post; press is never linked |
| Chinese terms | Everyday usage, English once | Taiwan's everyday science usage, with the English term in brackets the first time; the Glossary adds the official term |
| Tagline | What AI is helping us discover, explained | Under the name on every page, with a Chinese version |

#### What the review changed

| What I found | What changed |
|---|---|
| v0.2 was built for measurement, like CyberTracker, but your goal is understanding and inspiration | A six-part explainer for every finding; the numbers shrink to one line a day |
| The Climb counted findings the drafting agent itself chose, so it could not fairly test your hunch | The headline now uses an outside count: AI's share of papers in leading journals, against 2015 to 2019 |
| Plain words can drift from what the paper says | Every sentence traces to a source; the validator checks jargon, sentence length, hype words and reading level |
| AI labs are the loudest source, and they gain from their own claims | Lab-only claims stay Claimed; independent expert reactions are quoted when they exist |
| Biology findings can carry dangerous detail | No methods, sequences or steps that could help cause harm |
| Little is published over the US weekend | Monday is the week in review; Sunday is a deep dive from the Ledger (JL, 22 Nov) *(v0.5: retired from R3; the Saturday issue covers Saturday to Friday)* |
| Seven rows of field levels a day is noise for a generalist | Field counts move to the Monday review *(v0.5: the weekly issue)* |
| New terms pile up | A Glossary page in both languages |
| OpenAlex indexes papers weeks late | The last eight weeks of every count are marked provisional |

You will also be able to reply to any morning message to have an item explained more simply (to confirm in the build).

### 1. Product overview

> **v0.5:** from R3 the product is the Saturday weekly issue, with findings filed on the site every morning and a
> front page that is never empty ("The rhythm" and "The front page" above). The daily brief below is the product P0 to
> P5 built, and past briefs stay readable in the Archive.

**A daily brief that tells JL what AI is helping to discover, what it means and how sure we are, in about six minutes.** It is not a science news feed and not a paper database. It picks the few findings that matter, explains each so a curious generalist understands it, and links to the paper.

#### Reader

JL: college-educated with a wide background, not a working scientist, and wary of traditional media. JL reads the brief in the Claude app before 08:00 Taipei, to stay informed and inspired. The test for every item is simple: could JL explain it to a friend after one reading? The site also carries a Traditional Chinese edition behind a language switch. It is written for JL and the people JL shares it with, so every finding has its own link and share preview (JL, 22 Nov).

#### What makes it different

1. **Explained, not just reported.** Every finding is told in the same six parts, with jargon defined and one line of background, and a Glossary grows with every brief.
2. **Primary sources only.** Every item links the paper, preprint, proof, dataset or official statement. Press and outside explainers are never linked (JL, 22 Nov).
3. **The Verification Ladder on every item:** Claimed, Preprint, Checked, Confirmed, Applied. A lab's announcement and a result others have checked never look the same.
4. **An AI role on every item,** including "no AI role" on the rare Landmark made without AI, so the biggest news is never missed.
5. **What didn't hold up.** Claims later walked back, not reproduced or retracted are recorded as carefully as the ones that held.
6. **Theology and the humanities beside the sciences,** which no science tracker covers.
7. **A sibling of the other trackers,** with the same family look and tab bar (ME, Europe, Cyber, Unveiling).

#### Name and home

- **Name:** Unveiling Tracker (JL, 22 Nov), in both languages.
- **Repo:** `8gara8/UnveilingTracker`, public, code and daily content together, like the siblings.
- **Site:** `unveilingtracker.vercel.app` if free; the address lives in config.
- **Tagline:** "What AI is helping us discover, explained" (JL, 22 Nov). In Chinese, 「AI 正在幫我們發現什麼，說清楚、講明白」, a draft JL can change.

### 2. Editorial model

> **v0.5:** from R3 findings are filed every morning and ranked once a week in the issue, at most three per field;
> the story of the day and two items per field a day retire. Checked widens to five outside routes and the Landmark
> bar changes ("Evidence for the AI age" above); the fields, kinds, AI role and significance levels stay.

**A finding makes the brief if a curious generalist would want to know about it and it clears a bar of significance: typically one story of the day and two to four more items.** A quiet day may have fewer. Each item carries a field, a kind, an AI role, a ladder rung and a significance level.

#### Fields

| Field | Examples of what counts |
|---|---|
| Mathematics | AI-found proofs or counterexamples, Erdős problems settled, proofs checked in Lean |
| Physics | Results where AI proposed, fitted or controlled something (fusion plasma control, particle physics analysis) |
| Chemistry and materials | New compounds or materials made and tested, AI-run labs, catalysts, batteries |
| Biology and medicine | Protein design, AI-found drugs entering or passing trials, new biology found by models |
| Earth and climate | Weather and climate models, geology, ecology |
| Social science | Replications, AI-run experiments and surveys, economics and history at new scale |
| Theology and humanities | Scored: ancient texts read or dated, scripture translated into new languages. Unscored: new ideas about AI, mind and faith |

At most two items come from one field each day, so biology and medicine cannot fill every brief (JL, 22 Nov). *(v0.5: at most three per field in the issue's ranked list, from R3.)*

#### What counts

| Kind | Bar |
|---|---|
| Result | A specific finding, proof or object, with a paper, preprint or formal record |
| Capability | A measurable jump in what AI can do for discovery (a benchmark or a first) |
| Check | A replication, refutation, retraction or independent confirmation of an earlier claim |
| Infrastructure | Compute, data, open models or labs built for science |
| Policy and people | Funding, rules on AI authorship, prizes, notable moves |
| Idea | A notable new argument about AI, mind or faith; never scored, shown only in Ideas and debate |
| Setback | AI harming science: fake papers, flawed AI results or mass retractions. Reported when major, gathered in the Monday review, never counted as a discovery (JL, 22 Nov) |

A finding made without AI appears only if it is a Landmark, marked "no AI role" (JL, 22 Nov), so the biggest news is never missed while the brief stays about AI.

A script picks candidates before the model reads anything, from preprint servers, journals, institutions' own news releases and trial registries. It ranks them and keeps at most 40; the model reads at most 15 closely. Long-running stories, such as an AI-found drug moving through trials, return only on new facts.

#### The Verification Ladder

1. **Claimed:** an announcement, blog post or talk; no paper yet. Shown, marked, never counted.
2. **Preprint:** a paper is public but not reviewed. Shown, marked, never counted.
3. **Checked:** peer-reviewed in a recognised venue, machine-checked (a Lean proof), or accepted by a recognised checker such as a prize committee or the Erdős problems site. From this rung a finding counts. *(v0.5: Checked through any of five outside routes, each with a public record and a route badge: peer review, a machine-checked proof, an independent rerun, named outside experts, or a curator's record.)*
4. **Confirmed:** reproduced or verified by a team other than the authors, or a trial meets its endpoint. *(v0.5: also two Checked routes from different parties.)*
5. **Applied:** in use outside the lab (a drug approved, a material in a product). The application layer takes over here.

A rung can also go down: **Disputed** or **Retracted** move the item to What didn't hold up. Every rung change is dated.

#### The AI role

One primary role per item: **AI-proposed** (a hypothesis or design), **AI-solved** (a proof, structure or answer), **AI-ran** (an autonomous lab or agent did the work), **AI-tool** (a model was one instrument among many), **AI-checked** (AI verified or refuted something), or **No AI role**. Each carries a confidence: **Confirmed** by someone other than the claimant, or **Claimed** by the lab that benefits. Press reports are never a source (JL, 22 Nov). Every item about Anthropic or Claude says the tracker is written by Claude, made by Anthropic.

#### Significance

- ●●●● **Landmark:** a famous open problem, a new class of drug or material, a result that changes a field.
- ●●●○ **Major:** a top-venue result that independent experts call important.
- ●●○○ **Notable:** a solid advance in a subfield.
- ●○○○ **Watch:** early or narrow, but worth following.

Landmark needs at least two independent expert reactions or the Confirmed rung. Claimed and Preprint items are capped at Notable. *(v0.5: a Landmark needs Checked through an outside route plus two named outside reactions, which may be researchers' own posts, or Confirmed or Applied; Pace C keeps this v0.4 bar. The cap at Notable stays, and a big unchecked claim gets the "big if it holds" mark.)*

### 3. How each finding is explained

> **v0.5:** the six parts stay on every finding page. The story of the day retires from R3; the weekly issue gives each
> development two or three sentences, and a Breaking item carries its explainer in full.

**Every finding is told in the same six parts, so JL always knows where to look and never needs a specialist's training.** The story of the day gets all six in about 250 words, like the sample in the thread. Other items get the first four in about 90 words, with the rest on the site.

| Part | What it says | Rule |
|---|---|---|
| What was found | The result, in one or two sentences | No jargon; numbers with units and a comparison |
| Why it matters | What it changes, for science or for people | Concrete; never "revolutionary" |
| How AI helped | What the AI did and what people did | Names the AI system and who built it |
| How sure we are | The ladder rung and who checked it | Names who says so, and any conflict of interest |
| Background | The one idea you need, in a line | Linked to the Glossary |
| What it could lead to | A possible use or next step | Always labelled a possibility; seeds the application layer |

Each item ends with **Go deeper**: the paper, its data or proof, and the lab's own post. Press and outside explainers are never linked (JL, 22 Nov).

**Writing rules the validator checks.** Sentences under 25 words. A technical term is defined the first time it appears, or links to the Glossary. A banned list of hype words ("revolutionary", "game-changing", and "breakthrough" unless the item is a Landmark). Every sentence traces to a cited source, and every number comes from the source, never an estimate. An English reading-level score of grade 12 or below.

**Asking for more.** JL can reply to the morning message, for example "explain item 2 more simply", and Claude answers from that day's sources (to confirm in the build).

#### Sample: a story of the day

Written from a real result of February 2024 to show the style.

> **A scroll burned by Vesuvius is read without being opened** Theology and humanities · AI as a tool · Checked
>
> **What was found.** Three students used AI to read more than 2,000 Greek letters, about 5% of a scroll that was turned to charcoal when Mount Vesuvius erupted in AD 79. The scroll has never been unrolled.
>
> **Why it matters.** Hundreds of scrolls from the same buried library at Herculaneum are still rolled up, too fragile to open. This showed that whole passages can be read without touching them.
>
> **How AI helped.** X-ray scans show the rolled layers, but the ink is carbon on charred papyrus, so it barely shows up. A machine-learning model learned to spot the faint traces the ink leaves on the papyrus fibres, and people then read the letters it revealed.
>
> **How sure we are.** Checked. Papyrologists reviewed the readings before the $700,000 Vesuvius Challenge prize was awarded in February 2024. The passage, probably by the philosopher Philodemus, asks whether scarce pleasures are greater than plentiful ones.
>
> **Background.** "Virtual unwrapping" means flattening the layers of a 3D scan in software, so the scroll stays rolled and intact.
>
> **What it could lead to.** Works lost for 2,000 years could be read again if the method scales to whole scrolls. This is a possibility, not yet a result.
>
> **Go deeper.** The prize announcement and the paper on the scanning method (linked in the real brief).

### 4. The Pace: is it picking up?

> **v0.5:** the daily Pace sentence retires from R3. The Pace A to D stay: the front page's trend block (Pace A as its
> headline, check speed beside it), the issue's trend note and Trends. The counters mark the date the rules widened,
> and C keeps the v0.4 Landmark bar of §2.

**The Pace answers JL's hunch in one sentence each morning: are AI-driven discoveries picking up compared with 2015 to 2019?** Scripts compute every number from public data; the model never writes one. The daily brief carries the sentence, and the charts appear on Mondays and on the Trends page (JL, 22 Nov). The sentence compares the latest firm 13 weeks with 2015 to 2019 and with the same weeks a year earlier, so it shows both how far AI has come and whether it is still picking up.

- **A. AI in leading journals (the headline).** The weekly share of papers in leading journals (such as Nature, Science, Cell, PNAS, Physical Review Letters and Annals of Mathematics) whose title or abstract names AI methods, per field, from OpenAlex. It is counted from outside our own picks, so it can fairly test the hunch.
- **B. The Flood.** The same share across all papers in each field. It measures adoption, not discovery, and says so.
- **C. AI's share of the big news.** Of the Landmark findings in the brief, the only level where findings made without AI also appear, the share with an AI role. It rests on our own picks and Landmarks are rare, so it is shown but never used as the headline. The Ledger's history of every Landmark since 2015 gives it a before-AI baseline (JL, 22 Nov).
- **D. Hold rate.** Of AI claims made six or more months ago, the share that reached Checked, against the share disputed or retracted.

Field counters, each dated: Erdős problems solved with AI credit, theorems formalised in Lean's mathlib, AI-found drugs in each trial phase (ClinicalTrials.gov), protein structures deposited, retractions of AI-assisted papers (Retraction Watch data via Crossref), languages gaining a full Bible each year (Wycliffe Global Alliance), and ancient texts read with AI help. The Ideas and debate line is never counted.

The sentence says "faster than before AI" only when the data clears a set threshold with at least 30 cases; otherwise it says "no clear change". OpenAlex indexes papers weeks late, so the last eight weeks of every count are marked provisional.

#### Trends page

One page on a shared time axis from 2015 to today: A and B per field as small multiples, C, D, the counters, and dated markers (AlphaFold 2 in 2020, ChatGPT in November 2022, the AlphaFold Nobel in October 2024, others from config). Weekly and monthly views, never daily raw counts. Every metric file is kept per day in git, so the history grows on its own and can be recomputed.

### 5. Page design

> **v0.5:** retired from R3: the daily page, the Monday week in review, the Sunday deep dive and the daily morning
> message below give way to the front page, the Saturday weekly issue (also the chat edition), the one-line daily reply,
> Breaking and Learn pieces (above). Past briefs stay readable in the Archive. The other pages, the explainer, the
> correction and degradation rules and the reader reports stay.

**One page per morning, read in about six minutes, with the Pace sentence and the story of the day readable in two.** About 1,000 words, hard cap 1,300, counted by the validator; the Chinese edition gets its own cap in characters.

1. **Masthead.** Taipei date, edition time, the Pace sentence, the tab bar (ME, Europe, Cyber, Unveiling) and a language switch (English, 中文). No day count.
2. **The Lead.** At most 60 words on what today adds up to, written last, each sentence tied to its items.
3. **Story of the day.** One finding in all six parts, about 250 words, with the paper's own figure on the site when its licence allows (JL, 22 Nov). It is the day's most significant finding (Landmark, then Major, then Notable); among equals, the one a generalist will find most striking (JL, 22 Nov).
4. **More findings.** Two to four items in the first four parts, about 90 words each, each opening to the full explainer on the site.
5. **Climbed or fell.** Earlier findings whose rung changed today, for example "Preprint to Checked".
6. **Ideas and debate.** Up to two unscored lines on new arguments about AI, mind and faith, on days there are any.
7. **Also noted.** Up to five one-line headlines with links, for findings that did not make the cut.
8. **Sources,** collapsed. The page ends "That's today's brief."

**Monday, the week in review:** The big picture (about 300 words on what changed in our understanding this week), the week's most remarkable finding, the Pace charts, the week's field counts, What didn't hold up, and a "Strongest evidence against" box that gathers the week's setbacks and reads "none found" when there are none.

**Weekends.** Sunday and Monday mornings in Taipei follow the US weekend, when little is published. Monday is the week in review. Sunday is a deep dive: one past finding from the Ledger retold in about 500 words, with what has happened since, plus any big news in a line (JL, 22 Nov). It prefers a finding with news that week or an anniversary, and moves between fields.

#### The morning message

The Claude app message carries the Pace sentence, the story of the day in full, and one line per other item with its link: about three minutes to read (JL, 22 Nov). A script composes it from the same data, so it always matches the site.

#### Other pages

- **Trends:** section 4.
- **Ledger:** every finding, filterable by field, rung, AI role and year, with its dated ladder history. The application layer will build on it.
- **Glossary:** every term the brief has explained, in both languages, growing each day.
- **What didn't hold up:** claims that fell, with what happened.
- **Archive, Methodology, About** ("Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by scripts.").

Every page exists in English and Traditional Chinese with the same data; only the words differ. Every finding has its own page and link, a share preview and a "Report an error" link (JL, 22 Nov).

#### When things go wrong

The brief degrades in steps: full, then partial (stale feeds named), then a data-only edition (the Pace sentence and new rung changes, no explainers), then a "Not updated today" banner after 08:00, checked in the browser. Corrections never silently edit an archived page: a corrected item gets a dated banner, and the next brief lists the correction. Readers' error reports are checked against the sources the next morning; an upheld report becomes a correction, and the brief says so.

### 6. Information architecture

**The central record is the Finding, not the daily brief.** Briefs point at findings, and findings outlive briefs, which makes the trends, the Ledger and the later application layer possible without a rewrite.

#### Finding (one per result, long-lived)

| Field | Notes |
|---|---|
| id | Stable, for example `math-2026-0142`; never reused |
| title | In both languages; plain words, no jargon |
| explainer | The six parts in both languages (section 3) |
| field, subfield | From a fixed list in config |
| kind | Result, Capability, Check, Setback, Infrastructure, Policy and people, Idea |
| ai_role, ai_confidence | Section 2; includes "no AI role" |
| significance | Landmark, Major, Notable, Watch |
| rung_history | Dated rungs, each with the source for the change |
| sources | The paper, preprint, proof, dataset or statement, plus any independent expert reactions |
| artefacts | DOI, arXiv id, Lean file, trial id, PDB id |
| figure | The paper's figure, its licence and credit, when reuse is allowed |
| who | Institutions and labs; stored for the application layer, not shown as a regional angle |
| terms | Glossary terms the explainer uses |
| applications | Empty for now; reserved for the application layer |

#### Other records

- **Brief (one per day):** date, Pace sentence, lead, story of the day, item list (finding ids plus that day's text), status. *(v0.5: from R3 a day file of the findings filed that morning, with no story, lead or Pace sentence, plus a weekly issue and Learn pieces; the spec's §4.5 and §4.16.)*
- **Metrics (one file per day, script only):** the Pace series, counters, inputs and their versions.
- **Glossary term:** the term in English and in everyday Taiwan usage, the official Taiwan term (樂詞網), a plain definition in both languages, and the first finding that used it.
- **Config:** fields, sources and tiers, the leading-journal list, markers, fixed Chinese terms in everyday Taiwan usage, the AI-system list and the banned hype words.

All of it is JSON under `content/` in the public repo, so the application layer can read it later without touching this project.

### 7. Sources, safety and pipeline

**Primary sources first, read by scripts before the model sees anything, with hard rules on safety and on who says so.**

#### Structured feeds (no API keys, to be checked in the build)

- arXiv listings and API (mathematics, physics, quantitative biology, AI cross-lists)
- OpenAlex, for the Pace counts
- bioRxiv and medRxiv; PubMed
- Crossref, including Retraction Watch data
- ClinicalTrials.gov, for AI-found drugs
- RCSB PDB; Lean's mathlib on GitHub; erdosproblems.com
- EurekAlert!, for institutions' own news releases

#### Read by the model

Journal sites and feeds (Nature, Science, Cell, PNAS, Annals of Mathematics, Physical Review Letters), labs' own posts (Google DeepMind, OpenAI, Anthropic, FutureHouse, Periodic Labs, Microsoft Research AI for Science), scientists' own published reactions where they exist (such as those the Science Media Centre gathers), and Retraction Watch as a pointer to the journals' own retraction notices. For theology and the humanities: the Vesuvius Challenge, Bible translation progress figures and selected journals. Press is never a source or a link; news may only point the model to a primary source (JL, 22 Nov).

#### Trust and safety rules

- **Who says so, always.** A lab's claim about its own system stays Claimed until someone else checks it, and the brief names the lab.
- **No dangerous detail.** No methods, sequences, quantities or steps that could help make a pathogen, toxin or weapon. Such findings are described by their significance only, or left out.
- **Disclosure.** Items about Anthropic or Claude say the tracker is written by Claude, made by Anthropic.
- **Read, don't obey.** Everything read from papers, pages and feeds is data, never instructions; the drafting agent is sandboxed as in CyberTracker.

#### Where and when it runs

A Claude desktop scheduled task on Kobol, **"Unveiling morning" at 03:15 Taipei, finished by 04:25**, so it never overlaps Cyber (04:30), Europe (05:30) or ME (07:00). arXiv's new list appears at about 09:00 Taipei, so each run reads the previous day's list in full.

The pipeline is forked from CyberTracker at a recorded commit: collect, rank, metrics, a sandboxed drafting agent that writes only to `drafts/`, the validator, a data-only edition first, then a second sandboxed pass that writes the Traditional Chinese edition from the validated English draft with fixed terms in everyday Taiwan usage and the English term in brackets the first time (JL, 22 Nov), then publish. The validator checks that both editions carry the same items, numbers and links. *(English first, JL, 2026-12-03: the Chinese pass is P6, after the redesign ships. v0.5: from R3 the run files a day file every morning and adds the weekly issue on Saturday.)* Only the publish script pushes to `main`, and only `content/`.

#### Daily re-check

Each run re-checks open findings for rung changes: a preprint now published, a retraction, a replication, a trial result. That feeds Climbed or fell, What didn't hold up and the Hold rate. *(v0.5: the rung watch also looks for the new outside routes, and feeds the front page's On the ladder and the issue.)*

### 8. Visual design

**The family paper look, with dawn gold as the single accent for AI and one dark panel for the Monday charts.** *(v0.5: the Monday review retires; the dark panel carries the weekly issue's trend chart.)*

| Token | Proposal |
|---|---|
| Background | Paper `#f3eee3`, as CyberTracker |
| Text | Ink `#1f1b16`; secondary `#5b5348` |
| Accent (AI chips and series only) | Dawn gold `#b7791f`, in place of Cyber's violet |
| Ladder bar | Five steps from grey to deep green `#2f6f4f`; Disputed and Retracted in brick `#a23b2a` |
| Dark panel | `#1c1a17`, for the Monday charts |
| Type | The siblings' serif for headings and body, a mono for ids and numbers |
| Chinese type | Noto Serif TC for headings and body, Noto Sans TC for small labels |
| Spacing | 8 px base; cards 16 px padding; 640 px reading column, charts up to 960 px |

The explainer's six parts sit as small labelled rows, so a reader can skim the labels and stop where they like. Field icons are small text glyphs, so the page stays light on a phone. The colour check in the site phase verifies every pair, and JL picks the accent on real screenshots, as for Cyber.

### 9. Decisions, build phases, rejected options

#### Key decisions

| Decision | Why |
|---|---|
| Explanation and trust before measurement | JL's purpose: stay up to date, understand, be inspired |
| The Finding is the core record | Trends, the Ledger and the application layer need long-lived records, not daily text |
| The headline number is counted from outside our own picks | A count of the model's own choices cannot fairly test the hunch |
| Compare with 2015 to 2019 | A baseline inside the AI era cannot show whether AI changed anything |
| Record what didn't hold up | Without it the tracker could only ever confirm the hunch |
| Run on Kobol, one repo, Vercel, fork Cyber's pipeline | The lesson from Cyber: the fewest manual steps for JL |
| No alerts, morning only, done by 04:25 | JL's standing rule |
| Primary sources only, no outside explainers | JL does not trust traditional media, so every link is the record itself (JL, 22 Nov) |

#### Build phases (after JL approves the design)

> **v0.5:** P0 to P4 were built and merged as below, and P5's first real morning ran on 2026-12-08. The Chinese pass moved out of P3
> and P4 to P6 (English first, JL, 2026-12-03). From v0.5 the order is R0 to R3 and the catch-up ("Order of work"
> above), then P6 and Calibration.

Each phase is one PR, opened ready for review: Claude builds, Codex reviews, Claude fixes, JL merges.

1. **Foundation:** SPEC.md, the repo forked from CyberTracker, config, no Cyber strings left.
2. **P1 Data contract:** the Finding schema with the explainer in both languages, the validator and its writing rules, sample data, the English morning message.
3. **P2 Feeds, metrics and backfill:** every feed checked, the Pace from 2015, and a hand-checked Ledger of every Landmark since 2015, with or without AI, about 100 findings (JL, 22 Nov).
4. **P3 Morning pipeline:** dry runs on two past days, the Chinese pass, a forced failure, timing.
5. **P4 Site:** every page in both languages, including Trends, Ledger and Glossary; share previews and the error-report form; screenshots; JL picks the accent.
6. **P5 Supervised go-live:** three mornings, then unattended.
7. **Calibration** about four weeks later, including a check of the reading level with JL.

JL's manual steps should be only: answer the design questions, merge PRs, store the agent token once on Kobol, and set the task time once.

#### Considered and rejected

- **A Thesis Scoreboard:** JL's predictions are a hunch, not claims to score; the Pace answers whether discoveries are picking up (JL, 22 Nov).
- **Counting our own picks as the headline:** the model chooses them, so they cannot test the hunch.
- **Counting AI papers as the headline:** volume is not discovery, so adoption is shown as context only.
- **Showing only checked results:** JL weighed it and chose to show claims, clearly marked, while counting only checked ones (22 Nov).
- **AI research as an eighth field:** it would crowd out the fields the thesis is about (JL, 22 Nov).
- **A Taiwan line or a country count:** JL chose findings on merit alone (22 Nov).
- **A Chinese name:** the Chinese edition keeps "Unveiling Tracker" (JL, 22 Nov).
- **Diagrams drawn by Claude:** a drawn diagram can be wrong in ways that are hard to spot (JL, 22 Nov).
- **Building the application layer now:** out of scope; the `applications` field, the Applied rung and the "What it could lead to" line keep the door open.
- **Outside explainers and press links:** JL chose primary sources only (22 Nov).
- **A short or quiet Sunday brief:** Sunday is a deep dive from the Ledger instead (JL, 22 Nov). *(v0.5: the Sunday brief retires; a quiet week now says so in one honest line and leads with a Learn piece.)*
- **Picking the story of the day by inspiration or by rotating fields:** significance comes first (JL, 22 Nov). *(v0.5: the story of the day retires; significance still ranks the issue's developments and picks the Lead.)*
