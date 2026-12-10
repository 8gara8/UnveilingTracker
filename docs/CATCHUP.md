# The 2026 catch-up ("2026 so far")

> Written by `docs/reports/catchup/tools/cu-docs.py.txt` from the catch-up's own files: rerun it after any of them changes. Times are Asia/Taipei, with UTC labelled.

**In short.** This catch-up publishes 21 findings dated by their own records, 10 Learn pieces (8 discoveries and 2 concept cards) and one special issue, "2026 so far", in one commit on `main` after JL merges the pull request. Nothing in it is presented as reported live: each finding carries the catch-up mark and prints "Catch-up: reported on <date>, first record <date>". No count in this file is a promise of a future one.

## What it is not

- **It is not a count of what AI did in 2026.** It is 21 results that primary records could carry under the tracker's rules, chosen from a longlist of 68 by marks that Claude made (below).
- **It lists no result that has been walked back.** None of the 21 written findings is Disputed or Retracted. That is a limit of what could be recorded, not a sign that none fell in 2026: the places that record 2026's falls (the Erdős problems curator's list and wiki) are a curator's own record, which the ladder takes for Checked only, not for a fall. See "The falls".
- **It is not complete.** The fourth place of the plan (preprints that named outside researchers answered in their own posts) was **not swept**: arXiv refused the reading machine's requests, and Bluesky's public search refuses its user agent, so no post search was possible. Say so wherever the catch-up is described.
- **Pace C does not count it.** JL answered Drop on the question "Should 2026 Landmarks without an AI role count in Pace C?" (10:45 Taipei, 02:45 UTC on 2026-12-10), so every file has `ledger_frame` null and Pace C (AI's share of the Landmarks) leaves out every 2026 catch-up Landmark, AI-aided or not, until a later pull request adds the Ledger frame's whole 2026 set. None of the written findings is filed as a Landmark, so nothing is left out today.

## How it was made

1. **Span.** A result is in span when its first public record is dated 2026-01-01 to 2026-12-07, or when the record that sets its current rung (a check, a confirmation or a fall) is. 2026-12-07 is the day before the first real morning. One written finding has an older first record and is in span through its journal check (`2025-12-02-01`).
2. **Longlist (Kobol, 2026-12-10).** JL typed "longlist go" at 10:21 Taipei (02:21 UTC), **earlier than the spec's evening start**, and set the usage stop line at 85 per cent instead of 80 (10:22). Kobol read the labs' own posts (place 1), OpenAlex's 2026 papers in the leading journals (place 2), the Erdős problems list and its AI record (place 3) and the five candidates the Ledger's build could not write (place 5). Place 4 was not swept (above). The result was 68 candidates in the shortlist Doc, ranked by how much each matters and how well checked it is (`docs/reports/catchup/longlist.md`).
3. **The marks.** JL's answer on the shortlist table was "you decide re table and proceed" (11:31 Taipei, 03:31 UTC). **The Keep and Drop marks are Claude's, not JL's own,** made under SPEC 12.7's rules and recorded in `docs/reports/catchup/decided.md`; JL may overrule any of them. 44 were marked Keep and 24 Drop, and one more (L-029) was dropped after it was written (below).
4. **Cards.** Kobol read each kept item's own records again in richer form (`docs/reports/catchup/cards/`: passages only, no page text) and made the later-record checks (Crossref updates and corrections, the curator's records).
5. **Writing.** Each item was written in the cloud container from its card alone by one writer and checked by an independent reviewer who read the card first. The writers may state only what a saved passage shows; a claim that no passage carries was left out, and an item that its card could not carry was not written ("Could not be written").
6. **Checks.** `npm run catchup -- --in seed/catchup --verify --dry-run` reads the saved pages, runs every finding rule in draft mode, the Learn and issue checks and `validateAll()` on a copy of the content folder. Kobol's KC3 runs it again on the real machine before the pull request opens.

## The falls

- **Filed as a setback:** A study finds bias in AlphaFold 3's predictions of enzyme movement (`2026-03-04-01`, peer review). It is filed as a setback under STYLE.md's "flawed AI results": a peer-reviewed study reports that a widely used AI model's predictions depend on how many structures it has seen. The abstract names no published result that was wrong, so the harm shown is the flaw, not a retraction.
- **Disputed or Retracted among the 21 written findings: none.**

The falls that were kept on the marks and could **not** be written, each with its reason (the full reasons are in `docs/reports/catchup/unwritable/`):

- **L-002** Ten AI proofs of Erdős problems were wrong in 2026: The card cannot carry this item. Its only record of the result is the AI contributions wiki (source s1, status 200), and the six saved passages of that page show no wrong proof at all.
- **L-017** An AI claim about an Erdős problem is found to be wrong: Not written. The row was kept as a fall (an AI claim about Erdős problem 11 found to be wrong), but the only record Kobol read for it is the curator's problem page and the curator's list, and the saved passages of both show no claim by anyone, no AI system and...
- **L-034** Measuring how far language-model text has spread into papers: The card cannot carry L-034 as the setback it was kept as, and the checker's two other fillings are both wrong. (1) THE HARM IS IN NO PASSAGE.
- **L-041** Many AI analysts, one dataset: the answers spread out widely: The card cannot carry L-041 as the setback it was kept as, and the two other kinds the checker accepts are wrong for it. (1) NO HARM IS SHOWN.
- **L-057** A second virtual cell contest shows models still trail experiments: The card cannot carry a defensible item, and the writer's reframe does not rescue it. (1) The premise on which the row was kept is in no saved passage.

The Erdős problems curator's list and wiki are a curator's own record. Under today's rules a curator's record lifts a claim to Checked (the `curator` route) and cannot show a fall: Disputed takes a notice, a paper, a statement or two outside researchers' posts. A later pull request could change that rule or add a record that does; this one does not widen any rule.

## The counts

- **Findings:** 21. By field: Biology and medicine 7, Mathematics 6, Physics 3, Chemistry and materials 2, Social science 2, Earth and climate 1.
- **Rung now:** checked 18, claimed 2, preprint 1. **Route of the last rung entry:** peer review 14, a curator's record 4, no route (not counted) 3.
- **Significance:** notable 19, major 2. **Kind:** result 16, capability 4, setback 1. **AI role:** ai_solved 7, ai_tool 7, ai_proposed 6, ai_ran 1.
- **Big claims waiting** (a claim by its makers, at most Notable, counted nowhere): 3: `2026-09-24-01`, `2026-11-11-01`, `2026-11-17-01`.
- **Learn pieces:** 8 discoveries and 2 concept cards. The special issue has 21 developments and names the Learn piece "OpenAI says its model disproved a 1946 Erdős conjecture".
- **Written under Anthropic's systems (each prints the disclosure line):** L-010, L-061.

## Kept on the marks and not yet written

14 rows marked Keep have no file yet: they were held when the weekly usage reached JL's 85 per cent line, and are to be written after the window resets (2026-12-11 21:00 Taipei, 13:00 UTC). Until then the issue and the counts above do not include them: L-021, L-024, L-027, L-030, L-032, L-035, L-039, L-042, L-045, L-047, L-049, L-050, L-051, L-053.

## Dropped on the marks

| # | Result | Reason |
|---|---|---|
| L-004 | Flattering AI makes people less willing to repair a quarrel | out of scope: a discovery about AI own effect on people, not one AI helped make, and no harm to science (SPEC 1) |
| L-009 | Language models pass a standard three-party Turing test | out of scope: a measure of how human-like AI is, not a discovery AI helped make (SPEC 1) |
| L-019 | A global map of who writes code with AI, and what it changes | out of scope: adoption of AI, not a discovery AI helped make, and no harm to science (SPEC 1) |
| L-020 | Language models guide the synthesis of ordered framework materials | AI as an ordinary tool inside a synthesis result; the zeolite row says the same thing better |
| L-023 | A lifelong behaviour screen maps how vertebrates age | machine vision as a measuring instrument; the finding is about ageing, not about AI |
| L-025 | Language models map the unexplored diversity of bacterial immunity | the same ground as the bacterial immunity row above it |
| L-028 | Protein language models speed up directed evolution | a method speed-up with no single result to point at |
| L-029 | Model-made survey data still fails the tests real data passes | (lead's scope pass, 2026-12-10). The written file says in its own words that AI is the subject, not the helper, and it shows no harm to science, so it is a study of AI itself on the same footing as L-004, L-009 and L-019 (rule 1 above) and cannot be a setback |
| L-036 | Machine learning maps the world's underground fungal networks | models as one input to a global estimate; the AI role is thin |
| L-040 | A generative cell atlas spans 1.5 billion years of evolution | a model release rather than a discovery |
| L-043 | An end-to-end AI pipeline finds frameworks that catch methane | overlaps the zeolite and inorganic design rows |
| L-044 | Machine learning approaches a wiring map of the human fovea | segmentation as a tool inside an anatomy result |
| L-046 | AI-aided mapping shows how autism mutations rewire protein networks | structure prediction as one tool among many in the analysis |
| L-048 | Deep learning spots methane leaks worldwide from satellites | detection at scale, a monitoring tool rather than a discovery |
| L-052 | A multi-agent AI framework runs a whole drug discovery pipeline | the same ground as the biomedical agent row above it |
| L-055 | Knowledge graphs plus language models produce ideas researchers rate well | idea generation rated by researchers, interesting but not a discovery |
| L-056 | Generative AI designs new inorganic compounds that chemists then make | the inorganic design and zeolite rows already carry generative chemistry |
| L-058 | A drug design engine claims a new frontier for AI-made medicines | a company announcement of a capability, with no result anyone can point at |
| L-062 | A maker publishes its AI's proof attempts for others to check | an openness step by a maker, not a result; it belongs in a Learn piece on how proofs get checked |
| L-063 | A lab uses a chat model to speed antibiotic discovery | a maker post about a lab, with no result of its own in span; the lab own papers are the record |
| L-064 | An AI weather model helped forecast a hurricane's landfall | the hurricane centre own record would be needed; without it the claim rests on one side |
| L-065 | An AI workflow speeds the search for antimicrobial peptides | a maker post with no outside record and no named result |
| L-066 | A genome model writes new gene switches from a few examples | covered better by the Evo 2 work the Ledger already holds |
| L-067 | A randomised trial measures what coding agents do for researchers | a maker own trial of its own tool, and not a discovery |
| L-068 | A model runs routine quantum chip measurements in a lab | routine lab automation, not a discovery |

Also out, on purpose: the Science paper on AI-designed bacteriophage genomes (writing it means describing how whole working genomes were made; it is written by its significance alone only if JL says "include phage"); the sphere-packing result in Lean (its host `math.inc` needs a `checkers.json` entry after a Kobol read) and the gluon amplitude paper (not found by its subject); the Chinese pass (P6).

## Could not be written

| # | Result | Why not | What would fix it |
|---|---|---|---|
| L-002 | Ten AI proofs of Erdős problems were wrong in 2026 | The card cannot carry this item. Its only record of the result is the AI contributions wiki (source s1, status 200), and the six saved passages of that page show no wrong proof at all. | A new Kobol read of the wiki page (and of the problem pages or problems.yaml entries it points to) that saves, as passages, each entry the page marks "Incorrect work" in 2026: the problem number, the AI system and maker named, the date the... |
| L-003 | An AI system settles an Erdős problem with a machine-checked proof | The card now holds the whole problem page (https://www.erdosproblems.com/1051, status 200, 2,053 characters, re-read 2026-12-10 13:52 Taipei), so the stale L-003.unwritable.json, made on the older cut passages, is replaced. The whole page still cannot carry this item. | One Kobol read, saving passages (not page text) and the address each tag points to. (a) On https://www.erdosproblems.com/1051, the href of the [Fe26] and [BKKKZ26] reference tags, the problem's status line at the top of the page, the page's... |
| L-005 | A prover agent proves an Erdős problem no one had settled | The card, re-read on 2026-12-10 14:29 Taipei, still cannot carry this item, for the same two reasons as the first read. (1) No saved passage says that AI did anything on Erdős problem 125, or names an AI system. | One Kobol read, saving passages and the address each pointer leads to. (a) On https://www.erdosproblems.com/125: the href of the words 'see the comment section' and of any link behind 'An argument found by DeepMind', the 'View history' page... |
| L-017 | An AI claim about an Erdős problem is found to be wrong | Not written. The row was kept as a fall (an AI claim about Erdős problem 11 found to be wrong), but the only record Kobol read for it is the curator's problem page and the curator's list, and the saved passages of both show no claim by anyone, no AI system and no earlier state of the page: the page... | A Kobol read that saves, from a record the ladder takes for a fall, the dated claim and its withdrawal or correction (a maker's statement, a notice, a paper, or two outside researchers' own posts), or a later rules change that lets a curato... |
| L-026 | AI finds the key step in a proof about primitive sets | No saved passage names the maker of GPT-5.4 Pro, and a Result with an AI role cannot pass AI_SYSTEM_NAMED without a maker that a cited source gives (the maker may not be a role word, and the brief and the card's own open question forbid writing a name from memory). | One more Kobol read, saving passages (not the whole page) from ONE of these, in order of value. (1) The arXiv abstract page of the account paper by Alexeev, Barreto, Li, Lichtman, Price, Shah, Tang and Tao on Erdos problem 1196 (the problem... |
| L-034 | Measuring how far language-model text has spread into papers | The card cannot carry L-034 as the setback it was kept as, and the checker's two other fillings are both wrong. (1) THE HARM IS IN NO PASSAGE. decided.md keeps the row as a fall ('model text spreading through the literature') and the kept-map sets setback true, but the six saved passages and the Cro... | Either of two routes, each one Kobol read. (A) KEEP IT AS A SETBACK: save, from the paper's full text on https://pnas.org/doi/10.1073/pnas.2605754123 (final_url of the card's one source), the significance statement and the discussion lines... |
| L-041 | Many AI analysts, one dataset: the answers spread out widely | The card cannot carry L-041 as the setback it was kept as, and the two other kinds the checker accepts are wrong for it. (1) NO HARM IS SHOWN. decided.md keeps the row as a fall ('the spread of answers when agents analyse one dataset') and the kept-map sets setback true, but the one readable record,... | One Kobol read of three things, each saved as passages with its address. (a) From the paper's full text on https://pnas.org/doi/10.1073/pnas.2606495123 (the card's final_url): the significance statement and the discussion lines in which the... |
| L-057 | A second virtual cell contest shows models still trail experiments | The card cannot carry a defensible item, and the writer's reframe does not rescue it. (1) The premise on which the row was kept is in no saved passage. decided.md keeps L-057 as a fall ('the virtual cell contest where models still trail the experiment') and the card's case says 'how close zero-shot... | One Kobol read of three things, saved as passages with their addresses. (a) On https://arcinstitute.org/news/virtual-cell-challenge-2026-wrap-up: the results lines (the final scores or ranks of the winning entries, the baseline or replicate... |
| Learn: how-a-benchmark-can-mislead | A concept card | The one read page for this idea, the curator's wiki of AI contributions to Erdős problems, shows no benchmark being gamed, contaminated or saturated: its passages are the page's colour key (full resolution, partial progress, incorrect work, unverified), its statement that it is no longer updated, an... | Kobol would have to read and save passages from a page that itself states how a benchmark score can mislead: for example the discussion section of the oa-3 paper (the clinical-reasoning evaluation) saying why saturated benchmarks call for p... |
| Learn: how-a-claim-is-walked-back | A concept card | The two pages saved under concepts.walked-back in docs/reports/catchup/cards/learn-concepts.json do not show a claim being walked back. The Erdős problem 11 page (erdosproblems.com/11, read 2026-12-10, last edited 05 April 2026 by its own footer) shows only the problem, two checks of finite ranges (... | One Kobol read that saves passages showing a dated claim and its later withdrawal or change. Best: (1) the lines of the curator's list (the teorth/erdosproblems AI-contributions wiki) that carry an entry for a named problem, with its marker... |

## Dropped after it was written

- **L-029** Model-made survey data still fails the tests real data passes: Written and checked as a finding (infrastructure, ai_tool, Checked by peer review), then dropped by the lead's scope pass on 2026-12-10: the file's own ai_helped says AI is the subject, not the helper, and it shows no harm to science, so it is a study of AI itself on the same footing as the dropped L-004, L-009 and L-019 and cannot be filed as a setback.

## The written findings

Each entry gives the frame (always null: JL's Drop answer), what shows the rung and the route, who says the result holds, the author comparison where a second team or a curator is the check, what the AI did and which source says so, and the caveats. The writers' own notes are in `docs/reports/catchup/basis/`.

### L-001: OpenAI says its model disproved Erdős's 1946 unit distance conjecture

`2026-05-20-01` · Mathematics · major · checked, a curator's record · AI role ai_solved · first record 2026-05-20

- **Rung and route:** Checked by the curator route: the Erdős Problems page for problem 90 (s2, kind checker, on config/checkers.json's erdosproblems entry, not under /forum/) says in its saved text 'This has been disproved', with the statement that for infinitely many n there are sets of n points with at least n^(1+c) pairs 1 apart. The page's last edit is dated 16 October 2026, so the record stood by then, and that is the date of the entry.
- **Who says:** The conjecture's disproof: the Erdős Problems site (its recommended citation reads 'T. Bloom, Erdős Problem #90'), by its page for problem 90. That an internal OpenAI model found it: OpenAI, in its own post of 20 May 2026, whose author line reads 'OpenAI'.
- **Independence:** No author lists were compared, because the saved passages hold none. The check is the problem list's own page, not a team's paper. The page's saved text does not name OpenAI, an AI model or the proof's authors; it points to 'this paper by Sawin' and 'this paper for further remarks' (neither opened). OpenAI's post quotes a 'Thomas Bloom' as writing its companion note, and the page's citation format names 'T. Bloom';
- **AI role:** ai_solved, confidence claimed by the lab. Source s1 (OpenAI's own post) says 'An internal OpenAI model has disproved this longstanding conjecture, providing an infinite family of examples that yield a polynomial improvement', that 'it produced a proof resolving the open problem', and that it is the first prominent open problem 'solved autonomously by AI'.
- **Caveats:** (1) The rung date. The Erdős page shows one date, 'This page was last edited 16 October 2026', and no date for when the disproof was first recorded. The Checked entry is dated by that last edit as the latest day the record can have been added; it may be much older, so the gap from the Claimed entry (20 May 2026) is an upper bound on how long the check took. (2) What the curator's page shows and does not. Its saved text records the disproof of the conjecture. It does not, in the passages saved, name OpenAI, a model, or who found the examples, so Checked covers the disproof and the AI role rests on OpenAI alone; the file says so in how_sure. (3) OpenAI's own sentence 'The proof has been checked by a group of external mathematicians' names no one in the saved passages and is the maker's claim, so it lifts nothing and is not in the file. (4) No reaction is written and the card holds none.
- Full note: `docs/reports/catchup/basis/L-001.json`

### L-022: A study finds bias in AlphaFold 3's predictions of enzyme movement

`2026-03-04-01` · Biology and medicine · major · checked, peer review · AI role ai_tool · first record 2026-03-04

- **Rung and route:** Source s1 is the paper's own page at PNAS (Crossref type journal-article, article types research-article and Journal Article, read through Europe PMC). Crossref gives 2026-03-04 as both its issued and published-online date, which dates the one rung entry; a paper in a journal is Checked by the peer_review route, which needs nothing more.
- **Who says:** The Proceedings of the National Academy of Sciences published the paper. Crossref lists six authors: Hao Yu (Department of Electrical and Computer Engineering, Boston University), Ayse A. Bekar-Cesaretli (Department of Chemistry, Boston University), Maria Lazou (Department of Biomedical Engineering, Boston University), Dima Kozakov (Oden Institute and Department of Molecular Biosciences, The University of Texas at Au...
- **AI role:** ai_tool, confidence confirmed. The abstract (s1 page passage) says the authors studied ligand-induced domain motion in 82 enzymes by 'generating ensembles of AlphaFold 3 (AF3) models both with and without the presence of ligands that are known to trigger such motion'.
- **Caveats:** (1) ONLY THE ABSTRACT WAS READ. The card's one source is the paper's abstract through Europe PMC (1,542 characters, six passages: five abstract sentences and the title). The full text, figures, tables, methods and discussion were not read, and the file says 'the abstract' wherever it speaks of what the paper names or does not name. (2) WHAT THE CHECKER SAW. The numbers in the file (82, 64.8%, AlphaFold 3) and the one quote sit in the six saved passages. These statements rest on the card's Crossref abstract and its abstract_passages, not on a saved page passage, so the checker does not read them: that adding the ligand has only a moderate impact; that the authors call the pattern memorization; and that for enzymes with more ligand-bound structures most models made without a ligand sat in the closed state (the abstract gives 75.5% for that;
- Full note: `docs/reports/catchup/basis/L-022.json`

### L-012: AI agent resolves nine open Erdős problems with formal proof search

`2026-10-08-01` · Mathematics · notable · checked, peer review · AI role ai_solved · first record 2026-10-08

- **Rung and route:** Source s1 is the Science journal article (DOI 10.1126/science.aej2213). Crossref records it as a journal-article issued and in print on 2026-10-08 (published online: null), which dates the one rung entry. A paper in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Science (AAAS), which published the paper. The 21 authors named in the Crossref record are headed by first author George Tsoukalas and last author Swarat Chaudhuri. Nineteen are at Google DeepMind, London, one is at Google, Mountain View (Codrut Grosu), and one is at the Department of Mathematics, Aarhus University (Gergely Bérczi).
- **AI role:** ai_solved, confidence claimed. The abstract (the page passages) says the authors built an artificial intelligence agent for formal proof search that autonomously resolved nine of 353 open Erdős problems and proved 44 of 492 On-Line Encyclopedia of Integer Sequences conjectures, and that the method uses LLMs to generate formal proofs in languages such as Lean, in which the compiler verifies every proof step.
- **Caveats:** (1) Reading depth: the card holds the paper's abstract and title (the journal page's passages and Crossref's abstract), not the full text. The nine solved Erdős problems are not named, nor is it shown who checked which proof, whether the Erdős Problems curator or anyone else accepted any of them, or whether Lean files or code were released. The file says none of it, and artefacts list the paper's DOI only (no Lean file, no released code, so no Open mark). (2) The AI system has no product name in any passage. 'formal proof search agent' is the writer's plain description of the abstract's 'artificial intelligence agent for formal proof search'. The maker 'Google DeepMind' comes from the Crossref author affiliations (19 of 21 authors), not from a passage, and the text says 'authors mostly at'. (3) Rung stops at Checked by peer_review.
- Full note: `docs/reports/catchup/basis/L-012.json`

### L-011: An AI coding agent improves best-known solutions to several maths problems

`2026-09-30-01` · Mathematics · notable · checked, peer review · AI role ai_solved · first record 2026-09-30

- **Rung and route:** Source s1 is the paper in Proceedings of the National Academy of Sciences (Crossref type journal-article, published online 2026-09-30), kind paper, so the one rung entry is Checked by peer_review. The abstract states the result (67 problems, best known solutions matched in most cases and improved in several) and the AI method in words; the full text was not read.
- **Who says:** The journal Proceedings of the National Academy of Sciences (publisher National Academy of Sciences) published the paper. The four authors, per the Crossref record: Bogdan Georgiev and Adam Zsolt Wagner (Google DeepMind, the maker of AlphaEvolve), Javier Gómez-Serrano (Department of Mathematics, Brown University;
- **AI role:** ai_solved, confidence claimed. Source s1's abstract says AlphaEvolve is 'a generic evolutionary coding agent that combines large language models (LLMs) with automated evaluation in a loop that proposes, tests, and refines algorithmic solutions', and that the paper showcases it 'as a tool for autonomously discovering novel mathematical constructions and making progress on long-standing open problems'.
- **Caveats:** (1) Only the abstract was read (the card is an oa- card: six abstract sentences as passages, plus the Crossref record). The full text was not read, so the file names no problem, bound, formula or method, says nothing about which of the 67 problems improved, and says nothing about what the human authors did beyond what their affiliations show; the abstract does not say. (2) Checked by peer_review rests on the paper being a journal article in PNAS. No saved text describes the review itself, and the file claims no more than the journal's own publication. (3) The rung stops at Checked: no outside team's rerun, no outside reaction and no later record is in the card, and two of the four authors work at the maker of the system, so the account of the AI's part is the maker's own side.
- Full note: `docs/reports/catchup/basis/L-011.json`

### L-007: AI models help redesign a cell's ribosome without one amino acid

`2026-04-30-01` · Biology and medicine · notable · checked, peer review · AI role ai_proposed · first record 2026-04-30

- **Rung and route:** Source s1 is the journal article in Science (DOI 10.1126/science.aeb5171). Crossref records it as a journal-article issued and in print on 2026-04-30, which dates the one rung entry; a paper published in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Science (AAAS), which published the paper. The 14 authors named in the Crossref record are headed by first author Liyuan Liu and last author Harris H. Wang; ten are at the Department of Systems Biology, Columbia University, and four others are at Harvard University or the Massachusetts Institute of Technology (Kozlov, Xiaonan Liu, Swartz and Ovchinnikov).
- **AI role:** ai_proposed, confidence claimed. The abstract (s1 passages) says 'protein language models and structure-based models were necessary to redesign functional Ile-less proteins in most cases', and the title says the work was done 'through generative artificial intelligence design'.
- **Caveats:** (1) Reading depth: the card holds the paper's abstract (page passages and Crossref abstract), not the full text. No figure, table, method, model name, accuracy or comparison beyond the abstract's six sentences was read, so the file says none. (2) No specific AI model is named: the abstract speaks of 'protein language models and structure-based models' only. The ai.systems name is that phrase, and the maker 'Liu et al.' is a stand-in for the paper's authors, not a finding that they built the models: the models may be existing ones made by others. A new read would have to open the paper's methods or supplement and save the names and makers of the models. ai_helped says that no specific model or maker is named. (3) The abstract does not say in so many words that the models redesigned each of the ribosome's 21 subunits.
- Full note: `docs/reports/catchup/basis/L-007.json`

### L-008: AI-guided design gives perovskite solar cells that stay stable at 100°C

`2026-05-14-01` · Chemistry and materials · notable · checked, peer review · AI role ai_proposed · first record 2026-05-14

- **Rung and route:** Source s1 is the Science journal article (DOI 10.1126/science.aef1620). Crossref records it as a journal-article issued and in print on 2026-05-14 (published online: null), which dates the one rung entry. A paper in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Science (AAAS), which published the paper. The 17 authors named in the Crossref record are headed by first author Jiahao Guo and last author Yixin Zhao. Thirteen are at Shanghai Jiao Tong University (including Zhao, Yanfeng Miao and Yuetian Chen), one is at the Shanghai Institute of Technology, two are at Southeast University, Nanjing, and one is at the Institute of High Energy Physics, Chinese Academy of Sciences, B...
- **AI role:** ai_proposed, confidence claimed. The abstract (the page passages) says the authors report a four-agent collaborative AI to guide the rational design of light absorbers, ultraviolet-resistant hole transport materials and robust heterointerfaces; that the multiagent framework, validated through single-crystal growth and thin-film experiments, identified a highly stable perovskite;
- **Caveats:** (1) Reading depth: the card holds the paper's abstract and title (the journal page's passages and Crossref's abstract), not the full text. No figure, table, method detail, comparison cell, test condition, or how the four agents divide the work was read, so the file says none of it. (2) The AI system has no product name in any passage. 'four-agent collaborative AI' is the abstract's own descriptive phrase. The maker 'Shanghai Jiao Tong University' comes from the Crossref author affiliations (13 of 17 authors), not from a passage, and the text says 'authors mostly at'. (3) Rung stops at Checked by peer_review: no second team, curator or outside expert is shown, so there is no Confirmed entry and no reaction. The Science editor's summary or a Perspective, if any exist, are not in the card.
- Full note: `docs/reports/catchup/basis/L-008.json`

### L-031: AI Co-Scientist beats other models at proposing hypotheses in tests, paper reports

`2026-05-19-01` · Biology and medicine · notable · checked, peer review · AI role ai_proposed · first record 2026-05-19

- **Rung and route:** Source s1 is the Nature journal article 'Accelerating scientific discovery with Co-Scientist' (DOI 10.1038/s41586-026-10644-y). Crossref records it online and as issued on 2026-05-19 (print issue 2026-07-09), which dates the one rung entry. A paper in a journal after peer review is Checked by the peer_review route, which needs nothing more. Peer review checks the paper, not the authors' tests: no one outside the team has repeated them.
- **Who says:** Nature, which published the paper (Crossref lists 51 authors led by Juraj Gottweis; the card's Nature record gives no affiliations). Google built Co-Scientist and has staff among the authors: 14 author names appear in both the Nature list and the 2025 Advanced Science record, which gives 12 of them at Google DeepMind, Google Cloud or Google Research and 2 (Yuan Guan, Gary Peltz) at Stanford.
- **AI role:** ai_proposed, confidence claimed. The Nature abstract (Crossref block) says Co-Scientist is 'a multi-agent artificial intelligence (AI) system built on Gemini for structured scientific thinking and hypothesis generation' whose agents generate, critique and refine hypotheses.
- **Caveats:** (1) Reading depth: the card holds four Nature page passages and the Crossref abstract, not the full text. The 15 goals, the models compared, how the automated evaluations scored hypotheses, and what the 2-day finding was are in no passage, so the file says none of them. The matters sentence about the 2-day finding follows the passage ('the paper says'); the passage's 'This finding' has no antecedent in the card, and its words 'before completing peer review' were left out because the card does not show whose review they mean. The passage 'large-scale experimental validation is infeasible' was not used because its subject ('such endeavours') is not shown. (2) Date: 2026-05-19 comes from Crossref (issued and published online).
- Full note: `docs/reports/catchup/basis/L-031.json`

### L-013: AI method RFdiffusion3 designs biomolecules to meet atomic constraints

`2026-11-26-01` · Biology and medicine · notable · checked, peer review · AI role ai_proposed · first record 2026-11-26

- **Rung and route:** Source s1 is the journal article in Science (DOI 10.1126/science.aeh2982). Crossref records it as a journal-article issued and in print on 2026-11-26, which dates the one rung entry. A paper published in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Science (AAAS), which published the paper. Crossref lists 33 authors, headed by first author Jasper Butcher and ending with David Baker. Every author lists the Institute for Protein Design at the University of Washington; some also list Cambridge, Oxford, ETH Zurich, the Technical University of Denmark, Howard Hughes Medical Institute or NVIDIA.
- **AI role:** ai_proposed, confidence claimed. The abstract (s1 passages) says 'We describe a generative artificial intelligence method for biopolymers, RFdiffusion3 (RFD3)', which satisfies 'complex sets of atomic constraints more rapidly and accurately than previous methods across several challenges, from enzyme design to RNA structure design'. The method generates designs, so the role is a design the AI proposed.
- **Caveats:** (1) Reading depth: the card holds the title and two sentences of the abstract as three saved passages (491 characters). The page read is recorded as 895 characters, so the card may not hold every sentence of the abstract the page showed, and Crossref says an abstract is present but gives no text. The explainer therefore says 'the text we read does not say what was made or what people did', not that the abstract does not. A new read should save every abstract sentence. No number, no named design, no lab test, no comparison figure, no code or weights release and no method detail was read, so the file states none. (2) The card's own case line ('builds enzymes and binders around exact atoms, tested in the lab') is not used: no passage shows binders or any lab test.
- Full note: `docs/reports/catchup/basis/L-013.json`

### L-037: A reasoning model gives experts leads in unsolved rare-disease cases

`2026-06-18-01` · Biology and medicine · notable · checked, peer review · AI role ai_proposed · first record 2026-06-18

- **Rung and route:** The paper (s1) is a research article in NEJM AI, a journal, and its DOI record in the card gives a print date of 2026-06-25, so the rung is Checked by peer review (the journal's own publication, with no further need). OpenAI's own post (s2, 18 June 2026) is a Claimed record of the same study and cannot lift it.
- **Who says:** NEJM AI (Massachusetts Medical Society) published the paper. Its authors are from OpenAI (four of the 19 in the Crossref block) and from Boston Children's Hospital and Harvard units (Manton Center for Orphan Disease Research, Innovation and Digital Health Accelerator, Department of Pediatrics). OpenAI's post gives the 376 and 18 figures.
- **AI role:** Role ai_proposed, confidence claimed. The paper's Methods passage says the LLM-assisted workflow ingests clinician notes, HPO terms and a filtered variant table to propose candidate hypotheses for expert adjudication (s1).
- **Caveats:** (1) Only the abstract's Background and Methods were saved for the paper: its results, the paper's own count of cases and diagnoses, and its limits were not read. The figures 376 and 18 come from OpenAI's post only: the found line starts 'OpenAI says' and how_sure says the figures are from the post and the paper's results were not read; the paper's own wording may differ ('leads for 18 diagnoses' may not be 18 confirmed diagnoses). (2) The post says the study 'was published on June 18, 2026, in NEJM AI'. The Crossref record shows only a print date of 2026-06-25 and no online date, and the journal page shows no date. The Checked entry uses 25 June, the print date the DOI record shows (the later of the two dates, so it cannot overstate the speed of the check), and its rung note says so.
- Full note: `docs/reports/catchup/basis/L-037.json`

### L-018: AI helps find a stable, accurate formula for modelling two-dimensional turbulence

`2026-02-10-01` · Physics · notable · checked, peer review · AI role ai_proposed · first record 2026-02-10

- **Rung and route:** Source s1 is the Physical Review Letters article page (DOI 10.1103/v28b-5qmp). Its text says "Published 10 February, 2026", and Crossref gives a journal article issued and published online on 2026-02-10, which dates the one rung entry. A paper in a journal after peer review is Checked by the peer_review route, which needs nothing more. The passages show the publication, not the refereeing; "after peer review" is the route's standard reading of a journal article.
- **Who says:** Physical Review Letters (American Physical Society) published the paper. The three authors in the Crossref record are Karan Jakhar, Yifei Guan and Pedram Hassanzadeh. All three list the University of Chicago; Jakhar also lists Rice University and Guan also Union College. The account of what the AI did, the formula and the simulation results are the authors' own; no outside party is shown.
- **AI role:** ai_proposed, confidence claimed. The abstract sentence on the journal page says that by combining artificial intelligence and fluid physics the authors discover a closed-form closure for 2D turbulence from small direct numerical simulation data, and the paper's title (Crossref) calls the closure AI-discovered.
- **Caveats:** (1) Reading depth: the card holds the journal page's visible abstract sentences and the Crossref record. Crossref carries no abstract, and the page text is behind an institutional login after the abstract, so no method, figure, table, data set, code link or comparison with earlier closures was read; the file says none of it, and its text says 'the text we read' where it speaks of what is not shown. (2) The AI system has no name in any passage. The method is described only as combining artificial intelligence and fluid physics, so ai.systems holds a descriptive phrase and the file says no more about how the AI works. (3) Rung stops at Checked by peer_review: no second team, curator, outside expert or reaction is shown, so there is no Confirmed entry and reactions is [].
- Full note: `docs/reports/catchup/basis/L-018.json`

### L-015: An AI model screens 500 million compounds against about 10,000 human proteins

`2026-01-08-01` · Biology and medicine · notable · checked, peer review · AI role ai_tool · first record 2026-01-08

- **Rung and route:** Checked by peer review: s1 is the journal paper in Science (Crossref type journal-article, container Science, issued and printed 2026-1-8), and its abstract states the result and the method. The card holds no outside rerun, no named expert post and no curator record, so the rung stops at Checked.
- **Who says:** The paper's 23 authors, 22 of whom list Tsinghua University (among them its Institute for AI Industry Research and School of Life Sciences); Yanwen Huang lists Peking University and Yanyan Lan also lists the Beijing Academy of Artificial Intelligence. The first author is Yinjun Jia. The file's `who` names all three institutions. The work is the authors' own account, published by Science after review.
- **AI role:** s1's abstract (read through Europe PMC) says DrugCLIP is a contrastive learning framework that does virtual screening up to 10 million times faster than docking, that wet-lab validations gave a 15% hit rate for the norepinephrine transporter, that it reached a 17.5% hit rate for a second target using only AlphaFold2-predicted structures, and that the team released GenomeScreenDB, precomputed results for about 10,000...
- **Caveats:** Only the abstract was read (via Europe PMC); the full text was not, so the methods, the numbers of compounds tested, who ran the wet-lab work and the two inhibitor structures are not described. The date 2026-01-08 is Crossref's issued and print date; no passage gives an online-first date. Crossref's record has a has-preprint relation to bioRxiv 10.1101/2024.09.02.610777. The card's read of that page has no dated passage and its lookup address is not on the primary list, so it is not cited, no Preprint rung entry is written, and first_published stands at the paper's date. The preprint's DOI suggests a 2024 posting, so the true first public record is probably earlier; a Kobol read that saves the bioRxiv posting date would let a Preprint entry and an earlier first_published be added, and the item stays in span through its 2026-01-08 Checked entry.
- Full note: `docs/reports/catchup/basis/L-015.json`

### L-038: A single flexible AI model analyses 48 gravitational-wave events

`2025-12-02-01` · Physics · notable · checked, peer review · AI role ai_tool · first record 2025-12-02

- **Rung and route:** s1 is the paper's own page at Physical Review Letters (vol. 136, iss. 25, article 251401): its saved passages show 'Received 12 December 2025 Accepted 12 May 2026' and 'Published 23 June, 2026', and Crossref gives issued and published-online 2026-6-23, so the Checked entry is dated 2026-06-23 by the peer_review route, which needs only a journal paper. The Preprint entry is dated 2025-12-02 by arXiv's line 'Submitted on 2 Dec 2025 (v1)' on s2.
- **Who says:** Annalena Kofler and eight co-authors (Maximilian Dax, Stephen R. Green, Jonas Wildberger, Nihar Gupte, Jakob H. Macke, Jonathan Gair, Alessandra Buonanno, Bernhard Schölkopf; Crossref gives Max Planck Institute for Intelligent Systems, Max Planck Institute for Gravitational Physics (Albert Einstein Institute), ELLIS Institute Tübingen, Tübingen AI Center, University of Tübingen, University of Nottingham and Universit...
- **AI role:** ai_tool, claimed, from s2's abstract (the authors' own words): they introduce a transformer-based architecture and a training strategy, and apply a single flexible model, Dingo-T1, to parameter estimation, analysing 48 events of the third LIGO-Virgo-KAGRA observing run. The model is the analysis instrument and the paper's subject; no passage says it found anything new about the events.
- **Caveats:** (1) THE JOURNAL PAGE WAS READ ONLY IN PART. The saved passages of s1 hold the dates, the first sentence of the abstract and the reference list; the rest of the abstract is not saved. The result sentences (48 events, 1.4% to 4.2%, the consistency tests of general relativity) come from s2, the arXiv page, whose saved abstract is the current version (v2, last revised 24 June 2026, after the journal's publication). The file therefore attributes them to the authors ('the authors report', 'their arXiv abstract adds') and cites s2 for them. It is not shown whether version 1 (2 December 2025) or the published paper carries the same sentences, so the Preprint entry claims only that version 1 was submitted that day. (2) NOTHING SAYS WHAT SAMPLE EFFICIENCY IS OR WHICH BASELINE THE 1.4% IS.
- Full note: `docs/reports/catchup/basis/L-038.json`

### L-054: Computer models trained on one child's speech tracked that child's learning pace

`2026-11-05-01` · Social science · notable · checked, peer review · AI role ai_tool · first record 2026-11-05

- **Rung and route:** Source s1 is the journal article in Science (DOI 10.1126/science.aeh9311). Crossref records it as a journal-article issued and in print on 2026-11-05, which dates the one rung entry; a paper in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Science (AAAS), which published the paper. The 11 authors named in the Crossref record are headed by first author Hadas Raviv and last author Uri Hasson; eight are at the Princeton Neuroscience Institute or the Department of Psychology, Princeton University (including Casey Lew-Williams and Hasson), one is at Sigma Software in New York, and two are independent consultants (Princeton, NJ and Tel-Aviv).
- **AI role:** ai_tool, confidence claimed. The paper's abstract and structured abstract (s1 page passages) say the team built a separate learning model for each child with no prior knowledge of speech or words, and that each model learned incrementally from one child's ordered speech input, developing phoneme-like and word-form representations that tracked the child's learning pace.
- **Caveats:** (1) Reading depth: the card holds Science page passages (editor's summary, structured abstract, conclusion, abstract) and the Crossref abstract, not the full text. No figure, table, number of words or sounds learned, comparison with each child's measured vocabulary, or method detail beyond those lines was read, so the file says none. The page itself names no AI system (the card says it carries only the abstract and front matter). (2) The system name 'Child-specific models' is the abstract's own descriptive phrase, not a product name: no passage gives the models a name. The maker 'Princeton University' comes from the Crossref author affiliations, since the paper gives an institution; eight of 11 authors are there, the others at Sigma Software and two independent consultants, which ai_helped and how_sure say as 'mostly at Princeton University'.
- Full note: `docs/reports/catchup/basis/L-054.json`

### L-033: AI-assisted teams beat AI-led teams, but not human-only teams, at assessing reproducibility

`2026-05-28-01` · Social science · notable · checked, peer review · AI role ai_tool · first record 2026-05-28

- **Rung and route:** Source s1 is the paper's own page at PNAS (Crossref type journal-article, card article type research-article), published online on 2026-05-28, so the one rung entry is Checked by the peer_review route, which needs only a journal paper. The saved passages do not themselves say the paper was refereed; the route rests on the journal's publication, as for the sibling PNAS and Science items.
- **Who says:** Abel Brodeur and 271 co-authors (Crossref lists 272; the first author is at the Department of Economics, University of Ottawa, and the Institute for Replication; Alexandru Marcoci is at the Institute for Technology and Humanity, University of Cambridge) wrote the study; the Proceedings of the National Academy of Sciences published it. Nobody outside the author team is quoted as checking or judging it.
- **AI role:** ai_tool, from s1's saved passages: 'We randomly assigned 288 researchers to 103 teams working under three conditions: human-only, AI-assisted (using ChatGPT as a collaborative tool), or AI-led (ChatGPT operating with minimal human oversight).' ChatGPT is the one system named. The passages do not say which tasks it did, so ai_helped says only how it was used in each of the two AI conditions.
- **Caveats:** (1) THE CORRECTION WAS NOT READ, AND THE CARD ASKED THAT IT BE. Crossref's updated_by lists one record of type correction, DOI 10.1073/pnas.2621051123, dated 2026-07-06; the card's linked-record row for it reads 'not fetched or host refused', so it has no status 200 and no passage and cannot be cited. The file says plainly in how_sure that Crossref lists a correction dated 6 July 2026 that we have not read, and makes no claim about what it changes. It is a correction, not a retraction or an expression of concern, so the rung stays Checked and no rung entry is added (a record with no readable content is not an entry).
- Full note: `docs/reports/catchup/basis/L-033.json`

### L-016: Machine learning framework estimates plastic emissions from coastlines into the oceans

`2026-01-12-01` · Earth and climate · notable · checked, peer review · AI role ai_tool · first record 2026-01-12

- **Rung and route:** Source s1 is the journal article in Environmental Science & Technology (DOI 10.1021/acs.est.5c15230). Crossref records it as a journal-article issued and published online on 2026-01-12, which dates the one rung entry; a paper in a journal after peer review is Checked by the peer_review route, which needs nothing more.
- **Who says:** Environmental Science & Technology (American Chemical Society), which published the paper. The six authors named in the Crossref record are Yishi Han, Xuewei Liu and Wenchao Ma (School of Environmental Science and Engineering, Tianjin University), Yahui Zhang (same school, Nankai University), Yuxin Liu (same school, Hainan University) and Zongguo Wen (School of Environment, Tsinghua University).
- **AI role:** ai_tool, confidence claimed. The paper's abstract (s1 page passages) says the authors developed a machine learning-based framework using 25,892 data points from 3468 coastal sampling sites with 38 features, that it integrates coastal geomorphological and tidal characteristics, and that they clustered the sampling data with unsupervised learning.
- **Caveats:** (1) Reading depth: the card holds six abstract sentences from the ACS page via Europe PMC (1,478 characters of page text) and the Crossref record, which has no abstract. The full text, tables, figures and supplementary files were not read (the four supplementary DOIs were not fetched). (2) No headline result is shown: the saved sentences give the data (25,892 data points, 3468 sites, 38 features), the framework, the Coastal Plastic Pollution Index with its four levels, and the finding that countries in the same cluster were consistent in the index's distribution, but no estimate of how much plastic enters the oceans, no map, no ranking of countries and no comparison with earlier estimates.
- Full note: `docs/reports/catchup/basis/L-016.json`

### L-014: Barreto and ChatGPT-5.2 are credited with a proof on Erdős problem 728

`2026-01-06-01` · Mathematics · notable · checked, a curator's record · AI role ai_solved · first record 2026-01-06

- **Rung and route:** Source s1 is the Erdős Problems page for problem 728, a checker's record that config/checkers.json lists for the Checked rung with the route curator. Its text records, in the page's own voice, that Barreto and ChatGPT-5.2 proved infinitely many cases and that this appears to answer the question in the spirit intended. Its last-edit line, 06 January 2026, dates the one entry as the day the record stood by.
- **Who says:** The Erdős Problems site, whose recommended citation line names T. Bloom (initial only), records the proof by Barreto (surname only) and ChatGPT-5.2. The saved passages name no institution for either person, and no outside researcher is quoted as checking the proof.
- **Independence:** Not compared by author lists: the passages give the proof's authors as 'Barreto' (no first name or institution) and 'ChatGPT-5.2', and the site's side as 'T. Bloom' in the citation line only. The only comparison made is by name: the checker (Erdős Problems) is not among the who names (Barreto). OpenAI is not in who, since no passage shows OpenAI said or did anything about this result.
- **AI role:** ai_solved. Source s1 says 'Barreto and ChatGPT-5.2 have proved that' the stated cases exist, so the page credits the model as a co-prover with a person; it does not say how the work was split or how the model was used, and ai_helped says so. ai.systems names ChatGPT-5.2 as the page calls it. OpenAI as its maker is taken from the product name, not from a saved passage (the schema and AI_SYSTEM_NAMED need a maker).
- **Caveats:** (1) THE CARD'S FALL IS NOT IN THE PASSAGES. The card's case line ('Aristotle's Lean proof of problem 728 was written up on arXiv; the curator files it as a result the literature already held'), the kept-map title ('An AI proof of an Erdős problem turns out to be in the literature') and 'setback: true' rest on Kobol's reading. The saved passages (the page, read whole, 2,370 characters) show no Aristotle, no Lean, no arXiv write-up, no earlier literature and no fall. They show a person and ChatGPT-5.2 credited with a proof, and the curator's note that it appears to answer the question as intended. So the file is a plain result (kind result, not setback) at Checked by the curator route, and the eight-falls count of decided.md loses this row unless a new read supplies the fall (see what a re-read would need below). (2) DATING.
- Full note: `docs/reports/catchup/basis/L-014.json`

### L-010: Erdős Problems site credits Claude Fable 5 with settling graph problem 619

`2026-06-15-01` · Mathematics · notable · checked, a curator's record · AI role ai_solved · first record 2026-06-15

- **Rung and route:** Source s1 is the Erdős Problems page for problem 619, a checker's record that config/checkers.json lists for the Checked rung with the route curator (www.erdosproblems.com, not under /forum/). The page says, in its own voice, that the problem 'was resolved in the negative by Claude Fable 5', and its last-edit line ('This page was last edited 15 June 2026') dates the one entry.
- **Who says:** The Erdős Problems site records the answer on its problem page. Its recommended citation line names T. Bloom as the page's author, but no passage says he or anyone checked the construction. The credit to the model rests on the page's words alone.
- **AI role:** ai_solved, confidence confirmed. Source s1 says: 'This was resolved in the negative by Claude Fable 5 (prompted by Kuhn, who sketches the construction in the comments).' It credits the model with the resolution, says Kuhn prompted it and sketches the construction, and does not say how much of the construction the model made and how much Kuhn wrote; the comments were not saved, and ai_helped says no split is given.
- **Caveats:** (1) The card's case line, title and kept-map title (a Lean proof credited to three systems: Claude Fable 5, Codex and GPT-5.5) are not in any saved passage. No passage mentions Lean, a proof file, Codex, GPT-5.5 or a second or third system, and the AI-contributions wiki's passages hold no entry for problem 619. The file names Claude Fable 5 only, uses no machine_proof route and says nothing of Lean. The page's line 'Formalised statement? Yes' is not read as a proof: it says the statement is formalised, and no passage shows a proof file or who accepted one. The kept-map title and the longlist's 'major' and 'machine_proof' no longer describe this item; the lead should update the shortlist row. A new read would have to save the wiki's entry for 619, or a Lean file or a mathlib page that shows an accepted proof, before a machine_proof entry could be written.
- Full note: `docs/reports/catchup/basis/L-010.json`

### L-006: OpenAI model credited with a lower bound on Erdős problem 960

`2026-04-09-01` · Mathematics · notable · checked, a curator's record · AI role ai_solved · first record 2026-04-09

- **Rung and route:** Source s1 is the Erdős Problems page for problem 960, a checker's record that config/checkers.json lists for the Checked rung with the route curator. Its text records, in its own voice, that an internal OpenAI model has shown the bound, and its last-edit line (09 April 2026) shows the record stood by that day, which is the one entry's date.
- **Who says:** OpenAI, whose internal model is said to have shown the bound (the page names no author of the work it cites as [APSSV26b]). The Erdős Problems site records it on its problem page. The saved passages name no curator or moderator by name and no outside researcher.
- **Independence:** Not compared by author lists: the passages do not show who wrote the work the page cites as [APSSV26b], and name no person at the Erdős Problems site. The only comparison made is by name: the checker (Erdős Problems) is not OpenAI, the one name in who. Nothing shows whether the site's own people checked the argument or only recorded it.
- **AI role:** ai_solved, confidence claimed. Source s1 says 'An internal OpenAI model (see [APSSV26b]) has shown that in fact' the bound holds. It does not name the model, does not say what people did, and cites a reference we did not read, so the account of the AI's part may rest on OpenAI's own report. The quote is marked from_claimant false because the page is the site's, not the maker's.
- **Caveats:** (1) The card's headline and case line (one model closing problems 960, 987, 990, 1091 and 1141 in a week, listed as fully solved on 9 April 2026) are not in any saved passage: the card holds one problem page and the passages show only problem 960. The file therefore says nothing of five problems, and its title and explainer cover problem 960 alone. A new read would have to save the pages of 987, 990, 1091 and 1141 and the listing that groups them. (2) The saved passages (1,062 of the page's 1,710 characters) show no status line, no curator's name and no first-entry date. The only date is the line 'This page was last edited 09 April 2026'. The rung entry, the source's published_at and first_published use it, so they say the record stood by 9 April; the page may have been first written earlier, and the last edit may be later than the result. The rung note says so.
- Full note: `docs/reports/catchup/basis/L-006.json`

### L-059: Lila Sciences says its AI-directed lab screened 2,942 catalysts for green hydrogen

`2026-09-24-01` · Chemistry and materials · notable · preprint, no route (not counted) · AI role ai_ran · first record 2026-09-24

- **Rung and route:** The arXiv page (s1) shows the paper submitted on 24 Sep 2026 (version 1) and revised on 25 Sep 2026, and the passages read show no journal and no outside check, so the rung is Preprint with no route. Lila Sciences' own post (s2, 25 Sep 2026) gives the screening figures and is a Claimed-kind record that came a day later, so it cannot lift the result.
- **Who says:** Lila Sciences, in its own lab post by its Editorial Lead; the arXiv preprint (Jenewein, Habib Zadeh, Wang, Malkomes, Zhang, Page, Bang and others; the passage cuts the author list off, and gives no affiliations). No outside researcher says the result holds.
- **AI role:** Role ai_ran, confidence claimed by the lab. The lab post (s2) says Lila's AI-directed lab screened the catalysts and that results flowed back into the AI model, which ranked the next compositions to make. The preprint (s1) calls the platform an AI-guided, human-supervised closed-loop platform with more than 90% automation.
- **Caveats:** (1) The card proposed Claimed from the lab post alone (first record 2026-09-25). The arXiv passage dates version 1 to 24 Sep 2026, a day earlier, so the earliest public record is the preprint and the rung is Preprint; first_published is 2026-09-24 and the file name follows it. arXiv's 'Submitted on' date is the page's own date for the paper; the paper may have been announced a day later, and no passage says. Both rungs are uncounted and capped at Notable. (2) That the arXiv preprint is the same work as the lab post is read from the card (the arXiv page is on the card as a 'linked record' that Kobol followed from the post, the shared subject of palladium catalysts in acid, and the name Habib Zadeh in both); no passage states the link in words, and the preprint's passages do not show the figures 2,942, six families or 1,000 hours, which come from the post alone.
- Full note: `docs/reports/catchup/basis/L-059.json`

### L-060: DeepMind says AlphaGenome 2 predicts what DNA changes do in cell types

`2026-11-11-01` · Biology and medicine · notable · claimed, no route (not counted) · AI role ai_tool · first record 2026-11-11

- **Rung and route:** The only record read is Google DeepMind's own post (s1, dated 11 November 2026), a maker's account of its own model, so the rung is Claimed with no route. No journal paper, curator record or outside check was read.
- **Who says:** Google DeepMind, in its own blog post (bylined Adam Gayoso, Natasha Latysheva, Pushmeet Kohli and Žiga Avsec; the saved passages give no affiliation for them). No outside researcher's statement that the result holds was found.
- **AI role:** Role ai_tool, confidence claimed by the lab. The post (s1) calls AlphaGenome 2 a model that predicts how DNA sequences and their variations affect specific human cell types, a conditional model that takes a cell type (from a catalogue or built from a scientist's own single-cell experiment) with a DNA sequence, and available to researchers through an API.
- **Caveats:** (1) Only the maker's post was read, and only 14 passages of its 13,038 characters were saved, chosen for the system, the maker, dated records and checking lines. Any example, benchmark table or test detail elsewhere on the page was not seen, so the file claims nothing about them. (2) The post carries a 'Read the paper' label, but the card says the paper behind it was not found, so no paper, preprint, number or table from it is used, and the paper's own date, which could be earlier than the post, is unknown; first_published rests on the post. (3) The saved passages show no outside check, no released code or weights (access is by API, so artefacts.released is empty and the finding is not Open) and no reaction; the card found none. (4) The post's figures are the maker's claims about its own tests: 'nearly twice as many variants that change gene expression ...
- Full note: `docs/reports/catchup/basis/L-060.json`

### L-061: Anthropic says Claude solved two open problems in theoretical physics

`2026-11-17-01` · Physics · notable · claimed, no route (not counted) · AI role ai_solved · first record 2026-11-17

- **Rung and route:** The only record is Anthropic's own research post (s1), dated 2026-11-17 by the page's own metadata. A maker's post is a Claimed record of its own result, so the rung is Claimed with no route. The post says a physicist checked every main result, but names no one in the passages and shows no outside check, so no Checked route is open.
- **Who says:** Anthropic, in its own post, says Claude solved the two problems. The post's passages name one Anthropic researcher, Hongbin Chen, who set the work going, and a physicist, whom the passages do not name, who checked every main result. No outside researcher's statement that the result holds was found.
- **AI role:** Role ai_solved, confidence claimed by the maker. Source s1 says: 'Claude has solved two open problems in theoretical physics.' It says Claude ran a small research group of copies of itself that worked out almost every piece of the calculation and checked its math against known results, and that Claude Fable 5.2 noticed a pattern in the numerical results that physicists had missed and borrowed a method to calculate th...
- **Caveats:** (1) Only the maker's post was read, and only 19 chosen passages of it were saved. The paper the post refers to ('Claude then wrote the paper') was not found or read, so no paper, preprint, arXiv id or figure from it is used and artefacts are empty. The arXiv links the card followed (hep-th/0310285, 1203.6064, 0902.2790, 1903.06272, 1905.01319) are older background papers the post cites, not the result's paper, and are not cited. (2) The date 2026-11-17 comes from the page's metadata (article:published_time and datePublished), not from a sentence on the page; the rung entry, the source's published_at and first_published use it. (3) The card holds no page title, so the source title is the page's own opening sentence, 'Claude has solved two open problems in theoretical physics', which Kobol should replace with the page heading if it differs.
- Full note: `docs/reports/catchup/basis/L-061.json`

## The Learn pieces

| Kind | Title | Based on |
|---|---|---|
| discovery | AI coding agent improves several best known maths results | `cu:2026-09-30-01` |
| discovery | AI models help redesign a ribosome without one amino acid | `cu:2026-04-30-01` |
| discovery | How AI guided a perovskite solar cell stable at 100°C | `cu:2026-05-14-01` |
| discovery | How AI helped find a stable formula for 2D turbulence | `cu:2026-02-10-01` |
| discovery | How an AI agent resolved nine open Erdős problems | `cu:2026-10-08-01` |
| discovery | Machine learning estimates coastal plastic emissions | `cu:2026-01-12-01` |
| discovery | OpenAI says its model disproved a 1946 Erdős conjecture | `cu:2026-05-20-01` |
| discovery | RFdiffusion3: an AI method for designing biopolymers | `cu:2026-11-26-01` |
| concept | What a machine-checked proof does and does not show | `cu:2026-10-08-01`, `cu:2026-05-20-01` |
| concept | What a preprint is and why it is not yet checked | `cu:2026-09-24-01`, `cu:2025-12-02-01` |

Each discovery retells a written finding that is Checked, says what has happened since from the card's later-record check (and says plainly when none was found), and cites only pages Kobol read. A concept card explains an idea from the pages a card holds and says where a page does not say something.

## Limits to read before the push

- **Read from abstracts.** Most journal items were written from the paper's abstract and Crossref record, because the full text was not read; each such item says so in its caveats.
- **Crossref corrections.** The PNAS paper behind `2026-05-28-01` has a correction listed by Crossref, dated 2026-07-06, which has not been read. Kobol should read it before the push; if it changes what the paper shows, the finding and the issue's line change first.
- **An earlier preprint.** Other repository records point to a November 2025 arXiv preprint of the paper behind `2026-09-30-01`. The finding cites no such source, so its first record is the journal's date, which the Learn piece also uses.
- **The week and trend notes** in the special issue state no figure; `catchup --push` prints the newest Pace sentence beside the trend note, and Claude checks that the words still hold before the commit.
- **The special issue holds only the findings written.** If the held rows are written later, the week, the ranking and the developments are revised with them.

