// The prose of the R2 sample's issues, Learn pieces and correction (SPEC §12.5 "Site tests (R2)"): the words the R2 sample's stored issues
// and Learn pieces hold, kept apart from the builder (`site-r2.ts`) and the findings (`site-r2-data.ts`). English only (`zh` null), plain
// words, no hype word and no jargon word of `config/jargon.json`, and no outside link. Everything is invented and says so.
//
// New for this project; no Cyber counterpart.

/** A development's new words, by the finding it moves (2 or 3 sentences, at most 70 words, never the finding's own text). */
export const DEVELOPMENT_TEXT = {
  "2026-10-24": {
    "bio-2026-0143": "The AI-proposed antibiotic from last Sunday's deep dive is the week's most solid result. A second lab has repeated the mouse tests, and a first safety trial in people has begun. Nobody yet knows whether it will work in patients.",
    "bio-2026-0154": "A protein that an AI system designed to break down plastic has passed peer review. A journal published the paper two days after the first preprint. An outside lab has not yet repeated the tests.",
    "math-2026-0153": "Corvid Labs claims its AI system settled a fifty-year-old problem about prime numbers. The claim is a preprint that no outside mathematician has checked. It would matter a great deal if it holds, so it waits on the list of big claims.",
    "soc-2026-0155": "A study says a reading policy lifted test scores in eleven school districts. A journal published it after peer review, and the team used an AI tool to match students across years. The finding rests on one study so far.",
    "hum-2026-0152": "An AI draft of a Bible translation, first covered on Sunday, is still only a claim. Nobody outside the university has checked how well the draft reads. We will report a check when one appears.",
  },
  "2026-10-31": {
    "earth-2026-0156": "Tidewater Climate Lab's AI model predicts where a storm will reach land two days earlier than current forecasts. A journal published the paper after peer review. It was the week's one Breaking finding, and forecasters may test the model next.",
    "math-2026-0153": "The list of open problems now marks the prime number problem as solved, so the claim has moved up from a preprint to Checked. This time a curator's record backs it, not a journal. Outside mathematicians have still not written their own checks.",
    "phys-2026-0157": "An AI system ran a laser lab's tests for a week and doubled the output of one tiny laser. The lab reported the doubling for that one laser only. A journal published the paper after peer review.",
    "soc-2026-0155": "The reading policy study from last week has fallen. The journal posted an expression of concern about the data, so the finding is now Disputed. The authors have not yet answered.",
  },
  "2026-so-far": {
    "bio-2026-0161": "In March a team at Ravenhurst University used an AI system to predict the shape of a malaria protein. Lab images later matched the prediction. A journal published the paper after peer review.",
    "soc-2026-0162": "A large study said hiring ads favour younger applicants, using an AI tool to read millions of ads. A journal published it, then posted an expression of concern in August. The finding is now Disputed.",
  },
} as const;

/** The issue's own paragraph: one paragraph, at most 150 words. */
export const WEEK_TEXT = {
  "2026-10-24": "This was a week of one solid result and several early claims. An AI-proposed antibiotic stayed the most reliable story, and a plastic-eating protein passed peer review within two days of its first preprint. A prime number claim from Corvid Labs is the biggest of the early ones. It would settle a fifty-year-old problem, but no outside mathematician has checked it, so it waits on the list of big claims. The numbers below count only findings at Checked or above.",
  "2026-10-31": "This week had one Breaking finding, an AI storm model that gives two more days of warning. The prime number claim from last week moved up when a curator's list marked it as solved. A laser lab's AI system doubled the output of a tiny laser. One finding fell: a reading policy study now carries an expression of concern from its journal. The numbers below count only findings at Checked or above.",
  "2026-so-far": "This special issue catches up on 2026 so far. It lists two results from earlier in the year that the daily briefs did not cover. One has held up and one has not. Both were checked against their own records before they were added. They count as part of the numbers from the day this issue was published.",
} as const;

/** What fell, in the words of the issue's `didnt_hold` (at most 40 words). */
export const DIDNT_HOLD_TEXT = {
  "2026-10-31": { "soc-2026-0155": "The journal that published the reading policy study posted an expression of concern about its data on 30 October. The study no longer counts as Checked." },
  "2026-so-far": { "soc-2026-0162": "The journal that published the hiring ads study posted an expression of concern in August, saying the sample of ads may have been biased." },
} as const;

/** The line the trend note adds after the Pace sentence. */
export const TREND_TAIL = "The line counts only findings at Checked or above.";

/** The correction of the 31 October issue, listed by the day file of 3 November. */
export const ISSUE_CORRECTION = {
  id: "C-0003",
  date: "2026-11-03",
  issue_id: "2026-10-31",
  path: "developments.2.text",
  before: "An AI system ran a laser lab's tests for a week and doubled the output of a tiny laser. A journal published the paper after peer review. The next step is to see whether other labs can tune their lasers the same way.",
  after: DEVELOPMENT_TEXT["2026-10-31"]["phys-2026-0157"],
  reason: "The first text left out that the lab reported the doubling for one laser only.",
  source_url: "https://www.science.org/doi/10.1126/ut-sample.0157",
} as const;

/** The three Learn pieces (SPEC §4.16): two discoveries and one concept card. Text in short paragraphs, a blank line between them. */
export const LEARN_TEXT = {
  malaria: {
    title: "SAMPLE: How an AI predicted a malaria protein's shape",
    text: [
      "Malaria is caused by a tiny parasite that lives in the blood. It makes people very ill, and it still kills many children each year. Drugs against it work by sticking to parts of the parasite. To design such a drug, chemists need to know the shape of the part they want to hit.",
      "Every part of a living thing is built from proteins. A protein starts as a long chain. The chain folds up into a shape, much like a sheet of paper folded into a bird. The shape decides what the protein does. If two proteins fit together like a key and a lock, they can work as a pair. A drug works the same way. It must fit the lock.",
      "For many years, finding a protein's shape was slow. Scientists grew crystals of the protein, or froze it and took images with a special microscope. Each protein could take months or years. For some parasite proteins, nobody succeeded at all.",
      "In March, a team at Ravenhurst University tried a different way. The team built an AI model, Ravenhurst Shaper, and fed it the chain of a malaria protein. The model had learned from many proteins whose shapes were already known. It guessed how the new chain would fold, and it gave a shape within minutes.",
      "A guess is not a result. So the team took lab images of the real protein and laid the picture over the model's shape. The two matched closely. A journal then published the paper after peer review. That is why we count this finding as Checked.",
      "What did the AI do, and what did people do? The AI proposed the shape. People took the images, compared them and wrote the paper. This split is common in science today. A model gives a fast first answer. A lab test tells us whether the answer is right.",
      "What has happened since? The shape gives chemists a place to start when they search for drugs that might fit. Nobody has shown that a drug found this way works in a patient. That is still far off, and many drugs fail on the way. But the first step, knowing the shape, took far less time than before.",
      "What can you take from this story? When you read that an AI found something, ask who checked it and how. Here, a lab image decided the matter, not the model's own word. Look for that kind of test in other stories too. A claim that has no such test is only a claim, however clever the model.",
    ].join("\n\n"),
  },
  plastic: {
    title: "SAMPLE: How an AI designed a protein that cuts plastic",
    text: [
      "Every year the world makes millions of tonnes of plastic, and most of it is never recycled. Plastic lasts for centuries because it is made of very long chains of small units. Few living things can cut those chains, so the plastic just stays where it is.",
      "Some proteins can cut plastic chains. Scientists found a few of them in nature, but they work slowly. A factory that wanted to recycle plastic with them would wait days for a small amount of work. That is too slow to pay for itself.",
      "In October, a team at Larkspur Lab posted a preprint about a new protein. The team did not find it in nature. An AI system, Larkspur Designer, proposed it. The system looked through a list of thousands of possible proteins and ranked them by how well each one might cut a plastic chain. People then made the best few in the lab and tested them.",
      "The best protein cut the plastic far faster than the older ones. The team said so in the preprint. A preprint is a paper that nobody has checked yet. At that point the finding was only a claim, and we listed it that way. Claims like this often shrink when others look.",
      "Two days later a journal published the paper after peer review. Other scientists had read it and asked the team questions before it was printed. That does not make a result certain, but it is a real step. The finding moved up to Checked.",
      "Who did what? The AI proposed the protein. People made it, ran every test and wrote the paper. The AI shortened the search by many months, but the lab work still decided whether the idea was good. Without those tests, the AI's list would be a list of guesses.",
      "What is still missing? The tests were small. A factory needs the protein to work on a very large amount of plastic, at a low cost, again and again. Nobody has shown that yet. The next thing to watch is whether a second lab, with no tie to Larkspur Lab, repeats the tests and gets the same result. If it does, the finding would move up again.",
      "What can you take from this story? An AI can help find a good candidate quickly. Only a test in a lab, repeated by others, tells us whether it is any good.",
    ].join("\n\n"),
  },
  preprint: {
    title: "SAMPLE: What a preprint is and why it needs checking",
    text: [
      "A preprint is a paper that a team puts online before any journal has read it. Scientists post preprints so that others can see their work quickly. Many good ideas first appear this way.",
      "Nobody has checked a preprint. A journal asks other experts to read a paper and look for mistakes before it prints it. That step is called peer review. A preprint skips it, so a preprint can be right, or wrong, or half right.",
      "That is why we give each finding a place on a ladder. A claim that comes only from the team that made it sits on the lowest rungs, Claimed or Preprint. A finding moves up when someone outside the team checks it. There are several ways to do that. A journal can review the paper. A computer can check a proof line by line. Another lab can rerun the work. A group of named experts can say they checked it. Or a curator of a public list can record that the problem is solved.",
      "Here is an example. In October, Corvid Labs posted a preprint that claimed to settle a fifty-year-old problem about prime numbers. An AI system found the proof, the lab said. At first the claim sat on the Preprint rung, because nobody outside the lab had read it. We also marked it as a big claim, one that would matter a great deal if it holds. Nine days later a curator's list of open problems marked the problem as solved, and the finding moved up to Checked.",
      "What should you do when you read about a preprint? Look at who says it, and ask whether anyone else has checked it. A preprint is a first look, not a verdict.",
    ].join("\n\n"),
  },
} as const;

/** The Learn pieces' sources, `l1`: the key of `R2_SOURCES` each cites. */
export const LEARN_SOURCE = { malaria: "learn-malaria", plastic: "learn-plastic", preprint: "learn-preprint" } as const;
