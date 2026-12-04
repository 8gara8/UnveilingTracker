# K2f: abstracts and record types for the unwritten Ledger candidates' DOIs (P2, on Kobol)

Read on 2026-12-03 12:39 Taipei on Kobol, for the 210 DOIs of `docs/reports/p2-ledger/K2f-input.json`. These are
the DOIs cited by the 99 unwritten Ledger candidates.

- **Crossref:** `works/<doi>`, at most one request a second.
- **Europe PMC:** `search?query=DOI:"<doi>"&resultType=core`, at most three a second.

Every request carried the run's user agent, a 15 s timeout and a 2 MB cap. Each abstract is stored with
its tags removed, its entities decoded and its white space collapsed, and is otherwise exactly as served.
It is cut at 1,200 characters on a word boundary, with `truncated: true` when cut (86 DOIs had one
cut).

The files:
- `K2f-abstracts.json` holds every answer.
- `K2f-raw/` holds three raw bodies per API.

## Headline

| | DOIs | Share |
|---|---|---|
| With a Crossref abstract | 119 | 57% |
| With a Europe PMC abstract | 125 | 60% |
| With either | 160 | 76% |
| With neither | 50 | 24% |

Candidates with at least one DOI that has an abstract: **85 of 99**.

## By DOI prefix (the ten most common)

| Prefix | Publisher | DOIs | Crossref abstract | Europe PMC abstract | Either |
|---|---|---|---|---|---|
| 10.1038 | Springer Nature (Nature) | 90 | 35 | 62 | 63 |
| 10.1126 | AAAS (Science) | 28 | 27 | 27 | 27 |
| 10.1016 | Elsevier (incl. Cell Press, The Lancet) | 9 | 0 | 6 | 6 |
| 10.1073 | PNAS | 8 | 8 | 8 | 8 |
| 10.3410 | Faculty Opinions (recommendations, typed dataset) | 8 | 0 | 0 | 0 |
| 10.1103 | American Physical Society | 6 | 2 | 4 | 5 |
| 10.3386 | NBER (working papers, typed report) | 6 | 0 | 0 | 0 |
| 10.1017 | Cambridge University Press | 5 | 4 | 0 | 4 |
| 10.4007 | Annals of Mathematics (Princeton) | 5 | 5 | 0 | 5 |
| 10.1093 | Oxford University Press | 4 | 4 | 2 | 4 |

## Candidates

**With at least one abstract (85):** a-lab-autonomous-synthesis-new-materials, active-learning-copper-aluminium-co2-catalyst, aeneas-latin-inscriptions-context-restoration, aguada-fenix-oldest-largest-maya-monument, ai-chatbot-chats-shift-voter-preferences, ai-maps-global-fishing-footprint, akkadian-cuneiform-neural-machine-translation, alphaproof-imo-2024-silver-level, alphaqubit-neural-quantum-decoder, alphatensor-matrix-multiplication-algorithms, antarctic-ozone-layer-healing-emerges, arad-ostraca-handwriting-analysis-literacy, bennu-samples-ammonia-nucleobases-ancient-brine, camera-trap-deep-learning-wildlife, centaur-model-predicts-human-choices, cfc11-unexpected-emissions-traced-to-china, chatgpt-beats-crowd-workers-text-labels, climate-sensitivity-range-narrowed-multiple-evidence, closed-loop-machine-learning-fast-charging, computer-planned-natural-product-syntheses, coscientist-language-model-agent-runs-chemistry, creating-moves-to-opportunity-voucher-trial, dart-asteroid-orbit-changed, deepmind-rl-tokamak-plasma-control, denisovan-jawbone-tibetan-plateau-xiahe, dm21-neural-network-density-functional, ebola-antibody-drugs-palm-trial-approved, ecmwf-aifs-first-operational-ai-forecast, eht-m87-black-hole-shadow, en-gedi-scroll-read-without-opening, exponential-improvement-diagonal-ramsey-numbers, fast-petase-machine-learning-plastic-enzyme, four-new-elements-complete-seventh-row, fruit-fly-brain-wiring-map-flywire, gencast-ai-ensemble-weather-forecast, generative-ai-assistant-raises-support-productivity, gnome-millions-of-crystal-structures-predicted, graphcast-ai-ten-day-weather-forecast, growth-mindset-national-experiment-ninth-graders, halicin-deep-learning-antibiotic-discovery, hodge-theory-matroids-rota-conjecture, homo-naledi-new-human-species, hunga-tonga-eruption-global-waves, idx-dr-first-autonomous-ai-diagnostic, imbie-antarctic-ice-loss-tripled, insight-seismometer-maps-interior-of-mars, ithaca-restores-dates-greek-inscriptions, jebel-irhoud-earliest-homo-sapiens, kalambo-falls-earliest-wooden-structure-476000, language-models-simulate-survey-respondents, linear-elamite-script-deciphered, lk-99-independent-checks-no-superconductivity, logical-qubits-atom-array-processor, macroscopic-drumheads-entangled-2021, many-analysts-one-dataset-red-cards, masai-trial-ai-mammography-screening-sweden, mattergen-generative-model-designs-crystals, maya-lidar-reveals-lowland-civilisation, minoans-mycenaeans-ancient-dna-aegean-farmers, mobile-robot-chemist-photocatalyst-search, mof-water-harvesting-from-desert-air, moral-machine-self-driving-car-choices, muon-g-2-fermilab-confirms-brookhaven, nazca-geoglyphs-ai-finds-303, new-horizons-pluto-flyby-results, nif-fusion-target-gain-above-one, nllb-200-translates-200-languages, old-kingdom-egyptian-genome-nuwayrat, osc-2015-psychology-replication-project, pangu-weather-3d-neural-network-forecast, pauli-blocking-light-scattering-fermions, personalised-base-editing-therapy-infant-kj, pet-depolymerase-enzyme-plastic-recycling, phone-data-targets-cash-aid-togo, polynomial-freiman-ruzsa-conjecture-proved, replication-nature-science-social-experiments, rigorous-test-electric-ammonia-claims-lithium, rosettafold-three-track-protein-structure-prediction, score-project-social-science-replicability, seshat-moralizing-gods-claim-and-dispute, six-microcredit-trials-find-modest-effects, sphere-packing-dimensions-8-and-24, sulawesi-oldest-narrative-cave-art-51200, ultra-poor-graduation-trial-six-countries, willow-error-correction-below-threshold.

**With none (14):** ai-dating-dead-sea-scrolls-enoch, entire-herculaneum-scroll-read-first-time, erdos-1196-primitive-sets-ai-proof, erdos-728-factorial-divisibility-ai-lean, gauss-lean-sphere-packing-formalisation, gluon-amplitudes-nonzero-ai-conjecture, imo-2025-gold-level-ai, kakeya-conjecture-three-dimensions, kelley-meka-three-term-progressions-bounds, liquid-tensor-experiment-lean-complete, mms-speech-models-1100-languages, noaa-ai-global-weather-models-operational, unit-distance-conjecture-disproved, vesuvius-challenge-reads-herculaneum-scroll.

## Where the two APIs differ

**The main surprise: for most Science papers of 2015 to 2021, Crossref's "abstract" is not the paper's abstract but the editor's summary.** 18 of the 25 Science (`10.1126/science.`) DOIs with a Crossref abstract hold a titled editor's summary (`<jats:title>` with a heading such as "Quantum entanglement goes large", then `<jats:p>`), and nothing else: the authors' own abstract is not in the record. The summary also covers related papers, so the same text sits on several DOIs (10.1126/science.abf2966, 10.1126/science.abf8966, 10.1126/science.abi7730; 10.1126/science.abf2998, 10.1126/science.abf5389; 10.1126/science.abh3470, 10.1126/science.abh3483, 10.1126/science.abi6153). Science records from 2022 on carry the authors' abstract with no title. Science Advances records hold either the authors' abstract or, for `10.1126/sciadv.1601247`, only the one-sentence teaser. Europe PMC gives the authors' abstract in every case. **So the code should prefer Europe PMC's abstract for a `10.1126/` DOI, or take Crossref's only when it does not begin with a `<jats:title>` other than "Abstract".**

PNAS is the same in a milder way: 3 of its Crossref abstracts are the "Significance" statement written for lay readers (10.1073/pnas.1522200113, 10.1073/pnas.1708800115, 10.1073/pnas.1719367115); Europe PMC has the paper's abstract.

Every difference below is one of these cases: 18 Science editor's summaries, 2 PNAS Significance statements and the Science Advances teaser. None is a different paper.

21 DOIs have both abstracts with under 60% of words shared:

- 10.1073/pnas.1522200113 (overlap 0.37). Crossref begins "Significance Scholars debate whether the first major phase of compilation of biblical texts took place before or after t..."; Europe PMC begins "The relationship between the expansion of literacy in Judah and composition of biblical texts has attracted scholarly at..."
- 10.1073/pnas.1719367115 (overlap 0.59). Crossref begins "Significance Motion-sensor cameras in natural habitats offer the opportunity to inexpensively and unobtrusively gather v..."; Europe PMC begins "Having accurate, detailed, and up-to-date information about the location and behavior of animals in the wild would impro..."
- 10.1126/sciadv.1601247 (overlap 0.5). Crossref begins "Computational virtual unwrapping of the En-Gedi scroll reveals it to be the earliest Pentateuchal book ever found in a H..."; Europe PMC begins "Computer imaging techniques are commonly used to preserve and share readable manuscripts, but capturing writing locked a..."
- 10.1126/science.1260799 (overlap 0.13). Crossref begins "Attacking the problem of extreme poverty A persistent concern about wellintentioned efforts to improve living standards ..."; Europe PMC begins "We present results from six randomized control trials of an integrated approach to improve livelihoods among the very po..."
- 10.1126/science.aac4716 (overlap 0.23). Crossref begins "Empirically analyzing empirical evidence One of the central goals in any scientific endeavor is to understand causality...."; Europe PMC begins "Reproducibility is a defining feature of science, but the extent to which it characterizes current research is unknown. ..."
- 10.1126/science.aad1815 (overlap 0.24). Crossref begins "New Horizons' views of Pluto The flyby of Pluto and its moon Charon by the New Horizons spacecraft generated news covera..."; Europe PMC begins "The Pluto system was recently explored by NASA's New Horizons spacecraft, making closest approach on 14 July 2015. Pluto..."
- 10.1126/science.aae0061 (overlap 0.24). Crossref begins "Turning the corner The Antarctic ozone hole is finally showing signs of disappearing, nearly 30 years after the Montreal..."; Europe PMC begins "Industrial chlorofluorocarbons that cause ozone depletion have been phased out under the Montreal Protocol. A chemically..."
- 10.1126/science.aam8743 (overlap 0.38). Crossref begins "Solar heat helps harvest humidity Atmospheric humidity and droplets constitute a huge freshwater resource, especially at..."; Europe PMC begins "Atmospheric water is a resource equivalent to ~10% of all fresh water in lakes on Earth. However, an efficient process f..."
- 10.1126/science.aao5646 (overlap 0.29). Crossref begins "More than half the fish in the sea As the human population has grown in recent decades, our dependence on ocean-supplied..."; Europe PMC begins "Although fishing is one of the most widespread activities by which humans harvest natural resources, its global footprin..."
- 10.1126/science.aau0137 (overlap 0.2). Crossref begins "Classic Maya civilization in detail Lidar (a type of airborne laser scanning) provides a powerful technique for three-di..."; Europe PMC begins "Lowland Maya civilization flourished in the tropical region of the Yucatan peninsula and environs for more than 2500 yea..."
- 10.1126/science.abb6320 (overlap 0.33). Crossref begins "A timeline of cave dwellers in sediment Two archaic lineages overlapped with modern humans outside of Africa: the well-s..."; Europe PMC begins "A late Middle Pleistocene mandible from Baishiya Karst Cave (BKC) on the Tibetan Plateau has been inferred to be from a ..."
- 10.1126/science.abf2966 (overlap 0.36). Crossref begins "Single seismometer structure Because of the lack of direct seismic observations, the interior structure of Mars has been..."; Europe PMC begins "For 2 years, the InSight lander has been recording seismic data on Mars that are vital to constrain the structure and th..."
- 10.1126/science.abf2998 (overlap 0.16). Crossref begins "Quantum entanglement goes large Quantum entanglement occurs when two separate entities become strongly linked in a way t..."; Europe PMC begins "Quantum entanglement of mechanical systems emerges when distinct objects move with such a high degree of correlation tha..."
- 10.1126/science.abf5389 (overlap 0.1). Crossref begins "Quantum entanglement goes large Quantum entanglement occurs when two separate entities become strongly linked in a way t..."; Europe PMC begins "Quantum mechanics sets a limit for the precision of continuous measurement of the position of an oscillator. We show how..."
- 10.1126/science.abf8966 (overlap 0.18). Crossref begins "Single seismometer structure Because of the lack of direct seismic observations, the interior structure of Mars has been..."; Europe PMC begins "A planet's crust bears witness to the history of planetary formation and evolution, but for Mars, no absolute measuremen..."
- 10.1126/science.abh3470 (overlap 0.31). Crossref begins "Photons not welcome Two identical fermions cannot occupy the same quantum state, or so says the Pauli principle. For a c..."; Europe PMC begins "The Pauli exclusion principle forbids indistinguishable fermions from occupying the same quantum mechanical state. The i..."
- 10.1126/science.abh3483 (overlap 0.22). Crossref begins "Photons not welcome Two identical fermions cannot occupy the same quantum state, or so says the Pauli principle. For a c..."; Europe PMC begins "Transition rates between coupled states in a quantum system depend on the density of available final states. The radiati..."
- 10.1126/science.abi6153 (overlap 0.27). Crossref begins "Photons not welcome Two identical fermions cannot occupy the same quantum state, or so says the Pauli principle. For a c..."; Europe PMC begins "Pauli blocking of spontaneous emission is responsible for the stability of atoms. Electrons cannot decay to lower-lying ..."
- 10.1126/science.abi7730 (overlap 0.28). Crossref begins "Single seismometer structure Because of the lack of direct seismic observations, the interior structure of Mars has been..."; Europe PMC begins "Clues to a planet's geologic history are contained in its interior structure, particularly its core. We detected reflect..."
- 10.1126/science.abj6511 (overlap 0.31). Crossref begins "Improving DFT with deep learning In the past 30 years, density functional theory (DFT) has emerged as the most widely us..."; Europe PMC begins "Density functional theory describes matter at the quantum level, but all popular approximations suffer from systematic e..."
- 10.1126/science.abj8754 (overlap 0.42). Crossref begins "Deep learning takes on protein folding In 1972, Anfinsen won a Nobel prize for demonstrating a connection between a prot..."; Europe PMC begins "DeepMind presented notably accurate predictions at the recent 14th Critical Assessment of Structure Prediction (CASP14) ..."

## Errors and rate limits

- **Crossref:** no error, no 429 and no timeout. Three DOIs answered 404 (`10.1016/j.cell.2021.06.049`, `10.1126/science.aad4962`, both known wrong DOIs, and `10.3886/icpsr37353.v1`, an ICPSR dataset DOI that Crossref does not hold, since ICPSR registers with DataCite).
- **Europe PMC, first pass:** 140 failed requests (www.ebi.ac.uk: TimeoutError 133, www.ebi.ac.uk: 502 1, www.ebi.ac.uk: 503 6), counting the one retry after 5 s. They came in runs during the hour: the service slowed, rather than refusing me. No 429 at any point. After the retry, 53 DOIs were still without an answer (50 timeouts, 3 answers of 503).
- **What I did:** a second pass over those DOIs only, at one request every 1.5 s, still with a 15 s timeout, up to three rounds a minute apart. The first round got 16 answers (32 answers of 503 and 5 timeouts in that round); the second, a minute later, got the other 37. Every DOI now has a Europe PMC answer, each marked `repass` with its round in the JSON.
- **Time:** the main pass took about 58 minutes for 210 DOIs, mostly in Europe PMC timeouts; at the paces asked for it would take about 4 minutes. The production client should expect Europe PMC to stall for minutes at a time and retry later rather than at once.

Crossref record types: 404 3, journal-article 185, book-chapter 2, posted-content/preprint 6, report 6, dataset 8.

Europe PMC: 62 DOIs had no hit, and 0 had more than one; the first hit is the one recorded.

## Shape notes for the code

- **Tags in Crossref abstracts** (opening and closing tags counted together):
  `jats:p` 268, `jats:sup` 226, `jats:title` 166, `jats:italic` 160, `jats:related` 56, `jats:sub` 28, `mml:mo` 28, `jats:inline` 26, `mml:math` 26, `jats:sc` 10, `jats:list` 10, `jats:sec` 8, `jats:copyright` 8, `p` 8, `mml:mrow` 6, `mml:mn` 6, `a:mrow` 6, `jats:supplementary` 4, `jats:permissions` 4, `jats:alternatives` 2, `jats:tex` 2, `mml:msubsup` 2, `a:math` 2, `a:msub` 2, `a:mi` 2, `a:mtext` 2, `c:math` 2, `c:msub` 2, `c:mi` 2, `c:mtext` 2, `c:mo` 2, `c:mn` 2, `title` 2.
  The body sits in `jats:p`. `jats:title` holds a heading, such as "Abstract" or a section name, in
  80 abstracts.
- **The word "Abstract":** 60 Crossref abstracts begin with it (or with "Summary") once the tags
  are removed, because a `jats:title` came first. The code should drop a leading
  `<jats:title>Abstract</jats:title>`. First words seen: "Abstract" 60, "We" 8, "The" 6, "Significance" 3, "A" 3, "Single" 3, "Photons" 3, "This" 2.
- **Licence or copyright text inside the abstract:** 0 Europe PMC abstracts and 0
  Crossref abstracts carry one.
- **Structured abstracts** (Background, Methods, Results):
  - 1 in Europe PMC. Section names come as plain words in the text, e.g. "Background Although several experimental therapeutics for Ebola virus disease (EVD) have been developed, the safety and efficacy of the most promising therapies need to be assessed in the context of a randomized, controlled trial. Methods We conducted a trial ...".
  - 0 in Crossref. Each section is a `jats:sec` with its own `jats:title`, which
    becomes inline words once the tags are removed.
- **A DOI Crossref does not know** (`10.1126/science.aad4962`): HTTP 404, with a plain-text
  body "Resource not found.", not JSON.

## E-utilities typing

esummary, one PMID at a time (`result.<pmid>.pubtype`):

| PMID | DOI | Europe PMC pubType | PubMed pubtype |
|---|---|---|---|
| 32084340 | 10.1016/j.cell.2020.01.021 | Research Support, Non-U.S. Gov't; research-article; Research Support, U.S. Gov't, Non-P.H.S.; Journal Article; Research Support, N.I.H., Extramural | ["Journal Article","Research Support, N.I.H., Extramural","Research Support, Non-U.S. Gov't","Research Support, U.S. Gov't, Non-P.H.S."] |
| 41620232 | 10.1016/s0140-6736(25)02464-x | Comparative Study; Equivalence Trial; Research Support, Non-U.S. Gov't; Randomized Controlled Trial; Journal Article | ["Comparative Study","Equivalence Trial","Journal Article","Randomized Controlled Trial","Research Support, Non-U.S. Gov't"] |
| 38227170 | 10.1007/s42977-023-00200-4 | Review; Journal Article | ["Journal Article","Review"] |
| 32572249 | 10.1038/d41586-020-01570-8 | Comment; News | ["News","Comment"] |
| 30992572 | 10.1038/d41586-019-01155-0 | News | ["News"] |
| 34234331 | 10.1038/s41586-021-03655-4 | Letter | ["Letter"] |

efetch db=pmc (the root `<article article-type>` only, with the body size; the body is not stored):

| PMCID | DOI | article-type | Bytes |
|---|---|---|---|
| PMC8349178 | 10.1016/j.cell.2020.01.021 | research-article | 209011 |
| PMC11044265 | 10.1021/acs.chemmater.4c00643 | review-article | 69863 |
| PMC7524012 | 10.1029/2019rg000678 | review-article | 28885 |
