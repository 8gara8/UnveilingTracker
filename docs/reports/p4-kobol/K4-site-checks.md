# K4 on Kobol: the P4 site checks

Run on Kobol on Sunday 6 December 2026, 18:03 to 18:27 Taipei, in the worktree `/Users/kobol/Projects/UnveilingTracker-worktrees/p4-site` on `edfddfe`. The main checkout stayed clean on `main`. No daily run was going and there was no `logs/.lock`. I edited no source file.

## Headline

Everything asked for passed.
- **npm run check:** exit 0.
- **Builds:** both accents built from the same dry-run tree with every route static (`○` or `●`, no `ƒ`).
- **Screenshots:** 10 per accent.
- **Routes:** all 177 prerendered routes answer 200 with the five security headers. Unknown and percent-sign paths answer 404.
- **Phone widths:** no page scrolls sideways at 320 or 375 px.
- **color:check:** 0 failed.
- **Port 3000:** free after each `kill $srv; wait $srv`.

One console error appeared at 320 px: Chrome's own `/favicon.ico` request, which 404s because the site has no favicon.

## Commands and results

1. **Worktree.**
   - `git worktree add -b p4-site <WT> origin/p4-site` (there was no local p4-site branch). Log: `edfddfe P4: AGENTS.md carries the final check's counts`, `d94d8ec`, `e10d655`.
   - `git -C <main> status --short` was empty, on `main`.
2. **Install and tree.**
   - `/opt/homebrew/bin/npm ci`: done. npm warned that esbuild and fsevents have install scripts not covered by `allowScripts`; nothing failed, and `next --version` prints `Next.js v16.5.0`.
   - P3's `logs/dry-run/tree` copied from the main checkout: 98 files in each, `diff -rq` empty.
3. **playwright-core.** Not present, so I installed it as SPEC §9.9 item 3 (Cyber's item 6) says: `/opt/homebrew/bin/npm install --prefix /Users/kobol/.unveiling/tools playwright-core@1.65.0`, the version Cyber's Appendix C pins. It launches Google Chrome 158.0.8127.108 through `channel: "chrome"`.
4. **`npm run check`:** exit 0, 18:04 to 18:13.
   - Test Files 148 passed (148).
   - Tests 15494 passed, 4 skipped (15498).
   - color:check: 190 lines, 0 failed, 20 exempt.
   - build:sample 76 pages; build:empty 11 pages.
   - No test needed a rerun.
5. **Milestone loop**, `UT_ACCENT=<a> UT_CONTENT_DIR=logs/dry-run/tree npm run build`, then `next start -p 3000 & srv=$!`, the screenshots, the checks, and `kill $srv; wait $srv`.
   - **Port:** before each start, `lsof -nP -iTCP:3000 -sTCP:LISTEN` printed nothing. After each stop, `wait` returned 143 and lsof printed nothing (gold 18:18:01, blue 18:23:09).
   - **Route summaries:** identical for the two accents.
     - `○`: `/`, `/_not-found`, `/about`, `/archive`, `/didnt-hold-up`, `/feed.xml`, `/glossary`, `/ledger`, `/methodology`, `/trends`.
     - `●`: `/brief/[date]` (8), `/findings/[id]` (61), `/ledger/[facet]/[value]` (30), `/og/brief/[date]` (8), `/og/findings/[id]` (61).
     - No `ƒ`.
   - **Finding shot:** `hum-2026-0001` ("Two teams read first letters in both halves of a buried scroll"). The Ledger links to it and it was the week's "most remarkable". No finding in the tree has a figure (every `figure` is null), so I could not pick one with a figure.
   - **Screenshots** (`scripts/screenshots.mjs` exited 0 for both; about 13 MB per accent):

| File | gold | blue |
|---|---|---|
| today-375.png | 1487785 | 1488006 |
| finding-375.png | 674527 | 674515 |
| ledger-375.png | 2203680 | 2204780 |
| trends-375.png | 1163302 | 1166438 |
| glossary-375.png | 1290026 | 1290026 |
| today-1280.png | 1535303 | 1535167 |
| finding-1280.png | 724078 | 724067 |
| ledger-1280.png | 2314706 | 2315737 |
| trends-1280.png | 1075555 | 1077715 |
| glossary-1280.png | 1339074 | 1339074 |

   Sizes are in bytes. The two glossary-375 files are byte-identical, so that page shows no accent colour.

6. **`npm run color:check`** (after both builds): `190 lines, 0 failed, 20 exempt; smallest colour-vision delta E 21.0 (:root .night, --ai against --muted, deuteranopia)`.

## Routes (both builds, `curl -sI`)

| Route group | Count | Status | Five headers |
|---|---|---|---|
| `/`, `/about`, `/archive`, `/didnt-hold-up`, `/feed.xml`, `/glossary`, `/ledger`, `/methodology`, `/trends` | 9 | 200 | all 5 |
| `/brief/2026-11-23` to `/brief/2026-11-30` | 8 | 200 | all 5 |
| `/findings/<id>` | 61 | 200 | all 5 |
| `/ledger/field/*` (7), `/ledger/role/*` (5), `/ledger/rung/*` (5), `/ledger/year/2010` and `2015` to `2026` (13) | 30 | 200 | all 5 |
| `/og/brief/*` and `/og/findings/*` | 69 | 200 | all 5 |
| `/no-such-page`, `/_not-found` | 2 | 404 | all 5 |

The five headers are Content-Security-Policy, X-Content-Type-Options, Referrer-Policy, X-Frame-Options and Permissions-Policy. In all, 177 routes gave 200 with 5 headers and 0 did not.

Percent-sign paths with `--path-as-is`, both builds: `/findings/%zz` 404, `/brief/%FF` 404, `/ledger/field/%zz` 404, `/about%zz` 404.

## Phones (Playwright with Chrome, every HTML route, 107 pages)

| Width | Sideways scroll | Console errors | Smallest SVG text, /trends | Smallest SVG text, /brief/2026-11-30 |
|---|---|---|---|---|
| 320 px | 0 pages | 1 | 9.9 px ("2015") | 8.3 px ("0%") |
| 375 px | 0 pages | 0 | 11.8 px ("2015") | 10.1 px ("0%") |

The one error at 320 px was "Failed to load resource: 404" on the first page of the run, `/`. It is Chrome's automatic `/favicon.ico` request: the site serves no `/favicon.ico`, `/icon.svg` or `/apple-touch-icon.png` (all 404), and the page links no icon. Page-level response listeners saw no 404, and a second page in the same browser did not repeat it. The same happened in both accents. The text sizes are the same in both accents, and they match the spec's 8.3 and 10.1 px.

## Page weights at 375 px, cache off (recorded only)

| Page | HTML bytes | HTML gzip bytes | Document on the wire | Scripts on the wire | All requests |
|---|---|---|---|---|---|
| `/` | 632547 | 86736 | 88068 | 152063 (8 files) | 696781 |
| `/trends` | 1290261 | 162166 | 163532 | 152063 (8 files) | 799236 |
| `/brief/2026-11-30` | 633640 | 86779 | 88112 | 152063 (8 files) | 696825 |

The blue numbers differ by under 100 bytes. "All requests" includes the fonts.

## Looks at 375 px

I read the five 375 px screenshots of each accent, and opened the pages they do not show in the served build. The extra shots are kept outside the repo in `/tmp/p4-extra/`.

- **`/trends`:** reads well on a phone. Its HTML is 1.29 MB (162 KB gzipped) and it loaded at once on this Mac, but on a phone network it is the heaviest page. The per-field panels stack one per row and the legend is clear. The hatch draws: 16 `<pattern>` elements fill 16 shapes, with the "provisional" band visible at each panel's right edge. Year labels and the a to d markers are clear of the data lines. Chart text is 11.8 px at its smallest, and the page has no sideways scroll.
- **The Monday brief (`/`, `/brief/2026-11-30`):** reads well. The week in review is a long run of short paragraphs, easy on a phone. The "Most remarkable" card lays out cleanly with its badges on one line. The chart panel on the dark ground draws the same as on `/trends`, its smallest label "0%" at 10.1 px (8.3 px at 320 px). I found no overlap or clipped text.
- **The Lead on `/`:** this Monday has no story, so the Lead is three lines of plain text with no `↓` or `→` arrow links. The re-wrap by the 24 px arrow links could not be judged on this tree. Nothing overflows (0 descendants past the edge).
- **What didn't hold up (`/didnt-hold-up`):** reads well. One entry (the nudging review, Disputed), with its badges wrapping to a second line. The 24 px lines of its history look even, and the source links wrap without clipping.
- **Correction banner:** the tree has no correction and no `corrections/` folder, so no finding page shows one. Not checked.
- **`/glossary`:** reads well. Each term, definition, field tag and "First used in" line is spaced evenly, and the 24 px lines look right.
- **Finding page (`/findings/hum-2026-0001`):**
  - It reads well, and the lists under Verification history, Terms and Who did the work have even 24 px lines.
  - The "claimed by Domenico Russo" line and the rung boxes with CHECKED share one line and fit.
  - The share link breaks inside the URL (`.../findings/hu` then `m-2026-0001`). It does not overflow, but the break is mid-word.
- **Tab rows:** the marked tab is in view on all three pages, and in each a clipped tab at the edge still shows as a cue.

| Page | Marked tab, CSS px of 375 | Tab row scrolled | Clipped tab at the edge |
|---|---|---|---|
| `/about` | "About", 292 to 359 | to its end (417 of 417) | yes |
| `/methodology` | "Methodology", 175 to 292 | to its end (417 of 417) | yes |
| `/archive` | "Archive", 146 to 229 | 363 of 417 | yes |

  The main tab row on `/`, `/trends` and `/glossary` also ends in a clipped "WHA..." (What didn't hold up), the intended cue.
- **Gold against blue:** only the accent differs. Both have the same layout, sizes and text. In blue, the A line in the charts, the "AI-TOOL" badge outline and the legend swatch are blue; in gold they are gold. The route summary, page weights (within 100 bytes), text sizes and widths are the same. The glossary shots are byte-identical, so that page uses no accent.

## Unexpected

1. **No favicon.** `/favicon.ico` is a 404, which gives one console error per fresh browser. It is harmless, but it shows in the console check.
2. **`/trends` and the Monday brief's charts show different per-field figures for some fields**, both labelled Monthly. For example, Mathematics reads "A 2.3% · B 2.9%" on `/` but "A 5.3% · B 2.9%" on `/trends`, and Chemistry 4.6% against 4.4%. The tree holds `metrics/2026-12-04.json` besides the dated ones up to 2026-11-30, written by the dry runs on 4 and 5 December. So `/trends` likely reads that newest file while the brief keeps its own edition's figures. Worth confirming that this is intended.
3. **No finding in the tree has a figure**, so the figure on a finding page was not seen.
4. **npm ci warned** that the esbuild and fsevents install scripts are not covered by `allowScripts`. The builds and tests ran fine.
5. **The share link on a finding page breaks mid-word** at 375 px (see the finding page look).

## Files created outside the repo

- `/Users/kobol/.unveiling/tools/` (playwright-core 1.65.0, as SPEC §9.9 item 3 says)
- `/Users/kobol/.unveiling/p2-scratch/p4/`:
  - helpers: serve.sh, routes.sh, pwcheck.mjs, elshots.mjs, phys.mjs, find404.mjs, find404b.mjs
  - outputs: pw-gold.txt, pw-blue.txt, server-gold.log, server-blue.log
  - pid and stop files
- `/tmp/p4-extra/gold/` and `/tmp/p4-extra/blue/` (the extra screenshots)
- `/tmp/p4-check.txt`, `/tmp/p4-build-gold.txt`, `/tmp/p4-build-blue.txt`, `/tmp/p4-routes.txt`

Inside the worktree, besides this report and the screenshots: `node_modules/`, `.next/` and `logs/dry-run/tree`, all gitignored.
