# The catch-up's looks on Kobol

Run on 2026-12-11 from about 19:05 to 19:45 Taipei, in the worktree `catchup-2026` at `a1b7b99`, with the site built
from the main checkout's live `content/` (`UT_CONTENT_DIR`), so these are the pages the catch-up actually published.
JL said to carry on without minding the usage ("no worries about the usage"), so this did not wait for the 21:00 reset.

## What was done

`npm run build` from the live content: **exit 0, 257 static pages, no dynamic route**. Served by pid on port 3000 and
stopped by pid afterwards; port 3000 is free again.

Sixteen images are in `docs/screenshots/catchup/`: the eight the tool writes at 375 and 1280 px (`today`, `issue`,
`finding`, `learn`) and eight readable phone views, since a full-page shot of the special issue is 18,249 px tall and
scales down to nothing. The finding shot is `math-2026-0004`, the first the issue links to.

## No sideways scroll

Seven routes at 320 and 375 px, each one `scrollWidth` equal to the viewport: `/`, `/issues/2026-so-far`, `/learn`,
two catch-up finding pages, `/trends` and `/ledger`. The only element reaching past the edge is the tab row, which
scrolls inside itself by design and keeps the marked tab in view.

## How it reads on a phone

**The special issue holds up.** The masthead, the Pace sentence, the tab row, the SPECIAL ISSUE kicker, "2026 so far"
and "Results of 1 January to 7 December 2026 · Published 07:49 Taipei" all fit at 375 px with no cramping. The
English-only notice sits under them in its own box.

**The Pace line prints once**, in the masthead, and the issue does not repeat it. That is PR #14's fix holding on a
real page.

**The lead paragraph is the best thing on the page.** It says what the issue is, and then says plainly what it is not:
that some results could not be written up, that no listed result has been walked back as far as the records show, and
that this is a limit of what we could record rather than a sign that none fell. It names what a fall would need. A
reader is told the shape of the gap, not just the contents.

**The catch-up line reads right** on a finding page: "Catch-up: reported on 11 Dec 2026, first record 20 May 2026".
The two dates are what the preprint sweep was for, and they are both there, in that order, in plain words.

**The badges work at 375 px.** On the first finding: `MATH`, `●●●○ MAJOR`, `AI-SOLVED`, then "claimed by OpenAI", the
five ladder squares and `CHECKED · CURATOR`. Nothing overflows and nothing is clipped. On the front page the row wraps
onto a second line when the maker's name is long ("claimed by Haichao Chen et al."), which is the right way round.

**The trend note and the chart are fine.** The note ends with Pace C's sentence, that it counts none of this issue's
results and waits for the later update, which is exactly the honest line. The chart panel's own text is legible at
375 px: the title, the four-line key, the per-field headers with A and B, the axis years and the provisional hatching.

**The front page is a real front page**: "The week in AI-aided discovery", the 7 days to Friday 11 December, then the
week's biggest result with its badges.

## Two things worth changing, neither blocking

**1. The special issue's section heading says "THE WEEK".** The issue covers 1 January to 7 December, and its own lead
begins "This issue lists results found in...". The heading above that paragraph still reads THE WEEK, which is the
weekly issue's wording showing through on a special issue. A reader meets "THE WEEK" directly above a year's worth of
results. The fix is a heading that reads for both, or one the issue kind picks.

**2. Nine of the ten Learn pieces say "Not yet in an issue" on the day their issue went out.** The concept card "What
a preprint is and why it is not yet checked" prints "Published 11 Dec 2026 · Not yet in an issue", and so do eight
others, because only the piece the special issue names gets a `first_used`. It is by design and it is accurate about
the stored record, but to a reader on launch day it reads like a mistake in the site rather than a fact about the
issue. Worth deciding whether a piece published with an issue should say something else.

## Seen and left alone

The tab row clips its last tab ("TR..." for Trends) at 375 px. That is the designed cue that the row scrolls, checked
and accepted in P4 and R2, and it behaves the same here.
