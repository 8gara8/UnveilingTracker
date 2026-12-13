// Every fixed string of the site in both languages (SPEC §6 Routes, §7 Components), keyed, with `pageText(key, lang)` to pick
// one, and the strings that carry a value (a date, a count, a name) as functions that return both languages. The site has no
// i18n library: a page reads its words here, from lib/vocab.ts (a vocabulary's labels and the fixed notices) or from an `L10n`
// value a model wrote (SPEC §6). The Chinese is Taiwan usage, set by routine/STYLE-ZH.md and checked by tests/page-text.test.ts
// with the checks of lib/zh.ts (ZH_TRADITIONAL, ZH_AVOID, ZH_NO_DASH, SPEC §4.12) and the English dash rule (NO_EM_DASH).
//
// Not here: a vocabulary's labels, the fixed notices and `END_LINE` (lib/vocab.ts), the Pace sentence with its stale and missing
// forms (lib/metrics/pace.ts), the tagline, a counter's label and unit, a marker's label (config/), the chat edition's lines
// (lib/chat.ts), a source's "Paper, Nature" line (lib/sources.ts) and every URL (lib/site.ts builds them). So that the file stays
// pure, it reads no config and no clock: the site name, the stale hour and every date are arguments.
//
// Every function returns a `Bilingual`; a component picks the language with `t()` of lib/i18n.ts. The lookup is `pageText`, not
// `t`, since lib/i18n.ts already exports `t()`. Pieces of text that a model wrote (a title, a quote, a name) are arguments and stay
// as written; a Chinese string puts one space between them and a Han character (STYLE-ZH.md §4), which `spaced()` does.
//
// Cyber's lib/page-text.ts at the fork commit 3ced1fb, adapted: Cyber's file builds the counted text of its pages and is English
// only, so only the idea survives (a pure module of fixed strings and typed builders, read by the pages and by the tests); the keyed
// table, the second language and every string are this project's (docs/PROVENANCE.md).
//
// P4 added the keys and builders of the finding, brief, charts, layout and pages components (SPEC section 10 P4); each is in the section
// its comment names, and tests/page-text.test.ts pins every row and checks every builder.

import { addDays, weekday } from "./dates";
import { dayMonth, longDate, shortDate, taipeiTime, zhDate, zhDayMonth } from "./format";
import type { Bilingual, Lang } from "./i18n";
import { fmtInt } from "./metrics/stats";
import { ladderIndex } from "./rungs";
import type { WhyToday } from "./schema/brief";
import type { FigureLicence, IsoDate, RungEntry } from "./schema/common";
import type { CorrectionType, ReportStatus } from "./schema/misc";
import type { FeedStatus } from "./schema/status";
import {
  EDITION_INFO, ENGLISH_ONLY_LABEL, FORMAT_INFO, RUNGS, RUNG_INFO, RUNG_ROUTE_INFO, SIGNIFICANCE_INFO, type Edition, type IssueFormat, type Rung,
  type RungRoute, type Significance,
} from "./vocab";

/** A fresh `{ en, zh }` of a vocabulary label (FORMAT_INFO's entries carry a weekday too). */
const of = (label: Bilingual): Bilingual => ({ en: label.en, zh: label.zh });

const CHECKED = RUNG_INFO.checked;
const DISPUTED = RUNG_INFO.disputed;
const RETRACTED = RUNG_INFO.retracted;

// ── The table ────────────────────────────────────────────────────────────────────────────────────

/**
 * Every fixed string, by key (`group.name`). The English that the spec quotes is exactly as the spec writes it; the Chinese is the
 * seed of this project (JL may change any of it by PR, as for the vocabulary labels, SPEC §4.2). A string that carries a value is
 * a function below, not an entry here.
 */
export const PAGE_TEXT = {
  // The main tab row (§7 Masthead), in the order the spec lists it, and the rows' labels.
  // R2 (SPEC §7 "Page frame"): `nav.today` keeps its key and now reads "This week"; the Issues and Learn tabs are new.
  "nav.today": { en: "This week", zh: "本週" },
  "nav.issues": { en: "Issues", zh: "專刊" },
  "nav.learn": { en: "Learn", zh: "學習" },
  "nav.ledger": { en: "Ledger", zh: "發現紀錄" },
  "nav.trends": { en: "Trends", zh: "趨勢" },
  "nav.glossary": { en: "Glossary", zh: "名詞解釋" },
  "nav.didntHoldUp": { en: "What didn't hold up", zh: "經不起檢驗的發現" },
  "nav.archive": { en: "Archive", zh: "往期簡報" },
  "nav.methodology": { en: "Methodology", zh: "方法說明" },
  "nav.about": { en: "About", zh: "關於本站" },
  "nav.main": { en: "Main", zh: "主要選單" },
  "nav.trackers": { en: "Trackers", zh: "追蹤站" },
  "nav.language": { en: "Language", zh: "語言" },
  "nav.skip": { en: "Skip to the main content", zh: "跳到主要內容" },

  // The sibling tab row (§7 Masthead): names are the same in both languages, as on the siblings' own sites.
  "siblings.me": { en: "ME", zh: "ME" },
  "siblings.europe": { en: "Europe", zh: "Europe" },
  "siblings.cyber": { en: "Cyber", zh: "Cyber" },
  "siblings.unveiling": { en: "Unveiling", zh: "Unveiling" },

  // The footer (§7 Footer) and the sample banner (§7, Cyber's wording).
  "footer.written": {
    en: "Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by scripts.",
    zh: "每天早上由 Anthropic 的 AI Claude 撰寫，未經人工審核。數字由程式計算。",
  },
  "footer.credits": { en: "Data credits", zh: "資料來源與致謝" },
  "footer.repo": { en: "Code and data on GitHub", zh: "GitHub 上的程式碼與資料" },
  "footer.rss": { en: "RSS", zh: "RSS" },
  "banner.sample": { en: "Preview data, not the published brief", zh: "預覽資料，並非正式發布的簡報" },

  // The empty states of §6's route table (the home page's is `noEditionYet()`), and the 404 page.
  "empty.ledger": { en: "No findings yet.", zh: "目前還沒有任何發現。" },
  "empty.trends": { en: "The Pace history is not available yet.", zh: "進度的歷史資料目前還無法取得。" },
  "empty.glossary": { en: "No terms yet.", zh: "目前還沒有任何名詞。" },
  "empty.didntHoldUp": { en: "Nothing has fallen yet.", zh: "目前還沒有任何發現經不起檢驗。" },
  "empty.archive": { en: "No editions yet.", zh: "目前還沒有任何一期簡報。" },
  "notFound.title": { en: "Not found", zh: "找不到頁面" },
  "notFound.body": { en: "There is no page here.", zh: "這裡沒有這個頁面。" },
  "notFound.link": { en: "Browse the archive", zh: "瀏覽往期簡報" },

  // BriefView's sections, in page order (§7). The deep dive's and the review's titles are the formats' own labels.
  "brief.lead": { en: "Lead", zh: "導言" },
  "brief.story": { en: "Story of the day", zh: "今日焦點" },
  "brief.more": { en: "More", zh: "更多發現" },
  "brief.climbedOrFell": { en: "Climbed or fell", zh: "層級升降" },
  "brief.ideas": { en: "Ideas and debate", zh: "想法與討論" },
  "brief.also": { en: "Also noted", zh: "另外值得一提" },
  "brief.deepDive": of(FORMAT_INFO.sunday_deep_dive),
  "brief.review": of(FORMAT_INFO.monday_review),
  "brief.corrections": { en: "Corrections", zh: "更正" },
  "brief.sources": { en: "Sources", zh: "來源" },
  "brief.otherEditions": { en: "Other editions", zh: "其他期別" },
  "brief.newer": { en: "Newer edition", zh: "較新的一期" },
  "brief.older": { en: "Older edition", zh: "較舊的一期" },

  // The Monday review's parts (§7 BriefView).
  "review.bigPicture": { en: "The big picture", zh: "整體概況" },
  "review.remarkable": { en: "Most remarkable", zh: "本週最引人注目" },
  "review.charts": { en: "The charts", zh: "圖表" },
  "review.fieldCounts": { en: "Findings by field", zh: "各領域的發現數" },
  "review.countedNote": {
    en: `Reported: first briefed this week. Counted: not a setback, and now ${CHECKED.en} or higher.`,
    zh: `報導：本週首次刊出。計入：不屬於挫折，且目前已達「${CHECKED.zh}」或更高層級。`,
  },
  "review.fell": { en: "What didn't hold up this week", zh: "本週經不起檢驗的發現" },
  "review.against": { en: "Strongest evidence against", zh: "最有力的反面證據" },

  // FindingBlock and the finding's own page (§7 FindingBlock, FindingPage).
  "finding.readFull": { en: "Read the full explainer", zh: "閱讀完整解說" },
  "finding.back": { en: "Back with new facts", zh: "有新進展，再度報導" },
  "finding.report": {
    en: "Report an error (opens GitHub, needs a free GitHub account)",
    zh: "回報錯誤（會開啟 GitHub，需要免費的 GitHub 帳號）",
  },
  "finding.howSureFull": { en: "How sure we are, in full", zh: "我們有多確定：完整說明" },
  "finding.ladderHistory": { en: "Verification history", zh: "查證歷程" },
  "finding.aiEvidence": { en: "What shows the AI role", zh: "AI 角色的依據" },
  "finding.fromClaimant": { en: "From the maker or a lab that benefits", zh: "出自開發者或從中受益的實驗室" },
  "finding.reactions": { en: "Reactions", zh: "學者回應" },
  "finding.sinceThen": { en: "Since then", zh: "後續進展" },
  "finding.corrections": { en: "Corrections", zh: "更正" },
  "finding.reports": { en: "Reports", zh: "讀者回報" },
  "finding.terms": { en: "Terms", zh: "名詞" },
  "finding.related": { en: "Related findings", zh: "相關發現" },
  "finding.who": { en: "Who did the work", zh: "誰做了這項研究" },
  "finding.briefs": { en: "Reported in these editions", zh: "報導過這項發現的簡報" },
  "finding.share": { en: "Share link", zh: "分享連結" },

  // The figure's caption pieces and the licences a figure may carry (§4.3 `FIGURE_LICENCE`, §7 FigureBlock).
  "figure.credit": { en: "Credit", zh: "圖片出處" },
  "figure.licence": { en: "Licence", zh: "授權" },
  "licence.ccBy4": { en: "CC BY 4.0", zh: "CC BY 4.0" },
  "licence.ccBySa4": { en: "CC BY-SA 4.0", zh: "CC BY-SA 4.0" },
  "licence.cc0": { en: "CC0 1.0", zh: "CC0 1.0" },
  "licence.publicDomain": { en: "Public domain", zh: "公有領域" },

  // Ideas and debate, rung changes and the deep dive (§7).
  "ideas.unscored": { en: "Unscored: arguments, not findings", zh: "未評級：是論點，不是發現" },
  "change.byScript": { en: "(script)", zh: "（程式判定）" },
  "deepdive.whyLabel": { en: "Why today", zh: "為什麼選在今天" },
  "deepdive.why.news": { en: "New this week", zh: "本週新進展" },
  "deepdive.why.anniversary": { en: "Anniversary", zh: "週年紀念" },
  "deepdive.why.rotation": { en: "From the Ledger", zh: "取自發現紀錄" },

  // The Ledger's facets (§6 `/ledger/[facet]/[value]`) and the page of what fell.
  "ledger.browse": { en: "Browse by", zh: "瀏覽方式" },
  "ledger.all": { en: "All findings", zh: "全部發現" },
  "facet.field": { en: "Field", zh: "領域" },
  "facet.rung": { en: "Rung", zh: "層級" },
  "facet.role": { en: "AI role", zh: "AI 角色" },
  "facet.year": { en: "Year", zh: "年份" },
  "fell.intro": {
    en: `Findings now ${DISPUTED.en} or ${RETRACTED.en}, newest change first.`,
    zh: `目前被列為「${DISPUTED.zh}」或「${RETRACTED.zh}」的發現，最新變動排在最前面。`,
  },
  "fell.happened": { en: "What happened", zh: "發生了什麼事" },

  // The charts (§7 Charts): A, B (its label is the spec's), C, D and the counters.
  "charts.a": { en: "AI in leading journals", zh: "主要期刊中的 AI" },
  "charts.b": { en: "All papers: adoption, not discovery", zh: "所有論文：衡量的是採用程度，不是發現" },
  "charts.c": { en: "AI's share of the Landmarks", zh: "里程碑發現中的 AI 比例" },
  "charts.d": { en: "The Hold rate", zh: "經得起檢驗的比率" },
  "charts.counters": { en: "Counters", zh: "累計數字" },
  "charts.baseline": { en: "Pre-AI baseline: 2015 to 2019", zh: "AI 出現前的基準：2015 至 2019 年" },
  "charts.provisional": { en: "provisional", zh: "暫定" },
  "charts.provisionalNote": {
    en: "Provisional weeks: OpenAlex is still adding papers to them.",
    zh: "暫定週：OpenAlex 仍在補入這幾週的論文。",
  },
  "charts.monthly": { en: "Monthly", zh: "按月" },
  "charts.noPapers": { en: "no papers", zh: "沒有論文" },
  "charts.tooFew": { en: "too few to judge yet", zh: "案例太少，尚無法判斷" },
  "charts.withAi": { en: "With an AI role", zh: "有 AI 角色" },
  "charts.withoutAi": { en: "Without an AI role", zh: "無 AI 角色" },
  "charts.held": { en: "Held up", zh: "經得起檢驗" },
  "charts.fell": { en: "Fell", zh: "經不起檢驗" },
  "charts.open": { en: "Still open", zh: "尚未定論" },

  // CounterRows (§7 Charts, §5.7): the breakdown keys `1`, `2`, `3`, `approved` and `total` take these labels.
  "counters.source": { en: "Source", zh: "來源" },
  "counters.stale": { en: "Showing the last reading", zh: "顯示上一次的讀數" },
  "counters.missing": { en: "No reading yet", zh: "尚無讀數" },
  "counters.phase1": { en: "Phase 1", zh: "臨床第 1 期" },
  "counters.phase2": { en: "Phase 2", zh: "臨床第 2 期" },
  "counters.phase3": { en: "Phase 3", zh: "臨床第 3 期" },
  "counters.approved": { en: "Approved", zh: "已核准" },
  "counters.total": { en: "Total", zh: "總計" },

  // The Glossary, Methodology and About pages (§6): their headings. Their prose is the pages' own.
  "glossary.firstUsed": { en: "First used in", zh: "首次出現於" },
  "methodology.written": { en: "How the brief is written", zh: "簡報的寫作規則" },
  "methodology.pace": { en: "How the Pace is measured", zh: "進度的計算方式" },
  "methodology.versions": { en: "Config versions", zh: "設定版本" },
  "methodology.journals": { en: "Journals counted", zh: "納入計算的期刊" },
  "methodology.phrases": { en: "AI phrases counted", zh: "納入計算的 AI 用語" },
  "methodology.ladder": { en: "The Verification Ladder", zh: "查證階梯" },
  "methodology.roles": { en: "AI roles", zh: "AI 角色" },
  "methodology.primary": { en: "Primary sources only", zh: "只引用原始來源" },
  "methodology.allowlist": { en: "Where primary sources come from", zh: "原始來源的範圍" },
  "methodology.feeds": { en: "Feed status, last 14 days", zh: "資料來源狀態，最近 14 天" },
  "methodology.corrections": { en: "Corrections log", zh: "更正紀錄" },
  "about.who": { en: "Who writes it", zh: "誰負責撰寫" },
  "about.how": { en: "How it is made", zh: "製作方式" },
  "about.credits": { en: "Data credits", zh: "資料來源與致謝" },
  "about.report": { en: "How to report an error", zh: "如何回報錯誤" },
  "about.reports": { en: "Reports and their status", zh: "回報與處理狀態" },

  // A correction's banner pieces (§4.10, §7) and a reader report's status (§4.10).
  "correction.corrected": { en: "Corrected", zh: "已更正" },
  "correction.clarified": { en: "Clarified", zh: "已釐清" },
  "correction.updated": { en: "Updated", zh: "已更新" },
  "correction.removed": { en: "Text removed", zh: "已移除文字" },
  "correction.source": { en: "Source", zh: "來源" },
  "correction.now": { en: "now", zh: "現為" },
  "correction.refiled": {
    en: "This changes how the finding is filed and counted from this date.",
    zh: "從這一天起，這項發現的歸類與計數隨之改變。",
  },
  "report.open": { en: "Open", zh: "待查核" },
  "report.upheld": { en: "Upheld", zh: "成立" },
  "report.rejected": { en: "Rejected", zh: "不成立" },
  // The Lead's line when an edition has no sentence to give: a data-only edition, or a day with nothing to report (§7 BriefView: the Lead is never left out).
  "brief.leadNone": { en: "No new findings today.", zh: "今天沒有新的發現。" },
  // The Pace panels' title, captions and notes (§7 Charts, §5.3, §5.4). The wording of A and B never names a colour (the accent is
  // gold, A.1, and gold means AI alone); the key beside each panel names the series. The blocks' caption says why single weeks are not drawn (§0.4 row 346).
  "charts.paceTitle": { en: "The Pace by field", zh: "各領域的進度" },
  "charts.blocks": { en: "Newest 52 weeks, in blocks of 4 weeks", zh: "最近 52 週，每 4 週一組" },
  "charts.paceCaption": {
    en: "Share of papers that name AI methods in their title or abstract, month by month, one panel for each field. A is papers in leading journals. B is all papers in the field. The dashed bands are the 2015 to 2019 level. Each panel has its own scale.",
    zh: "標題或摘要提到 AI 方法的論文比例，按月計算，每個領域各一張圖。A 是主要期刊的論文，B 是該領域的所有論文。虛線帶是 2015 至 2019 年的水準。每張圖的刻度各自獨立。",
  },
  "charts.blocksCaption": {
    en: "The same shares for the newest 52 weeks, in 13 blocks of 4 weeks. Single weeks are not shown: OpenAlex dates a paper that has a month and no day to the 1st, so some weeks look busier than they are.",
    zh: "最近 52 週的同樣比例，每 4 週合為一組，共 13 組。不顯示單一週：OpenAlex 會把只有月份、沒有日期的論文記在當月 1 日，所以有些週看起來比實際更忙碌。",
  },
  "charts.paceStale": {
    en: "Today's Pace figures are not available. These are the latest ones we have.",
    zh: "今日無法取得進度數字，以下是我們手上最新的數字。",
  },
  "charts.landmarksCaption": {
    en: "Landmarks by year of first publication, setbacks left out. These are counts of our own picks, not a verdict.",
    zh: "依首次發表年份統計的里程碑發現，不含挫折。這些是我們自己挑選的發現的數量，不是結論。",
  },
  "charts.holdCaption": {
    en: "AI claims that were only claimed or a preprint when first briefed: how many have held up, fell or are still open.",
    zh: "首次報導時還只是自稱或預印本的 AI 說法：多少經得起檢驗，多少經不起檢驗，多少尚未定論。",
  },
  // The shared words of the text summaries (§7 Charts): the two Pace series' names, C's lead-in, and the figures table of the Trends page.
  "charts.leadingJournals": { en: "Leading journals", zh: "主要期刊" },
  "charts.allPapers": { en: "All papers", zh: "所有論文" },
  "charts.landmarksSummary": {
    en: "Landmarks with an AI role among all Landmarks, by year, oldest first.",
    zh: "各年份有 AI 角色的里程碑發現，由舊到新。",
  },
  "charts.figuresMonthly": { en: "Figures for each month, newest first", zh: "每月的數字，最新的排在最前面" },
  "charts.figuresBlocks": { en: "Figures for each block of 4 weeks, newest first", zh: "每組 4 週的數字，最新的排在最前面" },
  "charts.period": { en: "Period", zh: "期間" },
  // The Glossary, the page of what fell, the feed table, the corrections log, Methodology and About (§6): the pages' own sentences, long prose
  // included, so that P6 adds the Chinese pages without touching a page. A number that config holds comes in through a builder below.
  "glossary.intro": {
    en: "Plain definitions of the terms the findings use. Each term links to the finding that first used it.",
    zh: "各項發現所用名詞的白話定義。每個名詞都連到首次使用它的發現。",
  },
  "fell.source": { en: "Source", zh: "來源" },
  "log.finding": { en: "Finding", zh: "發現" },
  "log.edition": { en: "Edition", zh: "簡報" },
  "log.term": { en: "Glossary term", zh: "名詞" },
  "feeds.ok": { en: "OK", zh: "正常" },
  "feeds.stale": { en: "Stale", zh: "過時" },
  "feeds.failed": { en: "Failed", zh: "失敗" },
  "feeds.skipped": { en: "Skipped", zh: "略過" },
  "feeds.notRun": { en: "Not run", zh: "未執行" },
  "methodology.colFeed": { en: "Feed", zh: "資料來源" },
  "methodology.colLatest": { en: "Latest", zh: "最新狀態" },
  "methodology.colDaysOk": { en: "Days ok", zh: "正常天數" },
  "methodology.colStale": { en: "Stale since", zh: "過時起始日" },
  "methodology.noStatus": { en: "No status files yet.", zh: "目前還沒有任何狀態檔。" },
  "methodology.intro": {
    en: "How this site chooses, explains, checks and counts each morning's findings. The rules below come from the same vocabularies and config files that the validator enforces on every edition.",
    zh: "本站如何挑選、解說、查證與計算每天早上的發現。下列規則出自驗證程式每一期都會執行的同一批詞彙表與設定檔。",
  },
  "methodology.paceA": {
    en: "A, the headline, is the weekly share of papers in the leading journals counted below whose title or abstract names an AI method, for each field and for all seven together. The counts come from OpenAlex.",
    zh: "A 是主要指標：下列納入計算的主要期刊中，標題或摘要提到 AI 方法的論文，每週所占的比例，每個領域各算一次，七個領域合計也算一次。數字來自 OpenAlex。",
  },
  "methodology.paceB": {
    en: "B is the same share across all papers in the same fields. It shows how widely AI methods are being adopted, not whether they help discover anything.",
    zh: "B 是同一批領域中所有論文的同一種比例。它顯示的是 AI 方法被採用的程度，不是它們是否幫助人類有所發現。",
  },
  "methodology.paceCD": {
    en: "C counts, year by year, how many of the Ledger's Landmarks had an AI role. It keeps the Landmark bar in force before the rules widened, so its years compare fairly with 2015 to 2019. The Ledger and the front page use the wider bar, so a year may list more AI Landmarks than C counts. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out. D is the Hold rate: how many AI claims held up once they were old enough to judge. Both are shown as counts, never as a verdict.",
    zh: "C 逐年計算發現紀錄中的里程碑發現，有多少具有 AI 角色。它沿用規則放寬之前施行的里程碑標準，使各年份能與 2015 至 2019 年公平比較。發現紀錄與首頁採用較寬的標準，所以某一年列出的 AI 里程碑發現，可能比 C 計算的更多。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。D 是經得起檢驗的比率：有多少 AI 說法在放了夠久、可以判斷之後仍然成立。兩者都以件數呈現，不下定論。",
  },
  "methodology.paceUneven": {
    en: "A week's paper counts are not even. OpenAlex dates a paper that has only a month, or only a year, to the first day of that month or of that year, so a week that holds the first day of a month counts 1.7 to 2.1 times as many papers as the weeks around it. A and B are ratios of two counts, so most of the spikes cancel, and the charts keep the weeks as they come. The year-ago window has the same pattern. For that reason the charts are monthly, and the weekly chart adds up 4 weeks at a time.",
    zh: "每週的論文數量並不平均。OpenAlex 把只有月份或只有年份的論文，記在該月第一天或該年第一天，所以包含某月第一天的那一週，論文數會是前後各週的 1.7 至 2.1 倍。A 和 B 都是兩個數量的比值，大多數尖峰會互相抵銷，圖表也照原樣保留各週的數字。一年前的比較區間有相同的規律。因此圖表以月為單位，按週的圖則每次合計 4 週。",
  },
  "methodology.versionsNote": {
    en: "A change to any of these files is a new version. The Pace is then rebuilt for every week from 2015, so that one set of journals and phrases is compared across all the years.",
    zh: "這些檔案只要有任何更動，就算新的版本。進度會因此從 2015 年起逐週重算，確保各年比較的是同一組期刊與用語。",
  },
  "methodology.counted": { en: "Counted", zh: "納入計算" },
  "methodology.leftOut": { en: "Left out", zh: "未納入" },
  "methodology.phrasesNote": {
    en: "A counts a paper when its title or abstract holds one of these phrases, matched by OpenAlex's own search. The tracker matches more phrases when it looks for candidates, but only these count in the Pace.",
    zh: "只要論文的標題或摘要含有下列任一用語，A 就會計入；比對由 OpenAlex 自己的搜尋完成。本站在挑選候選發現時會比對更多用語，但只有下列這些會計入進度。",
  },
  "methodology.allowlistNote": {
    en: "A link counts as primary only when its address is on the allowlist for the kind of source it is: a publisher's own page, a registry's record, a resolver that lands on one, an institution's own statement, a lab's own post or a named scientist's own published reaction. The lists below are the allowlist in the current version of the config.",
    zh: "連結要列在其來源類型的許可清單上，才算原始來源：出版機構自己的頁面、登錄平台的紀錄、會連到這類頁面的解析服務、機構自己的聲明、實驗室自己的文章，或具名科學家自己發表的評論。下列清單是目前設定檔版本中的許可清單。",
  },
  "methodology.blocked": {
    en: "Never cited or linked: paste sites, messaging links, link shorteners, redirects, web archives, leak sites, scanner queries and shadow libraries. Press, magazines and blogs are never a source or a link, even when they report a primary record.",
    zh: "絕不引用或連結：貼文分享網站、通訊軟體連結、短網址、轉址、網頁存檔、洩漏網站、掃描器查詢頁與影子圖書館。新聞媒體、雜誌與部落格，即使報導了原始來源，也絕不當作來源或連結。",
  },
  "methodology.correctionsNote": {
    en: "Every correction, newest first. Corrections are listed openly and never made silently.",
    zh: "所有更正，由新到舊。更正一律公開列出，絕不悄悄修改。",
  },
  "methodology.noCorrections": { en: "No corrections so far.", zh: "到目前為止還沒有任何更正。" },
  "about.intro": {
    en: "This site is a daily brief on what AI is helping people discover in the natural sciences, mathematics, the social sciences, theology and the humanities. Each finding is explained for a curious reader, linked only to primary records, and marked with how sure we are.",
    zh: "本站是每日簡報，介紹 AI 正在幫助人類在自然科學、數學、社會科學、神學與人文領域有哪些發現。每項發現都以好奇的讀者看得懂的方式解說，只連到原始來源，並標示我們有多確定。",
  },
  "about.writer": {
    en: "Claude, Anthropic's AI, writes each morning's brief, and no person edits it before it is published. People chose the sources and the rules, and every number is computed by scripts, never by the AI.",
    zh: "每天早上的簡報由 Anthropic 的 AI Claude 撰寫，發布前沒有人工編輯。來源與規則由人訂定，所有數字都由程式計算，不是由 AI 計算。",
  },
  "about.how1": {
    en: "Scripts read the primary sources each morning: journals, preprint archives, trial and structure registries, and labs' own posts. They rank what is new.",
    zh: "程式每天早上讀取原始來源：期刊、預印本平台、試驗與結構登錄平台，以及各實驗室自己的文章，並替新的內容排序。",
  },
  "about.how2": {
    en: "Scripts compute every number: the Pace from OpenAlex counts, the Landmark and Hold figures from the Ledger, and the counters from their own records.",
    zh: "所有數字都由程式計算：進度來自 OpenAlex 的統計，里程碑與經得起檢驗的比率來自發現紀錄，累計數字則來自各自的原始紀錄。",
  },
  "about.how3": {
    en: "Claude drafts the brief in a sandbox where it can read the morning's sources and search and open web pages, but cannot run programs or change the site, and it must cite a primary record for every claim.",
    zh: "Claude 在沙盒中撰寫簡報，可以讀取當天的來源，也能搜尋並開啟網頁，但不能執行程式或更動網站，而且每一項說法都必須附上原始來源。",
  },
  "about.how4": {
    en: "A validator checks the draft against hard rules: primary sources only, word limits, no dangerous detail, and numbers that match the scripts'. A draft that fails is repaired or not published.",
    zh: "驗證程式依硬性規則檢查草稿：只引用原始來源、字數上限、不含危險細節，數字必須與程式算出的一致。不合格的草稿會先修正，否則不發布。",
  },
  "about.how5": {
    en: "After publishing, scripts re-check how sure each finding is, read reader reports and check the links. Every change is shown as a dated correction, never as a silent edit.",
    zh: "發布之後，程式會重新確認每項發現的確定程度、讀取讀者回報並檢查連結。每一項更動都以標明日期的更正呈現，絕不悄悄修改。",
  },
  "about.creditsNote": {
    en: "Data and text come from these sources, each under its own terms.",
    zh: "資料與文字來自下列來源，各依其自身的使用條款。",
  },
  "about.creditsTerms": { en: "Each source's terms and limits", zh: "各來源的使用條款與限制" },
  "about.reportText": {
    en: "Every finding has a Report an error link that opens a form on GitHub. The form reads three things only: the finding's id, what is wrong, and one evidence link. Anything else written in a report is ignored. Reports are read each morning, and the outcome appears below and on the finding's page.",
    zh: "每項發現都有「回報錯誤」連結，會開啟 GitHub 上的表單。表單只讀取三項內容：發現的編號、哪裡有誤，以及一個佐證連結。回報中寫的其他內容一律忽略。回報每天早上讀取，結果會顯示在下方和該項發現的頁面。",
  },
  "about.reportKinds": { en: "The form asks which of these is wrong:", zh: "表單會請你選擇下列哪一種錯誤：" },
  "about.noReports": { en: "No reports yet.", zh: "目前還沒有任何回報。" },
  // The 404's second link (§6): the front page, beside the archive link `notFound.link`.
  "notFound.home": { en: "Back to the home page", zh: "回到首頁" },

  // R2 (SPEC §7 "Page text", R2 keys and builders): the front page `/`, in the order of its blocks (the busy order and the quiet one use the same blocks).
  "front.title": { en: "The week in AI-aided discovery", zh: "本週的 AI 輔助發現" },
  "front.breaking": { en: "Breaking", zh: "速報" },
  "front.lead": { en: "The week's biggest result", zh: "本週最重要的成果" },
  "front.thisWeek": { en: "This week so far", zh: "本週至今" },
  "front.thisWeekDone": { en: "This week", zh: "本週" },
  "front.onlyLead": { en: "Nothing else was filed this week.", zh: "本週沒有其他歸檔的發現。" },
  "front.alsoFiled": { en: "Also filed, below the bar", zh: "另有歸檔，但未達門檻" },
  "front.latestIssue": { en: "The latest issue", zh: "最新一期專刊" },
  "front.readIssue": { en: "Read the issue", zh: "閱讀本期專刊" },
  "front.noIssue": { en: "No weekly issue yet.", zh: "目前還沒有每週專刊。" },
  "front.onTheLadder": { en: "On the ladder", zh: "查證階梯上的變動" },
  // The words after "and N more" that a screen reader hears (visually hidden), so the link's name starts with its visible words and says where it goes.
  "front.allMoves": { en: "rung changes, in the Archive", zh: "層級變動，見往期簡報" },
  "front.noMoves": { en: "No rung changes this week.", zh: "本週沒有層級變動。" },
  "front.bigClaims": { en: "Big claims waiting", zh: "等待查證的重大說法" },
  "front.bigClaimsIntro": {
    en: "Unchecked claims that would matter a lot if they hold. They count in no number until someone outside the team checks them.",
    zh: "尚未查證、但若成立將影響重大的說法。在團隊以外的人查證之前，這些說法不會計入任何數字。",
  },
  "front.bigIfLabel": { en: "What would settle it", zh: "怎樣才能定論" },
  "front.noClaims": { en: "No big claims are waiting for a check.", zh: "目前沒有等待查證的重大說法。" },
  "front.trends": { en: "Trends", zh: "趨勢" },
  "front.issueTrend": { en: "This week's trend note", zh: "本週的趨勢說明" },
  "front.toTrends": { en: "All the trends", zh: "查看所有趨勢" },
  "front.learn": { en: "Learn something", zh: "學點新東西" },
  "front.moreLearn": { en: "More to learn", zh: "更多學習內容" },
  "front.landmarks": { en: "AI landmarks", zh: "AI 里程碑發現" },
  "front.toLedger": { en: "The whole Ledger", zh: "完整的發現紀錄" },
  "front.noLandmarks": { en: "No AI landmarks yet.", zh: "目前還沒有 AI 里程碑發現。" },

  // R2: the issue page `/issues/[id]`, its sections in order. The ladder's group names come from the rung labels of lib/vocab.ts.
  "issue.week": { en: "The week", zh: "本週概況" },
  "issue.special": { en: "About this issue", zh: "本期說明" },
  "issue.developments": { en: "The developments", zh: "本週進展" },
  "issue.ladder": { en: "On the ladder", zh: "查證階梯上的變動" },
  "issue.ladderChecked": of(CHECKED),
  "issue.ladderConfirmed": { en: "Confirmed or applied", zh: `${RUNG_INFO.confirmed.zh}或${RUNG_INFO.applied.zh}` },
  "issue.ladderFell": { en: "Disputed or retracted", zh: `${DISPUTED.zh}或${RETRACTED.zh}` },
  "issue.ladderOther": { en: "Other moves", zh: "其他變動" },
  "issue.waiting": { en: "Big claims waiting", zh: "等待查證的重大說法" },
  "issue.trend": { en: "The trend", zh: "趨勢" },
  "issue.learn": { en: "Learn", zh: "學習" },
  "issue.nowAt": { en: "Now:", zh: "現況：" },
  "issue.toTrends": { en: "More on Trends", zh: "更多趨勢" },
  "issue.didntHold": { en: "What didn't hold up", zh: "經不起檢驗的發現" },
  "issue.otherIssues": { en: "Other issues", zh: "其他專刊" },
  "issue.older": { en: "Older issue", zh: "較舊的一期專刊" },
  "issue.newer": { en: "Newer issue", zh: "較新的一期專刊" },

  // R2: the Learn pages `/learn` and `/learn/[id]`.
  "learn.intro": {
    en: "Short pieces on real discoveries and the ideas behind them, each from primary sources.",
    zh: "以原始來源為本，簡短介紹真實的發現與背後的觀念。",
  },
  "learn.discoveries": { en: "Discoveries", zh: "發現故事" },
  "learn.concepts": { en: "Concepts", zh: "觀念卡" },
  "learn.basedOn": { en: "Based on these findings", zh: "本篇依據的發現" },
  "learn.retells": { en: "The finding it retells", zh: "本篇重述的發現" },
  "learn.alsoBasedOn": { en: "Also based on", zh: "另外依據的發現" },
  "learn.unused": { en: "Held for a later issue", zh: "留待之後的專刊" },
  "learn.report": { en: "How to report an error", zh: "如何回報錯誤" },

  // R2: the finding's new lines (§7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge) and "FindingPage" (the catch-up line)), the Open chip's accessible name and the day file's section.
  "finding.bigIfHolds": { en: "Big if it holds", zh: "若成立，影響重大" },
  "finding.released": { en: "Released code, data or weights", zh: "已公開的程式碼、資料或權重" },
  "badge.openName": { en: "Open: the team released its code, data or weights", zh: "公開：團隊已釋出程式碼、資料或權重" },
  "brief.filed": { en: "Filed today", zh: "今日歸檔" },

  // R2: check speed's table (§7 Charts, `CheckSpeedTable`) and its caption. The dated sentences are below, under `RULES_DATED_KEYS`.
  "charts.checkSpeed": { en: "Check speed", zh: "查核速度" },
  "charts.checkSpeedTableName": { en: "Check speed table", zh: "查核速度表" },
  "charts.checkSpeedCaption": {
    en: "The median days from a result's first public record to its first outside check, over the past 52 weeks. \"Checked at once\" counts the results already checked when first public.",
    zh: "從成果首次公開紀錄到首次外部查核的天數中位數，涵蓋過去 52 週。「首次公開時已查核」欄計算首次公開時就已查核的成果數。",
  },
  "charts.route": { en: "Route", zh: "查核途徑" },
  "charts.cases": { en: "Results", zh: "成果數" },
  "charts.median": { en: "Median days", zh: "中位天數" },
  "charts.atFirst": { en: "Checked at once", zh: "首次公開時已查核" },
  "charts.tooFewCell": { en: "too few", zh: "案例太少" },
  "charts.allRoutes": { en: "All routes", zh: "所有途徑" },

  // R2: Methodology's new headings, the empty states of the new lists and the corrections log's two new targets.
  "methodology.routes": { en: "Five routes to Checked", zh: `通往「${CHECKED.zh}」的五種途徑` },
  "methodology.checkSpeedTitle": { en: "How check speed is measured", zh: "查核速度的計算方式" },
  "empty.issues": { en: "No issues yet.", zh: "目前還沒有任何專刊。" },
  "empty.learn": { en: "No Learn pieces yet.", zh: "目前還沒有任何學習內容。" },
  "log.issue": { en: "Issue", zh: "專刊" },
  "log.learn": { en: "Learn piece", zh: "學習文章" },

  // R2: the sentence under each counter in the front page's trend block (§7 "Page text", R2 keys and builders), one for each counter of
  // config/counters.json but the frozen `erdos_ai`; a counter added later needs its key in the same PR (a test fails on a counter with none).
  "trend.counter.mathlib_theorems": {
    en: "How much mathematics is written so a computer can check it, which is what makes a Lean proof route possible.",
    zh: "有多少數學內容已寫成電腦可以檢查的形式，這正是 Lean 證明這條途徑得以成立的基礎。",
  },
  "trend.counter.ai_drugs": {
    en: "Drugs that AI helped find, by how far they have got; approval is the real test.",
    zh: "AI 協助找到的藥物，依進展到哪一階段分類；通過核准才是真正的考驗。",
  },
  "trend.counter.pdb_structures": {
    en: "Protein structures deposited, this year against last; it shows the field's activity, not what AI did.",
    zh: "已存入的蛋白質結構數量，今年與去年相比；它反映的是這個領域的活躍程度，不是 AI 做了什麼。",
  },
  "trend.counter.ai_retractions": {
    en: "Papers retracted for computer-generated content: one measure of the harm AI does to science.",
    zh: "因電腦生成內容而遭撤稿的論文：這是衡量 AI 對科學造成傷害的一種方式。",
  },
  "trend.counter.full_bibles": {
    en: "Languages that gained a full Bible; translation tools, AI among them, are one input.",
    zh: "新增完整聖經譯本的語言；翻譯工具（AI 也是其中之一）是促成因素之一。",
  },
  "trend.counter.ancient_texts_ai": {
    en: "Our own count of ancient-text findings with an AI role, at Checked or above.",
    zh: `我們自己統計的古代文本發現，只計有 AI 角色、且達「${CHECKED.zh}」或更高層級者。`,
  },

  // R2: §7 Page text's meaning sentences (the front page's trend block prints one that points up at the masthead's Pace line and one beside check speed).
  "trend.paceMeans": {
    en: "The Pace line at the top of the page: a rising share means more of the leading journals' papers use AI methods. It does not say the work is better.",
    zh: "頁首的進度句：比例上升，代表主要期刊中有更多論文使用 AI 方法；這不代表研究變得更好。",
  },
  "trend.checkSpeedMeans": {
    en: "A shorter time means outside checks are keeping up with AI-aided results. It does not say the results are right.",
    zh: "時間愈短，代表外部查核跟得上 AI 輔助的成果；這不代表成果一定正確。",
  },

  // R2: §7 Page text's three sentences that carry the date the rules widened. Each holds the token `<date>`, which `rulesDated()` replaces with
  // the metrics file's `rules_v05_from` in `shortDate()`'s form; a page never prints one of these keys unreplaced. `charts.landmarksOldBar` and
  // `methodology.paceCD` carry the same two sentences about C's 2026 row (SPEC §5.5 exclusion (c) and §7 Page text): the row takes in Landmarks
  // from the Ledger's own 2026 lists as they are added in batches, so it can still change, and the 2026 catch-up's findings (`catch_up` true,
  // `ledger_frame` null) stay out, whatever the date. The wording names no end point, no "only" and no calendar claim (no "so far"), so it is true
  // before the first batch, between batches, after the last and in later years, and also for a Landmark that a morning files and that is on no
  // list. In Chinese the Ledger's batches are 加入 and the catch-up is 補登專刊, so the two cannot be read as one thing.
  "charts.landmarksOldBar": {
    en: "Counted by the Landmark bar in force before <date>, so the years compare fairly with 2015 to 2019. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.",
    zh: "依 <date>之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。",
  },
  "methodology.checkSpeed": {
    en: "Check speed is the median number of days from a result's first public record to its first outside check at Checked or above, over the past 52 weeks, overall and by route. It counts AI results checked on or after <date>, when the rules widened. Results first published before that date count only when their check came after it. A result checked on the day it became public, as a journal paper usually is, counts as 0 days, and the table says how many did. Below 5 results a figure reads too few to judge yet.",
    zh: "查核速度，是指從一項成果首次公開紀錄，到它首次獲得「已查核」或更高層級的外部查核，所經過天數的中位數，涵蓋過去 52 週，並分別列出整體與各途徑的數字。它只計入在 <date>（規則放寬之日）或之後完成查核的 AI 成果。在該日之前首次發表的成果，只有在查核發生於該日之後時才計入。一項成果在公開當天就已完成查核（期刊論文通常如此），算作 0 天，表格會註明有多少項屬於這種情況。少於 5 項成果時，數字只顯示「案例太少，尚無法判斷」。",
  },
  "methodology.rulesWidened": {
    en: "The rules widened on <date>. Before then a result mostly reached Checked through peer review. Since then it can reach Checked through any of five public outside checks: peer review, a machine-checked proof, a rerun by another team, named outside experts or a curator's record. The Ledger and the front page use the wider bar. Pace C keeps counting by the Landmark bar in force before that date, so that its years compare fairly with 2015 to 2019.",
    zh: "規則於 <date>放寬。在那之前，一項成果主要透過同儕審查達到「已查核」；自此之後，它可以透過五種公開的外部查核中的任何一種達到「已查核」：同儕審查、機器檢驗的證明、由另一個團隊重跑、具名的外部專家，或策展者的紀錄。發現紀錄與首頁採用較寬的標準。進度 C 仍依該日之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。",
  },
} as const satisfies Record<string, Bilingual>;

export type PageTextKey = keyof typeof PAGE_TEXT;

/** Every key of `PAGE_TEXT`, in the order the table writes them. */
export const PAGE_TEXT_KEYS = Object.keys(PAGE_TEXT) as PageTextKey[];

/**
 * The fixed string `key` in `lang`. Throws on a key that is not in the table or a language that is not `en` or `zh`, so a typo
 * in a caller that TypeScript does not check fails loudly instead of printing "undefined".
 */
export function pageText(key: PageTextKey, lang: Lang): string {
  if (!Object.hasOwn(PAGE_TEXT, key)) throw new RangeError(`Unknown page text key: ${String(key)}`);
  if (lang !== "en" && lang !== "zh") throw new RangeError(`Unknown language: ${String(lang)}`);
  return PAGE_TEXT[key][lang];
}

/** The main tab row, in order (§7 "Page frame", R2: ten tabs, "This week" first): each tab's label key and the English path that `hrefFor(lang, path)` maps. */
export const MAIN_TABS = [
  { key: "nav.today", path: "/" },
  { key: "nav.issues", path: "/issues" },
  { key: "nav.learn", path: "/learn" },
  { key: "nav.ledger", path: "/ledger" },
  { key: "nav.trends", path: "/trends" },
  { key: "nav.glossary", path: "/glossary" },
  { key: "nav.didntHoldUp", path: "/didnt-hold-up" },
  { key: "nav.archive", path: "/archive" },
  { key: "nav.methodology", path: "/methodology" },
  { key: "nav.about", path: "/about" },
] as const satisfies readonly { readonly key: PageTextKey; readonly path: string }[];

/**
 * The sibling tab row, in order (§7 Masthead): ME, Europe, Cyber, then this site, the current one marked. `id` is the key of
 * `config/run.json` `siblings` that holds the link (this site's own tab links to `/`).
 */
export const SIBLING_TABS = [
  { id: "me", key: "siblings.me" },
  { id: "europe", key: "siblings.europe" },
  { id: "cyber", key: "siblings.cyber" },
  { id: "unveiling", key: "siblings.unveiling" },
] as const satisfies readonly { readonly id: string; readonly key: PageTextKey }[];

// ── Small helpers ────────────────────────────────────────────────────────────────────────────────

const ENDS_IN_LATIN_OR_DIGIT = /[\p{Script=Latin}\p{Nd}]$/u;

/**
 * `name` then `han`, Chinese text that starts with a Han character: one space between them where `name` ends in a Latin letter or
 * a digit, none otherwise (STYLE-ZH.md §4). For a name that a model or a feed wrote, which may end in either script.
 */
function beforeHan(name: string, han: string): string {
  return ENDS_IN_LATIN_OR_DIGIT.test(name) ? `${name} ${han}` : `${name}${han}`;
}

/** A count: a whole number that a double holds exactly, 0 or more; grouped with commas from 1,000 as `fmtInt()` writes it. */
function count(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`A count is a whole number, 0 or more, got ${n}`);
  return fmtInt(n);
}

/** `text` without the white space around it; throws when nothing is left. */
function needText(text: string, what: string): string {
  const trimmed = text.trim();
  if (trimmed === "") throw new RangeError(`${what} must not be blank`);
  return trimmed;
}

/** "7 Nov 2026, 05:12 Taipei" and 「2026 年 11 月 7 日 05:12（台北時間）」: an edition's date with the time it was published. */
function stamp(date: string, publishedAt: string): Bilingual {
  const time = taipeiTime(publishedAt);
  return { en: `${shortDate(date)}, ${time} Taipei`, zh: `${zhDate(date)} ${time}（台北時間）` };
}

const HHMM = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const ZH_WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"] as const;

// ── Titles and descriptions (§6 Metadata) ────────────────────────────────────────────────────────

/** A page's `<title>` and Open Graph title (§6): `<page> · <site name>`, the page name in the page's language. Throws on a blank page name. */
export function pageTitle(page: string, siteName: string): string {
  return `${needText(page, "A page name")} · ${needText(siteName, "The site name")}`;
}

/**
 * A page's description (§6): the first sentence that its text gives (a finding's "What was found", an edition's Lead), else the
 * tagline. `first` is that sentence, already cut (lib/text.ts `splitSentences()`); null, undefined or only spaces gives the tagline.
 */
export function metaDescription(first: string | null | undefined, tagline: string): string {
  const sentence = first?.trim();
  return sentence ? sentence : needText(tagline, "The tagline");
}

// ── The page frame (§7) ──────────────────────────────────────────────────────────────────────────

/**
 * The home page's empty state (§6 "Route table", R2): "Nothing published yet. The tracker is updated each morning before 08:00
 * Taipei." `staleAfter` is `config/run.json` `schedule.stale_after` ("HH:MM"); throws on anything else.
 */
export function noEditionYet(staleAfter: string): Bilingual {
  if (!HHMM.test(staleAfter)) throw new RangeError(`Not a time of day (HH:MM): ${JSON.stringify(staleAfter)}`);
  return {
    en: `Nothing published yet. The tracker is updated each morning before ${staleAfter} Taipei.`,
    zh: `還沒有任何發布的內容。本站每天早上會在台北時間 ${staleAfter} 前更新。`,
  };
}

/**
 * The stale banner's text (§7, Cyber's wording with the zone named): "Not updated today. Last edition: 7 Nov 2026, 05:12 Taipei".
 * `lastDate` is the newest valid brief's date and `lastPublishedAt` its `published_at`; the time is Taipei's, whatever the reader's zone.
 */
export function staleBanner(lastDate: string, lastPublishedAt: string): Bilingual {
  const at = stamp(lastDate, lastPublishedAt);
  return { en: `Not updated today. Last edition: ${at.en}`, zh: `今天還沒有更新。最新一期：${at.zh}` };
}

/** The footer's last-updated time (§7 Footer): "Last updated: 7 Nov 2026, 05:12 Taipei", from the newest brief as `staleBanner()` reads it. */
export function lastUpdated(lastDate: string, lastPublishedAt: string): Bilingual {
  const at = stamp(lastDate, lastPublishedAt);
  return { en: `Last updated: ${at.en}`, zh: `最後更新：${at.zh}` };
}

/**
 * An edition's Taipei date as its title and the archive write it: "Sunday 8 November 2026" and 「2026 年 11 月 8 日（週日）」.
 * Throws on a date that does not exist.
 */
export function longDateText(date: string): Bilingual {
  return { en: longDate(date), zh: `${zhDate(date)}（週${ZH_WEEKDAY[weekday(date)]}）` };
}

/**
 * The masthead's edition time (§7): "Published 04:12 Taipei", with " (late)" for an edition published after `schedule.stale_after`
 * (a brief's `late`); `timestamp` is the brief's `published_at` and the time is Taipei's, whatever offset it is written in.
 */
export function editionTime(timestamp: string, late: boolean): Bilingual {
  const time = taipeiTime(timestamp);
  return {
    en: `Published ${time} Taipei${late ? " (late)" : ""}`,
    zh: `台北時間 ${time} 發布${late ? "（延遲）" : ""}`,
  };
}

// ── Counts and lines ─────────────────────────────────────────────────────────────────────────────

/** "1 finding", "3 findings", "0 findings": an edition's or a page's count (§6 Archive, Ledger). */
export function findingCount(n: number): Bilingual {
  return { en: `${count(n)} ${n === 1 ? "finding" : "findings"}`, zh: `${count(n)} 項發現` };
}

/** The archive's line (§6): "10 editions, newest first." ("1 edition, newest first."). */
export function editionsLine(n: number): Bilingual {
  return { en: `${count(n)} ${n === 1 ? "edition" : "editions"}, newest first.`, zh: `共 ${count(n)} 期簡報，由新到舊。` };
}

/** The Ledger's line (§6): "128 findings, newest first, grouped by year." */
export function ledgerLine(n: number): Bilingual {
  return {
    en: `${count(n)} ${n === 1 ? "finding" : "findings"}, newest first, grouped by year.`,
    zh: `共 ${count(n)} 項發現，由新到舊，依年份分組。`,
  };
}

/** One field's counts in the Monday review (§7, §4.5): `<n> reported, <m> counted` and 「報導 <n> 項，計入 <m> 項」. */
export function fieldCount(reported: number, counted: number): Bilingual {
  return { en: `${count(reported)} reported, ${count(counted)} counted`, zh: `報導 ${count(reported)} 項，計入 ${count(counted)} 項` };
}

/** The sources list's summary (§7 BriefView, the collapsed `<details>`): "Sources (12)". */
export function sourcesSummary(n: number): Bilingual {
  return { en: `Sources (${count(n)})`, zh: `來源（${count(n)}）` };
}

/**
 * An edition's kind as the archive writes it (§6): its label, then "English-only" when `languages.zh` is false (§4.5):
 * "Full", "Partial, English-only".
 */
export function editionLabel(edition: Edition, englishOnly: boolean): Bilingual {
  const kind = EDITION_INFO[edition];
  if (!englishOnly) return of(kind);
  return { en: `${kind.en}, ${ENGLISH_ONLY_LABEL.en}`, zh: `${kind.zh}，${ENGLISH_ONLY_LABEL.zh}` };
}

const WHY_KEY = {
  news: "deepdive.why.news",
  anniversary: "deepdive.why.anniversary",
  rotation: "deepdive.why.rotation",
} as const satisfies Record<WhyToday, PageTextKey>;

const LICENCE_KEY = {
  "CC-BY-4.0": "licence.ccBy4",
  "CC-BY-SA-4.0": "licence.ccBySa4",
  "CC0-1.0": "licence.cc0",
  "public-domain": "licence.publicDomain",
} as const satisfies Record<FigureLicence, PageTextKey>;

const CORRECTION_KEY = {
  correction: "correction.corrected",
  clarification: "correction.clarified",
  update: "correction.updated",
  removed: "correction.removed",
} as const satisfies Record<CorrectionType, PageTextKey>;

const REPORT_KEY = {
  open: "report.open",
  upheld: "report.upheld",
  rejected: "report.rejected",
} as const satisfies Record<ReportStatus, PageTextKey>;

// ── Chips and findings (§7) ──────────────────────────────────────────────────────────────────────

/**
 * The LadderBar's accessible name (§7, §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)): "Verification: Checked (3 of 5)" and 「查證：已查核（第 3 階，共 5 階）」; for Disputed and
 * Retracted, which are off the ladder, the rung alone: "Verification: Disputed". With a `route` the sentence keeps that first and adds the
 * route: "Verification: Checked (3 of 5), route: rerun by another team". A route's Chinese label is P6's (`RUNG_ROUTE_INFO`'s `zh` is null), so
 * the Chinese sentence leaves the route out until then (a Chinese name with an English label inside breaks the Chinese checks).
 */
export function ladderName(rung: Rung, route: RungRoute | null = null): Bilingual {
  const label = RUNG_INFO[rung];
  const at = ladderIndex(rung);
  const base: Bilingual = at === null
    ? { en: `Verification: ${label.en}`, zh: `查證：${label.zh}` }
    : {
      en: `Verification: ${label.en} (${at + 1} of ${RUNGS.length})`,
      zh: `查證：${label.zh}（第 ${at + 1} 階，共 ${RUNGS.length} 階）`,
    };
  if (route === null) return base;
  const name = RUNG_ROUTE_INFO[route];
  return { en: `${base.en}, route: ${name.en}`, zh: name.zh === null ? base.zh : `${base.zh}，途徑：${name.zh}` };
}

/** The significance chip's words (§7, A.3): `●●●○ MAJOR` and 「●●●○ 重大」; the words are always shown with the pips. */
export function significanceChip(significance: Significance): Bilingual {
  const level = SIGNIFICANCE_INFO[significance];
  return { en: `${level.pips} ${level.en.toUpperCase()}`, zh: `${level.pips} ${level.zh}` };
}

/**
 * The AI chip's maker (§7, A.3): "claimed by Google DeepMind". Only for confidence `claimed` with a named system; throws on a blank
 * maker, since a chip with no named system leaves this part out.
 */
export function claimedBy(maker: string): Bilingual {
  const name = needText(maker, "A maker");
  return { en: `claimed by ${name}`, zh: beforeHan(name, "自稱") };
}

/** A rung change in words (§7 ClimbedOrFell, A.3): "Preprint → Checked" and 「預印本 → 已查核」. */
export function rungChange(from: Rung, to: Rung): Bilingual {
  return { en: `${RUNG_INFO[from].en} → ${RUNG_INFO[to].en}`, zh: `${RUNG_INFO[from].zh} → ${RUNG_INFO[to].zh}` };
}

/** Who made an Ideas and debate line's argument (§7 IdeasAndDebate): "Argued by Ada Lovelace". Throws on a blank name. */
export function argumentBy(who: string): Bilingual {
  const name = needText(who, "A name");
  return { en: `Argued by ${name}`, zh: `論點提出者：${name}` };
}

/** A reaction's author and place (§7 FindingPage): "Ada Lovelace, University of London". Throws on a blank name or place. */
export function reactionLine(who: string, affiliation: string): Bilingual {
  const name = needText(who, "A name");
  const place = needText(affiliation, "An affiliation");
  return { en: `${name}, ${place}`, zh: `${name}，${place}` };
}

/** The deep dive's reason for today (§7 DeepDive): "New this week", "Anniversary" or "From the Ledger". */
export function whyToday(why: WhyToday): Bilingual {
  return of(PAGE_TEXT[WHY_KEY[why]]);
}

/** A correction's type word on its banner (§4.10, §7): "Corrected", "Clarified", "Updated" or "Text removed". */
export function correctionWord(type: CorrectionType): Bilingual {
  return of(PAGE_TEXT[CORRECTION_KEY[type]]);
}

/** A reader report's status as a finding's page shows it (§7 FindingPage): "Open", "Upheld" or "Rejected". */
export function reportStatus(status: ReportStatus): Bilingual {
  return of(PAGE_TEXT[REPORT_KEY[status]]);
}

/**
 * A figure's caption (§7 FigureBlock): "Credit: <credit> · Licence: CC BY 4.0". The credit stays as written; throws on a blank one,
 * since a figure is never shown without its credit and licence.
 */
export function figureCaption(credit: string, licence: FigureLicence): Bilingual {
  const name = needText(credit, "A figure's credit");
  const label = PAGE_TEXT[LICENCE_KEY[licence]];
  return {
    en: `${PAGE_TEXT["figure.credit"].en}: ${name} · ${PAGE_TEXT["figure.licence"].en}: ${label.en}`,
    zh: `${PAGE_TEXT["figure.credit"].zh}：${name} · ${PAGE_TEXT["figure.licence"].zh}：${label.zh}`,
  };
}

// ── The Ledger's facets (§6) ─────────────────────────────────────────────────────────────────────

/** The four facets of `/ledger/[facet]/[value]`. */
export type Facet = "field" | "rung" | "role" | "year";

/**
 * A year as a facet value or a counter's breakdown key shows it (§6, §7): "2026" and 「2026 年」. Takes the year as a number or as
 * four digits; throws on anything else.
 */
export function yearLabel(year: number | string): Bilingual {
  const digits = String(year);
  if (!/^\d{4}$/.test(digits)) throw new RangeError(`A year is four digits, got ${digits}`);
  return { en: digits, zh: `${digits} 年` };
}

/** A facet page's heading (§6): "Field: Biology and medicine" and 「領域：生物與醫學」. `value` is the value's label in both languages. */
export function facetHeading(facet: Facet, value: Bilingual): Bilingual {
  const name = PAGE_TEXT[`facet.${facet}`];
  return { en: `${name.en}: ${value.en}`, zh: `${name.zh}：${value.zh}` };
}

// ── The charts and counters (§7 Charts, §5) ──────────────────────────────────────────────────────

const BREAKDOWN_KEY: Readonly<Record<string, PageTextKey>> = {
  "1": "counters.phase1",
  "2": "counters.phase2",
  "3": "counters.phase3",
  approved: "counters.approved",
  total: "counters.total",
};

/**
 * A counter's breakdown key as CounterRows shows it (§7, §5.7): `1`, `2`, `3`, `approved` and `total` take their labels from the
 * table, a four-digit year key is that year, and any other key gives null.
 */
export function breakdownLabel(key: string): Bilingual | null {
  if (Object.hasOwn(BREAKDOWN_KEY, key)) return of(PAGE_TEXT[BREAKDOWN_KEY[key]!]);
  return /^\d{4}$/.test(key) ? yearLabel(key) : null;
}

/** A counter's date (§7 CounterRows): "as of 7 Nov 2026" and 「截至 2026 年 11 月 7 日」. */
export function counterAsOf(date: string): Bilingual {
  return { en: `as of ${shortDate(date)}`, zh: `截至 ${zhDate(date)}` };
}

/** A year's row of C and the baseline's totals: AI-role Landmarks (`ai`) among all Landmarks (`all`). */
export interface LandmarkTally {
  readonly ai: number;
  readonly all: number;
}

/**
 * C as counts (§5.5, §7): "5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019", never as a verdict. A tally of no Landmark reads
 * "no Landmarks in 2026 so far" or "no Landmarks in 2015 to 2019", and with neither, "no Landmarks in 2026 so far or in 2015 to 2019".
 * It ends without a full stop, to caption a bar.
 */
export function landmarkCompare(thisYear: LandmarkTally & { readonly year: number }, baseline: LandmarkTally): Bilingual {
  const year = yearLabel(thisYear.year).en;
  const none = thisYear.all === 0;
  const noneBefore = baseline.all === 0;
  if (none && noneBefore) return { en: `no Landmarks in ${year} so far or in 2015 to 2019`, zh: `${year} 年至今和 2015 至 2019 年都沒有里程碑發現` };
  const nowEn = none ? `no Landmarks in ${year} so far` : `${count(thisYear.ai)} of ${count(thisYear.all)} in ${year} so far`;
  const nowZh = none ? `${year} 年至今還沒有里程碑發現` : `${year} 年至今 ${count(thisYear.all)} 項中有 ${count(thisYear.ai)} 項`;
  const beforeEn = noneBefore ? "no Landmarks in 2015 to 2019" : `${count(baseline.ai)} of ${count(baseline.all)} in 2015 to 2019`;
  const beforeZh = noneBefore ? "2015 至 2019 年沒有里程碑發現" : `2015 至 2019 年為 ${count(baseline.all)} 項中有 ${count(baseline.ai)} 項`;
  return { en: `${nowEn}, against ${beforeEn}`, zh: `${nowZh}，${beforeZh}` };
}

/** D's counts (§5.6): the cases, and how many held, fell and are still open. */
export interface HoldTally {
  readonly cases: number;
  readonly held: number;
  readonly fell: number;
  readonly open: number;
}

/**
 * D's text summary for a screen reader (§7 Charts): "Of 23 AI claims first briefed at least 182 days ago, 15 held up, 3 fell and 5 are
 * still open." `afterDays` is `config/run.json` `pace.hold_after_days`. With no case it says so and what a case is.
 */
export function holdSummary(hold: HoldTally, afterDays: number): Bilingual {
  const days = count(afterDays);
  const ago = `${days} ${afterDays === 1 ? "day" : "days"} ago`;
  if (hold.cases === 0) {
    return {
      en: `No AI claims to judge yet. A case is a claim first briefed at least ${ago}.`,
      zh: `還沒有可判斷的 AI 說法。案例是指首次報導至少 ${days} 天的說法。`,
    };
  }
  const cases = count(hold.cases);
  return {
    en: `Of ${cases} AI ${hold.cases === 1 ? "claim" : "claims"} first briefed at least ${ago}, ${count(hold.held)} held up, `
      + `${count(hold.fell)} fell and ${count(hold.open)} ${hold.open === 1 ? "is" : "are"} still open.`,
    zh: `首次報導至少 ${days} 天的 ${cases} 項 AI 說法中，${count(hold.held)} 項經得起檢驗，${count(hold.fell)} 項經不起檢驗，`
      + `${count(hold.open)} 項尚未定論。`,
  };
}

// ── The finding page (§7 FindingPage) ──────────────────────────────────────────────────────────────

/**
 * Who recorded a rung history entry and on which edition's date (§7 FindingPage, How sure we are in full): "Recorded 9 Oct 2026 by Claude"
 * for the writing agent, "Recorded 9 Oct 2026 by script" for a change a script found (§5.8) and "Recorded 9 Oct 2026 in the Ledger" for
 * an entry the Ledger's seed wrote (§8.13). `recorded` is the entry's `recorded` date; throws on a date that does not exist and on a
 * `by` that is none of the four.
 */
export function rungRecorded(by: RungEntry["by"], recorded: string): Bilingual {
  const en = shortDate(recorded);
  const zh = zhDate(recorded);
  switch (by) {
    case "agent": return { en: `Recorded ${en} by Claude`, zh: `${zh}由 Claude 記錄` };
    case "script": return { en: `Recorded ${en} by script`, zh: `${zh}由程式記錄` };
    case "seed": return { en: `Recorded ${en} in the Ledger`, zh: `${zh}記錄於發現紀錄` };
    // The 2026 catch-up's own entries (SPEC §4.16): they read as the seed's do (R2 left that wording as it was, SPEC §7 FindingPage), so a page never throws on one.
    case "catch_up": return { en: `Recorded ${en} in the Ledger`, zh: `${zh}記錄於發現紀錄` };
    default: throw new RangeError(`Unknown rung entry source: ${String(by)}`);
  }
}

// ── The edition page (§7 BriefView) ────────────────────────────────────────────────────────────────

/**
 * A link's accessible name that names where it goes (§7 BriefView, the Lead's "↓" and "→" links): "Read: <title>" and 「閱讀：<title>」. The
 * title stays as written. Throws on a blank title.
 */
export function readTitle(title: string): Bilingual {
  const name = needText(title, "A title");
  return { en: `Read: ${name}`, zh: `閱讀：${name}` };
}

/** A brief's own source as the `[n]` link to the sources list names it (§7 BriefView): "Source 3" and 「來源 3」. `n` counts from 1. */
export function sourceNumber(n: number): Bilingual {
  return { en: `Source ${count(n)}`, zh: `來源 ${count(n)}` };
}

/**
 * A correction of a whole edition, as the corrections list names its target (§4.10, §7 BriefView): "Sunday 18 October 2026 edition" and
 * 「2026 年 10 月 18 日（週日）簡報」. Throws on a date that does not exist.
 */
export function editionTarget(date: string): Bilingual {
  const day = longDateText(date);
  return { en: `${day.en} edition`, zh: `${day.zh}簡報` };
}

// ── The frozen counter's line (§7 Charts) ──────────────────────────────────────────────────────────

/**
 * The frozen counter's dated line (§7 Charts, §5.7): "69 problems, as of 2026-06-30; its source is no longer updated" and
 * 「69 個問題，截至 2026-06-30；其資料來源已不再更新」. `value` is a stored count, `unit` the counter's own unit (config/counters.json)
 * and `asOf` the date of the figure, printed as stored (the spec quotes it that way). Throws on a count that is not a whole number
 * of 0 or more and on a blank date.
 */
export function frozenCounterLine(value: number, unit: Bilingual, asOf: string): Bilingual {
  const n = count(value);
  const date = needText(asOf, "A date");
  return {
    en: `${n} ${needText(unit.en, "A unit")}, as of ${date}; its source is no longer updated`,
    zh: `${n} ${needText(unit.zh, "A unit")}，截至 ${date}；其資料來源已不再更新`,
  };
}

// ── The Glossary, what fell, Methodology and About (§6) ──────────────────────────────────────────

/** A date as a row or a list prints it: "7 Nov 2026" and 「2026 年 11 月 7 日」. Throws on a date that does not exist. */
export function shortDateText(date: string): Bilingual {
  return { en: shortDate(date), zh: zhDate(date) };
}

/** What a page of what fell prints beside the rung it holds (§6): "since 7 Nov 2026" and 「自 2026 年 11 月 7 日起」, the date of the entry that put it there. */
export function fellSince(date: string): Bilingual {
  return { en: `since ${shortDate(date)}`, zh: `自 ${zhDate(date)}起` };
}

/**
 * "13 weeks", "1 week" and 「13 週」: a length in whole weeks, as the Methodology prose and the charts' summaries write one. Throws on a number that
 * is not a whole number of 0 or more.
 */
export function weeksText(n: number): Bilingual {
  return { en: `${count(n)} ${n === 1 ? "week" : "weeks"}`, zh: `${count(n)} 週` };
}

/**
 * How the Pace sentence's windows are set (§5.3, Methodology): the latest `windowWeeks` weeks against 2015 to 2019 and against the same weeks
 * a year earlier, and the newest `provisionalWeeks` weeks charted but never used. Both lengths are `config/run.json` `pace`'s.
 */
export function paceWindows(windowWeeks: number, provisionalWeeks: number): Bilingual {
  const window = weeksText(windowWeeks);
  const provisional = weeksText(provisionalWeeks);
  return {
    en: `The Pace sentence compares the latest ${window.en} with 2015 to 2019, before AI methods were widely used in research, and with the same ${window.en} a year earlier. `
      + `The newest ${provisional.en} ${provisionalWeeks === 1 ? "is" : "are"} provisional because OpenAlex is still adding papers to ${provisionalWeeks === 1 ? "it" : "them"}: ${provisionalWeeks === 1 ? "it is" : "they are"} charted and marked, and never used in the sentence.`,
    zh: `進度句比較最近 ${window.zh}與 2015 至 2019 年（AI 方法尚未廣泛用於研究之前），也比較一年前的同樣 ${window.zh}。`
      + `最新的 ${provisional.zh}屬於暫定，因為 OpenAlex 仍在補入論文：這幾週會畫在圖上並標示，但不用於進度句。`,
  };
}

/**
 * How a verdict is reached (§5.3, Methodology): higher or lower only when the 80% interval for the difference lies wholly on one side of 0 and
 * the share is `minRatio` times the baseline's (or its baseline divided by `minRatio`), and too few to judge below `minCases` papers naming AI.
 * `minCases` and `minRatio` are `config/run.json` `pace`'s; throws on a ratio that is not above 1.
 */
export function paceVerdicts(minCases: number, minRatio: number): Bilingual {
  if (!Number.isFinite(minRatio) || minRatio <= 1) throw new RangeError(`A minimum ratio is a number above 1, got ${minRatio}`);
  const ratio = String(minRatio);
  const cases = count(minCases);
  return {
    en: `A change is called higher only when the 80% interval for the difference lies wholly above 0 and the share is at least ${ratio} times the baseline's, `
      + `and lower only when it lies wholly below 0 and the share is at most the baseline's divided by ${ratio}. Anything else is no clear change. `
      + `With fewer than ${cases} papers naming AI in the window, the Pace says there are too few to judge.`,
    zh: `只有在差距的 80% 區間完全高於 0，且這個比例至少是基準的 ${ratio} 倍時，才稱為較高；`
      + `只有在區間完全低於 0，且這個比例至多是基準除以 ${ratio} 時，才稱為較低。其他情形都是沒有明顯變化。`
      + `視窗內提到 AI 的論文少於 ${cases} 篇時，進度會說明案例太少，無法判斷。`,
  };
}

/**
 * The journals A counts, named plainly (§6 `/methodology`, §4.11): `counted` leading journals compared, and the `left` others that the tracker
 * follows left out, with why (nothing about the others when none is left out). Throws on a count that is not a whole number of 0 or more.
 */
export function journalsCounted(counted: number, left: number): Bilingual {
  const c = count(counted);
  const l = count(left);
  const compared = {
    en: `A compares ${c} leading ${counted === 1 ? "journal" : "journals"}.`,
    zh: `A 比較 ${c} 種主要期刊。`,
  };
  if (left === 0) return compared;
  const why = {
    en: `lack abstracts in OpenAlex before 2021, which A needs for 2015 to 2019, or have too few papers with abstracts in some years.`,
    zh: `在 OpenAlex 中，2021 年以前缺少摘要，而 A 需要 2015 至 2019 年的摘要；或是某些年份附有摘要的論文太少。`,
  };
  if (left === 1) {
    return {
      en: `${compared.en} The other journal that the tracker follows is left out of A: it lacks abstracts in OpenAlex before 2021, which A needs for 2015 to 2019, or has too few papers with abstracts in some years.`,
      zh: `${compared.zh}本站追蹤的另外一種期刊不納入 A：它${why.zh}`,
    };
  }
  return {
    en: `${compared.en} The other ${l} that the tracker follows are left out of A: Nature, Cell, The Lancet and others ${why.en}`,
    zh: `${compared.zh}本站追蹤的另外 ${l} 種期刊不納入 A：Nature、Cell、The Lancet 等${why.zh}`,
  };
}

/** The groups of the primary-source allowlist that Methodology counts (`config/source-tiers.json`, §4.11). */
export type AllowlistGroup = "publishers" | "registries" | "resolvers" | "reactions";

const ALLOWLIST_LABEL: Readonly<Record<AllowlistGroup, Bilingual>> = {
  publishers: { en: "Publishers", zh: "出版機構" },
  registries: { en: "Registries", zh: "登錄平台" },
  resolvers: { en: "Identifier resolvers", zh: "識別碼解析服務" },
  reactions: { en: "Expert-reaction sources", zh: "專家評論來源" },
};

/** A group of the allowlist with its size (§6 `/methodology`): "Publishers (41)" and 「出版機構（41）」. */
export function allowlistGroup(group: AllowlistGroup, n: number): Bilingual {
  const label = ALLOWLIST_LABEL[group];
  return { en: `${label.en} (${count(n)})`, zh: `${label.zh}（${count(n)}）` };
}

/**
 * The line above the feed table (§6 `/methodology`): the last feed check of each of the `days` most recent days that have a status file, from
 * `from` to `to` (their dates). Throws on a date that does not exist.
 */
export function feedsNote(days: number, from: string, to: string): Bilingual {
  const n = count(days);
  return {
    en: `Each feed the tracker reads, from its last check on each of the ${n} most recent days with a status file (${shortDate(from)} to ${shortDate(to)}).`,
    zh: `本站讀取的每個資料來源，取自最近 ${n} 天中有狀態檔的每一天的最後一次檢查（${zhDate(from)}至 ${zhDate(to)}）。`,
  };
}

/** A feed's good days (§6 `/methodology`): "11 of 14 days ok" and 「14 天中有 11 天正常」. */
export function feedDaysOk(ok: number, days: number): Bilingual {
  return { en: `${count(ok)} of ${count(days)} days ok`, zh: `${count(days)} 天中有 ${count(ok)} 天正常` };
}

/** The note under the feed table while fewer than `days` days of status exist: "Fewer than 14 days of status so far." */
export function fewerStatusDays(days: number): Bilingual {
  const n = count(days);
  return { en: `Fewer than ${n} days of status so far.`, zh: `目前不到 ${n} 天的狀態紀錄。` };
}

const FEED_STATUS_KEY = {
  ok: "feeds.ok",
  stale: "feeds.stale",
  failed: "feeds.failed",
  skipped: "feeds.skipped",
  not_run: "feeds.notRun",
} as const satisfies Record<FeedStatus | "not_run", PageTextKey>;

/** A feed's status as the table prints it (`ok`, `stale`, `failed`, `skipped`, and `not_run` for a day whose run listed no feed). */
export function feedStatusLabel(status: FeedStatus | "not_run"): Bilingual {
  return of(PAGE_TEXT[FEED_STATUS_KEY[status]]);
}

/**
 * A reader report's dates on About (§6 `/about`): "Received 6 Nov 2026" while it is open, and "Received 6 Nov 2026, decided 7 Nov 2026" once
 * `resolvedOn` (the date it was decided) is set. Throws on a date that does not exist.
 */
export function reportDates(received: string, resolvedOn: string | null): Bilingual {
  if (resolvedOn === null) return { en: `Received ${shortDate(received)}`, zh: `${zhDate(received)}收到` };
  return { en: `Received ${shortDate(received)}, decided ${shortDate(resolvedOn)}`, zh: `${zhDate(received)}收到，${zhDate(resolvedOn)}處理` };
}

// ── The feed (§6 `/feed.xml`) ──────────────────────────────────────────────────────────────────────

/**
 * An edition's title in the RSS feed (§6 `/feed.xml`): its long date, and for an edition that is not a full one the kind after it:
 * "Sunday 18 October 2026", "Thursday 15 October 2026 · Data-only" (「2026 年 10 月 15 日（週四），僅數據版」). An edition's own page is titled by
 * the date alone (§6 Metadata). Throws on a date that does not exist.
 */
export function feedItemTitle(date: string, edition: Edition): Bilingual {
  const day = longDateText(date);
  if (edition === "full") return { en: day.en, zh: day.zh };
  const kind = EDITION_INFO[edition];
  return { en: `${day.en} · ${kind.en}`, zh: `${day.zh}，${kind.zh}` };
}

// ── The front page, issues and Learn (R2, SPEC §7 "Builders") ───────────────────────────────────

/** What `frontSpan()` and `quietWeek()` read of a `FrontWeek` (lib/site-data.ts): its kind, its two dates and the issue that anchors an `open` or `issue` week. */
export interface WeekLike {
  readonly kind: "open" | "issue" | "days";
  readonly from: IsoDate;
  readonly to: IsoDate;
  readonly issue: { readonly date: IsoDate } | null;
}

/** What the issue builders read of an `Issue` (lib/schema/issue.ts). */
export interface IssueLike {
  readonly format: IssueFormat;
  readonly id: string;
  readonly date: IsoDate;
  readonly covers: { readonly from: IsoDate; readonly to: IsoDate };
}

/** The date of the issue that anchors an `open` or `issue` week; throws when the week has none, since those kinds always have one. */
function anchorDate(week: WeekLike): IsoDate {
  if (week.issue === null) throw new RangeError(`A week of kind "${week.kind}" has an issue`);
  return week.issue.date;
}

/**
 * The span line under the front page's heading (§7 "The week"): "Since the issue of Saturday 12 December 2026" for an `open` week,
 * "The week of the issue of Saturday 12 December 2026" for an `issue` week and "The 7 days to Tuesday 15 December 2026" for a `days` week.
 */
export function frontSpan(week: WeekLike): Bilingual {
  if (week.kind === "days") {
    const to = longDateText(week.to);
    return { en: `The 7 days to ${to.en}`, zh: `截至 ${to.zh}的 7 天` };
  }
  const day = longDateText(anchorDate(week));
  return week.kind === "open"
    ? { en: `Since the issue of ${day.en}`, zh: `自 ${day.zh}那期專刊起` }
    : { en: `The week of the issue of ${day.en}`, zh: `${day.zh}那期專刊所報導的一週` };
}

/** What the quiet line says of the status files (`screenedThisWeek()` of lib/site-data.ts): the ranked sum, null when no file holds one, and how many files. */
export interface ScreenedLike {
  readonly ranked: number | null;
  readonly mornings: number;
}

/**
 * The quiet week's line (§7 "FrontPage and the front blocks"): "Nothing at Notable or above has been filed since the issue of 12 Dec." (`open`; "was filed in the week
 * of the issue of 12 Dec." for `issue`, "has been filed in the 7 days to 15 Dec." for `days`), then, when `ranked` is not null, "Over 4 mornings the
 * run ranked 780 candidates; a candidate can be ranked on more than one morning." The sum counts a candidate once for each morning it was ranked, so the
 * sentence says so.
 */
export function quietWeek(week: WeekLike, screened: ScreenedLike): Bilingual {
  const notable = SIGNIFICANCE_INFO.notable;
  const first: Bilingual = week.kind === "days"
    ? {
      en: `Nothing at ${notable.en} or above has been filed in the 7 days to ${dayMonth(week.to)}.`,
      zh: `最近 7 天（至 ${zhDayMonth(week.to)}）沒有任何歸檔的發現達到「${notable.zh}」或更高等級。`,
    }
    : week.kind === "open"
      ? {
        en: `Nothing at ${notable.en} or above has been filed since the issue of ${dayMonth(anchorDate(week))}.`,
        zh: `自 ${zhDayMonth(anchorDate(week))}那期專刊以來，沒有任何歸檔的發現達到「${notable.zh}」或更高等級。`,
      }
      : {
        en: `Nothing at ${notable.en} or above was filed in the week of the issue of ${dayMonth(anchorDate(week))}.`,
        zh: `${zhDayMonth(anchorDate(week))}那期專刊所報導的一週內，沒有任何歸檔的發現達到「${notable.zh}」或更高等級。`,
      };
  if (screened.ranked === null) return first;
  const mornings = count(screened.mornings);
  const ranked = count(screened.ranked);
  return {
    en: `${first.en} Over ${mornings} ${screened.mornings === 1 ? "morning" : "mornings"} the run ranked ${ranked} ${screened.ranked === 1 ? "candidate" : "candidates"}; a candidate can be ranked on more than one morning.`,
    zh: `${first.zh}這 ${mornings} 個早晨共對 ${ranked} 個候選項目排序；同一個候選項目可能在不止一個早晨被排序。`,
  };
}

/** `specialIssueTitle()`'s pattern: a year, then "so-far". */
const SO_FAR = /^(\d{4})-so-far$/;

/**
 * A special issue's title (§7 "Builders"): "2026 so far" for an id `<yyyy>-so-far`. Another special id needs its own title in the PR that adds it, so
 * this throws on one (a test fails on a loaded special id it cannot title).
 */
export function specialIssueTitle(id: string): Bilingual {
  const year = SO_FAR.exec(id)?.[1];
  if (year === undefined) throw new RangeError(`No title for the special issue ${JSON.stringify(id)}: add one to specialIssueTitle()`);
  return { en: `${year} so far`, zh: `${year} 年至今` };
}

/** An issue's title (§7 "Builders"): "Issue of Saturday 12 December 2026" for a weekly issue, `specialIssueTitle()` for a special one. */
export function issueTitle(issue: Pick<IssueLike, "format" | "id" | "date">): Bilingual {
  if (issue.format === "special") return specialIssueTitle(issue.id);
  const day = longDateText(issue.date);
  return { en: `Issue of ${day.en}`, zh: `${day.zh}專刊` };
}

const ZH_WEEKDAY_NAME = (date: string): string => `（週${ZH_WEEKDAY[weekday(date)]}）`;

/** "Saturday 5 to Friday 11 December 2026", "Saturday 28 November to Friday 4 December 2026", or across a year, each day in full; without weekdays the same forms. */
function spanEn(from: IsoDate, to: IsoDate, weekdays: boolean): string {
  const [fw, fd, fm, fy] = longDate(from).split(" ") as [string, string, string, string];
  const [tw, td, tm, ty] = longDate(to).split(" ") as [string, string, string, string];
  const f = (w: string, rest: string) => (weekdays ? `${w} ${rest}` : rest);
  if (fy !== ty) return `${f(fw, `${fd} ${fm} ${fy}`)} to ${f(tw, `${td} ${tm} ${ty}`)}`;
  if (fm === tm) return `${f(fw, fd)} to ${f(tw, `${td} ${tm} ${ty}`)}`;
  return `${f(fw, `${fd} ${fm}`)} to ${f(tw, `${td} ${tm} ${ty}`)}`;
}

/** The Chinese twin of `spanEn()`: the first day in full, the last by its month and day unless the year differs. */
function spanZh(from: IsoDate, to: IsoDate, weekdays: boolean): string {
  const day = (date: string, full: boolean) => `${full ? zhDate(date) : zhDayMonth(date)}${weekdays ? ZH_WEEKDAY_NAME(date) : ""}`;
  return `${day(from, true)}至 ${day(to, from.slice(0, 4) !== to.slice(0, 4))}`;
}

/**
 * The span an issue covers, long form (§7 "Builders"): "News of Saturday 5 to Friday 11 December 2026" for a weekly issue, which names the days before
 * `covers.from` and `covers.to`, since each run reads the day before its date (§4.16); "Results of 1 January to 7 December 2026" for a special issue,
 * `covers` as stored.
 */
export function issueCovers(issue: Pick<IssueLike, "format" | "covers">): Bilingual {
  if (issue.format === "special") {
    return { en: `Results of ${spanEn(issue.covers.from, issue.covers.to, false)}`, zh: `${spanZh(issue.covers.from, issue.covers.to, false)}的成果` };
  }
  const from = addDays(issue.covers.from, -1);
  const to = addDays(issue.covers.to, -1);
  return { en: `News of ${spanEn(from, to, true)}`, zh: `${spanZh(from, to, true)}的消息` };
}

/**
 * The same two days as `issueCovers()` names, short, for the chat edition's header (§8.8, "Saturday: the weekly issue as the chat edition"): "5 Dec to 11 Dec 2026" for a weekly issue, "1 Jan to 7 Dec 2026"
 * for a special one; both years are written when they differ.
 */
export function issueCoversShort(issue: Pick<IssueLike, "format" | "covers">): Bilingual {
  const weekly = issue.format === "weekly";
  const from = weekly ? addDays(issue.covers.from, -1) : issue.covers.from;
  const to = weekly ? addDays(issue.covers.to, -1) : issue.covers.to;
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return {
    en: `${sameYear ? dayMonth(from) : shortDate(from)} to ${shortDate(to)}`,
    zh: `${zhDate(from)}至 ${sameYear ? zhDayMonth(to) : zhDate(to)}`,
  };
}

/** A finding's first record in an issue's development of a special issue (§7 "Builders"): "First record 14 Mar 2026". */
export function firstRecord(date: IsoDate): Bilingual {
  return { en: `First record ${shortDate(date)}`, zh: `首次紀錄：${zhDate(date)}` };
}

/**
 * A Learn piece's dates (§7 "LearnPage and the Learn pages"): "Published 12 Dec 2026 · First used in the issue of 19 Dec 2026", or "Published 12 Dec 2026 · Not yet in an
 * issue" while `firstUsed` is null (the date of the first issue whose `learn` names the piece).
 */
export function learnDates(published: IsoDate, firstUsed: IsoDate | null): Bilingual {
  const unused = PAGE_TEXT["learn.unused"];
  return firstUsed === null
    ? { en: `Published ${shortDate(published)} · ${unused.en}`, zh: `發布於 ${zhDate(published)} · ${unused.zh}` }
    : { en: `Published ${shortDate(published)} · First used in the issue of ${shortDate(firstUsed)}`, zh: `發布於 ${zhDate(published)} · 首次用於 ${zhDate(firstUsed)}的專刊` };
}

/** How long a big claim has waited (§7 "Builders"): "Waiting since 3 Oct 2026", from its `first_published`. */
export function waitingSince(date: IsoDate): Bilingual {
  return { en: `Waiting since ${shortDate(date)}`, zh: `自 ${zhDate(date)}起等待查證` };
}

/** What a list says of the rows it cut off (§7 "Builders"): "and 3 more". */
export function andMore(n: number): Bilingual {
  return { en: `and ${count(n)} more`, zh: `另有 ${count(n)} 項` };
}

/** A catch-up finding's line (§7 "FindingPage", Three lines that R2 adds to a finding): "Catch-up: reported on 20 Dec 2026, first record 14 Mar 2026". `reported` is the special issue's date, `first` the finding's `first_published`. */
export function catchUpLine(reported: IsoDate, first: IsoDate): Bilingual {
  return {
    en: `Catch-up: reported on ${shortDate(reported)}, first record ${shortDate(first)}`,
    zh: `補登：於 ${zhDate(reported)}報導，首次紀錄為 ${zhDate(first)}`,
  };
}

/** The feed's title for a day file with a Breaking finding (§6 "The feed"): "Breaking: <the finding's title>". The title stays as written; throws on a blank one. */
export function feedBreakingTitle(title: string): Bilingual {
  const name = needText(title, "A title");
  return { en: `${PAGE_TEXT["front.breaking"].en}: ${name}`, zh: `${PAGE_TEXT["front.breaking"].zh}：${name}` };
}

/** The feed's title for a day file that filed findings (§6 "The feed"): "Filed 2 findings: Tuesday 15 December 2026" ("1 finding" for one). */
export function feedDayTitle(date: IsoDate, n: number): Bilingual {
  const day = longDateText(date);
  const filed = findingCount(n);
  return { en: `Filed ${filed.en}: ${day.en}`, zh: `歸檔 ${filed.zh}：${day.zh}` };
}

// ── The rules date and check speed (R2, SPEC §7 Page text) ────────────────────────────────────────────────

/**
 * The note that the rules widened (§7 "Charts"): "Rules widened on 21 Dec 2026: since then a result can reach Checked through any of five
 * public outside checks, not mostly peer review." `date` is a metrics file's `rules_v05_from`.
 */
export function rulesWidened(date: IsoDate): Bilingual {
  return {
    en: `Rules widened on ${shortDate(date)}: since then a result can reach Checked through any of five public outside checks, not mostly peer review.`,
    zh: `規則於 ${zhDate(date)}放寬：自此，一項成果可以透過五種公開的外部查核中的任何一種達到「${CHECKED.zh}」，不再主要依賴同儕審查。`,
  };
}

/** The three keys whose text carries the date the rules widened, as the token `<date>` (§7 Page text). */
export const RULES_DATED_KEYS = ["charts.landmarksOldBar", "methodology.checkSpeed", "methodology.rulesWidened"] as const satisfies readonly PageTextKey[];
export type RulesDatedKey = (typeof RULES_DATED_KEYS)[number];

/**
 * A dated key's text with its `<date>` token replaced by `date` as `shortDate()` writes it ("21 Dec 2026") and 「2026 年 12 月 21 日」: C's old-bar
 * sentence, Methodology's check speed paragraph and its rules-widened paragraph (§7 Page text). `date` is the metrics file's `rules_v05_from`, never a
 * value written into a page.
 */
export function rulesDated(key: RulesDatedKey, date: IsoDate): Bilingual {
  if (!(RULES_DATED_KEYS as readonly string[]).includes(key)) throw new RangeError(`Not a dated key: ${String(key)}`);
  const text = PAGE_TEXT[key];
  return { en: text.en.replaceAll("<date>", shortDate(date)), zh: text.zh.replaceAll("<date>", zhDate(date)) };
}

/** What `checkSpeedLine()` reads of a `SpeedCell` (lib/schema/metrics.ts). */
export interface SpeedCellLike {
  readonly cases: number;
  readonly median_days: number | null;
  readonly too_few: boolean;
}

/**
 * Check speed's line (§7 "Page text", "checkSpeedLine"), from the `overall` cell: "Check speed: a median of 12 days from a result's first public record to its first
 * outside check, over 14 results in the past year." then, when `atFirst` is above 0, "3 of them were already checked when first public." and, when
 * `waiting` is above 0, "2 claims from the past year are still waiting for a check." A cell that is too few reads "Check speed: too few to judge yet, with 3
 * results checked since 21 Dec 2026." ("no results" for 0; `since` is the later of the window's `from` and `rules_v05_from`), then the waiting sentence.
 * Singular forms for 1. A result checked when first public counts as 0 days and stay in the median, so no text here says they are left out.
 */
export function checkSpeedLine(cell: SpeedCellLike, waiting: number, atFirst: number, since: IsoDate): Bilingual {
  const n = count(cell.cases);
  const results = `${n} ${cell.cases === 1 ? "result" : "results"}`;
  const wait: Bilingual = waiting > 0
    ? {
      en: ` ${count(waiting)} ${waiting === 1 ? "claim" : "claims"} from the past year ${waiting === 1 ? "is" : "are"} still waiting for a check.`,
      zh: `過去一年有 ${count(waiting)} 項說法仍在等待查核。`,
    }
    : { en: "", zh: "" };
  if (cell.too_few) {
    return {
      en: `Check speed: too few to judge yet, with ${cell.cases === 0 ? "no results" : results} checked since ${shortDate(since)}.${wait.en}`,
      zh: `查核速度：案例太少，尚無法判斷；自 ${zhDate(since)}起，${cell.cases === 0 ? "還沒有已查核的成果" : `已查核的成果有 ${n} 項`}。${wait.zh}`,
    };
  }
  if (cell.median_days === null) throw new RangeError("A cell that is not too few has a median");
  const days = count(cell.median_days);
  const first: Bilingual = atFirst > 0
    ? {
      en: ` ${count(atFirst)} of them ${atFirst === 1 ? "was" : "were"} already checked when first public.`,
      zh: `其中 ${count(atFirst)} 項在首次公開時就已查核。`,
    }
    : { en: "", zh: "" };
  return {
    en: `Check speed: a median of ${days} ${cell.median_days === 1 ? "day" : "days"} from a result's first public record to its first outside check, over ${results} in the past year.${first.en}${wait.en}`,
    zh: `查核速度：過去一年有 ${n} 項成果，從首次公開紀錄到首次外部查核的中位數為 ${days} 天。${first.zh}${wait.zh}`,
  };
}
