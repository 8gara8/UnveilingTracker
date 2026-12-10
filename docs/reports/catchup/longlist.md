# The 2026 catch-up longlist (KC1)

Read on Kobol on 2026-12-10 from 10:25 to about 11:40 Taipei (02:25 to 03:40 UTC), in the worktree
`UnveilingTracker-worktrees/catchup-2026` on branch `catchup-2026` from `aa586c0`. JL typed "longlist go" at 10:21 Taipei.

**The start time.** SPEC §12.7 has this reading run in the evening, from 18:00 Taipei. JL asked on 2026-12-10 at 10:12 Taipei why
it had to wait, and said go at 10:21. Nothing else changed: no read fell between 03:00 and 05:30, the reads were over well before
01:40, OpenAlex cost 120 credits of the 1,000 allowed for the day, and every usage window stayed under 80 per cent (weekly usage
was 71 per cent at the start and at the end).

**The usage limit.** JL wrote at 10:22 Taipei: "don't stop at 79%, stop at 85% it's ok". That message reached this session only
after the reading was over, so this batch ran under the spec's 80 per cent, which it never approached. JL's 85 per cent stands for
the batches that follow.

## What was read

| Place | What was read | Rows it gave |
|---|---|---|
| 1 | The labs' own posts and model cards: DeepMind, OpenAI, Anthropic, Isomorphic Labs, Lila Sciences, Arc Institute, and the sitemaps of the others in `config/labs.json` | 14 |
| 2 | OpenAlex works of 2026 in the leading journals that name an AI role: 902 found, the top 320 by citations read, 46 taken forward | 45 |
| 3 | Curators' records: the Erdős problems list, its data file (1,221 problems) and its own AI record (209 entries) | 6 |
| 4 | Preprints with named outside reactions | 0 |
| 5 | The five 2026 candidates P2 could not write | 3 |

Every row rests on a page read on Kobol through the morning run's own snapshot rules, or on the record a curator publishes. The
cards are in `docs/reports/catchup/cards/`; the page text itself stays outside the repo (§4.1).

**Place 4 found no row of its own.** The arXiv API answered 429 to this session's requests, so preprints with named outside
reactions were not swept. Every preprint-stage result that places 1, 3 and 5 turned up is already a row. KC2 is to run place 4
again when arXiv answers.

**Two of the five P2 candidates are still unwritten.** The gluon amplitude paper could not be found by its subject in Crossref,
and the sphere-packing formalisation sits on `math.inc`, a host no allowlist admits, so its page was refused unread. Both wait for
KC2, with a `checkers.json` entry for `math.inc` if JL wants that result.

**Deduplication.** No row shares a DOI, an arXiv id or a near title with any of the 59 stored findings (the Ledger's 57 and the
two the mornings have filed). The check runs again on the PR day and the push day.

## Span

Every row's first record falls between 2026-01-01 and 2026-12-07. Two candidates were dropped for span: Anthropic's dwarf-planet
post of 2026-12-08, one day late, and the plan's 2025 Erdős example, whose whole history is in 2025.

## Left out on purpose

- One Science paper of 2026-08-06 on AI-designed bacteriophage genomes. It is a real result and would rank high, but writing it up
  means describing how whole working genomes were generated, which AGENTS.md rule 10 and SPEC §0.2 keep out. If JL wants it, it
  can be written by its significance alone, with no method; it is not on the shortlist.
- The other 274 of the 320 OpenAlex works read. Most use AI as an ordinary tool inside a field result (a model that predicts a
  property, a classifier inside an analysis). The full list is kept in the session's scratch folder for a later pass.

## Scores

`matters` comes from `would_be` (watch 1, notable 2, major 3, landmark 4) and `checked` from the record behind the rung (claimed 1,
preprint 2, checked or disputed 3, confirmed, applied or retracted 4). The score is their product, and the rows are sorted by it,
then by first record, oldest first.

## Disclosure

Four rows rest on Anthropic's own systems (L-001, L-010, L-061, L-067), and a fifth in part (L-002). They were found, ranked and
written by the same rules as every other row, and each carries the disclosure when it is written.

## The rows

| # | Result | Field and first record | Rung and route | Would be | AI role | Score | The case | Doubt |
|---|---|---|---|---|---|---|---|---|
| L-001 | [An AI model disproves a long-open conjecture in discrete geometry](https://openai.com/index/model-disproves-discrete-geometry-conjecture/) | Mathematics, 2026-05-20 | checked, curator | landmark | ai_solved | 4 x 3 = 12 | OpenAI's model produced a counterexample to Erdős problem 90, open since 1946; the problem list's curator records it as disproved. | the curator's page and the wiki both record it; Claude Mythos reached the same result on 2026-05-26, so the finding carries the Anthropic disclosure |
| L-002 | [Ten AI proofs of Erdős problems were wrong in 2026](https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems) | Mathematics, 2026-01-05 | disputed | major | ai_solved | 3 x 3 = 9 | The curator's own AI record marks ten 2026 entries as incorrect proofs or arguments with major gaps, across several makers. | one finding covering the pattern, not ten |
| L-003 | [An AI system settles an Erdős problem with a machine-checked proof](https://www.erdosproblems.com/1051) | Mathematics, 2026-01-29 | checked, machine_proof | major | ai_solved | 3 x 3 = 9 | Aletheia's Lean proof of problem 1051 was accepted outside the team, so a machine check stands behind it. |  |
| L-004 | [Flattering AI makes people less willing to repair a quarrel](https://doi.org/10.1126/science.aec8352) | Social science, 2026-03-26 | checked, peer_review | major | ai_tool | 3 x 3 = 9 | In experiments, sycophantic AI advice lowered intentions to make up and raised reliance on the model; Science. |  |
| L-005 | [A prover agent proves an Erdős problem no one had settled](https://www.erdosproblems.com/125) | Mathematics, 2026-03-30 | checked, machine_proof | major | ai_solved | 3 x 3 = 9 | A DeepMind prover agent gave a Lean proof for problem 125 after a partial result in February; the curator records both. |  |
| L-006 | [One AI model closes five Erdős problems in a single week](https://www.erdosproblems.com/960) | Mathematics, 2026-04-09 | checked, curator | major | ai_solved | 3 x 3 = 9 | The curator's record lists problems 960, 987, 990, 1091 and 1141 as fully solved by one model on 9 April 2026. |  |
| L-007 | [Generative AI helps redesign a cell to use 19 amino acids](https://doi.org/10.1126/science.aeb5171) | Biology and medicine, 2026-04-30 | checked, peer_review | major | ai_proposed | 3 x 3 = 9 | AI-designed proteins let a cell lineage work without one of its twenty amino acids; peer-reviewed in Science. |  |
| L-008 | [AI-guided design gives perovskite solar cells that survive 100 C](https://doi.org/10.1126/science.aef1620) | Chemistry and materials, 2026-05-14 | checked, peer_review | major | ai_proposed | 3 x 3 = 9 | Model-chosen molecules gave cells that stayed efficient at 100 C, a known weak point; Science. |  |
| L-009 | [Language models pass a standard three-party Turing test](https://doi.org/10.1073/pnas.2524472123) | Social science, 2026-05-19 | checked, peer_review | major | ai_tool | 3 x 3 = 9 | In a controlled three-party test, judges picked the model as human more often than the human; PNAS. |  |
| L-010 | [Three AI systems together close an Erdős problem in Lean](https://www.erdosproblems.com/619) | Mathematics, 2026-06-09 | checked, machine_proof | major | ai_solved | 3 x 3 = 9 | Problem 619 was closed with a Lean proof credited to Claude Fable 5, Codex and GPT-5.5; the curator records it. | Anthropic disclosure |
| L-011 | [AI coding agent finds new constructions in many open maths problems](https://doi.org/10.1073/pnas.2536158123) | Mathematics, 2026-09-30 | checked, peer_review | major | ai_solved | 3 x 3 = 9 | An AI coding agent improved bounds on dozens of open problems; published in PNAS after peer review, with mathematicians as co-authors. |  |
| L-012 | [AI proof search produces machine-checked proofs on research problems](https://doi.org/10.1126/science.aej2213) | Mathematics, 2026-10-08 | checked, peer_review | major | ai_solved | 3 x 3 = 9 | A proof-search system wrote Lean proofs for research-level statements; peer-reviewed in Science, so both peer review and a machine check stand behind it. |  |
| L-013 | [AI designs proteins built around chosen atomic sites](https://doi.org/10.1126/science.aeh2982) | Biology and medicine, 2026-11-26 | checked, peer_review | major | ai_proposed | 3 x 3 = 9 | RFdiffusion3 builds enzymes and binders around exact atoms, tested in the lab; peer-reviewed in Science. |  |
| L-014 | [An AI proof of an Erdős problem turns out to be in the literature](https://www.erdosproblems.com/728) | Mathematics, 2026-01-06 | checked, curator | notable | ai_solved | 2 x 3 = 6 | Aristotle's Lean proof of problem 728 was written up on arXiv; the curator files it as a result the literature already held. |  |
| L-015 | [Contrastive learning screens drug candidates across the genome](https://doi.org/10.1126/science.ads9530) | Biology and medicine, 2026-01-08 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A model screened billions of target-molecule pairs and the hits held up in the lab; Science. |  |
| L-016 | [AI mapping gives the first global count of coastline plastic](https://doi.org/10.1021/acs.est.5c15230) | Earth and climate, 2026-01-12 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Model-based mapping produced a global estimate of plastic entering the sea from coastlines; ES&T. |  |
| L-017 | [An AI claim about an Erdős problem is found to be wrong](https://www.erdosproblems.com/11) | Mathematics, 2026-01-24 | disputed | notable | ai_solved | 2 x 3 = 6 | The curator's own record marks the January 2026 claim on problem 11 as an incorrect claim. |  |
| L-018 | [AI-discovered closure improves geophysical turbulence models](https://doi.org/10.1103/v28b-5qmp) | Physics, 2026-02-10 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | A machine-found subgrid closure stayed stable and accurate out of sample; Physical Review Letters. |  |
| L-019 | [A global map of who writes code with AI, and what it changes](https://doi.org/10.1126/science.adz9311) | Social science, 2026-02-19 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Public code was used to measure AI adoption by country and its effect on output; Science. |  |
| L-020 | [Language models guide the synthesis of ordered framework materials](https://doi.org/10.1021/jacs.5c23233) | Chemistry and materials, 2026-02-23 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Models proposed conditions that produced highly crystalline covalent organic frameworks; JACS. |  |
| L-021 | [AI-predicted templates let chemists make expanded zeolites directly](https://doi.org/10.1021/jacs.5c22724) | Chemistry and materials, 2026-03-04 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | Predicted structure-directing agents gave zeolites made in one step rather than several; JACS. |  |
| L-022 | [AlphaFold3 is biased when predicting how enzymes move](https://doi.org/10.1073/pnas.2530709123) | Biology and medicine, 2026-03-04 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | The structure model favours one conformation, so predicted ligand-induced motion is unreliable; PNAS. |  |
| L-023 | [A lifelong behaviour screen maps how vertebrates age](https://doi.org/10.1126/science.aea9795) | Biology and medicine, 2026-03-12 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Machine vision tracked fish behaviour over whole lifetimes and revealed an architecture of ageing; Science. |  |
| L-024 | [Machine learning finds unknown bacterial immune systems](https://doi.org/10.1126/science.adv7924) | Biology and medicine, 2026-04-02 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | DefensePredictor flagged candidate defence genes and lab tests confirmed new systems; Science. |  |
| L-025 | [Language models map the unexplored diversity of bacterial immunity](https://doi.org/10.1126/science.adv8275) | Biology and medicine, 2026-04-02 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Protein and genome models found defence systems missed by search methods; Science. |  |
| L-026 | [AI finds the key step in a proof about primitive sets](https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems) | Mathematics, 2026-04-13 | checked, curator | notable | ai_proposed | 2 x 3 = 6 | The arXiv paper with Terence Tao among its authors credits the model with the step that settled Erdős problem 1196. | P2 could not write it; the curator's page and the paper both read cleanly now |
| L-027 | [A language model matches physicians on clinical reasoning tests](https://doi.org/10.1126/science.adz4433) | Biology and medicine, 2026-04-30 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | The model scored at or above physicians across clinical reasoning tasks; Science. | an evaluation, not a care trial |
| L-028 | [Protein language models speed up directed evolution](https://doi.org/10.1126/science.aea1820) | Biology and medicine, 2026-05-07 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Model-guided rounds found improved proteins in far fewer experiments; Science. |  |
| L-029 | [Model-made survey data still fails the tests real data passes](https://doi.org/10.1073/pnas.2538145123) | Social science, 2026-05-08 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Statistical checks showed LLM-generated social data is not a stand-in for human respondents; PNAS. |  |
| L-030 | [Unsupervised learning finds warning signs before a major landslide](https://doi.org/10.1029/2025gl121175) | Earth and climate, 2026-05-15 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Seismic precursors to the Blatten landslide emerged from unsupervised analysis; GRL. |  |
| L-031 | [An AI co-scientist's drug suggestion blocks scarring in the lab](https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/) | Biology and medicine, 2026-05-19 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | DeepMind's multi-agent system proposed repurposing candidates; one blocked 91 percent of a scarring response in a published study with Stanford. | the published paper is the rung record, to be cited in KC2 |
| L-032 | [A human-assisted proof settles a question about perfect difference sets](https://doi.org/10.1073/pnas.2531760123) | Mathematics, 2026-05-22 | checked, peer_review | notable | ai_solved | 2 x 3 = 6 | The paper says the proof came from a machine and was then written up by the authors; PNAS. |  |
| L-033 | [AI-assisted teams beat AI-led teams at judging whether studies replicate](https://doi.org/10.1073/pnas.2524747123) | Social science, 2026-05-28 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A large many-teams study found humans with AI best, AI alone worst; PNAS. The paper carries a published correction. | Crossref records a correction dated 2026-07-06, to be read in KC2 |
| L-034 | [Measuring how far language-model text has spread into papers](https://doi.org/10.1073/pnas.2605754123) | Social science, 2026-05-29 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A study estimated the share of published academic text showing model fingerprints; PNAS. |  |
| L-035 | [A coupled AI emulator runs ocean and atmosphere climate together](https://doi.org/10.1029/2025gl119340) | Earth and climate, 2026-05-30 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | SamudrACE emulated coupled climate quickly without drifting; Geophysical Research Letters. |  |
| L-036 | [Machine learning maps the world's underground fungal networks](https://doi.org/10.1126/science.adu4373) | Earth and climate, 2026-06-11 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Global density and biomass of mycorrhizal networks were estimated from models and field data; Science. |  |
| L-037 | [A reasoning model finds leads in unsolved rare-disease cases](https://openai.com/index/diagnose-rare-childhood-diseases/) | Biology and medicine, 2026-06-18 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Experts reanalysed 376 unsolved cases with the model and surfaced leads for 18 diagnoses; published in NEJM AI. | the journal paper is the rung record, to be cited in KC2 |
| L-038 | [Transformers read gravitational-wave signals in seconds](https://doi.org/10.1103/n3ld-b4wv) | Physics, 2026-06-23 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A transformer gave parameter estimates matching the slow standard method, far faster; Physical Review Letters. |  |
| L-039 | [Designed proteins make hard membrane proteins solvable](https://doi.org/10.1126/science.adr3817) | Biology and medicine, 2026-07-02 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | De novo proteins held membrane proteins steady enough to solve their structures; Science. |  |
| L-040 | [A generative cell atlas spans 1.5 billion years of evolution](https://doi.org/10.1126/science.aec8514) | Biology and medicine, 2026-07-02 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | TranscriptFormer transfers cell-type knowledge to species it never saw; Science. |  |
| L-041 | [Many AI analysts, one dataset: the answers spread out widely](https://doi.org/10.1073/pnas.2606495123) | Social science, 2026-07-14 | checked, peer_review | notable | ai_ran | 2 x 3 = 6 | Agentic data-science runs on one dataset produced a wide multiverse of results; PNAS. |  |
| L-042 | [AI-guided design yields the smallest working gene-cutting enzymes](https://doi.org/10.1126/science.aed6123) | Biology and medicine, 2026-07-16 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Structure and evolution models guided a stripped-down nuclease that still cuts its target; Science. |  |
| L-043 | [An end-to-end AI pipeline finds frameworks that catch methane](https://doi.org/10.1021/jacs.6c07479) | Chemistry and materials, 2026-07-28 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Search, screening and synthesis were chained to deliver tested methane-adsorbing frameworks; JACS. |  |
| L-044 | [Machine learning approaches a wiring map of the human fovea](https://doi.org/10.1073/pnas.2603286123) | Biology and medicine, 2026-08-11 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Automated segmentation traced the connections of the human foveal retina; PNAS. |  |
| L-045 | [An AI agent carries out biomedical research tasks on its own](https://doi.org/10.1126/science.adz4351) | Biology and medicine, 2026-08-20 | checked, peer_review | notable | ai_ran | 2 x 3 = 6 | Biomni planned and ran analyses across many biomedical tasks without fixed templates; Science. |  |
| L-046 | [AI-aided mapping shows how autism mutations rewire protein networks](https://doi.org/10.1126/science.ady4523) | Biology and medicine, 2026-08-27 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Structure prediction and interaction mapping linked mutations to rewired networks; Science. |  |
| L-047 | [Deep learning designs RNA shapes that fold as intended](https://doi.org/10.1126/science.aeg6829) | Biology and medicine, 2026-08-27 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | Designed RNA pseudoknots folded as the model predicted, confirmed by structure work; Science. |  |
| L-048 | [Deep learning spots methane leaks worldwide from satellites](https://doi.org/10.1073/pnas.2612145123) | Earth and climate, 2026-09-01 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A model found point sources in hyperspectral radiance at global scale; PNAS. |  |
| L-049 | [AI helps design plant immune receptors that spot new pathogens](https://doi.org/10.1126/science.aee1792) | Biology and medicine, 2026-09-03 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | Designed receptors recognised chosen pathogen proteins in plants; Science. |  |
| L-050 | [A generalist AI reads abdominal CT scans at expert level](https://doi.org/10.1126/science.aec6129) | Biology and medicine, 2026-09-17 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | One model handled many abdominal findings at the level of experts across hospitals; Science. |  |
| L-051 | [Deep learning on fossil pollen reads 25,000 years of change](https://doi.org/10.1073/pnas.2607372123) | Theology and humanities, 2026-10-02 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Pollen-grain images classified by model reconstructed ecological change in eastern Africa; PNAS. |  |
| L-052 | [A multi-agent AI framework runs a whole drug discovery pipeline](https://doi.org/10.1126/science.aeg6779) | Biology and medicine, 2026-10-22 | checked, peer_review | notable | ai_ran | 2 x 3 = 6 | The Virtual Biotech chained agents from target to candidate, with lab follow-up; Science. |  |
| L-053 | [Language models beat doctors at reading hard published case records](https://doi.org/10.1126/science.aeh7930) | Biology and medicine, 2026-10-22 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | A step-by-step diagnostic method reached more correct answers than physicians on published hard cases; Science. | tested on published case records, not on patients |
| L-054 | [Models of children's own speech show how language is learned](https://doi.org/10.1126/science.aeh9311) | Social science, 2026-11-05 | checked, peer_review | notable | ai_tool | 2 x 3 = 6 | Training on each child's recorded day traced language learning in the first 1000 days; Science. |  |
| L-055 | [Knowledge graphs plus language models produce ideas researchers rate well](https://doi.org/10.1073/pnas.2611349123) | Social science, 2026-11-09 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | A hundred researchers rated machine-made research ideas against their own field; PNAS. |  |
| L-056 | [Generative AI designs new inorganic compounds that chemists then make](https://doi.org/10.1021/jacs.6c18007) | Chemistry and materials, 2026-11-13 | checked, peer_review | notable | ai_proposed | 2 x 3 = 6 | Inverse design proposed inorganic compounds and some were synthesised; JACS. |  |
| L-057 | [A second virtual cell contest shows models still trail experiments](https://arcinstitute.org/news/virtual-cell-challenge-2026-wrap-up) | Biology and medicine, 2026-11-19 | checked, curator | notable | ai_tool | 2 x 3 = 6 | The organisers' own results show how close zero-shot models came to a replicate experiment, with 1,469 teams taking part. |  |
| L-058 | [A drug design engine claims a new frontier for AI-made medicines](https://www.isomorphiclabs.com/articles/the-isomorphic-labs-drug-design-engine-unlocks-a-new-frontier) | Biology and medicine, 2026-02-10 | claimed, big if it holds | major | ai_tool | 3 x 1 = 3 | Isomorphic Labs reports its design engine reached a new level of accuracy; the company's own record only. | big claim, waiting |
| L-059 | [An AI-run lab screens 2,942 catalysts for green hydrogen](https://www.lila.ai/news/how-an-ai-run-lab-cracked-open-green-hydrogens-catalyst-problem) | Chemistry and materials, 2026-09-25 | claimed, big if it holds | major | ai_ran | 3 x 1 = 3 | Lila reports its autonomous lab tested 2,942 catalysts in three months and found six palladium families for a 50-year problem; the lab's own record only. | big claim, waiting |
| L-060 | [A DNA model predicts how cells read the genome, cell by cell](https://deepmind.google/blog/alphagenome-2-deciphering-how-cells-read-dna-to-better-understand-disease/) | Biology and medicine, 2026-11-11 | claimed, big if it holds | major | ai_tool | 3 x 1 = 3 | DeepMind reports AlphaGenome 2 links DNA sequence to single-cell behaviour; a preprint accompanies the post. | big claim; the preprint is to be read in KC2 |
| L-061 | [An AI system solves two open problems in black hole physics](https://www.anthropic.com/research/claude-black-hole-physics) | Physics, 2026-11-17 | claimed, big if it holds | major | ai_solved | 3 x 1 = 3 | Anthropic reports Claude completed a calculation set up twenty years ago and settled a second problem; no outside check yet. | Anthropic disclosure; big claim, waiting |
| L-062 | [A maker publishes its AI's proof attempts for others to check](https://openai.com/index/first-proof-submissions/) | Mathematics, 2026-02-20 | claimed | notable | ai_solved | 2 x 1 = 2 | OpenAI published its First Proof submissions so that outsiders can check them; an openness step, not a result. |  |
| L-063 | [A lab uses a chat model to speed antibiotic discovery](https://openai.com/index/accelerating-antibiotic-discovery/) | Biology and medicine, 2026-04-28 | claimed | notable | ai_tool | 2 x 1 = 2 | OpenAI reports a named lab's use of the model against resistant bacteria; the lab's own papers are to be read. |  |
| L-064 | [An AI weather model helped forecast a hurricane's landfall](https://deepmind.google/blog/how-weathernext-helped-the-national-hurricane-center-better-predict-hurricane-melissas-historic-landfall-in-jamaica/) | Earth and climate, 2026-07-06 | claimed | notable | ai_tool | 2 x 1 = 2 | DeepMind reports the US National Hurricane Center used WeatherNext for Hurricane Melissa; the centre's own record is to be read. | needs the hurricane centre's record for a route |
| L-065 | [An AI workflow speeds the search for antimicrobial peptides](https://deepmind.google/blog/accelerating-antimicrobial-discovery/) | Biology and medicine, 2026-10-15 | claimed | notable | ai_tool | 2 x 1 = 2 | DeepMind reports a model-driven search for peptides that kill resistant bacteria. |  |
| L-066 | [A genome model writes new gene switches from a few examples](https://arcinstitute.org/news/evo-2-in-context-learning) | Biology and medicine, 2026-10-29 | claimed | notable | ai_proposed | 2 x 1 = 2 | Arc Institute reports Evo 2 designed regulatory sequences from tens of examples and they worked in mouse brain cells. |  |
| L-067 | [A randomised trial measures what coding agents do for researchers](https://www.anthropic.com/research/social-science-rct) | Social science, 2026-12-07 | claimed | notable | ai_tool | 2 x 1 = 2 | Anthropic ran a randomised controlled trial on social science researchers using coding agents and reports the results itself. | Anthropic disclosure; the maker's own record |
| L-068 | [A model runs routine quantum chip measurements in a lab](https://openai.com/index/codex-quantum-computing-experiments/) | Physics, 2026-09-08 | claimed | watch | ai_ran | 1 x 1 = 1 | OpenAI reports a model wired to lab software ran and refined routine measurements on quantum chips. |  |

Falls: 9. Big claims waiting: 4. Rows in all: 68.
