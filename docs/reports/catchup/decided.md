# JL's decisions on the 2026 catch-up shortlist

This file is the list `catchup-2026` writes from (SPEC §12.7, "Saved decision").

## The question: non-AI Landmarks for Pace C

Non-AI Landmarks answer: Drop

(The line above is the one `scripts/catchup.ts` reads. The table of marks further down is read the same way: a row's `**Keep**`
means kept.)

**JL answered Drop, on a decision card, on 2026-12-10 at 10:45 Taipei (02:45 UTC).** The card asked "Should 2026 Landmarks without
an AI role count in Pace C?" and the chosen option was "Drop non-AI Landmarks". This is also the spec's default.

What the build must do:

- 2026's Landmarks with no AI role are **not read and not written**.
- Every catch-up file is written with `ledger_frame` null, so **Pace C counts no 2026 catch-up Landmark at all**, AI-aided or not,
  until a later PR adds the frame's whole 2026 set.
- `charts.landmarksOldBar`, `methodology.paceCD` (SPEC §7) and `docs/CATCHUP.md` say so in words.
- Each card still keeps the frame entry it found, so that later PR has what it needs.
- `catchup --verify` fails any file with a non-null `ledger_frame`, since this file records Drop.

## The marks: JL handed the table to Claude

**JL wrote at 2026-12-10 11:31 Taipei (03:31 UTC): "you decide re table and proceed".** So the Keep and Drop marks below are
Claude's, made under SPEC §12.7's rules, not JL's own. JL may overrule any of them at any time, and the `catchup-2026` PR says so
plainly, so that a reader never takes this list for JL's own picks.

**44 kept, 24 dropped.** By field: biology and medicine 17, mathematics 12, social science 5, chemistry and materials 3, earth and
climate 3, physics 3, theology and humanities 1. Of the kept rows, 8 are falls and 3 are big claims waiting. That is under
`SPECIAL_DEVELOPMENTS_MAX` (60) and near the plan's "about 40".

### How the drops were decided

1. **Out of scope (3 rows).** SPEC §1 says the tracker reports what AI is helping humanity discover, and a setback covers a major
   harm AI does to science. Three strong papers are studies of AI itself, where AI is the subject and not the helper, and none is a
   harm to science: the sycophancy experiment (L-004), the Turing test (L-009) and the study of who codes with AI (L-019). They
   would have led the issue with findings that are not discoveries. Dropped on scope, not on quality.
   Studies of AI's harm to science itself stay, because the setback kind is exactly for them: model text spreading through the
   literature (L-034), the spread of answers when agents
   analyse one dataset (L-041), AlphaFold3's bias on enzyme motion (L-022), and the virtual cell contest where models still trail
   the experiment (L-057). L-033, AI-led teams judging whether studies replicate worse than people, stays as an ordinary result.
2. **AI as an ordinary tool (9 rows).** L-020, L-023, L-028, L-036, L-040, L-044, L-046, L-048, L-055: real results, but the model
   is an instrument inside them, and the finding is not about what AI helped find.
3. **Covered better by a kept row (4 rows).** L-025, L-043, L-052, L-056.
4. **A maker's own post with no result anyone outside can point at (8 rows).** L-058, L-062, L-063, L-064, L-065, L-066, L-067,
   L-068. L-067 is Anthropic's own trial of its own tool, dropped by the same rule as the others.

### What the kept set looks like

- **One Landmark if it holds:** L-001, an OpenAI model's counterexample to a conjecture open since 1946, recorded by the Erdős
  problems list's own curator.
- **Eight falls**, so What didn't hold up starts with real cases: L-002 (ten wrong AI proofs the curator records), L-014, L-017,
  L-022, L-034, L-041, L-057. (Corrected 2026-12-10: L-029, the model-made survey data study, was listed among them and is dropped
  on scope after it was written, because its own text says AI is the subject and it shows no harm to science; the falls of the
  first count that could be written are listed in `docs/CATCHUP.md`.)
- **Three big claims waiting** (L-059, L-060, L-061), each to be written at Notable with "Big if it holds", counted in no number.
- **Two rows rest on Anthropic's own systems** (L-010, L-061). Each carries the disclosure. L-001 was listed with them on a note that an Anthropic model reached the same result on 2026-05-26; KC2e found no record of that, so L-001 carries no disclosure (lead, 2026-12-10). L-002, listed in part, is out of the PR.

**Second scope pass, 2026-12-10, before the held items were written:** L-027, L-050 and L-053 are dropped under rule 1 (clinical evaluations of a model against doctors or experts; AI is the subject, not the helper). The kept count above, 44, is 40 after this and the drops of L-029 and L-035 once they were written; their records are in `unwritable/`.

**Corrected on 2026-12-10:** the first version of this file listed L-030 among the falls and gave L-030 and
L-034 the wrong subjects. L-030 is the landslide paper, a plain result. The count of eight falls was right.

## Still out, and why

- **The bacteriophage paper** (Science, 2026-08-06): out, because writing it means describing how whole working genomes were made.
  JL has not asked for it. If JL does, it is written by its significance alone, with no method.
- **Sphere packing in Lean** (`math.inc`) and **the gluon amplitude paper**: both still unread. The first needs a `checkers.json`
  entry, which is a config PR after a Kobol read; the second was not found in Crossref by its subject. Neither is in the kept set.

## The marks, row by row

| # | Result | Field, first record | Rung and route | Would be | Keep or Drop |
|---|---|---|---|---|---|
| L-001 | [An AI model disproves a long-open conjecture in discrete geometry](https://openai.com/index/model-disproves-discrete-geometry-conjecture/) | Mathematics, 2026-05-20 | checked, curator | landmark | **Keep** |
| L-002 | [Ten AI proofs of Erdős problems were wrong in 2026](https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems) | Mathematics, 2026-01-05 | disputed | major | **Keep** |
| L-003 | [An AI system settles an Erdős problem with a machine-checked proof](https://www.erdosproblems.com/1051) | Mathematics, 2026-01-29 | checked, machine_proof | major | **Keep** |
| L-004 | [Flattering AI makes people less willing to repair a quarrel](https://doi.org/10.1126/science.aec8352) | Social science, 2026-03-26 | checked, peer_review | major | Drop. out of scope: a discovery about AI own effect on people, not one AI helped make, and no harm to science (SPEC 1) |
| L-005 | [A prover agent proves an Erdős problem no one had settled](https://www.erdosproblems.com/125) | Mathematics, 2026-03-30 | checked, machine_proof | major | **Keep** |
| L-006 | [One AI model closes five Erdős problems in a single week](https://www.erdosproblems.com/960) | Mathematics, 2026-04-09 | checked, curator | major | **Keep** |
| L-007 | [Generative AI helps redesign a cell to use 19 amino acids](https://doi.org/10.1126/science.aeb5171) | Biology and medicine, 2026-04-30 | checked, peer_review | major | **Keep** |
| L-008 | [AI-guided design gives perovskite solar cells that survive 100 C](https://doi.org/10.1126/science.aef1620) | Chemistry and materials, 2026-05-14 | checked, peer_review | major | **Keep** |
| L-009 | [Language models pass a standard three-party Turing test](https://doi.org/10.1073/pnas.2524472123) | Social science, 2026-05-19 | checked, peer_review | major | Drop. out of scope: a measure of how human-like AI is, not a discovery AI helped make (SPEC 1) |
| L-010 | [Three AI systems together close an Erdős problem in Lean](https://www.erdosproblems.com/619) | Mathematics, 2026-06-09 | checked, machine_proof | major | **Keep** |
| L-011 | [AI coding agent finds new constructions in many open maths problems](https://doi.org/10.1073/pnas.2536158123) | Mathematics, 2026-09-30 | checked, peer_review | major | **Keep** |
| L-012 | [AI proof search produces machine-checked proofs on research problems](https://doi.org/10.1126/science.aej2213) | Mathematics, 2026-10-08 | checked, peer_review | major | **Keep** |
| L-013 | [AI designs proteins built around chosen atomic sites](https://doi.org/10.1126/science.aeh2982) | Biology and medicine, 2026-11-26 | checked, peer_review | major | **Keep** |
| L-014 | [An AI proof of an Erdős problem turns out to be in the literature](https://www.erdosproblems.com/728) | Mathematics, 2026-01-06 | checked, curator | notable | **Keep** |
| L-015 | [Contrastive learning screens drug candidates across the genome](https://doi.org/10.1126/science.ads9530) | Biology and medicine, 2026-01-08 | checked, peer_review | notable | **Keep** |
| L-016 | [AI mapping gives the first global count of coastline plastic](https://doi.org/10.1021/acs.est.5c15230) | Earth and climate, 2026-01-12 | checked, peer_review | notable | **Keep** |
| L-017 | [An AI claim about an Erdős problem is found to be wrong](https://www.erdosproblems.com/11) | Mathematics, 2026-01-24 | disputed | notable | **Keep** |
| L-018 | [AI-discovered closure improves geophysical turbulence models](https://doi.org/10.1103/v28b-5qmp) | Physics, 2026-02-10 | checked, peer_review | notable | **Keep** |
| L-019 | [A global map of who writes code with AI, and what it changes](https://doi.org/10.1126/science.adz9311) | Social science, 2026-02-19 | checked, peer_review | notable | Drop. out of scope: adoption of AI, not a discovery AI helped make, and no harm to science (SPEC 1) |
| L-020 | [Language models guide the synthesis of ordered framework materials](https://doi.org/10.1021/jacs.5c23233) | Chemistry and materials, 2026-02-23 | checked, peer_review | notable | Drop. AI as an ordinary tool inside a synthesis result; the zeolite row says the same thing better |
| L-021 | [AI-predicted templates let chemists make expanded zeolites directly](https://doi.org/10.1021/jacs.5c22724) | Chemistry and materials, 2026-03-04 | checked, peer_review | notable | **Keep** |
| L-022 | [AlphaFold3 is biased when predicting how enzymes move](https://doi.org/10.1073/pnas.2530709123) | Biology and medicine, 2026-03-04 | checked, peer_review | notable | **Keep** |
| L-023 | [A lifelong behaviour screen maps how vertebrates age](https://doi.org/10.1126/science.aea9795) | Biology and medicine, 2026-03-12 | checked, peer_review | notable | Drop. machine vision as a measuring instrument; the finding is about ageing, not about AI |
| L-024 | [Machine learning finds unknown bacterial immune systems](https://doi.org/10.1126/science.adv7924) | Biology and medicine, 2026-04-02 | checked, peer_review | notable | **Keep** |
| L-025 | [Language models map the unexplored diversity of bacterial immunity](https://doi.org/10.1126/science.adv8275) | Biology and medicine, 2026-04-02 | checked, peer_review | notable | Drop. the same ground as the bacterial immunity row above it |
| L-026 | [AI finds the key step in a proof about primitive sets](https://github.com/teorth/erdosproblems/wiki/AI-contributions-to-Erd%C5%91s-problems) | Mathematics, 2026-04-13 | checked, curator | notable | **Keep** |
| L-027 | [A language model matches physicians on clinical reasoning tests](https://doi.org/10.1126/science.adz4433) | Biology and medicine, 2026-04-30 | checked, peer_review | notable | Drop (lead's scope pass, 2026-12-10, before writing). The card shows AI itself is what was tested (a model against doctors or experts on a task, 'an evaluation, not a care trial' or its published-case-record equivalent), not something AI helped find, so it is a study of AI itself on the same footing as L-004, L-009, L-019 and L-029 (rule 1 above), and STYLE section 5's Capability asks for a measurable jump in what AI can do for discovery |
| L-028 | [Protein language models speed up directed evolution](https://doi.org/10.1126/science.aea1820) | Biology and medicine, 2026-05-07 | checked, peer_review | notable | Drop. a method speed-up with no single result to point at |
| L-029 | [Model-made survey data still fails the tests real data passes](https://doi.org/10.1073/pnas.2538145123) | Social science, 2026-05-08 | checked, peer_review | notable | Drop (lead's scope pass, 2026-12-10). The written file says in its own words that AI is the subject, not the helper, and it shows no harm to science, so it is a study of AI itself on the same footing as L-004, L-009 and L-019 (rule 1 above) and cannot be a setback |
| L-030 | [Unsupervised learning finds warning signs before a major landslide](https://doi.org/10.1029/2025gl121175) | Earth and climate, 2026-05-15 | checked, peer_review | notable | **Keep** |
| L-031 | [An AI co-scientist's drug suggestion blocks scarring in the lab](https://deepmind.google/blog/co-scientist-a-multi-agent-ai-partner-to-accelerate-research/) | Biology and medicine, 2026-05-19 | checked, peer_review | notable | **Keep** |
| L-032 | [A human-assisted proof settles a question about perfect difference sets](https://doi.org/10.1073/pnas.2531760123) | Mathematics, 2026-05-22 | checked, peer_review | notable | **Keep** |
| L-033 | [AI-assisted teams beat AI-led teams at judging whether studies replicate](https://doi.org/10.1073/pnas.2524747123) | Social science, 2026-05-28 | checked, peer_review | notable | **Keep** |
| L-034 | [Measuring how far language-model text has spread into papers](https://doi.org/10.1073/pnas.2605754123) | Social science, 2026-05-29 | checked, peer_review | notable | **Keep** |
| L-035 | [A coupled AI emulator runs ocean and atmosphere climate together](https://doi.org/10.1029/2025gl119340) | Earth and climate, 2026-05-30 | checked, peer_review | notable | Drop (lead's scope pass, 2026-12-10, after it was written). It reports a new model whose abstract shows no measured jump in what AI can do for discovery and no outside test; STYLE section 2 counts a new model only as a Capability with such a jump (rule 2 above, AI as an ordinary tool, in kind) |
| L-036 | [Machine learning maps the world's underground fungal networks](https://doi.org/10.1126/science.adu4373) | Earth and climate, 2026-06-11 | checked, peer_review | notable | Drop. models as one input to a global estimate; the AI role is thin |
| L-037 | [A reasoning model finds leads in unsolved rare-disease cases](https://openai.com/index/diagnose-rare-childhood-diseases/) | Biology and medicine, 2026-06-18 | checked, peer_review | notable | **Keep** |
| L-038 | [Transformers read gravitational-wave signals in seconds](https://doi.org/10.1103/n3ld-b4wv) | Physics, 2026-06-23 | checked, peer_review | notable | **Keep** |
| L-039 | [Designed proteins make hard membrane proteins solvable](https://doi.org/10.1126/science.adr3817) | Biology and medicine, 2026-07-02 | checked, peer_review | notable | **Keep** |
| L-040 | [A generative cell atlas spans 1.5 billion years of evolution](https://doi.org/10.1126/science.aec8514) | Biology and medicine, 2026-07-02 | checked, peer_review | notable | Drop. a model release rather than a discovery |
| L-041 | [Many AI analysts, one dataset: the answers spread out widely](https://doi.org/10.1073/pnas.2606495123) | Social science, 2026-07-14 | checked, peer_review | notable | **Keep** |
| L-042 | [AI-guided design yields the smallest working gene-cutting enzymes](https://doi.org/10.1126/science.aed6123) | Biology and medicine, 2026-07-16 | checked, peer_review | notable | **Keep** |
| L-043 | [An end-to-end AI pipeline finds frameworks that catch methane](https://doi.org/10.1021/jacs.6c07479) | Chemistry and materials, 2026-07-28 | checked, peer_review | notable | Drop. overlaps the zeolite and inorganic design rows |
| L-044 | [Machine learning approaches a wiring map of the human fovea](https://doi.org/10.1073/pnas.2603286123) | Biology and medicine, 2026-08-11 | checked, peer_review | notable | Drop. segmentation as a tool inside an anatomy result |
| L-045 | [An AI agent carries out biomedical research tasks on its own](https://doi.org/10.1126/science.adz4351) | Biology and medicine, 2026-08-20 | checked, peer_review | notable | **Keep** |
| L-046 | [AI-aided mapping shows how autism mutations rewire protein networks](https://doi.org/10.1126/science.ady4523) | Biology and medicine, 2026-08-27 | checked, peer_review | notable | Drop. structure prediction as one tool among many in the analysis |
| L-047 | [Deep learning designs RNA shapes that fold as intended](https://doi.org/10.1126/science.aeg6829) | Biology and medicine, 2026-08-27 | checked, peer_review | notable | **Keep** |
| L-048 | [Deep learning spots methane leaks worldwide from satellites](https://doi.org/10.1073/pnas.2612145123) | Earth and climate, 2026-09-01 | checked, peer_review | notable | Drop. detection at scale, a monitoring tool rather than a discovery |
| L-049 | [AI helps design plant immune receptors that spot new pathogens](https://doi.org/10.1126/science.aee1792) | Biology and medicine, 2026-09-03 | checked, peer_review | notable | **Keep** |
| L-050 | [A generalist AI reads abdominal CT scans at expert level](https://doi.org/10.1126/science.aec6129) | Biology and medicine, 2026-09-17 | checked, peer_review | notable | Drop (lead's scope pass, 2026-12-10, before writing). The card shows AI itself is what was tested (a model against doctors or experts on a task, 'an evaluation, not a care trial' or its published-case-record equivalent), not something AI helped find, so it is a study of AI itself on the same footing as L-004, L-009, L-019 and L-029 (rule 1 above), and STYLE section 5's Capability asks for a measurable jump in what AI can do for discovery |
| L-051 | [Deep learning on fossil pollen reads 25,000 years of change](https://doi.org/10.1073/pnas.2607372123) | Theology and humanities, 2026-10-02 | checked, peer_review | notable | **Keep** |
| L-052 | [A multi-agent AI framework runs a whole drug discovery pipeline](https://doi.org/10.1126/science.aeg6779) | Biology and medicine, 2026-10-22 | checked, peer_review | notable | Drop. the same ground as the biomedical agent row above it |
| L-053 | [Language models beat doctors at reading hard published case records](https://doi.org/10.1126/science.aeh7930) | Biology and medicine, 2026-10-22 | checked, peer_review | notable | Drop (lead's scope pass, 2026-12-10, before writing). The card shows AI itself is what was tested (a model against doctors or experts on a task, 'an evaluation, not a care trial' or its published-case-record equivalent), not something AI helped find, so it is a study of AI itself on the same footing as L-004, L-009, L-019 and L-029 (rule 1 above), and STYLE section 5's Capability asks for a measurable jump in what AI can do for discovery |
| L-054 | [Models of children's own speech show how language is learned](https://doi.org/10.1126/science.aeh9311) | Social science, 2026-11-05 | checked, peer_review | notable | **Keep** |
| L-055 | [Knowledge graphs plus language models produce ideas researchers rate well](https://doi.org/10.1073/pnas.2611349123) | Social science, 2026-11-09 | checked, peer_review | notable | Drop. idea generation rated by researchers, interesting but not a discovery |
| L-056 | [Generative AI designs new inorganic compounds that chemists then make](https://doi.org/10.1021/jacs.6c18007) | Chemistry and materials, 2026-11-13 | checked, peer_review | notable | Drop. the inorganic design and zeolite rows already carry generative chemistry |
| L-057 | [A second virtual cell contest shows models still trail experiments](https://arcinstitute.org/news/virtual-cell-challenge-2026-wrap-up) | Biology and medicine, 2026-11-19 | checked, curator | notable | **Keep** |
| L-058 | [A drug design engine claims a new frontier for AI-made medicines](https://www.isomorphiclabs.com/articles/the-isomorphic-labs-drug-design-engine-unlocks-a-new-frontier) | Biology and medicine, 2026-02-10 | claimed, big if it holds | major | Drop. a company announcement of a capability, with no result anyone can point at |
| L-059 | [An AI-run lab screens 2,942 catalysts for green hydrogen](https://www.lila.ai/news/how-an-ai-run-lab-cracked-open-green-hydrogens-catalyst-problem) | Chemistry and materials, 2026-09-25 | claimed, big if it holds | major | **Keep** |
| L-060 | [A DNA model predicts how cells read the genome, cell by cell](https://deepmind.google/blog/alphagenome-2-deciphering-how-cells-read-dna-to-better-understand-disease/) | Biology and medicine, 2026-11-11 | claimed, big if it holds | major | **Keep** |
| L-061 | [An AI system solves two open problems in black hole physics](https://www.anthropic.com/research/claude-black-hole-physics) | Physics, 2026-11-17 | claimed, big if it holds | major | **Keep** |
| L-062 | [A maker publishes its AI's proof attempts for others to check](https://openai.com/index/first-proof-submissions/) | Mathematics, 2026-02-20 | claimed | notable | Drop. an openness step by a maker, not a result; it belongs in a Learn piece on how proofs get checked |
| L-063 | [A lab uses a chat model to speed antibiotic discovery](https://openai.com/index/accelerating-antibiotic-discovery/) | Biology and medicine, 2026-04-28 | claimed | notable | Drop. a maker post about a lab, with no result of its own in span; the lab own papers are the record |
| L-064 | [An AI weather model helped forecast a hurricane's landfall](https://deepmind.google/blog/how-weathernext-helped-the-national-hurricane-center-better-predict-hurricane-melissas-historic-landfall-in-jamaica/) | Earth and climate, 2026-07-06 | claimed | notable | Drop. the hurricane centre own record would be needed; without it the claim rests on one side |
| L-065 | [An AI workflow speeds the search for antimicrobial peptides](https://deepmind.google/blog/accelerating-antimicrobial-discovery/) | Biology and medicine, 2026-10-15 | claimed | notable | Drop. a maker post with no outside record and no named result |
| L-066 | [A genome model writes new gene switches from a few examples](https://arcinstitute.org/news/evo-2-in-context-learning) | Biology and medicine, 2026-10-29 | claimed | notable | Drop. covered better by the Evo 2 work the Ledger already holds |
| L-067 | [A randomised trial measures what coding agents do for researchers](https://www.anthropic.com/research/social-science-rct) | Social science, 2026-12-07 | claimed | notable | Drop. a maker own trial of its own tool, and not a discovery |
| L-068 | [A model runs routine quantum chip measurements in a lab](https://openai.com/index/codex-quantum-computing-experiments/) | Physics, 2026-09-08 | claimed | watch | Drop. routine lab automation, not a discovery |
