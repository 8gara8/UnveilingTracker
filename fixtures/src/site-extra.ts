// The four findings that only the sample draws (SPEC §12.2 "Fixtures and tests R1 adds", §12.4 "The sample"): one finding for each new route
// that R2 and the check-speed figures need to draw, kept apart from the fifteen findings of the shared world (`world-findings.ts`) so that
// the world's drafts, packs and contexts stay as they are. Each is a Ledger-style history entry of the sample (like the sample's four
// seeds): written once, on `SEEDED`, shown by no edition of the week, with its rung entries `by` "seed", its sources "seen" as a seed
// and `updated` the seeding date. Unlike the real Ledger's seeds (which are written before R1 and carry no route key) they hold the R1
// keys, since the sample shows the rules as they stand from R1: `route` and `checks` on each entry, `affiliation` on a post, `released`.
//
//   math-2026-0132  "lean"      Preprint, then Checked by `machine_proof` (a page of the mathlib documentation), then Confirmed by
//                               `two_routes` (two outside mathematicians' posts, the entry citing the later one). Open: it lists a Lean file.
//   phys-2026-0135  "experts"   Preprint, then Checked by `experts`: two posts from outside researchers of different persons and
//                               affiliations, each with a quote in the entry's `checks`, the later one cited and dating the entry.
//   earth-2026-0136 "rerun"     Preprint, then Checked by `rerun` (another team's preprint on the released code). Open: `released` lists
//                               the team's repository, one of its own `dataset` sources.
//   chem-2026-0137  "landmark"  A Landmark, Checked by `peer_review`, whose two reactions both cite a post (a researcher's own post): its
//                               basis needs a post, so Pace C's old bar (`meetsOldLandmarkBar()`) leaves it out.
//
// The sample's `erdos` finding (math-2026-0151, from the world) is the preprint with `big_if_holds`, so no finding here repeats it.
//
// Everything is invented and says so: a title starts with SAMPLE, a person's name ends with (SAMPLE), a page's text begins "SAMPLE page"
// and each address is on an invented path of a host the allowlists hold for its kind (`ut-sample` in the path or the handle). Institutions,
// journals and AI systems are made up and no real person is quoted. Every number the prose prints is in the text of a source of its finding.
//
// New for this project.

import { Finding } from "../../lib/schema/finding";
import type { AiRole, FieldId, Rung, RungRoute, SourceKind } from "../../lib/vocab";

/** The handles of the four findings, in id order. */
export const EXTRA_KEYS = ["lean", "experts", "rerun", "landmark"] as const;
export type ExtraKey = (typeof EXTRA_KEYS)[number];

/** An English text with its Chinese in Taiwan usage. */
interface Pair {
  readonly en: string;
  readonly zh: string;
}
const p = (en: string, zh: string): Pair => ({ en, zh });

const page = (...sentences: string[]): string => ["SAMPLE page, invented for tests and never fetched.", ...sentences].join(" ");

/** One invented page: where it lives, what it is, who wrote it and the whole text the run saw there. */
interface ExtraSource {
  readonly url: string;
  readonly kind: SourceKind;
  readonly title: string;
  readonly publisher: string;
  /** A post's person's institution; null on every other kind. */
  readonly affiliation: string | null;
  readonly doi: string | null;
  readonly published_at: string;
  readonly text: string;
}

// ── The pages ────────────────────────────────────────────────────────────────────────────────────

export const EXTRA_SOURCES = {
  // math-2026-0132
  "lean-preprint": {
    url: "https://arxiv.org/abs/2608.99101", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-08-18T08:00:00+08:00",
    title: "SAMPLE: A proof of a graph colouring problem found by the Quillon Prover",
    text: page(
      "Authors: Quillon Labs (SAMPLE).",
      "We prove an open problem about colouring the points of a graph.",
      "The proof was found by the Quillon Prover with no human step in the argument.",
      "A Lean file with the whole proof is posted with this paper.",
      "This version has not been peer reviewed. arXiv:2608.99101.",
    ),
  },
  "lean-file": {
    url: "https://github.com/quillon-labs-sample/colouring-proof/blob/main/Colouring.lean", kind: "proof", publisher: "GitHub", affiliation: null,
    doi: null, published_at: "2026-08-18", title: "SAMPLE: Colouring.lean, the Lean proof file",
    text: page("Colouring.lean, posted by Quillon Labs (SAMPLE).", "The file proves the main result of the preprint and builds against the public Lean library."),
  },
  "lean-mathlib": {
    url: "https://leanprover-community.github.io/mathlib4_docs/Mathlib/Combinatorics/UtSampleColouring.html", kind: "checker",
    publisher: "Lean mathlib documentation", affiliation: null, doi: null, published_at: "2026-09-08",
    title: "SAMPLE: Mathlib documentation, the colouring theorem",
    text: page("Mathlib documentation.", "The colouring theorem is now part of the library, with a proof that the Lean checker accepts."),
  },
  "lean-post-dara": {
    url: "https://mathstodon.xyz/@ut_sample_dara/115100000000000001", kind: "post", publisher: "Dara Placeholder (SAMPLE)",
    affiliation: "Kestrel College", doi: null, published_at: "2026-09-27T21:00:00+08:00",
    title: "SAMPLE: Post by Dara Placeholder on the colouring proof",
    text: page(
      "Dara Placeholder (SAMPLE), Kestrel College.",
      "I read the Lean file and the paper line by line. Every step of the argument holds.",
    ),
  },
  "lean-post-ravi": {
    url: "https://bsky.app/profile/ut-sample-ravi.bsky.social/post/3sample00000a", kind: "post", publisher: "Ravi Example (SAMPLE)",
    affiliation: "Northgate University", doi: null, published_at: "2026-09-29T10:00:00+08:00",
    title: "SAMPLE: Post by Ravi Example on the colouring proof",
    text: page(
      "Ravi Example (SAMPLE), Northgate University.",
      "I checked the colouring argument on my own machine. The proof is correct and the Lean file builds.",
    ),
  },

  // phys-2026-0135
  "experts-preprint": {
    url: "https://arxiv.org/abs/2609.99102", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-09-10T08:00:00+08:00",
    title: "SAMPLE: A shorter way to compute a sum for particle scattering, proposed by Halcyon Solver",
    text: page(
      "Authors: Brightwater Institute (SAMPLE).",
      "We give a shorter way to compute a sum that physicists use to predict how particles scatter.",
      "The shortcut was proposed by Halcyon Solver, an AI system built at our institute.",
      "This version has not been peer reviewed. arXiv:2609.99102.",
    ),
  },
  "experts-post-mira": {
    url: "https://bsky.app/profile/ut-sample-mira.bsky.social/post/3sample00000b", kind: "post", publisher: "Mira Nominal (SAMPLE)",
    affiliation: "Northgate University", doi: null, published_at: "2026-09-17T20:30:00+08:00",
    title: "SAMPLE: Post by Mira Nominal on the scattering shortcut",
    text: page(
      "Mira Nominal (SAMPLE), Northgate University.",
      "I reran the sum with my own code and got the same number as the preprint.",
    ),
  },
  "experts-post-tobias": {
    url: "https://mathstodon.xyz/@ut_sample_tobias/115100000000000002", kind: "post", publisher: "Tobias Example (SAMPLE)",
    affiliation: "Coldwater Institute", doi: null, published_at: "2026-09-20T21:10:00+08:00",
    title: "SAMPLE: Post by Tobias Example on the scattering shortcut",
    text: page(
      "Tobias Example (SAMPLE), Coldwater Institute.",
      "My independent check of the sum matches the preprint to the last digit.",
    ),
  },

  // earth-2026-0136
  "rerun-preprint": {
    url: "https://arxiv.org/abs/2608.99103", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-08-26T08:00:00+08:00",
    title: "SAMPLE: Brook Flood Net, an open AI model for river floods",
    text: page(
      "Authors: Brookfield River Lab (SAMPLE).",
      "Brook Flood Net predicts river floods up to five days ahead.",
      "The code and weights are released with this paper.",
      "This version has not been peer reviewed. arXiv:2608.99103.",
    ),
  },
  "rerun-code": {
    url: "https://github.com/brookfield-river-sample/brook-flood-net", kind: "dataset", publisher: "GitHub", affiliation: null, doi: null,
    published_at: "2026-08-26", title: "SAMPLE: Code and weights of Brook Flood Net",
    text: page("Code and weights of Brook Flood Net, released by Brookfield River Lab (SAMPLE).", "Anyone may run the code on their own river data."),
  },
  "rerun-second": {
    url: "https://arxiv.org/abs/2609.99104", kind: "preprint", publisher: "arXiv", affiliation: null, doi: null, published_at: "2026-09-24T08:00:00+08:00",
    title: "SAMPLE: A rerun of Brook Flood Net on a second river basin",
    text: page(
      "Authors: Larkspur University river group (SAMPLE).",
      "We ran the released code of Brook Flood Net on river data from a second basin.",
      "Its flood forecasts matched the accuracy that Brookfield River Lab reported.",
      "We have no tie to Brookfield River Lab. arXiv:2609.99104.",
    ),
  },

  // chem-2026-0137
  "landmark-paper": {
    url: "https://www.science.org/doi/10.1126/ut-sample.0021", kind: "paper", publisher: "Science", affiliation: null, doi: "10.1126/ut-sample.0021",
    published_at: "2026-09-17T23:00:00+08:00", title: "SAMPLE: An AI-designed porous material that captures carbon dioxide with less energy",
    text: page(
      "Tamarind Chemistry Lab (SAMPLE).",
      "Tamarind Designer proposed the material from a list of thousands of candidates.",
      "We made the material and ran every test in our lab.",
      "The material captured carbon dioxide from air with about 40 per cent less energy than the best earlier material.",
      "DOI 10.1126/ut-sample.0021.",
    ),
  },
  "landmark-post-hana": {
    url: "https://bsky.app/profile/ut-sample-hana.bsky.social/post/3sample00000c", kind: "post", publisher: "Hana Fictional (SAMPLE)",
    affiliation: "Fernhill University", doi: null, published_at: "2026-09-18T09:30:00+08:00",
    title: "SAMPLE: Post by Hana Fictional on the carbon capture material",
    text: page(
      "Hana Fictional (SAMPLE), Fernhill University.",
      "This is the clearest case yet of a computer proposal that held up in a real lab.",
    ),
  },
  "landmark-post-lars": {
    url: "https://mathstodon.xyz/@ut_sample_lars/115100000000000003", kind: "post", publisher: "Lars Specimen (SAMPLE)",
    affiliation: "Ravenhurst University", doi: null, published_at: "2026-09-18T15:00:00+08:00",
    title: "SAMPLE: Post by Lars Specimen on the carbon capture material",
    text: page(
      "Lars Specimen (SAMPLE), Ravenhurst University.",
      "The energy figure is the part that will matter to plant builders.",
    ),
  },
} as const satisfies Record<string, ExtraSource>;
export type ExtraSourceKey = keyof typeof EXTRA_SOURCES;

// ── The findings ─────────────────────────────────────────────────────────────────────────────────

interface ExtraRung {
  readonly rung: Rung;
  readonly date: string;
  readonly source: ExtraSourceKey;
  readonly route: RungRoute | null;
  /** The counted posts of an `experts` entry, or of a `two_routes` entry that cites a post: the source and a verbatim quote of the person's words. */
  readonly checks: readonly { readonly source: ExtraSourceKey; readonly quote: string }[];
  readonly note: Pair | null;
}

interface ExtraSpec {
  readonly id: string;
  readonly field: FieldId;
  readonly subfield: string;
  readonly significance: "landmark" | "major" | "notable" | "watch";
  readonly title: Pair;
  readonly explainer: { readonly found: Pair; readonly matters: Pair; readonly ai_helped: Pair; readonly how_sure: Pair; readonly background: Pair; readonly could_lead: Pair };
  readonly go_deeper: readonly ExtraSourceKey[];
  readonly ai: {
    readonly role: AiRole;
    readonly confidence: "confirmed" | "claimed";
    readonly system: { readonly name: string; readonly maker: string };
    readonly evidence: { readonly source: ExtraSourceKey; readonly quote: string; readonly from_claimant: boolean };
  };
  readonly rung_history: readonly ExtraRung[];
  /** The sources in the order of the finding's own ids, `s1`, `s2`, ... */
  readonly sources: readonly ExtraSourceKey[];
  readonly reactions: readonly { readonly source: ExtraSourceKey; readonly quote: string }[];
  readonly artefacts: { readonly doi: readonly string[]; readonly arxiv: readonly string[]; readonly lean: readonly string[]; readonly released: readonly string[] };
  readonly who: string;
  readonly first_published: string;
}

export const EXTRA_TABLE: Readonly<Record<ExtraKey, ExtraSpec>> = {
  lean: {
    id: "math-2026-0132", field: "mathematics", subfield: "formal-proof", significance: "notable",
    title: p(
      "SAMPLE: AI prover settles a graph colouring problem, mathematicians confirm",
      "SAMPLE：AI 證明器解決圖著色問題，數學家確認結果",
    ),
    explainer: {
      found: p(
        "Quillon Labs says its AI prover solved an open problem about colouring the points of a graph. A computer checks the proof, line by line, in a Lean file.",
        "Quillon Labs 表示，旗下的 AI 證明器解決了一個關於圖上各點著色的懸而未決問題。電腦會在 Lean 檔案中逐行檢查這份證明。",
      ),
      matters: p(
        "A computer-checked proof leaves little room for hidden mistakes. Two outside mathematicians also read the argument and agree.",
        "電腦檢查過的證明，幾乎沒有藏錯的空間。兩位外部數學家也讀過這個論證，並表示同意。",
      ),
      ai_helped: p(
        "Quillon Labs built the Quillon Prover, which found the proof with no human step. People wrote the paper.",
        "Quillon Labs 開發了 Quillon Prover，它在沒有任何人工步驟的情況下找到了這個證明。論文由人撰寫。",
      ),
      how_sure: p(
        "Confirmed. Quillon Labs makes the claim. The mathlib library now holds the result. Ravi Example (SAMPLE) and Dara Placeholder (SAMPLE), outside mathematicians, say they checked it.",
        "已證實。這項說法出自 Quillon Labs。mathlib 函式庫現已收錄這項結果。外部數學家 Ravi Example (SAMPLE) 與 Dara Placeholder (SAMPLE) 表示，他們檢查過。",
      ),
      background: p(
        "A graph is a set of points joined by lines. A colouring gives each point a colour so that joined points never share one.",
        "圖是由線連起來的一組點。著色是替每個點塗上一種顏色，讓相連的點不會同色。",
      ),
      could_lead: p(
        "Other proofs of this kind could also be checked by a computer, which would make long arguments easier to trust.",
        "同類的其他證明也可以交給電腦檢查，長篇論證會因此更容易讓人信任。",
      ),
    },
    go_deeper: ["lean-preprint", "lean-mathlib"],
    ai: {
      role: "ai_solved", confidence: "claimed", system: { name: "Quillon Prover", maker: "Quillon Labs" },
      evidence: { source: "lean-preprint", quote: "The proof was found by the Quillon Prover with no human step in the argument", from_claimant: true },
    },
    rung_history: [
      { rung: "preprint", date: "2026-08-18", source: "lean-preprint", route: null, checks: [], note: null },
      { rung: "checked", date: "2026-09-08", source: "lean-mathlib", route: "machine_proof", checks: [], note: null },
      {
        rung: "confirmed", date: "2026-09-30", source: "lean-post-ravi", route: "two_routes",
        checks: [
          { source: "lean-post-dara", quote: "Every step of the argument holds" },
          { source: "lean-post-ravi", quote: "The proof is correct and the Lean file builds" },
        ],
        note: p(
          "Two outside mathematicians read the argument and confirmed each step, after the mathlib merge.",
          "兩位外部數學家讀過這個論證，在 mathlib 收錄之後確認了每一步。",
        ),
      },
    ],
    sources: ["lean-preprint", "lean-file", "lean-mathlib", "lean-post-dara", "lean-post-ravi"],
    reactions: [],
    artefacts: { doi: [], arxiv: ["2608.99101"], lean: ["https://github.com/quillon-labs-sample/colouring-proof/blob/main/Colouring.lean"], released: [] },
    who: "Quillon Labs (SAMPLE)", first_published: "2026-08-18",
  },

  experts: {
    id: "phys-2026-0135", field: "physics", subfield: "particles-nuclei", significance: "notable",
    title: p(
      "SAMPLE: AI finds a shortcut for a physics sum, outside physicists agree",
      "SAMPLE：AI 找到物理求和的捷徑，外部物理學家表示同意",
    ),
    explainer: {
      found: p(
        "Brightwater Institute says its AI system, Halcyon Solver, found a shorter way to compute a sum that predicts how particles scatter. The preprint gives the shortcut.",
        "Brightwater Institute 表示，旗下的 AI 系統 Halcyon Solver 找到一種較短的方法，來計算用於預測粒子如何散射的求和。這篇預印本列出了這條捷徑。",
      ),
      matters: p(
        "Sums like this take days of computer time. A shortcut would let physicists test theories against experiments more often.",
        "這類求和要花上好幾天的電腦時間。有了捷徑，物理學家就能更常拿理論去對照實驗。",
      ),
      ai_helped: p(
        "Brightwater Institute built Halcyon Solver, which proposed the shortcut. People then checked the algebra and wrote the preprint.",
        "Brightwater Institute 開發了 Halcyon Solver，由它提出這條捷徑。之後由人檢查代數推導，並撰寫預印本。",
      ),
      how_sure: p(
        "Checked. Brightwater Institute, which built the system, makes the claim. Mira Nominal (SAMPLE) and Tobias Example (SAMPLE), outside physicists, each reran the sum with their own code and say the numbers match.",
        "已查核。這項說法出自開發該系統的 Brightwater Institute。外部物理學家 Mira Nominal (SAMPLE) 與 Tobias Example (SAMPLE) 各自用自己的程式重算了這個求和，並表示數字相符。",
      ),
      background: p(
        "A particle collision can end in many ways. Physicists add up the chance of each way to predict what an experiment will see.",
        "粒子碰撞可能有許多種結果。物理學家把每種結果的機率加總，來預測實驗會看到什麼。",
      ),
      could_lead: p(
        "If the shortcut holds for harder sums, theorists could compare their predictions with experiments faster.",
        "如果這條捷徑適用於更難的求和，理論學家就能更快地拿預測去對照實驗。",
      ),
    },
    go_deeper: ["experts-preprint"],
    ai: {
      role: "ai_proposed", confidence: "claimed", system: { name: "Halcyon Solver", maker: "Brightwater Institute" },
      evidence: { source: "experts-preprint", quote: "The shortcut was proposed by Halcyon Solver, an AI system built at our institute", from_claimant: true },
    },
    rung_history: [
      { rung: "preprint", date: "2026-09-10", source: "experts-preprint", route: null, checks: [], note: null },
      {
        rung: "checked", date: "2026-09-21", source: "experts-post-tobias", route: "experts",
        checks: [
          { source: "experts-post-mira", quote: "I reran the sum with my own code and got the same number as the preprint" },
          { source: "experts-post-tobias", quote: "My independent check of the sum matches the preprint to the last digit" },
        ],
        note: p(
          "Two outside physicists each reran the sum with their own code and matched the claimed result.",
          "兩位外部物理學家各自用自己的程式重算了這個求和，結果與宣稱的相符。",
        ),
      },
    ],
    sources: ["experts-preprint", "experts-post-mira", "experts-post-tobias"],
    reactions: [],
    artefacts: { doi: [], arxiv: ["2609.99102"], lean: [], released: [] },
    who: "Brightwater Institute (SAMPLE)", first_published: "2026-09-10",
  },

  rerun: {
    id: "earth-2026-0136", field: "earth", subfield: "weather", significance: "notable",
    title: p(
      "SAMPLE: Open AI flood model is rerun by an outside team",
      "SAMPLE：開放的 AI 洪水模型由外部團隊重跑",
    ),
    explainer: {
      found: p(
        "Brookfield River Lab released the code of Brook Flood Net, an AI model that predicts river floods five days ahead. An outside team reran it.",
        "Brookfield River Lab 公開了 Brook Flood Net 的程式碼。這是一個 AI 模型，能預測五天後的河川洪水。一個外部團隊重跑了它。",
      ),
      matters: p(
        "A few more days of flood warning let people plan for safety. A model anyone can run is easier to trust.",
        "多幾天的洪水預警，就能讓人為安全做好安排。誰都能執行的模型，也更容易讓人信任。",
      ),
      ai_helped: p(
        "Brookfield River Lab built Brook Flood Net, which learns from past river and rain records. The lab also released the code.",
        "Brookfield River Lab 開發了 Brook Flood Net，它從過去的河川與降雨紀錄中學習。實驗室也公開了程式碼。",
      ),
      how_sure: p(
        "Checked. Brookfield River Lab makes the claim. Larkspur University (SAMPLE), with no tie to the lab, says in an arXiv preprint that its rerun matched the reported accuracy.",
        "已查核。這項說法出自 Brookfield River Lab。與該實驗室沒有關係的 Larkspur University (SAMPLE) 在 arXiv 預印本中表示，他們的重跑結果符合所報告的準確度。",
      ),
      background: p(
        "A flood model uses records of rain and river height to guess how high a river will rise. Code that anyone can run lets others check the guess.",
        "洪水模型利用降雨與河川水位的紀錄，推測河水會漲到多高。誰都能執行的程式碼，讓其他人可以檢驗這個推測。",
      ),
      could_lead: p(
        "If more teams rerun the code and get the same result, river agencies could trust it for their own warnings.",
        "如果有更多團隊重跑程式碼並得到相同結果，河川機關就可以放心把它用在自己的預警上。",
      ),
    },
    go_deeper: ["rerun-preprint", "rerun-code"],
    ai: {
      role: "ai_tool", confidence: "claimed", system: { name: "Brook Flood Net", maker: "Brookfield River Lab" },
      evidence: { source: "rerun-preprint", quote: "Brook Flood Net predicts river floods up to five days ahead", from_claimant: true },
    },
    rung_history: [
      { rung: "preprint", date: "2026-08-26", source: "rerun-preprint", route: null, checks: [], note: null },
      {
        rung: "checked", date: "2026-09-24", source: "rerun-second", route: "rerun", checks: [],
        note: p(
          "Reran the released code on a second river basin and matched the reported accuracy.",
          "在第二個流域重跑了公開的程式碼，結果符合所報告的準確度。",
        ),
      },
    ],
    sources: ["rerun-preprint", "rerun-code", "rerun-second"],
    reactions: [],
    artefacts: { doi: [], arxiv: ["2608.99103"], lean: [], released: ["https://github.com/brookfield-river-sample/brook-flood-net"] },
    who: "Brookfield River Lab (SAMPLE)", first_published: "2026-08-26",
  },

  landmark: {
    id: "chem-2026-0137", field: "chemistry", subfield: "materials", significance: "landmark",
    title: p(
      "SAMPLE: AI-designed material captures carbon dioxide with less energy",
      "SAMPLE：AI 設計的材料以較少能量捕捉二氧化碳",
    ),
    explainer: {
      found: p(
        "Tamarind Chemistry Lab used an AI system to propose a porous material that pulls carbon dioxide from air. In tests it used about 40 per cent less energy than the best earlier material.",
        "Tamarind Chemistry Lab 利用 AI 系統提出一種能從空氣中吸附二氧化碳的多孔材料。在測試中，它所用的能量比先前最好的材料少約 40%。",
      ),
      matters: p(
        "Capturing carbon dioxide from air costs much energy today. A material that needs less makes the method cheaper.",
        "目前從空氣中捕捉二氧化碳要耗費大量能量。需要較少能量的材料，讓這個方法更便宜。",
      ),
      ai_helped: p(
        "Tamarind Chemistry Lab built Tamarind Designer, which proposed the material. People made it and ran every test.",
        "Tamarind Chemistry Lab 開發了 Tamarind Designer，由它提出這個材料。材料由人製作，每項測試也由人執行。",
      ),
      how_sure: p(
        "Checked. Science published the paper after peer review. Tamarind Chemistry Lab, which built the system, wrote it. Hana Fictional (SAMPLE) and Lars Specimen (SAMPLE), outside chemists, call it important.",
        "已查核。Science 在同儕審查後刊登了這篇論文，作者是開發該系統的 Tamarind Chemistry Lab。外部化學家 Hana Fictional (SAMPLE) 與 Lars Specimen (SAMPLE) 認為這項結果很重要。",
      ),
      background: p(
        "Some materials have tiny holes that catch gas molecules. Heating the material releases the gas again, and that heat is most of the cost.",
        "有些材料有細小的孔洞，能抓住氣體分子。加熱材料就能再把氣體放出來，而這些熱就是成本的大宗。",
      ),
      could_lead: p(
        "If other labs repeat the tests, plants that capture carbon dioxide could use less energy. A larger test would come next.",
        "如果其他實驗室重複這些測試，捕捉二氧化碳的工廠就能少用一些能量。接下來會是更大規模的測試。",
      ),
    },
    go_deeper: ["landmark-paper"],
    ai: {
      role: "ai_proposed", confidence: "claimed", system: { name: "Tamarind Designer", maker: "Tamarind Chemistry Lab" },
      evidence: { source: "landmark-paper", quote: "Tamarind Designer proposed the material from a list of thousands of candidates", from_claimant: true },
    },
    rung_history: [
      { rung: "checked", date: "2026-09-17", source: "landmark-paper", route: "peer_review", checks: [], note: null },
    ],
    sources: ["landmark-paper", "landmark-post-hana", "landmark-post-lars"],
    reactions: [
      { source: "landmark-post-hana", quote: "This is the clearest case yet of a computer proposal that held up in a real lab" },
      { source: "landmark-post-lars", quote: "The energy figure is the part that will matter to plant builders" },
    ],
    artefacts: { doi: ["10.1126/ut-sample.0021"], arxiv: [], lean: [], released: [] },
    who: "Tamarind Chemistry Lab (SAMPLE)", first_published: "2026-09-17",
  },
};

/** The id of each extra finding, by its handle. */
export const EXTRA_IDS: Readonly<Record<ExtraKey, string>> = Object.fromEntries(EXTRA_KEYS.map((k) => [k, EXTRA_TABLE[k].id])) as Record<ExtraKey, string>;

/** The invented page of an extra source, as the run would have read it: its title, a line break and its text (the `seenText` of the world). */
export const extraSeenText = (key: ExtraSourceKey): string => `${EXTRA_SOURCES[key].title}\n${EXTRA_SOURCES[key].text}`;

/**
 * The stored record of an extra finding as the sample's seeding date leaves it: a history entry (SPEC §8.13's shape) with the R1 keys
 * and its Chinese, rung entries `by` "seed", sources seen as "seed", no brief and `updated` the seeding date.
 */
export function extraSeedFinding(key: ExtraKey, seeded: string): Finding {
  const spec = EXTRA_TABLE[key];
  const sid = (k: ExtraSourceKey): string => `s${spec.sources.indexOf(k) + 1}`;
  const used = (k: ExtraSourceKey): string => {
    if (!spec.sources.includes(k)) throw new Error(`site-extra.ts: ${spec.id} does not list ${k} among its sources`);
    return sid(k);
  };
  const e = spec.explainer;
  const last = spec.rung_history.at(-1)!;
  return Finding.parse({
    schema_version: 1,
    id: spec.id,
    field: spec.field,
    subfield: spec.subfield,
    kind: "result",
    title: spec.title,
    depth: "item",
    explainer: { found: e.found, matters: e.matters, ai_helped: e.ai_helped, how_sure: e.how_sure, background: e.background, could_lead: e.could_lead },
    go_deeper: spec.go_deeper.map(used),
    ai: {
      role: spec.ai.role,
      confidence: spec.ai.confidence,
      systems: [spec.ai.system],
      evidence: [{ source_id: used(spec.ai.evidence.source), quote: spec.ai.evidence.quote, from_claimant: spec.ai.evidence.from_claimant }],
    },
    significance: spec.significance,
    big_if_holds: null,
    rung: last.rung,
    rung_history: spec.rung_history.map((r) => ({
      rung: r.rung, date: r.date, recorded: seeded, source_id: used(r.source), route: r.route,
      checks: r.checks.map((c) => ({ source_id: used(c.source), quote: c.quote })), by: "seed", note: r.note,
    })),
    since_then: [],
    sources: spec.sources.map((k, i) => {
      const s = EXTRA_SOURCES[k];
      return {
        id: `s${i + 1}`, kind: s.kind, title: s.title, publisher: s.publisher, affiliation: s.affiliation, url: s.url, doi: s.doi,
        published_at: s.published_at, seen_as: "seed", added: seeded,
      };
    }),
    reactions: spec.reactions.map((r) => ({ source_id: used(r.source), who: EXTRA_SOURCES[r.source].publisher, affiliation: EXTRA_SOURCES[r.source].affiliation ?? "", quote: r.quote })),
    artefacts: { doi: [...spec.artefacts.doi], arxiv: [...spec.artefacts.arxiv], lean: [...spec.artefacts.lean], trial: [], pdb: [], released: [...spec.artefacts.released] },
    figure: null,
    who: [{ name: spec.who, ror: null }],
    terms: [],
    related: [],
    first_published: spec.first_published,
    first_brief: null,
    briefs: [],
    history: true,
    catch_up: false,
    disclosure: false,
    applications: [],
    updated: seeded,
  });
}
