# K1e-1: the 57 Ledger seeds checked against live pages (P2, on Kobol)

Run on Kobol on 2026-12-03, at about 14:42 Taipei (06:42 UTC), in the worktree on `p2-feeds-ledger` at `e4929c1`, with
`/opt/homebrew/bin` first on PATH:

```
npm run ledger:seed -- --in seed/ledger --verify --json --out /Users/kobol/.unveiling/p2-scratch/K1e-content
```

- **Exit code 1**: some seeds are invalid, so nothing was written (`written` is empty).
- **Wall time:** 52 s. Europe PMC did not stall this time.
- **`content/` is not on the branch.** The repo has no `content/` folder, so the copy in step 1 had nothing to copy. The run's
  `--out` folder started empty, and it is still empty because nothing was written.
- **`K1e-ledger-verify.json`** is the tool's `--json` output verbatim, except that I dropped the four lines npm prints before it
  (the `> unveilingtracker@0.1.0 ledger:seed` banner), which are not part of the tool's output.
- Steps 4 (the copy of the written files and the second, byte-compared run) did not apply, since the exit code was 1.

## Headline

**48 of the 57 seeds are clean, and 9 have errors**: 11 errors and 2 warnings in
all. By code: PRIMARY_ONLY 4, SEED_SOURCES 2, ARTEFACT_FORMAT 2, NUMBER_SOURCED 2, QUOTE_VERBATIM 1.

## What the errors come from

I looked at the snapshots behind each error. Six of the 11 errors are not about the seeds' content but about pages that were
saved although they hold no page text:

- **PMC served a browser check to 3 of its 37 pages, and the step kept it as the page.** PMC7787219, PMC8121760 and PMC13614405
  answered 200 with a 131-character text that begins "Checking your browser before accessing pmc.ncbi.nlm.nih.gov". The step
  took each as a snapshot, typed it `research-article` through E-utilities, and the checks then read the challenge text. That is the
  cause of NUMBER_SOURCED and ARTEFACT_FORMAT on `2020-12-10-01` (94.1% and the second NEJM DOI are in PMC7787219) and on
  `2021-04-30-01` (75% and the Lancet DOI are in PMC8121760), and of QUOTE_VERBATIM on `2022-06-04-01` (PMC13614405). The
  other 34 PMC pages came back whole in the same run, so the check is served now and then, not always. A run an hour later may pass.
- **PRIMARY_ONLY on `2022-02-15-01`** is PMC9454652, which was read whole (48,604 characters) but has no type: E-utilities
  answered 429 once in the run (the one `abstract: eutils... http_429` line in the log), and most likely that record's type lookup is the one
  that failed. The step does not retry the type.
- **PRIMARY_ONLY on the other three** is the allowlist: the DOIs land on `journals.ametsoc.org` (AMS, BAMS),
  `iopscience.iop.org` (IOP, ApJL) and `pubs.aip.org` (AIP, APL Materials). These are the publishers' own pages, the kind
  SPEC 0.2 counts as primary, but no source list names those hosts.
- **SEED_SOURCES:** `doi.org/10.1177/2515245917747646` (SAGE) is "redirects", which I read as the redirect chain leaving or
  passing the limit, and `pubs.ams.org/journals/bull/...` answered 403. Neither had an abstract fallback: the first has a DOI the
  fallback could use, so it may be that a redirect failure does not trigger the fallback, only a 403 does.

**Against the spec.** SPEC 4.12's SEED_SOURCES asks that every source has a page snapshot, and the code takes any 2xx HTML as one.
Five snapshots in this run hold no usable page text and still counted: the three PMC browser checks, and two De Gruyter DOIs,
`doi.org/10.1515/pac-2015-0501` and `-0502` (`2010-04-09-01`), which were saved with **empty** text. `2010-04-09-01` passes
only because its quotes and numbers come from its other sources. Two more are thin: `deepmind.google/blog/alphafold-a-solution...`
(338 characters, the page's chrome) and `clinicaltrials.gov/study/NCT05938920` (156 characters, the app's shell: the record is
loaded by script). I would suggest the snapshot step refuse a page whose text is empty, or under a few hundred characters, or that
matches a known challenge text, and then try the abstract fallback; and that the type lookup retry once on a 429.

## The snapshot step

183 distinct URLs, all of them seed sources. No term in the 57 seeds has a `zh.official_url`, so no term page was read. Each was read in this run;
`cache/snapshots/` started empty (it is gitignored, and no page text is in this report).

| | Plain GET (a page) | Abstract from Crossref | Abstract from Europe PMC | No snapshot |
|---|---|---|---|---|
| Seed sources | 168 | 7 | 6 | 2 |

**Read through the abstract fallback** (each first refused with the reason given):

- https://doi.org/10.1257/app.20130537: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1257/app.20130535: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.1260799: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1093/qje/qjx003: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1002/2017GL074830: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1111/ecin.12992: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abf2998: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abf5389: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abh3470: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abi6153: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abo7063: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1175/bams-d-23-0162.1: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1063/5.0172755: crossref (the page: http_403, HTTP 403)

**No snapshot:**

- https://doi.org/10.1177/2515245917747646 (source of `2018-08-23-01`, host doi.org): redirects
- https://pubs.ams.org/journals/bull/2020-57-04/S0273-0979-2020-01697-6 (source of `2019-07-01-01`, host pubs.ams.org): http_403, HTTP 403

One more line in the log: `abstract: eutils.ncbi.nlm.nih.gov answered http_429.` The abstract fallback asked E-utilities for a
publication type and was refused for going too fast (NCBI allows 3 a second without a key). It did not leave a source unread, but
it may be why a PubMed or PMC source has no type (see PRIMARY_ONLY below).

## Per seed

| # | File | Id | Heading in docs/LEDGER.md | Result |
|---|---|---|---|---|
| 0 | 2010-04-09-01 | chem-2010-0001 | Elements 113, 115, 117 and 118 are recognised, completing the seventh row | clean |
| 1 | 2015-01-01-01 | soc-2015-0001 | Six microcredit trials in six countries find modest, not transformative, effects | clean |
| 2 | 2015-02-10-01 | hum-2015-0002 | DNA from ancient people shows migrations, one from the steppe, shaped Europe | clean |
| 3 | 2015-02-12-01 | phys-2015-0003 | Two teams report finding a Weyl semimetal | clean |
| 4 | 2015-04-22-01 | bio-2015-0004 | Malaria vaccine RTS,S cut cases in African children and WHO recommends it | clean |
| 5 | 2015-05-15-01 | soc-2015-0005 | Six trials find a support bundle lifts spending of very poor households | clean |
| 6 | 2015-06-26-01 | phys-2015-0006 | Sulfur hydride loses all electrical resistance at 203 kelvin under high pressure | clean |
| 7 | 2015-07-31-01 | bio-2015-0007 | Ebola vaccine protected contacts in a Guinea trial, then won EU approval | clean |
| 8 | 2015-08-24-01 | phys-2015-0008 | Three teams close the main loopholes in tests of Bell's theorem | clean |
| 9 | 2015-12-17-01 | chem-2015-0009 | Borophene: two teams grow atomically thin boron sheets on silver | clean |
| 10 | 2016-02-11-01 | phys-2016-0001 | First direct detection of gravitational waves, from two merging black holes | clean |
| 11 | 2016-04-20-01 | bio-2016-0002 | Base editing changes single DNA bases without cutting both strands | clean |
| 12 | 2016-07-15-01 | earth-2016-0003 | Antarctic ozone layer begins to heal as chlorine falls | clean |
| 13 | 2017-07-13-01 | bio-2017-0001 | FDA lists voretigene neparvovec gene therapy for an inherited eye disease | clean |
| 14 | 2017-08-14-01 | chem-2017-0002 | A program guided by neural networks plans routes for making molecules | clean |
| 15 | 2017-10-16-01 | phys-2017-0003 | Gravitational waves and light seen together from a neutron-star merger | clean |
| 16 | 2017-10-18-01 | earth-2017-0004 | Flying-insect weight fell by over 75 percent in German protected areas | clean |
| 17 | 2018-01-31-01 | bio-2018-0001 | Kymriah cell therapy for young leukaemia patients is approved in the EU | clean |
| 18 | 2018-03-05-01 | phys-2018-0002 | Two graphene sheets twisted at a magic angle can become superconducting | clean |
| 19 | 2018-04-26-01 | bio-2018-0003 | Teams read gene activity cell by cell in zebrafish and frog embryos | clean |
| 20 | 2018-08-23-01 | soc-2018-0004 | 29 teams analyse one soccer data set and reach different answers | SEED_SOURCES (warning INPUT_MISSING) |
| 21 | 2019-05-24-01 | bio-2019-0001 | FDA approves Zolgensma for children under two with spinal muscular atrophy | clean |
| 22 | 2019-07-01-01 | math-2019-0002 | A short proof settles a decades-old question about yes-or-no functions | SEED_SOURCES (warning INPUT_MISSING) |
| 23 | 2019-09-05-01 | chem-2019-0003 | Neural networks beat earlier methods on the Schrödinger equation for small molecules | clean |
| 24 | 2019-10-21-01 | bio-2019-0004 | Prime editing changes DNA without cutting both strands | clean |
| 25 | 2019-10-23-01 | phys-2019-0005 | Google says a quantum chip beat supercomputers at one task; margin challenged | clean |
| 26 | 2019-10-30-01 | bio-2019-0006 | A three-drug cystic fibrosis treatment gets US approval | clean |
| 27 | 2020-02-03-01 | bio-2020-0001 | A knowledge graph helps flag baricitinib for COVID-19; a trial supports it | clean |
| 28 | 2020-04-07-01 | bio-2020-0002 | Two reviews find COVID-19 prediction models not ready for clinical use | clean |
| 29 | 2020-04-12-01 | phys-2020-0003 | Two tiny vibrating drumheads are entangled in the lab | clean |
| 30 | 2020-11-30-01 | bio-2020-0004 | AlphaFold2 predicts protein shapes far more accurately than other CASP14 entries | clean |
| 31 | 2020-12-10-01 | bio-2020-0005 | Two mRNA COVID-19 vaccines showed about 95% protection in trials | ARTEFACT_FORMAT, NUMBER_SOURCED |
| 32 | 2021-03-03-01 | phys-2021-0001 | Three teams see a very cold atom gas scatter less light | clean |
| 33 | 2021-04-30-01 | bio-2021-0002 | Second malaria vaccine, R21/Matrix-M, gains WHO prequalification after a trial in children | ARTEFACT_FORMAT, NUMBER_SOURCED |
| 34 | 2021-05-01-01 | bio-2021-0003 | Weekly semaglutide cut body weight by about 15% in a trial | clean |
| 35 | 2021-05-27-01 | bio-2021-0004 | First complete human genome sequence fills gaps in the old reference | clean |
| 36 | 2021-07-22-01 | bio-2021-0005 | AlphaFold Database gives free access to predicted protein shapes | clean |
| 37 | 2021-12-29-01 | soc-2021-0006 | A large review of nudging studies is challenged by two letters | clean |
| 38 | 2022-02-15-01 | bio-2022-0001 | In a trial, early Paxlovid treatment cut COVID-19 hospital admission or death | PRIMARY_ONLY |
| 39 | 2022-05-12-01 | earth-2022-0002 | Hunga Tonga's 2022 eruption sent waves through the air around Earth | clean |
| 40 | 2022-06-04-01 | bio-2022-0003 | Two AI tools design new proteins, and another team used them | QUOTE_VERBATIM |
| 41 | 2022-11-03-01 | earth-2022-0004 | AI model Pangu-Weather forecasts weather about as well as a physics-based system | PRIMARY_ONLY |
| 42 | 2022-12-08-01 | phys-2022-0005 | Webb telescope spectra confirm very early galaxies | clean |
| 43 | 2023-06-28-01 | phys-2023-0001 | Pulsar timing teams report evidence of a gravitational-wave background | PRIMARY_ONLY |
| 44 | 2023-07-06-01 | bio-2023-0002 | FDA says a trial verified lecanemab's benefit in Alzheimer's disease | clean |
| 45 | 2023-08-08-01 | chem-2023-0003 | Checks find pure LK-99 crystals are not superconductors | PRIMARY_ONLY |
| 46 | 2023-08-23-01 | bio-2023-0004 | Two brain implants turn attempted speech into words | clean |
| 47 | 2023-09-19-01 | bio-2023-0005 | AlphaMissense sorts 89% of 71 million possible protein-changing variants | clean |
| 48 | 2023-11-13-01 | phys-2023-0006 | ATLAS and CMS each report entanglement between top quarks | clean |
| 49 | 2023-12-08-01 | bio-2023-0007 | FDA approves Casgevy, a gene editing treatment for sickle cell disease | clean |
| 50 | 2024-04-18-01 | phys-2024-0001 | Lasers excite the nucleus of thorium-229 inside crystals | clean |
| 51 | 2024-05-08-01 | bio-2024-0002 | AlphaFold 3 predicts how proteins, DNA, RNA and small molecules fit together | clean |
| 52 | 2024-09-12-01 | soc-2024-0003 | Chats with an AI chatbot lowered belief in conspiracy theories | clean |
| 53 | 2024-12-13-01 | bio-2024-0004 | Twice-yearly lenacapavir injection to prevent HIV is authorised in the EU | clean |
| 54 | 2025-05-14-01 | math-2025-0001 | AlphaEvolve finds a 48-multiplication method for 4x4 complex matrices | clean |
| 55 | 2025-06-03-01 | bio-2025-0002 | AI-designed drug rentosertib is well tolerated in a lung fibrosis trial | clean |
| 56 | 2025-06-12-01 | earth-2025-0003 | US National Hurricane Center used DeepMind's experimental AI cyclone model in 2025 | clean |

## Errors and warnings by code

### PRIMARY_ONLY (error, 4 in 4 seeds)

Seeds: 2022-02-15-01, 2022-11-03-01, 2023-06-28-01, 2023-08-08-01.

- `2022-02-15-01` at `seeds[38].sources[2].url`: s3 (kind "paper"): The run shows no publication type for this record, so it cannot be told from a news item or a comment. Cite another primary record of the work, or leave it out.
- `2022-11-03-01` at `seeds[41].sources[2].url`: s3 (kind "paper"): This DOI lands on a page that is not a primary source for kind "paper". No source list names this page. Cite the paper's page on its publisher, a preprint server, a registry, the lab's own site or the institution's own release. It lands on https://journals.ametsoc.org/view/journals/bams/105/6/BAMS-D-23-0162.1.xml.
- `2023-06-28-01` at `seeds[43].sources[1].url`: s2 (kind "paper"): This DOI lands on a page that is not a primary source for kind "paper". No source list names this page. Cite the paper's page on its publisher, a preprint server, a registry, the lab's own site or the institution's own release. It lands on https://iopscience.iop.org/article/10.3847/2041-8213/acdd02.
- `2023-08-08-01` at `seeds[45].sources[1].url`: s2 (kind "paper"): This DOI lands on a page that is not a primary source for kind "paper". No source list names this page. Cite the paper's page on its publisher, a preprint server, a registry, the lab's own site or the institution's own release. It lands on https://pubs.aip.org/apm/article/11/10/101128/2918237/Single-crystal-synthesis-structure-and-magnetism.

The tool's hint for the first: Cite a page that the allowlist in your context lists for the source's kind (a paper's page on its publisher, a preprint server, a registry, the lab's or institution's own site), never press.

### SEED_SOURCES (error, 2 in 2 seeds)

Seeds: 2018-08-23-01, 2019-07-01-01.

- `2018-08-23-01` at `seeds[20].sources[0].url`: 2018-08-23-01.json: the source s1 (https://doi.org/10.1177/2515245917747646) has no page snapshot: the page did not answer 2xx with HTML (a PDF fails too).
- `2019-07-01-01` at `seeds[22].sources[2].url`: 2019-07-01-01.json: the source s3 (https://pubs.ams.org/journals/bull/2020-57-04/S0273-0979-2020-01697-6) has no page snapshot: the page did not answer 2xx with HTML (a PDF fails too).

The tool's hint for the first: Cite the record's landing page, or the same record on a page that answers, such as its PubMed or PMC record where that passes PRIMARY_ONLY and holds the quotes; if no source answers, the seed stays out of seed/ledger/ (SPEC §4.12 SEED_SOURCES).

### ARTEFACT_FORMAT (error, 2 in 2 seeds)

Seeds: 2020-12-10-01, 2021-04-30-01.

- `2020-12-10-01` at `seeds[31].artefacts.doi[1]`: The DOI "10.1056/nejmoa2035389" appears in the URL or fetched text of none of this finding's sources (s1, s2, s3).
- `2021-04-30-01` at `seeds[33].artefacts.doi[0]`: The DOI "10.1016/s0140-6736(21)00943-0" appears in the URL or fetched text of none of this finding's sources (s1, s2).

The tool's hint for the first: An artefact is the finding's own record, such as its paper's DOI or its preprint's arXiv id. Cite the page that shows it among the finding's sources, or take the artefact out; never write one from memory.

### NUMBER_SOURCED (error, 2 in 2 seeds)

Seeds: 2020-12-10-01, 2021-04-30-01.

- `2020-12-10-01` at `seeds[31].explainer.found`: This text holds 94.1%, which the fetched text of no cited source (s1, s2, s3) shows and no quotable figure gives.
- `2021-04-30-01` at `seeds[33].explainer.found`: This text holds 75%, which the fetched text of no cited source (s1, s2) shows and no quotable figure gives.

The tool's hint for the first: Copy each number as a cited source writes it (2,000 and 2000, 5% and 5 per cent are the same), copy a quotable figure exactly, write a number up to ten as a word, or take the number out. Never add, subtract or compare numbers.

### INPUT_MISSING (warning, 2 in 2 seeds)

Seeds: 2018-08-23-01, 2019-07-01-01.

- `2018-08-23-01` at `seeds[20]`: 2018-08-23-01.json: the page-text checks were skipped, since a source has no snapshot.
- `2019-07-01-01` at `seeds[22]`: 2019-07-01-01.json: the page-text checks were skipped, since a source has no snapshot.

The tool's hint for the first: none

### QUOTE_VERBATIM (error, 1 in 1 seed)

Seeds: 2022-06-04-01.

- `2022-06-04-01` at `seeds[40].ai.evidence[1].quote`: The quote is not in the fetched text of s4 (https://pmc.ncbi.nlm.nih.gov/articles/PMC13614405/). Copy it word for word from that page, or cite the source it comes from.

The tool's hint for the first: A quote is the source's own words, copied exactly. Fix a quote only by copying it from the page; ignore the case, the spacing, the quotation marks and the dashes, which the check does too.
