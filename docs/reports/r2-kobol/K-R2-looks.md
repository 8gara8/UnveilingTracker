# K-R2: Kobol screenshots and looks for R2 (SPEC §12.5)

Run on Kobol on 2026-12-10 from 07:38 to about 08:15 Taipei (23:38 to 00:15 UTC, 2026-12-09 to 12-10). JL chose "R2 looks, then
the longlist" at 07:37 Taipei.

Where it ran:

- **Worktree:** `/Users/kobol/Projects/UnveilingTracker-worktrees/r2-looks`, on `main` at `adff1bb` (the merge of PR #12), after
  a real `/opt/homebrew/bin/npm ci`.
- **Main checkout:** not touched. That day's morning run had finished at 03:27, and `logs/.lock` was free throughout.
- **Servers:** one build and one server at a time. Each server was started with
  `/opt/homebrew/bin/node node_modules/.bin/next start -p 3000` and stopped by its pid, and port 3000 was checked free before
  the next start.

## Summary

| Step | Result |
|---|---|
| `npm ci` | Passed. It warned that the esbuild and fsevents install scripts are not covered by `allowScripts`, as in P4. Nothing failed. |
| `npm run check` | Passed, 07:38:23 to 07:47:21 Taipei: 172 test files, 16,932 tests passed and 4 skipped (16,936, the same 4 macOS skips as R1), both site builds |
| `color:check` (a step of check) | 95 lines, 0 failed, 10 exempt; smallest colour-vision delta E 21.0 |
| Busy sample build (`UT_CONTENT_DIR=fixtures/site-content npm run build`) | Exit 0, every route static, none `ƒ`. 14 screenshots in `docs/screenshots/r2/busy/` |
| Quiet sample build (`UT_CONTENT_DIR=fixtures/site-quiet npm run build`) | Exit 0, none `ƒ`. 2 screenshots (`today`) in `docs/screenshots/r2/quiet/` |
| `content/` build (`npm run build`, merge-day production) | Exit 0, none `ƒ`. 6 screenshots (`today`, `finding`, `trends`) in `docs/screenshots/r2/content/` |
| Sideways scroll | None at 320 or 375 px on any page checked (list below) |
| Badges | No chip breaks inside itself at 320 or 375 px; the kicker rows wrap between chips |
| Vercel production | Every route checked answers as expected, with the five site headers plus Vercel's HSTS |

## Looks (375 px)

- **The front page, busy order** (`busy/today-375.png`): it reads as news. It runs in this order:
  - the week's biggest result, with its explainer opening;
  - this week so far;
  - the latest issue with its three headlines;
  - on the ladder;
  - big claims waiting, with the Open chip on its own line under the ladder bar.

  The Lead's story form fits the width. The stale banner ("Not updated today") shows because the sample's date is old, as
  expected.
- **The front page, quiet order** (`quiet/today-375.png`): it reads as a lesson. "This week so far" says nothing reached
  Notable and how many candidates were ranked, lists one below-the-bar item, and then comes "Learn something", above Trends.
  Check speed is left out of `/trends` in this tree, as specified.
- **Kicker rows with the longest badges and the Open chip, at 320 and 375 px:** every `.chip` keeps one line, and the rows
  wrap between chips.
- **The issue page** (`busy/issue-375.png`, `/issues/2026-10-31`):
  - It reads well: the week, the developments, and the big claim with its "Big if it holds" line.
  - The dark panel holds the check speed table. At 375 px the table is tall: the header "Already checked when first public" wraps
    to five lines, and each "too few to judge yet" cell to three. It is readable, but cramped (see "For JL" below).
  - After the panel come Learn, "What didn't hold up this week" with the Disputed chip, Corrections, and the older-issue link.
- **The Learn page** (`busy/learn-375.png`): the prose reads well at phone width. The finding card under "Based on these findings"
  shows its badges, the rung bar and the route ("Confirmed · Another team"), and the sources list follows.
- **Pages not shot, opened in the served sample build:** every one answered 200 with no sideways scroll at 320 or 375 px.
  - `/issues` (both weekly issues and `2026-so-far`)
  - `/learn` (the three sample pieces)
  - `/issues/2026-so-far`
  - a day file's `/brief/2026-10-20`, and the brief `/brief/2026-10-12`
  - `/archive`, `/trends` and `/ledger`
  - `/about`, whose tab row has its ten tabs

  `/issues/no-such-issue` and `/learn/no-such-piece` answered the site's 404.
- **Merge-day production** (`content/today-375.png`): the week of daily briefs. The week's biggest result is 2026-12-10's finding.
  The Latest issue, On the ladder, Big claims waiting and Learn blocks are empty, each with its empty line. Trends shows check speed
  as "too few to judge yet", and the dated note reads "Rules widened on 10 Dec 2026".
- **Smallest chart text** (an SVG text's font size times its scale):
  - at 375 px: 10.1 px on an issue page and a Monday brief, 11.8 px on `/trends`;
  - at 320 px: 8.3 px and 9.9 px.

  These are the same values P4 recorded (SPEC §0.4 row 490).

## Page weights (sample build, recorded and not budgeted)

| Page | HTML | Gzipped | Script tags |
|---|---|---|---|
| `/` (busy sample) | 74,784 B | 12,685 B | 9 |
| `/` (`content/`) | 75,173 B | 12,107 B | |
| `/issues/2026-10-31` | 78,588 B | 12,107 B | 8 |
| `/issues/2026-so-far` | 65,876 B | 10,683 B | 8 |
| `/learn/sample-how-an-ai-designed-a-protein-that-cuts-plastic` | 37,635 B | 7,678 B | 8 |

## Vercel production (`unveilingtracker.vercel.app`, after the merge)

I checked production rather than a PR preview, since the PR was already merged. `curl -sI` on each route gave:

- 200: `/`, `/issues`, `/learn`, `/trends`, `/brief/2026-12-10`, `/feed.xml`
- 404 (the site's, titled "Not found · Unveiling Tracker"): `/issues/no-such-issue`, `/learn/no-such-piece`, `/no-such-page`

Every one carried the five site headers (`content-security-policy`, `permissions-policy`, `referrer-policy`,
`x-content-type-options`, `x-frame-options`) and Vercel's `strict-transport-security`.

The pages themselves:

- `/` shows the new front page ("The week in AI-aided discovery").
- `/issues` says "No issues yet.", and `/learn` says "No Learn pieces yet.".

## Defects and things for JL

1. **A stored finding names its maker "Preprint authors".** Finding `earth-2026-0001` was published on 2026-12-09, before PR #11.
   It shows "claimed by Preprint authors" on production's `/` and on its own page. PR #11 refuses the role word for new findings, but
   this stored finding keeps it until a correction names the real authors. That needs a correction through publish (a `fix-<topic>`
   step or the morning's correction path), not a site change.
2. **The Pace sentence appears three times on the quiet front page:** in the masthead, at the top of Trends and in "This week's trend
   note", with two different end weeks (6 Sep and 30 Aug in the sample). It is as built, but a reader sees the same line three times.
   JL may want the trend note or the Trends line shortened.
3. **The check speed table is tall at 375 px,** as described above: five-line headers and three-line "too few to judge yet" cells.
   A shorter column header (for example "At first record") or a shorter cell ("too few") would halve its height.
4. **Correction banners print the field's internal path,** for example "developments.2.text". Finding pages have done the same since
   P4, so this is not new to R2.

Nothing in the looks blocks the site. Items 2 to 4 are JL's call. Item 1 is a content fix.
