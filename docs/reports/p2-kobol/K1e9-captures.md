# K1e-9: scrubbed live feed captures (Kobol, 2026-12-04)

These are the runs in the p2-feeds-ledger worktree after a fast-forward to c30c7e6. I made no OpenAlex requests, and I edited nothing under config/, content/, lib/, scripts/, fixtures/ or tests/.

## Headline

- **34 captures pass every check and are ready to copy:** `K1e9-out/live/`, holding the 8 arXiv feeds, 20 journal feeds, `crossref-journals`, 4 lab feeds (allen-institute-for-ai, deepmind, microsoft-ai-for-science, openai) and smc-reactions. With them in `fixtures/feeds/live/`, `npm run check` fails one test only, `tests/feeds-live-shapes.test.ts › leaves no body that no key names` (section 4).
- **8 captures cleared my reading but fail today's tests,** for structural reasons only: `K1e9-out/held/`, holding 4 lab pages, 3 counter API answers and the Retraction Watch CSV.
- **8 feeds were refused by the scrubber.**
- **8 outputs failed my reading and were removed:** they held real names, a hidden e-mail address, or links that are not invented. None is committed.
- **openalex has no capture:** sources:check kept no body for it.

## 1. sources:check (2026-12-04, 00:44:58 to 00:45:59 +08:00)

`npm run sources:check` exited 1. The one priority-1 problem is biorxiv and medrxiv, both HTTP 503, which is a server-side failure. 57 of 61 entries were ok. lab-meta-fair (STALE) and lab-lila-sciences (NODATE) also read with status ok.

```
id                              state   status    bytes     items  newest                     fresh       time    problem
arxiv-math                      OK      ok        866500    479    2026-12-03T09:00:00+08:00  yes         1.9 s   -
arxiv-physics                   OK      ok        6001854   259    2026-12-03T09:00:00+08:00  yes         7.5 s   -
arxiv-astro-ph                  OK      ok        733299    156    2026-12-03T09:00:00+08:00  yes         11.6 s  -
arxiv-cond-mat                  OK      ok        296098    126    2026-12-03T09:00:00+08:00  yes         15.2 s  -
arxiv-quant-ph                  OK      ok        207336    91     2026-12-03T09:00:00+08:00  yes         19.3 s  -
arxiv-q-bio                     OK      ok        47346     19     2026-12-03T09:00:00+08:00  yes         22.3 s  -
arxiv-physics-chem-ph           OK      ok        52188     21     2026-12-03T09:00:00+08:00  yes         25.4 s  -
arxiv-stat-ml                   OK      ok        83880     35     2026-12-03T09:00:00+08:00  yes         28.5 s  -
biorxiv                         FAIL    http_503  0         0      -                          -           3.1 s   Failed: http_503.
medrxiv                         FAIL    http_503  0         0      -                          -           3.3 s   Failed: http_503.
pubmed                          OK      ok        12834753  744    2026-12-03T00:00:00.000Z   yes         16.6 s  -
crossref-journals               OK      ok        3963551   207    2026-12-03T00:00:00.000Z   yes         35.2 s  Crossref: 1 request not answered.
journal-nature                  OK      ok        137212    75     2026-12-03T00:00:00.000Z   yes         0.4 s   -
journal-science                 OK      ok        60369     36     2026-11-26T08:00:00.000Z   yes         0.4 s   -
journal-cell                    OK      ok        115402    74     2026-12-02T00:00:00.000Z   yes         0.6 s   -
journal-pnas                    OK      ok        193481    86     2026-12-01T08:00:00.000Z   yes         0.3 s   -
journal-prl                     OK      ok        249437    100    2026-12-02T10:00:00.000Z   yes         0.3 s   -
journal-annals-of-mathematics   OK      ok        151062    100    2026-11-07T03:28:59.000Z   yes         1.6 s   -
journal-nature-physics          OK      ok        14972     8      2026-12-03T00:00:00.000Z   yes         0.4 s   -
journal-nature-chemistry        OK      ok        16270     8      2026-11-30T00:00:00.000Z   yes         0.4 s   -
journal-nature-materials        OK      ok        15847     8      2026-12-03T00:00:00.000Z   yes         0.2 s   -
journal-nature-medicine         OK      ok        18238     8      2026-12-03T00:00:00.000Z   yes         0.2 s   -
journal-nejm                    OK      ok        92151     54     2026-12-02T10:00:02.000Z   yes         1.3 s   -
journal-lancet                  OK      ok        50863     27     2026-11-28T00:00:00.000Z   yes         1.0 s   -
journal-nature-biotechnology    OK      ok        16219     8      2026-12-03T00:00:00.000Z   yes         2.2 s   -
journal-nature-geoscience       OK      ok        15839     8      2026-12-03T00:00:00.000Z   yes         0.1 s   -
journal-nature-climate-change   OK      ok        14668     8      2026-12-02T00:00:00.000Z   yes         0.1 s   -
journal-aer                     OK      ok        25455     14     2026-12-01T02:15:39.000Z   yes         1.0 s   -
journal-apsr                    OK      ok        54966     26     2026-10-28T00:00:00.000Z   yes         0.4 s   -
journal-nature-human-behaviour  OK      ok        19203     8      2026-11-26T00:00:00.000Z   yes         0.1 s   -
journal-inventiones             OK      ok        27628     20     2026-11-30T00:00:00.000Z   yes         2.7 s   -
journal-jams                    OK      ok        3648      4      2026-09-24T16:53:00.000Z   yes         1.0 s   -
journal-grl                     OK      ok        212864    55     2026-12-02T15:55:06.000Z   yes         0.2 s   -
journal-jgr-atmospheres         OK      ok        135331    26     2026-12-02T18:41:48.000Z   yes         0.2 s   -
journal-language                OK      ok        21784     8      2026-12-03T05:00:00.000Z   yes         1.6 s   -
journal-antiquity               OK      ok        71854     41     2026-12-01T00:00:00.000Z   yes         0.3 s   -
journal-classical-quarterly     OK      ok        107136    57     2026-09-08T00:00:00.000Z   yes         0.5 s   -
journal-hts                     OK      ok        23832     10     2026-11-30T04:00:00.000Z   yes         2.0 s   -
eurekalert                      OK      ok        245740    12     2026-12-03T00:00:00.000Z   yes         3.4 s   -
lab-deepmind                    OK      ok        66644     100    2026-12-01T17:01:46.000Z   yes         0.7 s   -
lab-openai                      OK      ok        878312    1442   2026-12-03T14:00:00.000Z   yes         1.0 s   -
lab-anthropic                   OK      ok        367006    24     2026-11-25T00:00:00.000Z   yes         0.8 s   -
lab-meta-fair                   STALE   ok        202241    5      2026-07-27T00:00:00.000Z   no (129 d)  2.1 s   Stale: newest item 2026-07-27.
lab-microsoft-ai-for-science    OK      ok        393327    10     2026-11-30T17:00:54.000Z   yes         1.5 s   -
lab-futurehouse                 OK      ok        40776     9      -                          -           0.2 s   -
lab-periodic-labs               OK      ok        176489    4      2026-09-15T00:00:00.000Z   yes         0.5 s   -
lab-isomorphic-labs             OK      ok        109316    10     -                          -           0.2 s   -
lab-lila-sciences               NODATE  ok        423168    5      -                          -           0.2 s   Stale: no readable dates.
lab-sakana-ai                   OK      ok        301502    10     2026-12-02T15:00:00.000Z   yes         0.3 s   -
lab-arc-institute               OK      ok        102374    5      2026-11-19T00:00:00.000Z   yes         0.5 s   -
lab-allen-institute-for-ai      OK      ok        22313     25     2026-12-03T08:00:00.000Z   yes         0.5 s   -
smc-reactions                   OK      ok        236153    20     2026-12-03T12:56:17.000Z   yes         2.8 s   -
openalex                        OK      ok        864       1      -                          -           0.4 s   -
crossref-updates                OK      ok        189       0      -                          -           1.5 s   -
retraction-watch                OK      ok        68558182  1      2026-11-23                 yes         13.1 s  -
ctgov                           OK      ok        166       1      -                          -           0.3 s   -
rcsb                            OK      ok        217       1      -                          -           0.8 s   -
rcsb-unreleased                 OK      ok        1157790   36458  -                          -           1.9 s   -
mathlib-stats                   OK      ok        26354     1      -                          -           0.5 s   -
erdos                           OK      ok        31223     23     2026-10-14T00:00:00.000Z   -           1.2 s   -
scrollprize                     OK      ok        561213    20     2026-11-24T03:35:24.000Z   yes         0.2 s   -
naer-terms                      SKIP    -         0         0      -                          -           -       -
57 of 61 entries ok; 1 priority-1 problem.
```

## 2. Scrubbing

The command, for each feed:

```
npm exec -- tsx fixtures/src/scrub-feed.ts <kind> cache/check/feeds/<body> docs/reports/p2-kobol/K1e9-out/live/<registry id>.<ext>
```

- **Kind:** `atom` when the XML's root is `<feed>` (the arXiv API and the Atom lab feeds), and `rss` for the other XML, PubMed's included. `json` for the API answers, `gz` for rcsb-unreleased, `csv` for retraction-watch, and `html` for the pages.
- **Bodies with more than one part:** `crossref-journals` came from `crossref-journals-nature.json`, one of its 29 journal answers. `pubmed` came from `pubmed.fetch.xml`. `ctgov` and `rcsb` came from their first page (`.p0.json`).
- **58 feeds tried:** 50 were written and 8 refused.

**Refused by the scrubber.** Nothing was written for these. I did not touch the scrubber or the test lists.

| Feed | Addresses in the refusal |
|---|---|
| journal-aer | `http://web.resource.org/cc/` |
| journal-hts | `http://web.resource.org/cc/` |
| journal-nejm | `http://web.resource.org/cc/` |
| journal-pnas | `http://web.resource.org/cc/` |
| journal-science | `http://purl.oclc.org/net/rss_2.0/enc/`, `http://web.resource.org/cc/` |
| journal-language | `http://base.google.com/ns/1.0`, `http://www.openurl.info/registry/fmt/xml/rss10/ctx`, `http://xmlns.com/foaf/0.1/` |
| scrollprize | `http://www.google.com/schemas/play-podcasts/1.0` |
| erdos | `javascript:void(0)` |

All but erdos are XML namespace declarations missing from NAMESPACE_PREFIXES: Creative Commons, the RSS 2.0 enclosure module, Google Base, OpenURL, FOAF and Google Play podcasts. erdos is a `javascript:` link in the page.

**Not captured:** biorxiv and medrxiv (HTTP 503), naer-terms (skipped by the check), and openalex (no body in `cache/check/feeds/`).

## 3. Reading every output

I read each output in two ways:
- every text node and attribute value that is not invented SAMPLE text, an invented id or a date, file by file;
- every link and every e-mail address across all 50 files, together.

I read the small API answers and the CSV whole. I looked for names, addresses, tokens, real titles or abstracts, links that are not invented, and dangerous text.

**Removed: 8 files, none committed.** I kept them outside the repo.

| File | Why |
|---|---|
| `pubmed.xml` | Real people and works survived: PubMed's `<ReferenceList>` citations (author names and real paper titles), grant numbers and funder names. |
| `rcsb-unreleased.gz` | Real depositor names survived in some fields, beside real entry titles and protein and nucleic acid sequences. The object of 36,458 keys was **not capped** (16.8 MB unzipped). |
| `lab-arc-institute.html` | A Cloudflare-obfuscated e-mail address (`data-cfemail`) decodes to a real address at arcinstitute.org. |
| `eurekalert.html` | A scheme-relative script link (`//assets.adobedtm.com/...`) and the relative form action `/simplesearch`. |
| `lab-lila-sciences.html` | Scheme-relative embed links (`//cdn.embedly.com/...`) holding real YouTube and Vimeo addresses. |
| `lab-periodic-labs.html` | Relative links to the real posts (`./news/<slug>`). |
| `lab-sakana-ai.xml` | Relative links and ids to the real posts (`/startup-program/` and others), and `xml:base` slugs. |
| `mathlib-stats.html` | A relative script link (`js/moment.min.js`). It holds no personal data, but it is a link that is not invented. |

**The 42 files kept:**
- **People:** no real person's name and no e-mail address but `sample@example.com`.
- **Links:** every link is `https://<host>/ut-sample/...`, an invented DOI (`10.1000/ut-sample-NNNN`), an invented arXiv address (`26MM.99NNN`), or one of the allowed XML namespaces. The HTML also keeps `#...` anchors and `/` and `./` home links, plus the SVG namespace `http://www.w3.org/2000/svg` in 3 pages.
- **Text:** no real title or abstract. What survives is journal and publisher names, copyright lines, PRL's volume and page lines ("Phys. Rev. Lett. 137, 231401 (2026)"), RSS dates, section labels and page boilerplate. Page boilerplate here means meta names, form field names and tracking labels. Every script and style body is empty.
- **Retraction Watch:** the CSV keeps the real Record IDs, journals, publishers, countries, dates and reasons, which are the closed vocabularies. The titles, authors and institutions are SAMPLE, and the DOIs and PubMed ids are invented.
- **Dangerous text:** none. The fixture-safety detector flagged lab-meta-fair.html for "an agent with a method or a quantity". The hit is an element id ending `_VX` beside an SVG path number (`4.216l`), a false positive.

## 4. npm run check with the captures in fixtures/feeds/live/

**With all 42 kept files: 12 tests failed.**
- **captures.test.ts:** `ctgov.json`, `rcsb.json` and `crossref-updates.json` throw `readFeed: <id> is not a candidate feed`. The test sends every `.json` file through `readFeed`, but these are counter and probe sources. Separately, `lab-meta-fair.html` reads `schema` (0 items) after scrubbing.
- **fixture-safety.test.ts:** `.csv` is not a kind the scan reads. The pages hold `<script` tags, `<!DOCTYPE` and the `http://www.w3.org/2000/svg` namespace. lab-meta-fair.html has the dual-use false positive above.
- **feeds-live-shapes.test.ts:**
  - every live file is "a body that no key names" in `fixtures/feeds/index.json`;
  - `.html` is allowed only under `pages/`;
  - lab-anthropic.html is 109,322 bytes, over the 65,536 limit.

So I split the kept files:
- `K1e9-out/live/` holds the 34 that pass;
- `K1e9-out/held/` holds the other 8, all of which passed my reading: lab-anthropic, lab-futurehouse, lab-isomorphic-labs and lab-meta-fair (`.html`), ctgov, rcsb and crossref-updates (`.json`), and retraction-watch (`.csv`).

**With the 34 in `K1e9-out/live/`:** `npm run check` gives `Test Files 1 failed | 110 passed (111); Tests 1 failed | 12313 passed | 3 skipped`. The one failure is `tests/feeds-live-shapes.test.ts › fixtures/feeds/index.json and its bodies › leaves no body that no key names`: the index lists none of `live/*`. `captures.test.ts` and `fixture-safety.test.ts` pass for all 34. Without the folder, the check passes as before (110 files).

**Each capture through its reader** (the `captures.test.ts` harness, run from a scratch script):

| Capture | Reader | Items |
|---|---|---|
| live/arxiv-astro-ph | ok | 6 |
| live/arxiv-cond-mat | ok | 6 |
| live/arxiv-math | ok | 6 |
| live/arxiv-physics-chem-ph | ok | 6 |
| live/arxiv-physics | ok | 6 |
| live/arxiv-q-bio | ok | 6 |
| live/arxiv-quant-ph | ok | 6 |
| live/arxiv-stat-ml | ok | 6 |
| live/crossref-journals | ok | 6 |
| held/crossref-updates | not a candidate feed (readFeed throws) | - |
| held/ctgov | not a candidate feed (readFeed throws) | - |
| live/journal-annals-of-mathematics | ok | 6 |
| live/journal-antiquity | ok | 6 |
| live/journal-apsr | ok | 6 |
| live/journal-cell | ok | 6 |
| live/journal-classical-quarterly | ok | 6 |
| live/journal-grl | ok | 6 |
| live/journal-inventiones | ok | 6 |
| live/journal-jams | ok | 4 |
| live/journal-jgr-atmospheres | ok | 6 |
| live/journal-lancet | ok | 6 |
| live/journal-nature-biotechnology | ok | 6 |
| live/journal-nature-chemistry | ok | 6 |
| live/journal-nature-climate-change | ok | 6 |
| live/journal-nature-geoscience | ok | 6 |
| live/journal-nature-human-behaviour | ok | 6 |
| live/journal-nature-materials | ok | 6 |
| live/journal-nature-medicine | ok | 6 |
| live/journal-nature-physics | ok | 6 |
| live/journal-nature | ok | 6 |
| live/journal-prl | ok | 6 |
| live/lab-allen-institute-for-ai | ok | 6 |
| held/lab-anthropic | ok | 29 |
| live/lab-deepmind | ok | 6 |
| held/lab-futurehouse | ok | 9 |
| held/lab-isomorphic-labs | ok | 10 |
| held/lab-meta-fair | fails: schema | 0 |
| live/lab-microsoft-ai-for-science | ok | 6 |
| live/lab-openai | ok | 6 |
| held/rcsb | not a candidate feed (readFeed throws) | - |
| held/retraction-watch | not a candidate feed (readFeed throws) | - |
| live/smc-reactions | ok | 0 |

- **Item counts:** feeds are capped at 6 items. The lab pages keep their own cards (29, 9 and 10), because the scrubber caps feed items, not page cards.
- **smc-reactions reads ok with 0 items:** none of its 6 scrubbed items is in the fixture window, so the empty result is not the feed's fault, which the test allows.
- **retraction-watch.csv** is not read by the test, which only checks xml, json and html.

## 5. For the cloud

1. **`feeds-live-shapes.test.ts`** needs `live/` exempted from "no body that no key names", or the captures added to `fixtures/feeds/index.json`, before the 34 can be committed into `fixtures/feeds/live/`.
2. **To bring in `held/`:**
   - `captures.test.ts` must read the counter answers through their counter readers, not `readFeed`;
   - fixture-safety and feeds-live-shapes must allow `.csv` and `.html` under `live/`, with a size limit that fits lab-anthropic;
   - lab-meta-fair's reader no longer finds its schema after scrubbing.
3. **Scrubber gaps found by these captures:**
   - `<ReferenceList>` citations in PubMed XML;
   - depositor names in the RCSB holdings file, and no cap on its keyed object;
   - `data-cfemail` obfuscated addresses;
   - scheme-relative (`//host/...`) and relative links (`./news/x`, `/slug/`, `js/x.js`, `xml:base`);
   - the namespaces listed in section 2.

   Each let a file through that I then had to remove, or was refused.
