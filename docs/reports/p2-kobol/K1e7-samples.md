# K1e-7: Pace precision and recall samples (Kobol, 2026-12-03)

SPEC §10 P2 step 2; §0.4 row 350. This report only proposes changes: `config/ai-terms.json` is unchanged.
A change needs the spec row and a new backfill, both done in the cloud.

## Headline

**FAIL for the current in_pace phrases.**
- Three field and period cells stay under 80% after the resample: biology baseline (70%, then 67%), social
  science baseline (47%, then 53%) and humanities recent (2 of 3, every match sampled).
- Five phrases are under 80% when they match alone: neural network, reinforcement learning, generative
  model, diffusion model and active learning.
- With the proposed set, all three failing cells pass: biology baseline 30/30, social baseline 18/19 and
  humanities recent 2/2.
- **Phrases in doubt:** "language model" (0/2 in the baseline, but 10/10 in recent) and "Bayesian
  optimization" (1/3 in the baseline; no cell triggered it).
- **Recall:** 0 misses out of 50 in each period.
- **Credits:** 530 spent, against a budget of about 600.

## How it was run

- **Periods:** baseline 2015-01-05 to 2019-12-29; recent 2025-10-06 to 2026-10-04.
- **Commands:**
  - `npm run samples -- --plan initial --out docs/reports/p2-kobol/K1e7-out/draws` used seeds 20261203 to 20261223: 21 draws, 210 credits.
  - `npm run samples -- --spec docs/reports/p2-kobol/K1e7-out/spec-1.json --out …/draws` used seeds 20261224 to 20261246: 23 draws, 230 credits.
  - `npm run samples -- --spec docs/reports/p2-kobol/K1e7-out/spec-2.json --out …/draws` used seeds 20261247 to 20261255: 9 draws, 90 credits.
- **Data:** each draw's request and its sampled works are in `K1e7-out/draws/<name>.json`, and the run summaries in `_summary-*.json`.
- **Judgments:** `K1e7-out/judgments.json` holds 810 judgments, one per sampled paper in a draw. Each has the OpenAlex id, the draw, every phrase it matched marked true or false, `uses_ai`, and a reason for each false.
- **How I judged:** I read the title and abstract. A phrase is **true** when it means an AI method in the paper. It is **false** when it means:
  - a brain's own networks;
  - physical or chemical diffusion;
  - a statistical or cognitive model of how people or animals learn or decide;
  - a teaching method ("active learning" in classrooms).
- **The stricter reading:** `uses_ai` records whether the paper itself uses an AI method. It is reported beside the spec's reading, but it does not decide pass or fail.
- **Paper precision:** a paper is true when any phrase it matched is true.
- **The proposed set:** a paper is kept when it matches a kept or an added phrase. An added phrase counts as true unless its parent phrase in the same paper was judged false.

## Precision by field and period, current phrases

| Field | Baseline | Recent | Uses AI, baseline | Uses AI, recent |
|---|---|---|---|---|
| Mathematics | 8/10, 80% | 7/8, 88% | 6/10 | 3/8 |
| Physics | 25/30, 83% | 30/30, 100% | 18/30 | 27/30 |
| Chemistry and materials | 26/30, 87% | 30/30, 100% | 26/30 | 30/30 |
| Biology and medicine | **21/30, 70%** | 28/30, 93% | 20/30 | 28/30 |
| Earth and climate | 24/30, 80% | 29/30, 97% | 23/30 | 29/30 |
| Social science | **14/30, 47%** | 26/30, 87% | 11/30 | 19/30 |
| Theology and humanities | 19/21, 90% (all matches) | **2/3, 67%** (all matches) | 5/21 | 1/3 |

Mathematics and humanities have fewer than 30 rows because those cells hold fewer matching papers than the draw size.

**Resamples of the failing cells, with a new seed (current phrases):** all three are still under 80%, so all three are flagged.
- biology baseline 20/30 (67%)
- social baseline 16/30 (53%)
- humanities recent 2/3 (67%)

## Precision of each sampled phrase

**Matching alone** (no other in_pace phrase in the paper):

| Phrase | Baseline | Recent |
|---|---|---|
| neural network | 12/20, 60% | 18/20, 90% |
| reinforcement learning | 3/17, 18% | 4/15, 27% |
| generative model | 0/6 (all matches) | 5/8, 63% |
| diffusion model | 0/20 | 6/20, 30% |
| active learning | 0/8 (all matches) | not drawn |
| language model | 0/2 (all matches) | 10/10 |
| Bayesian optimization | 1/3 (all matches) | not drawn |

**The phrases behind the false matches in the failing cells**, matching alone within that field and period:

| Cell | Phrase | Result |
|---|---|---|
| Biology baseline | neural network | 7/20, 35% |
| | reinforcement learning | 0/10 |
| | generative model | 0/2 |
| Social baseline (all matches) | active learning | 0/8 |
| | reinforcement learning | 0/4 |
| | neural network | 0/2 |
| | generative model | 0/1 |
| | diffusion model | 0/1 |
| | language model | 0/1 |
| Humanities recent | diffusion model | 0/1 |

**Narrower replacements**, matching alone given the 15 kept phrases:

| Phrase | Result |
|---|---|
| artificial neural network | 20/20 |
| deep neural network | 17/17 |
| neural network potential | 3/3 |
| physics-informed neural network (recent) | 5/5 |
| deep reinforcement learning | 1/1 (all matches) |
| generative adversarial network | 1/1 (all matches) |
| denoising diffusion (recent) | 3/3 |
| recurrent neural network | 4/5, 80% (one model of the cortex; not proposed) |
| variational autoencoder | no match |

## Recall

I drew 50 papers per period that no in_pace phrase matched, and read each one for an AI method.

**Misses: 0 of 50 in the baseline and 0 of 50 in the recent period.** So no new phrase is needed for recall. The closest calls were all non-AI:
- baseline: electrochemistry, and a rule-based lidar classification;
- recent: mechanistic or ecological models, and a one-line journal digest.

## Proposed phrase changes (to decide in the cloud)

**1. Set in_pace false** for five phrases: neural network, reinforcement learning, generative model, diffusion model and active learning. Each is under 80% alone, in the baseline and also in recent, except "neural network" in recent (see the cost below). The evidence is in the tables above:
- the false matches are a brain's own or biological networks, reinforcement learning as a model of animal or human learning, statistical "generative models", and the physics of diffusion;
- "active learning" is a way of teaching.

**2. Add in_pace true** for seven narrower phrases: artificial neural network, deep neural network, neural network potential, physics-informed neural network, deep reinforcement learning, generative adversarial network and denoising diffusion. Each was 100% in its samples (the last four on small counts).

**3. Precision with the proposed set**, on the same initial draws (only papers the proposed set still matches):

| Field | Baseline | Recent |
|---|---|---|
| Mathematics | 7/7 | 7/7 |
| Physics | 25/26 | 20/20 |
| Chemistry and materials | 26/26 | 29/29 |
| Biology and medicine | 20/20 | 26/26 |
| Earth and climate | 21/22 | 27/27 |
| Social science | 14/15 | 26/27 |
| Theology and humanities | 14/14 | 2/2 |

The fresh draws under the proposed set gave the same result: biology baseline 30/30, social baseline 18/19 and humanities recent 2/2. Every cell is at 93% or more.

**4. The cost: recall falls in recent physics.** Dropping these phrases loses true papers that only "neural network" (or "diffusion model") matched, and the seven narrow phrases did not recover them in these samples. True papers lost from the initial draws:

| Field | Baseline | Recent |
|---|---|---|
| Physics | 0 | **10 of 30** |
| Humanities | 5 | 0 |
| Earth | 3 | 2 |
| Biology | 1 | 2 |
| Mathematics | 1 | 0 |
| Chemistry | 0 | 1 |

Recent "neural network" alone is 90% precise, so the drop hurts the recent numerator more than the baseline's. That would lower A's recent share against the baseline. One option for the cloud: keep "neural network" and exclude only the brain-network senses. Doing that needs a rule the term list cannot express today.

**5. In doubt, with no change proposed:**
- **"language model":** 0/2 in the baseline (random grammars, and a language as a model), but 10/10 in recent (protein, genome and cell language models). The rule makes it a candidate, because it caused a false match in the social baseline. The evidence favours keeping it, or replacing it with "protein language model" and similar phrases.
- **"Bayesian optimization":** 1/3 in the baseline (an MCMC sampler and a Bayesian inversion were false). No cell triggered it, since earth baseline sits at exactly 80%.

## Credits

| Run | Draws | Credits |
|---|---|---|
| Initial plan | 21 | 210 |
| spec-1 | 23 | 230 |
| spec-2 | 9 | 90 |
| **Total** | **53** | **530** |

The budget was about 600.

## Pass or fail

- **Current phrases: FAIL.** Three field and period cells stay under 80% after resampling (biology and social science in the baseline, humanities in recent). Five phrases fail alone.
- **Proposed set: passes** in every sampled cell. It costs about a third of the true recent-physics papers unless "neural network" is handled with a narrower rule.
- **Recall: passes** (0/50 and 0/50).
