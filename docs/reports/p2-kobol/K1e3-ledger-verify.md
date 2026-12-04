# K1e-3: the 57 Ledger seeds checked again after the fixes in 5152bb9 (P2, on Kobol)

Run on Kobol on 2026-12-03, at about 15:02 Taipei (07:02 UTC), in the worktree on `p2-feeds-ledger` at `5152bb9`, with
`/opt/homebrew/bin` first on PATH, after `rm -rf cache/snapshots`, into an empty folder:

```
npm run ledger:seed -- --in seed/ledger --verify --json --out /Users/kobol/.unveiling/p2-scratch/K1e3-content-1
```

- **Exit code 0**: every seed is valid, and the run wrote 57 findings, `glossary.json` and `archive-index.json`.
- **Wall time:** 72 s.
- **`K1e3-ledger-verify.json`** is the tool's `--json` output verbatim, minus the four npm banner lines printed before it.
- **`K1e3-content/`** is the output folder, copied as written.

## Headline

**All 57 of the 57 seeds are clean**: 0 errors and 0 warnings.

## The rerun and validate:all

- **Second run.** Into a fresh empty folder `K1e3-content-2/`, with `cache/snapshots/` kept (183 files): exit 0 in 2 s, with
  nothing on stderr, since every page came from the cache. `diff -r K1e3-content-1 K1e3-content-2` printed nothing: **the two
  outputs are byte-identical.** The archive index's `hashed_at` is the snapshot's own fetch time (for example
  `2026-12-03T15:02:39+08:00`), so the output is identical on the same snapshots, as the tool's header says. A run on fresh
  snapshots would change those times and the hashes of any page that changed.
- **`validate:all`.** `UT_CONTENT_DIR=/Users/kobol/.unveiling/p2-scratch/K1e3-content-1 npm run validate:all`: exit 0,
  "0 errors, 0 warnings" for the 57 findings, the glossary and the archive index as stored records.

## What is written

`K1e3-content/` here is the first run's output folder as written: `findings/` (57 files, one per seed, named by id),
`glossary.json` and `archive-index.json`. That is 59 files, 520 KB. The archive index holds each source URL with its first citation,
its findings, the hash of the page text and the time it was hashed. It holds no page text.

## What the fixes changed

Every seed passes. The six errors of K1e-2 are gone:
- 2018-08-23-01 and 2021-03-03-01 now keep a real landing address when the text comes from the abstract fallback.
- 2019-07-01-01's AMS path is now allowed.
- The Europe PMC timeouts were retried. The log shows three, each followed by `one retry`, and every one then answered.
- The two PMC pages that failed before (PMC8121760 and PMC8089593) were whole this time.

**Transient errors this run (none left a seed failing):** three Europe PMC timeouts, one E-utilities 429 (`one retry`), and two
PMC browser checks (PMC7745181 and PMC7787219), each whole when asked again. Nothing in this run points to a seed's own content.

## The snapshot step

183 distinct URLs, all of them seed sources. No term in the 57 seeds has a `zh.official_url`, so no term page was read. Each was read in this run;
`cache/snapshots/` started empty (it is gitignored, and no page text is in this report).

| | Plain GET (a page) | Abstract from Crossref | Abstract from Europe PMC | No snapshot |
|---|---|---|---|---|
| Seed sources | 165 | 11 | 7 | 0 |

**Read through the abstract fallback** (each first refused with the reason given):

- https://doi.org/10.1515/pac-2015-0502: crossref (the page: a page with no text, asked four times)
- https://doi.org/10.1515/pac-2015-0501: crossref (the page: a page with no text, asked four times)
- https://doi.org/10.1257/app.20130537: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1257/app.20130535: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.1260799: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1093/qje/qjx003: crossref (the page: http_403, HTTP 403)
- https://www.science.org/doi/10.1126/science.aae0061: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1002/2017GL074830: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1177/2515245917747646: crossref (the page: redirects)
- https://doi.org/10.1111/ecin.12992: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1090/bull/1697: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abf2998: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abf5389: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abh3470: europepmc (the page: http_403, HTTP 403)
- https://www.science.org/doi/10.1126/science.abi6153: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1126/science.abo7063: europepmc (the page: http_403, HTTP 403)
- https://doi.org/10.1175/bams-d-23-0162.1: crossref (the page: http_403, HTTP 403)
- https://doi.org/10.1063/5.0172755: crossref (the page: http_403, HTTP 403)

**No snapshot:**

- none

**Pages with no text, asked again:**

- `https://doi.org/10.1515/pac-2015-0501` and `-0502` (De Gruyter): no text on the first answer and on three more asks each, so no page snapshot; both then read as the abstract through Crossref. **Passed** through the fallback.
- `https://pmc.ncbi.nlm.nih.gov/articles/PMC7745181/` and `PMC7787219/` (the PMC browser check): whole on the second ask. **Passed** as pages.

Other lines in the log: `abstract: eutils.ncbi.nlm.nih.gov answered http_429; one retry.` once, and `abstract: www.ebi.ac.uk answered timeout; one retry.` three times. Each retry answered.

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
| 20 | 2018-08-23-01 | soc-2018-0004 | 29 teams analyse one soccer data set and reach different answers | clean |
| 21 | 2019-05-24-01 | bio-2019-0001 | FDA approves Zolgensma for children under two with spinal muscular atrophy | clean |
| 22 | 2019-07-01-01 | math-2019-0002 | A short proof settles a decades-old question about yes-or-no functions | clean |
| 23 | 2019-09-05-01 | chem-2019-0003 | Neural networks beat earlier methods on the Schrödinger equation for small molecules | clean |
| 24 | 2019-10-21-01 | bio-2019-0004 | Prime editing changes DNA without cutting both strands | clean |
| 25 | 2019-10-23-01 | phys-2019-0005 | Google says a quantum chip beat supercomputers at one task; margin challenged | clean |
| 26 | 2019-10-30-01 | bio-2019-0006 | A three-drug cystic fibrosis treatment gets US approval | clean |
| 27 | 2020-02-03-01 | bio-2020-0001 | A knowledge graph helps flag baricitinib for COVID-19; a trial supports it | clean |
| 28 | 2020-04-07-01 | bio-2020-0002 | Two reviews find COVID-19 prediction models not ready for clinical use | clean |
| 29 | 2020-04-12-01 | phys-2020-0003 | Two tiny vibrating drumheads are entangled in the lab | clean |
| 30 | 2020-11-30-01 | bio-2020-0004 | AlphaFold2 predicts protein shapes far more accurately than other CASP14 entries | clean |
| 31 | 2020-12-10-01 | bio-2020-0005 | Two mRNA COVID-19 vaccines showed about 95% protection in trials | clean |
| 32 | 2021-03-03-01 | phys-2021-0001 | Three teams see a very cold atom gas scatter less light | clean |
| 33 | 2021-04-30-01 | bio-2021-0002 | Second malaria vaccine, R21/Matrix-M, gains WHO prequalification after a trial in children | clean |
| 34 | 2021-05-01-01 | bio-2021-0003 | Weekly semaglutide cut body weight by about 15% in a trial | clean |
| 35 | 2021-05-27-01 | bio-2021-0004 | First complete human genome sequence fills gaps in the old reference | clean |
| 36 | 2021-07-22-01 | bio-2021-0005 | AlphaFold Database gives free access to predicted protein shapes | clean |
| 37 | 2021-12-29-01 | soc-2021-0006 | A large review of nudging studies is challenged by two letters | clean |
| 38 | 2022-02-15-01 | bio-2022-0001 | In a trial, early Paxlovid treatment cut COVID-19 hospital admission or death | clean |
| 39 | 2022-05-12-01 | earth-2022-0002 | Hunga Tonga's 2022 eruption sent waves through the air around Earth | clean |
| 40 | 2022-06-04-01 | bio-2022-0003 | Two AI tools design new proteins, and another team used them | clean |
| 41 | 2022-11-03-01 | earth-2022-0004 | AI model Pangu-Weather forecasts weather about as well as a physics-based system | clean |
| 42 | 2022-12-08-01 | phys-2022-0005 | Webb telescope spectra confirm very early galaxies | clean |
| 43 | 2023-06-28-01 | phys-2023-0001 | Pulsar timing teams report evidence of a gravitational-wave background | clean |
| 44 | 2023-07-06-01 | bio-2023-0002 | FDA says a trial verified lecanemab's benefit in Alzheimer's disease | clean |
| 45 | 2023-08-08-01 | chem-2023-0003 | Checks find pure LK-99 crystals are not superconductors | clean |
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

