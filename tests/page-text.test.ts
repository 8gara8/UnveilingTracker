// lib/page-text.ts (SPEC §6 Routes, §7 Components, §4.12): every fixed string of the site in both languages, keyed, and the strings
// that carry a value as functions. The table is pinned here row by row, so a changed string shows in review; the rest checks what
// the spec requires of it: both languages for every key, the English dash rule (NO_EM_DASH), the Chinese checks of lib/zh.ts over
// every Chinese string (ZH_NO_DASH, ZH_TRADITIONAL, ZH_AVOID, SPEC §0.4 row 84, and ZH_PARITY and ZH_TERMS besides), STYLE-ZH.md's
// spacing and punctuation, the strings the spec quotes (read back from SPEC.md, so the spec and the code cannot drift apart,
// AGENTS.md rule 6), and every function with example arguments in both languages. New for this project; Cyber's tests/page-text.test.ts
// checks the counted text of its own pages, which this project's lib/page-text.ts does not hold (docs/PROVENANCE.md).
//
// P4's keys and builders (SPEC section 10 P4) are pinned in PINNED below, one `sample()` call for each builder follows the older samples,
// and the checks of each group of components are the describe blocks at the end of the file.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, expectTypeOf, it } from "vitest";
import { loadConfig, type LoadedConfig } from "@/lib/config";
import { hrefFor, LANGS, type Bilingual, type L10n } from "@/lib/i18n";
import {
  allowlistGroup, andMore, argumentBy, breakdownLabel, catchUpLine, checkSpeedLine, claimedBy, correctionWord, counterAsOf, editionLabel, editionTarget,
  editionTime, editionsLine, facetHeading, feedBreakingTitle, feedDayTitle, feedDaysOk, feedItemTitle, feedsNote, feedStatusLabel, fellSince,
  fewerStatusDays, fieldCount, figureCaption, findingCount, firstRecord, frontSpan, frozenCounterLine, holdSummary, issueCovers, issueCoversShort,
  issueTitle, journalsCounted, ladderName, landmarkCompare, lastUpdated, learnDates, ledgerLine, longDateText, MAIN_TABS, metaDescription,
  noEditionYet, PAGE_TEXT, PAGE_TEXT_KEYS, pageText, pageTitle, paceVerdicts, paceWindows, quietWeek, reactionLine, readTitle, reportDates, reportStatus,
  RULES_DATED_KEYS, rulesDated, rulesWidened, rungChange, rungRecorded, shortDateText, SIBLING_TABS, significanceChip, sourceNumber, sourcesSummary,
  specialIssueTitle, staleBanner, waitingSince, whyToday, yearLabel,
  type AllowlistGroup, type Facet, type PageTextKey, type WeekLike, weeksText,
} from "@/lib/page-text";
import { WHY_TODAY } from "@/lib/schema/brief";
import { FIGURE_LICENCES } from "@/lib/schema/common";
import { CORRECTION_TYPES, REPORT_STATUS } from "@/lib/schema/misc";
import { FEED_STATUS } from "@/lib/schema/status";
import {
  AI_ROLE_INFO, ALL_RUNGS, EDITIONS, EDITION_INFO, ENGLISH_ONLY_LABEL, FIELD_INFO, FORMAT_INFO, RUNGS, RUNG_INFO, RUNG_ROUTES, RUNG_ROUTE_INFO, SIGNIFICANCE,
  SIGNIFICANCE_INFO,
} from "@/lib/vocab";
import { avoidHits, dashHits, fixedMissing, parityProblems, traditionalHits, urlsIn } from "@/lib/zh";

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");
const CONFIG: LoadedConfig = loadConfig(path.join(ROOT, "config"));
const RUN = JSON.parse(read("config/run.json")) as { site: { name: string; tagline: L10n }; siblings: Record<string, string>; schedule: { stale_after: string } };
/** SPEC.md with each run of white space as one space, so a quote that the spec wraps over two lines is found. */
const SPEC = read("SPEC.md").replace(/\s+/g, " ");
const SOURCE = read("lib/page-text.ts");
const THIS_FILE = read("tests/page-text.test.ts");

// Dashes and curly quotes are built from code points, so that this file holds none itself (NO_EM_DASH).
const chr = (...cps: number[]): string => String.fromCodePoint(...cps);
const EM = chr(0x2014);
const EN = chr(0x2013);
const CURLY_QUOTE = new RegExp(`[${chr(0x2018)}${chr(0x2019)}${chr(0x201c)}${chr(0x201d)}]`);

// ── The table, pinned ────────────────────────────────────────────────────────────────────────────

const PINNED: Record<string, readonly [en: string, zh: string]> = {
  "nav.today": ["This week", "本週"],
  "nav.issues": ["Issues", "專刊"],
  "nav.learn": ["Learn", "學習"],
  "nav.ledger": ["Ledger", "發現紀錄"],
  "nav.trends": ["Trends", "趨勢"],
  "nav.glossary": ["Glossary", "名詞解釋"],
  "nav.didntHoldUp": ["What didn't hold up", "經不起檢驗的發現"],
  "nav.archive": ["Archive", "往期簡報"],
  "nav.methodology": ["Methodology", "方法說明"],
  "nav.about": ["About", "關於本站"],
  "nav.main": ["Main", "主要選單"],
  "nav.trackers": ["Trackers", "追蹤站"],
  "nav.language": ["Language", "語言"],
  "nav.skip": ["Skip to the main content", "跳到主要內容"],
  "siblings.me": ["ME", "ME"],
  "siblings.europe": ["Europe", "Europe"],
  "siblings.cyber": ["Cyber", "Cyber"],
  "siblings.unveiling": ["Unveiling", "Unveiling"],
  "footer.written": ["Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by scripts.", "每天早上由 Anthropic 的 AI Claude 撰寫，未經人工審核。數字由程式計算。"],
  "footer.credits": ["Data credits", "資料來源與致謝"],
  "footer.repo": ["Code and data on GitHub", "GitHub 上的程式碼與資料"],
  "footer.rss": ["RSS", "RSS"],
  "banner.sample": ["Preview data, not the published brief", "預覽資料，並非正式發布的簡報"],
  "empty.ledger": ["No findings yet.", "目前還沒有任何發現。"],
  "empty.trends": ["The Pace history is not available yet.", "進度的歷史資料目前還無法取得。"],
  "empty.glossary": ["No terms yet.", "目前還沒有任何名詞。"],
  "empty.didntHoldUp": ["Nothing has fallen yet.", "目前還沒有任何發現經不起檢驗。"],
  "empty.archive": ["No editions yet.", "目前還沒有任何一期簡報。"],
  "notFound.title": ["Not found", "找不到頁面"],
  "notFound.body": ["There is no page here.", "這裡沒有這個頁面。"],
  "notFound.link": ["Browse the archive", "瀏覽往期簡報"],
  "brief.lead": ["Lead", "導言"],
  "brief.story": ["Story of the day", "今日焦點"],
  "brief.more": ["More", "更多發現"],
  "brief.climbedOrFell": ["Climbed or fell", "層級升降"],
  "brief.ideas": ["Ideas and debate", "想法與討論"],
  "brief.also": ["Also noted", "另外值得一提"],
  "brief.deepDive": ["Sunday deep dive", "週日深度報導"],
  "brief.review": ["Week in review", "一週回顧"],
  "brief.corrections": ["Corrections", "更正"],
  "brief.sources": ["Sources", "來源"],
  "brief.otherEditions": ["Other editions", "其他期別"],
  "brief.newer": ["Newer edition", "較新的一期"],
  "brief.older": ["Older edition", "較舊的一期"],
  "review.bigPicture": ["The big picture", "整體概況"],
  "review.remarkable": ["Most remarkable", "本週最引人注目"],
  "review.charts": ["The charts", "圖表"],
  "review.fieldCounts": ["Findings by field", "各領域的發現數"],
  "review.countedNote": ["Reported: first briefed this week. Counted: not a setback, and now Checked or higher.", "報導：本週首次刊出。計入：不屬於挫折，且目前已達「已查核」或更高層級。"],
  "review.fell": ["What didn't hold up this week", "本週經不起檢驗的發現"],
  "review.against": ["Strongest evidence against", "最有力的反面證據"],
  "finding.readFull": ["Read the full explainer", "閱讀完整解說"],
  "finding.back": ["Back with new facts", "有新進展，再度報導"],
  "finding.report": ["Report an error (opens GitHub, needs a free GitHub account)", "回報錯誤（會開啟 GitHub，需要免費的 GitHub 帳號）"],
  "finding.howSureFull": ["How sure we are, in full", "我們有多確定：完整說明"],
  "finding.ladderHistory": ["Verification history", "查證歷程"],
  "finding.aiEvidence": ["What shows the AI role", "AI 角色的依據"],
  "finding.fromClaimant": ["From the maker or a lab that benefits", "出自開發者或從中受益的實驗室"],
  "finding.reactions": ["Reactions", "學者回應"],
  "finding.sinceThen": ["Since then", "後續進展"],
  "finding.corrections": ["Corrections", "更正"],
  "finding.reports": ["Reports", "讀者回報"],
  "finding.terms": ["Terms", "名詞"],
  "finding.related": ["Related findings", "相關發現"],
  "finding.who": ["Who did the work", "誰做了這項研究"],
  "finding.briefs": ["Reported in these editions", "報導過這項發現的簡報"],
  "finding.share": ["Share link", "分享連結"],
  "figure.credit": ["Credit", "圖片出處"],
  "figure.licence": ["Licence", "授權"],
  "licence.ccBy4": ["CC BY 4.0", "CC BY 4.0"],
  "licence.ccBySa4": ["CC BY-SA 4.0", "CC BY-SA 4.0"],
  "licence.cc0": ["CC0 1.0", "CC0 1.0"],
  "licence.publicDomain": ["Public domain", "公有領域"],
  "ideas.unscored": ["Unscored: arguments, not findings", "未評級：是論點，不是發現"],
  "change.byScript": ["(script)", "（程式判定）"],
  "deepdive.whyLabel": ["Why today", "為什麼選在今天"],
  "deepdive.why.news": ["New this week", "本週新進展"],
  "deepdive.why.anniversary": ["Anniversary", "週年紀念"],
  "deepdive.why.rotation": ["From the Ledger", "取自發現紀錄"],
  "ledger.browse": ["Browse by", "瀏覽方式"],
  "ledger.all": ["All findings", "全部發現"],
  "facet.field": ["Field", "領域"],
  "facet.rung": ["Rung", "層級"],
  "facet.role": ["AI role", "AI 角色"],
  "facet.year": ["Year", "年份"],
  "fell.intro": ["Findings now Disputed or Retracted, newest change first.", "目前被列為「有爭議」或「已撤稿」的發現，最新變動排在最前面。"],
  "fell.happened": ["What happened", "發生了什麼事"],
  "charts.a": ["AI in leading journals", "主要期刊中的 AI"],
  "charts.b": ["All papers: adoption, not discovery", "所有論文：衡量的是採用程度，不是發現"],
  "charts.c": ["AI's share of the Landmarks", "里程碑發現中的 AI 比例"],
  "charts.d": ["The Hold rate", "經得起檢驗的比率"],
  "charts.counters": ["Counters", "累計數字"],
  "charts.baseline": ["Pre-AI baseline: 2015 to 2019", "AI 出現前的基準：2015 至 2019 年"],
  "charts.provisional": ["provisional", "暫定"],
  "charts.provisionalNote": ["Provisional weeks: OpenAlex is still adding papers to them.", "暫定週：OpenAlex 仍在補入這幾週的論文。"],
  "charts.monthly": ["Monthly", "按月"],
  "charts.noPapers": ["no papers", "沒有論文"],
  "charts.tooFew": ["too few to judge yet", "案例太少，尚無法判斷"],
  "charts.withAi": ["With an AI role", "有 AI 角色"],
  "charts.withoutAi": ["Without an AI role", "無 AI 角色"],
  "charts.held": ["Held up", "經得起檢驗"],
  "charts.fell": ["Fell", "經不起檢驗"],
  "charts.open": ["Still open", "尚未定論"],
  "counters.source": ["Source", "來源"],
  "counters.stale": ["Showing the last reading", "顯示上一次的讀數"],
  "counters.missing": ["No reading yet", "尚無讀數"],
  "counters.phase1": ["Phase 1", "臨床第 1 期"],
  "counters.phase2": ["Phase 2", "臨床第 2 期"],
  "counters.phase3": ["Phase 3", "臨床第 3 期"],
  "counters.approved": ["Approved", "已核准"],
  "counters.total": ["Total", "總計"],
  "glossary.firstUsed": ["First used in", "首次出現於"],
  "methodology.written": ["How the brief is written", "簡報的寫作規則"],
  "methodology.pace": ["How the Pace is measured", "進度的計算方式"],
  "methodology.versions": ["Config versions", "設定版本"],
  "methodology.journals": ["Journals counted", "納入計算的期刊"],
  "methodology.phrases": ["AI phrases counted", "納入計算的 AI 用語"],
  "methodology.ladder": ["The Verification Ladder", "查證階梯"],
  "methodology.roles": ["AI roles", "AI 角色"],
  "methodology.primary": ["Primary sources only", "只引用原始來源"],
  "methodology.allowlist": ["Where primary sources come from", "原始來源的範圍"],
  "methodology.feeds": ["Feed status, last 14 days", "資料來源狀態，最近 14 天"],
  "methodology.corrections": ["Corrections log", "更正紀錄"],
  "about.who": ["Who writes it", "誰負責撰寫"],
  "about.how": ["How it is made", "製作方式"],
  "about.credits": ["Data credits", "資料來源與致謝"],
  "about.report": ["How to report an error", "如何回報錯誤"],
  "about.reports": ["Reports and their status", "回報與處理狀態"],
  "correction.corrected": ["Corrected", "已更正"],
  "correction.clarified": ["Clarified", "已釐清"],
  "correction.updated": ["Updated", "已更新"],
  "correction.removed": ["Text removed", "已移除文字"],
  "correction.source": ["Source", "來源"],
  "correction.now": ["now", "現為"],
  "correction.refiled": ["This changes how the finding is filed and counted from this date.", "從這一天起，這項發現的歸類與計數隨之改變。"],
  "report.open": ["Open", "待查核"],
  "report.upheld": ["Upheld", "成立"],
  "report.rejected": ["Rejected", "不成立"],
  "brief.leadNone": ["No new findings today.", "今天沒有新的發現。"],
  "charts.paceTitle": ["The Pace by field", "各領域的進度"],
  "charts.blocks": ["Newest 52 weeks, in blocks of 4 weeks", "最近 52 週，每 4 週一組"],
  "charts.paceCaption": [
    "Share of papers that name AI methods in their title or abstract, month by month, one panel for each field. A is papers in leading journals. B is all papers in the field. The dashed bands are the 2015 to 2019 level. Each panel has its own scale.",
    "標題或摘要提到 AI 方法的論文比例，按月計算，每個領域各一張圖。A 是主要期刊的論文，B 是該領域的所有論文。虛線帶是 2015 至 2019 年的水準。每張圖的刻度各自獨立。",
  ],
  "charts.blocksCaption": [
    "The same shares for the newest 52 weeks, in 13 blocks of 4 weeks. Single weeks are not shown: OpenAlex dates a paper that has a month and no day to the 1st, so some weeks look busier than they are.",
    "最近 52 週的同樣比例，每 4 週合為一組，共 13 組。不顯示單一週：OpenAlex 會把只有月份、沒有日期的論文記在當月 1 日，所以有些週看起來比實際更忙碌。",
  ],
  "charts.paceStale": [
    "Today's Pace figures are not available. These are the latest ones we have.",
    "今日無法取得進度數字，以下是我們手上最新的數字。",
  ],
  "charts.landmarksCaption": [
    "Landmarks by year of first publication, setbacks left out. These are counts of our own picks, not a verdict.",
    "依首次發表年份統計的里程碑發現，不含挫折。這些是我們自己挑選的發現的數量，不是結論。",
  ],
  "charts.holdCaption": [
    "AI claims that were only claimed or a preprint when first briefed: how many have held up, fell or are still open.",
    "首次報導時還只是自稱或預印本的 AI 說法：多少經得起檢驗，多少經不起檢驗，多少尚未定論。",
  ],
  "charts.leadingJournals": ["Leading journals", "主要期刊"],
  "charts.allPapers": ["All papers", "所有論文"],
  "charts.landmarksSummary": [
    "Landmarks with an AI role among all Landmarks, by year, oldest first.",
    "各年份有 AI 角色的里程碑發現，由舊到新。",
  ],
  "charts.figuresMonthly": ["Figures for each month, newest first", "每月的數字，最新的排在最前面"],
  "charts.figuresBlocks": ["Figures for each block of 4 weeks, newest first", "每組 4 週的數字，最新的排在最前面"],
  "charts.period": ["Period", "期間"],
  "glossary.intro": ["Plain definitions of the terms the findings use. Each term links to the finding that first used it.", "各項發現所用名詞的白話定義。每個名詞都連到首次使用它的發現。"],
  "fell.source": ["Source", "來源"],
  "log.finding": ["Finding", "發現"],
  "log.edition": ["Edition", "簡報"],
  "log.term": ["Glossary term", "名詞"],
  "feeds.ok": ["OK", "正常"],
  "feeds.stale": ["Stale", "過時"],
  "feeds.failed": ["Failed", "失敗"],
  "feeds.skipped": ["Skipped", "略過"],
  "feeds.notRun": ["Not run", "未執行"],
  "methodology.colFeed": ["Feed", "資料來源"],
  "methodology.colLatest": ["Latest", "最新狀態"],
  "methodology.colDaysOk": ["Days ok", "正常天數"],
  "methodology.colStale": ["Stale since", "過時起始日"],
  "methodology.noStatus": ["No status files yet.", "目前還沒有任何狀態檔。"],
  "methodology.intro": ["How this site chooses, explains, checks and counts each morning's findings. The rules below come from the same vocabularies and config files that the validator enforces on every edition.", "本站如何挑選、解說、查證與計算每天早上的發現。下列規則出自驗證程式每一期都會執行的同一批詞彙表與設定檔。"],
  "methodology.paceA": ["A, the headline, is the weekly share of papers in the leading journals counted below whose title or abstract names an AI method, for each field and for all seven together. The counts come from OpenAlex.", "A 是主要指標：下列納入計算的主要期刊中，標題或摘要提到 AI 方法的論文，每週所占的比例，每個領域各算一次，七個領域合計也算一次。數字來自 OpenAlex。"],
  "methodology.paceB": ["B is the same share across all papers in the same fields. It shows how widely AI methods are being adopted, not whether they help discover anything.", "B 是同一批領域中所有論文的同一種比例。它顯示的是 AI 方法被採用的程度，不是它們是否幫助人類有所發現。"],
  "methodology.paceCD": ["C counts, year by year, how many of the Ledger's Landmarks had an AI role. It keeps the Landmark bar in force before the rules widened, so its years compare fairly with 2015 to 2019. The Ledger and the front page use the wider bar, so a year may list more AI Landmarks than C counts. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out. D is the Hold rate: how many AI claims held up once they were old enough to judge. Both are shown as counts, never as a verdict.", "C 逐年計算發現紀錄中的里程碑發現，有多少具有 AI 角色。它沿用規則放寬之前施行的里程碑標準，使各年份能與 2015 至 2019 年公平比較。發現紀錄與首頁採用較寬的標準，所以某一年列出的 AI 里程碑發現，可能比 C 計算的更多。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。D 是經得起檢驗的比率：有多少 AI 說法在放了夠久、可以判斷之後仍然成立。兩者都以件數呈現，不下定論。"],
  "methodology.paceUneven": ["A week's paper counts are not even. OpenAlex dates a paper that has only a month, or only a year, to the first day of that month or of that year, so a week that holds the first day of a month counts 1.7 to 2.1 times as many papers as the weeks around it. A and B are ratios of two counts, so most of the spikes cancel, and the charts keep the weeks as they come. The year-ago window has the same pattern. For that reason the charts are monthly, and the weekly chart adds up 4 weeks at a time.", "每週的論文數量並不平均。OpenAlex 把只有月份或只有年份的論文，記在該月第一天或該年第一天，所以包含某月第一天的那一週，論文數會是前後各週的 1.7 至 2.1 倍。A 和 B 都是兩個數量的比值，大多數尖峰會互相抵銷，圖表也照原樣保留各週的數字。一年前的比較區間有相同的規律。因此圖表以月為單位，按週的圖則每次合計 4 週。"],
  "methodology.versionsNote": ["A change to any of these files is a new version. The Pace is then rebuilt for every week from 2015, so that one set of journals and phrases is compared across all the years.", "這些檔案只要有任何更動，就算新的版本。進度會因此從 2015 年起逐週重算，確保各年比較的是同一組期刊與用語。"],
  "methodology.counted": ["Counted", "納入計算"],
  "methodology.leftOut": ["Left out", "未納入"],
  "methodology.phrasesNote": ["A counts a paper when its title or abstract holds one of these phrases, matched by OpenAlex's own search. The tracker matches more phrases when it looks for candidates, but only these count in the Pace.", "只要論文的標題或摘要含有下列任一用語，A 就會計入；比對由 OpenAlex 自己的搜尋完成。本站在挑選候選發現時會比對更多用語，但只有下列這些會計入進度。"],
  "methodology.allowlistNote": ["A link counts as primary only when its address is on the allowlist for the kind of source it is: a publisher's own page, a registry's record, a resolver that lands on one, an institution's own statement, a lab's own post or a named scientist's own published reaction. The lists below are the allowlist in the current version of the config.", "連結要列在其來源類型的許可清單上，才算原始來源：出版機構自己的頁面、登錄平台的紀錄、會連到這類頁面的解析服務、機構自己的聲明、實驗室自己的文章，或具名科學家自己發表的評論。下列清單是目前設定檔版本中的許可清單。"],
  "methodology.blocked": ["Never cited or linked: paste sites, messaging links, link shorteners, redirects, web archives, leak sites, scanner queries and shadow libraries. Press, magazines and blogs are never a source or a link, even when they report a primary record.", "絕不引用或連結：貼文分享網站、通訊軟體連結、短網址、轉址、網頁存檔、洩漏網站、掃描器查詢頁與影子圖書館。新聞媒體、雜誌與部落格，即使報導了原始來源，也絕不當作來源或連結。"],
  "methodology.correctionsNote": ["Every correction, newest first. Corrections are listed openly and never made silently.", "所有更正，由新到舊。更正一律公開列出，絕不悄悄修改。"],
  "methodology.noCorrections": ["No corrections so far.", "到目前為止還沒有任何更正。"],
  "about.intro": ["This site is a daily brief on what AI is helping people discover in the natural sciences, mathematics, the social sciences, theology and the humanities. Each finding is explained for a curious reader, linked only to primary records, and marked with how sure we are.", "本站是每日簡報，介紹 AI 正在幫助人類在自然科學、數學、社會科學、神學與人文領域有哪些發現。每項發現都以好奇的讀者看得懂的方式解說，只連到原始來源，並標示我們有多確定。"],
  "about.writer": ["Claude, Anthropic's AI, writes each morning's brief, and no person edits it before it is published. People chose the sources and the rules, and every number is computed by scripts, never by the AI.", "每天早上的簡報由 Anthropic 的 AI Claude 撰寫，發布前沒有人工編輯。來源與規則由人訂定，所有數字都由程式計算，不是由 AI 計算。"],
  "about.how1": ["Scripts read the primary sources each morning: journals, preprint archives, trial and structure registries, and labs' own posts. They rank what is new.", "程式每天早上讀取原始來源：期刊、預印本平台、試驗與結構登錄平台，以及各實驗室自己的文章，並替新的內容排序。"],
  "about.how2": ["Scripts compute every number: the Pace from OpenAlex counts, the Landmark and Hold figures from the Ledger, and the counters from their own records.", "所有數字都由程式計算：進度來自 OpenAlex 的統計，里程碑與經得起檢驗的比率來自發現紀錄，累計數字則來自各自的原始紀錄。"],
  "about.how3": ["Claude drafts the brief in a sandbox where it can read the morning's sources and search and open web pages, but cannot run programs or change the site, and it must cite a primary record for every claim.", "Claude 在沙盒中撰寫簡報，可以讀取當天的來源，也能搜尋並開啟網頁，但不能執行程式或更動網站，而且每一項說法都必須附上原始來源。"],
  "about.how4": ["A validator checks the draft against hard rules: primary sources only, word limits, no dangerous detail, and numbers that match the scripts'. A draft that fails is repaired or not published.", "驗證程式依硬性規則檢查草稿：只引用原始來源、字數上限、不含危險細節，數字必須與程式算出的一致。不合格的草稿會先修正，否則不發布。"],
  "about.how5": ["After publishing, scripts re-check how sure each finding is, read reader reports and check the links. Every change is shown as a dated correction, never as a silent edit.", "發布之後，程式會重新確認每項發現的確定程度、讀取讀者回報並檢查連結。每一項更動都以標明日期的更正呈現，絕不悄悄修改。"],
  "about.creditsNote": ["Data and text come from these sources, each under its own terms.", "資料與文字來自下列來源，各依其自身的使用條款。"],
  "about.creditsTerms": ["Each source's terms and limits", "各來源的使用條款與限制"],
  "about.reportText": ["Every finding has a Report an error link that opens a form on GitHub. The form reads three things only: the finding's id, what is wrong, and one evidence link. Anything else written in a report is ignored. Reports are read each morning, and the outcome appears below and on the finding's page.", "每項發現都有「回報錯誤」連結，會開啟 GitHub 上的表單。表單只讀取三項內容：發現的編號、哪裡有誤，以及一個佐證連結。回報中寫的其他內容一律忽略。回報每天早上讀取，結果會顯示在下方和該項發現的頁面。"],
  "about.reportKinds": ["The form asks which of these is wrong:", "表單會請你選擇下列哪一種錯誤："],
  "about.noReports": ["No reports yet.", "目前還沒有任何回報。"],
  "notFound.home": ["Back to the home page", "回到首頁"],
  // R2 (SPEC §7 "Page text", "R2's keys and builders"): the front page, the issue and Learn pages, the badges, check speed and the dated sentences.
  "front.title": ["The week in AI-aided discovery", "本週的 AI 輔助發現"],
  "front.breaking": ["Breaking", "速報"],
  "front.lead": ["The week's biggest result", "本週最重要的成果"],
  "front.thisWeek": ["This week so far", "本週至今"],
  "front.thisWeekDone": ["This week", "本週"],
  "front.onlyLead": ["Nothing else was filed this week.", "本週沒有其他歸檔的發現。"],
  "front.alsoFiled": ["Also filed, below the bar", "另有歸檔，但未達門檻"],
  "front.latestIssue": ["The latest issue", "最新一期專刊"],
  "front.readIssue": ["Read the issue", "閱讀本期專刊"],
  "front.noIssue": ["No weekly issue yet.", "目前還沒有每週專刊。"],
  "front.onTheLadder": ["On the ladder", "查證階梯上的變動"],
  "front.noMoves": ["No rung changes this week.", "本週沒有層級變動。"],
  "front.bigClaims": ["Big claims waiting", "等待查證的重大說法"],
  "front.bigClaimsIntro": ["Unchecked claims that would matter a lot if they hold. They count in no number until someone outside the team checks them.", "尚未查證、但若成立將影響重大的說法。在團隊以外的人查證之前，這些說法不會計入任何數字。"],
  "front.bigIfLabel": ["What would settle it", "怎樣才能定論"],
  "front.noClaims": ["No big claims are waiting for a check.", "目前沒有等待查證的重大說法。"],
  "front.trends": ["Trends", "趨勢"],
  "front.issueTrend": ["This week's trend note", "本週的趨勢說明"],
  "front.toTrends": ["All the trends", "查看所有趨勢"],
  "front.learn": ["Learn something", "學點新東西"],
  "front.moreLearn": ["More to learn", "更多學習內容"],
  "front.landmarks": ["AI landmarks", "AI 里程碑發現"],
  "front.toLedger": ["The whole Ledger", "完整的發現紀錄"],
  "front.allMoves": ["rung changes, in the Archive", "層級變動，見往期簡報"],
  "front.noLandmarks": ["No AI landmarks yet.", "目前還沒有 AI 里程碑發現。"],
  "issue.week": ["The week", "本週概況"],
  "issue.special": ["About this issue", "本期說明"],
  "issue.developments": ["The developments", "本週進展"],
  "issue.ladder": ["On the ladder", "查證階梯上的變動"],
  "issue.ladderChecked": ["Checked", "已查核"],
  "issue.ladderConfirmed": ["Confirmed or applied", "已證實或已應用"],
  "issue.ladderFell": ["Disputed or retracted", "有爭議或已撤稿"],
  "issue.ladderOther": ["Other moves", "其他變動"],
  "issue.waiting": ["Big claims waiting", "等待查證的重大說法"],
  "issue.trend": ["The trend", "趨勢"],
  "issue.learn": ["Learn", "學習"],
  "issue.nowAt": ["Now:", "現況："],
  "issue.toTrends": ["More on Trends", "更多趨勢"],
  "issue.didntHold": ["What didn't hold up", "經不起檢驗的發現"],
  "issue.otherIssues": ["Other issues", "其他專刊"],
  "issue.older": ["Older issue", "較舊的一期專刊"],
  "issue.newer": ["Newer issue", "較新的一期專刊"],
  "learn.intro": ["Short pieces on real discoveries and the ideas behind them, each from primary sources.", "以原始來源為本，簡短介紹真實的發現與背後的觀念。"],
  "learn.discoveries": ["Discoveries", "發現故事"],
  "learn.concepts": ["Concepts", "觀念卡"],
  "learn.basedOn": ["Based on these findings", "本篇依據的發現"],
  "learn.retells": ["The finding it retells", "本篇重述的發現"],
  "learn.alsoBasedOn": ["Also based on", "另外依據的發現"],
  "learn.unused": ["Held for a later issue", "留待之後的專刊"],
  "learn.report": ["How to report an error", "如何回報錯誤"],
  "finding.bigIfHolds": ["Big if it holds", "若成立，影響重大"],
  "finding.released": ["Released code, data or weights", "已公開的程式碼、資料或權重"],
  "badge.openName": ["Open: the team released its code, data or weights", "公開：團隊已釋出程式碼、資料或權重"],
  "brief.filed": ["Filed today", "今日歸檔"],
  "charts.checkSpeed": ["Check speed", "查核速度"],
  "charts.checkSpeedTableName": ["Check speed table", "查核速度表"],
  "charts.checkSpeedCaption": ["The median days from a result's first public record to its first outside check, over the past 52 weeks. \"Checked at once\" counts the results already checked when first public.", "從成果首次公開紀錄到首次外部查核的天數中位數，涵蓋過去 52 週。「首次公開時已查核」欄計算首次公開時就已查核的成果數。"],
  "charts.route": ["Route", "查核途徑"],
  "charts.cases": ["Results", "成果數"],
  "charts.median": ["Median days", "中位天數"],
  "charts.atFirst": ["Checked at once", "首次公開時已查核"],
  "charts.tooFewCell": ["too few", "案例太少"],
  "charts.allRoutes": ["All routes", "所有途徑"],
  "methodology.routes": ["Five routes to Checked", "通往「已查核」的五種途徑"],
  "methodology.checkSpeedTitle": ["How check speed is measured", "查核速度的計算方式"],
  "empty.issues": ["No issues yet.", "目前還沒有任何專刊。"],
  "empty.learn": ["No Learn pieces yet.", "目前還沒有任何學習內容。"],
  "log.issue": ["Issue", "專刊"],
  "log.learn": ["Learn piece", "學習文章"],
  "trend.counter.mathlib_theorems": ["How much mathematics is written so a computer can check it, which is what makes a Lean proof route possible.", "有多少數學內容已寫成電腦可以檢查的形式，這正是 Lean 證明這條途徑得以成立的基礎。"],
  "trend.counter.ai_drugs": ["Drugs that AI helped find, by how far they have got; approval is the real test.", "AI 協助找到的藥物，依進展到哪一階段分類；通過核准才是真正的考驗。"],
  "trend.counter.pdb_structures": ["Protein structures deposited, this year against last; it shows the field's activity, not what AI did.", "已存入的蛋白質結構數量，今年與去年相比；它反映的是這個領域的活躍程度，不是 AI 做了什麼。"],
  "trend.counter.ai_retractions": ["Papers retracted for computer-generated content: one measure of the harm AI does to science.", "因電腦生成內容而遭撤稿的論文：這是衡量 AI 對科學造成傷害的一種方式。"],
  "trend.counter.full_bibles": ["Languages that gained a full Bible; translation tools, AI among them, are one input.", "新增完整聖經譯本的語言；翻譯工具（AI 也是其中之一）是促成因素之一。"],
  "trend.counter.ancient_texts_ai": ["Our own count of ancient-text findings with an AI role, at Checked or above.", "我們自己統計的古代文本發現，只計有 AI 角色、且達「已查核」或更高層級者。"],
  "trend.paceMeans": ["The Pace line at the top of the page: a rising share means more of the leading journals' papers use AI methods. It does not say the work is better.", "頁首的進度句：比例上升，代表主要期刊中有更多論文使用 AI 方法；這不代表研究變得更好。"],
  "trend.checkSpeedMeans": ["A shorter time means outside checks are keeping up with AI-aided results. It does not say the results are right.", "時間愈短，代表外部查核跟得上 AI 輔助的成果；這不代表成果一定正確。"],
  "charts.landmarksOldBar": ["Counted by the Landmark bar in force before <date>, so the years compare fairly with 2015 to 2019. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.", "依 <date>之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。"],
  "methodology.checkSpeed": ["Check speed is the median number of days from a result's first public record to its first outside check at Checked or above, over the past 52 weeks, overall and by route. It counts AI results checked on or after <date>, when the rules widened. Results first published before that date count only when their check came after it. A result checked on the day it became public, as a journal paper usually is, counts as 0 days, and the table says how many did. Below 5 results a figure reads too few to judge yet.", "查核速度，是指從一項成果首次公開紀錄，到它首次獲得「已查核」或更高層級的外部查核，所經過天數的中位數，涵蓋過去 52 週，並分別列出整體與各途徑的數字。它只計入在 <date>（規則放寬之日）或之後完成查核的 AI 成果。在該日之前首次發表的成果，只有在查核發生於該日之後時才計入。一項成果在公開當天就已完成查核（期刊論文通常如此），算作 0 天，表格會註明有多少項屬於這種情況。少於 5 項成果時，數字只顯示「案例太少，尚無法判斷」。"],
  "methodology.rulesWidened": ["The rules widened on <date>. Before then a result mostly reached Checked through peer review. Since then it can reach Checked through any of five public outside checks: peer review, a machine-checked proof, a rerun by another team, named outside experts or a curator's record. The Ledger and the front page use the wider bar. Pace C keeps counting by the Landmark bar in force before that date, so that its years compare fairly with 2015 to 2019.", "規則於 <date>放寬。在那之前，一項成果主要透過同儕審查達到「已查核」；自此之後，它可以透過五種公開的外部查核中的任何一種達到「已查核」：同儕審查、機器檢驗的證明、由另一個團隊重跑、具名的外部專家，或策展者的紀錄。發現紀錄與首頁採用較寬的標準。進度 C 仍依該日之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。"],
};

/** The strings that are the same in both languages: names and identifiers, which the siblings' own sites also keep in Latin letters. */
const SAME_IN_BOTH: readonly PageTextKey[] = [
  "siblings.me", "siblings.europe", "siblings.cyber", "siblings.unveiling", "footer.rss", "licence.ccBy4", "licence.ccBySa4", "licence.cc0",
];

// ── Example arguments for every function: one clean case each, so the hygiene checks read what the function adds ─────────

const T_PLUS8 = "2026-11-07T05:12:40+08:00";
const T_UTC = "2026-11-06T21:12:40Z";

interface Sample {
  readonly name: string;
  readonly text: Bilingual;
}
const SAMPLES: Sample[] = [];
const sample = (name: string, text: Bilingual): void => void SAMPLES.push({ name, text });

sample("noEditionYet", noEditionYet("08:00"));
sample("staleBanner", staleBanner("2026-11-07", T_PLUS8));
sample("lastUpdated", lastUpdated("2026-11-07", T_PLUS8));
for (const date of ["2026-11-08", "2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14"]) sample(`longDateText ${date}`, longDateText(date));
sample("editionTime", editionTime("2026-11-08T04:12:00+08:00", false));
sample("editionTime late", editionTime("2026-11-08T09:40:00+08:00", true));
for (const n of [0, 1, 2, 1284]) {
  sample(`findingCount ${n}`, findingCount(n));
  sample(`editionsLine ${n}`, editionsLine(n));
  sample(`ledgerLine ${n}`, ledgerLine(n));
  sample(`sourcesSummary ${n}`, sourcesSummary(n));
}
sample("fieldCount", fieldCount(5, 2));
for (const edition of EDITIONS) for (const englishOnly of [false, true]) sample(`editionLabel ${edition} ${englishOnly}`, editionLabel(edition, englishOnly));
for (const rung of ALL_RUNGS) sample(`ladderName ${rung}`, ladderName(rung));
// The Chinese sentence leaves a route out until P6, so a route named "peer review" would trip the fixed-term check (it holds 同儕審查 in no Chinese text).
for (const route of RUNG_ROUTES) if (route !== "peer_review") sample(`ladderName confirmed ${route}`, ladderName("confirmed", route));
for (const level of SIGNIFICANCE) sample(`significanceChip ${level}`, significanceChip(level));
sample("claimedBy", claimedBy("Google DeepMind"));
sample("rungChange", rungChange("preprint", "checked"));
sample("rungChange fell", rungChange("checked", "disputed"));
sample("argumentBy", argumentBy("Ada Lovelace"));
sample("reactionLine", reactionLine("Ada Lovelace", "University of London"));
for (const why of WHY_TODAY) sample(`whyToday ${why}`, whyToday(why));
for (const type of CORRECTION_TYPES) sample(`correctionWord ${type}`, correctionWord(type));
for (const status of REPORT_STATUS) sample(`reportStatus ${status}`, reportStatus(status));
for (const licence of FIGURE_LICENCES) sample(`figureCaption ${licence}`, figureCaption("Figure 2 from Parker", licence));
sample("yearLabel", yearLabel(2026));
const FACETS: readonly Facet[] = ["field", "rung", "role", "year"];
for (const facet of FACETS) sample(`facetHeading ${facet}`, facetHeading(facet, facet === "year" ? yearLabel(2026) : FIELD_INFO.biology));
for (const key of ["1", "2", "3", "approved", "total", "2025"]) sample(`breakdownLabel ${key}`, breakdownLabel(key)!);
sample("counterAsOf", counterAsOf("2026-11-07"));
sample("landmarkCompare", landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 4, all: 46 }));
sample("landmarkCompare no year", landmarkCompare({ year: 2026, ai: 0, all: 0 }, { ai: 4, all: 46 }));
sample("landmarkCompare no baseline", landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 0, all: 0 }));
sample("landmarkCompare none", landmarkCompare({ year: 2026, ai: 0, all: 0 }, { ai: 0, all: 0 }));
sample("holdSummary", holdSummary({ cases: 23, held: 15, fell: 3, open: 5 }, 182));
sample("holdSummary one", holdSummary({ cases: 1, held: 0, fell: 0, open: 1 }, 182));
sample("holdSummary none", holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 182));

for (const by of ["agent", "script", "seed"] as const) sample(`rungRecorded ${by}`, rungRecorded(by, "2026-10-09"));

sample("readTitle", readTitle("A tiling result"));
for (const n of [1, 2, 12, 1284]) sample(`sourceNumber ${n}`, sourceNumber(n));
for (const date of ["2026-10-12", "2026-10-18", "2026-11-08"]) sample(`editionTarget ${date}`, editionTarget(date));

for (const n of [0, 1, 13, 52, 1200]) sample(`weeksText ${n}`, weeksText(n));
sample("frozenCounterLine", frozenCounterLine(69, { en: "problems", zh: "個問題" }, "2026-06-30"));
sample("frozenCounterLine thousands", frozenCounterLine(1200, { en: "problems", zh: "個問題" }, "2026-06-30"));

sample("shortDateText", shortDateText("2026-11-07"));
sample("fellSince", fellSince("2026-11-07"));
sample("paceWindows", paceWindows(13, 8));
sample("paceWindows one week", paceWindows(1, 1));
sample("paceVerdicts", paceVerdicts(30, 1.25));
sample("journalsCounted", journalsCounted(16, 14));
sample("journalsCounted one left", journalsCounted(29, 1));
sample("journalsCounted none left", journalsCounted(1, 0));
for (const group of ["publishers", "registries", "resolvers", "reactions"] as const satisfies readonly AllowlistGroup[]) sample(`allowlistGroup ${group}`, allowlistGroup(group, 36));
sample("feedsNote", feedsNote(14, "2026-10-05", "2026-10-18"));
sample("feedDaysOk", feedDaysOk(11, 14));
sample("fewerStatusDays", fewerStatusDays(14));
for (const status of [...FEED_STATUS, "not_run"] as const) sample(`feedStatusLabel ${status}`, feedStatusLabel(status));
sample("reportDates open", reportDates("2026-11-06", null));
sample("reportDates decided", reportDates("2026-11-06", "2026-11-07"));

for (const edition of EDITIONS) sample(`feedItemTitle ${edition}`, feedItemTitle("2026-10-15", edition));

// R2's builders (SPEC §7 "Page text", "Builders"): each form of each one.
const ISSUE_OPEN: WeekLike = { kind: "open", from: "2026-12-13", to: "2026-12-15", issue: { date: "2026-12-12" } };
const ISSUE_DAY: WeekLike = { kind: "issue", from: "2026-12-06", to: "2026-12-12", issue: { date: "2026-12-12" } };
const DAYS_WEEK: WeekLike = { kind: "days", from: "2026-12-09", to: "2026-12-15", issue: null };
for (const week of [ISSUE_OPEN, ISSUE_DAY, DAYS_WEEK]) {
  sample(`frontSpan ${week.kind}`, frontSpan(week));
  sample(`quietWeek ${week.kind}`, quietWeek(week, { ranked: null, mornings: 0 }));
  sample(`quietWeek ${week.kind} with a count`, quietWeek(week, { ranked: 780, mornings: 4 }));
}
sample("quietWeek one morning", quietWeek(DAYS_WEEK, { ranked: 1, mornings: 1 }));
sample("issueTitle weekly", issueTitle({ format: "weekly", id: "2026-12-12", date: "2026-12-12" }));
sample("issueTitle special", issueTitle({ format: "special", id: "2026-so-far", date: "2026-12-20" }));
sample("specialIssueTitle", specialIssueTitle("2026-so-far"));
const WEEKLY = { format: "weekly", id: "2026-12-12", date: "2026-12-12", covers: { from: "2026-12-06", to: "2026-12-12" } } as const;
const MONTH_END = { format: "weekly", id: "2026-12-05", date: "2026-12-05", covers: { from: "2026-11-29", to: "2026-12-05" } } as const;
const YEAR_END = { format: "weekly", id: "2027-01-02", date: "2027-01-02", covers: { from: "2026-12-27", to: "2027-01-02" } } as const;
const SPECIAL = { format: "special", id: "2026-so-far", date: "2026-12-20", covers: { from: "2026-01-01", to: "2026-12-07" } } as const;
const SPECIAL_ONE_MONTH = { format: "special", id: "2026-so-far", date: "2026-12-20", covers: { from: "2026-12-01", to: "2026-12-07" } } as const;
for (const [name, issue] of [["weekly", WEEKLY], ["month end", MONTH_END], ["year end", YEAR_END], ["special", SPECIAL], ["special in one month", SPECIAL_ONE_MONTH]] as const) {
  sample(`issueCovers ${name}`, issueCovers(issue));
  sample(`issueCoversShort ${name}`, issueCoversShort(issue));
}
sample("firstRecord", firstRecord("2026-03-14"));
sample("learnDates used", learnDates("2026-12-12", "2026-12-19"));
sample("learnDates unused", learnDates("2026-12-12", null));
sample("waitingSince", waitingSince("2026-10-03"));
for (const n of [0, 1, 3, 1200]) sample(`andMore ${n}`, andMore(n));
sample("catchUpLine", catchUpLine("2026-12-20", "2026-03-14"));
sample("feedBreakingTitle", feedBreakingTitle("A proof found by a computer"));
for (const n of [1, 2]) sample(`feedDayTitle ${n}`, feedDayTitle("2026-12-15", n));
sample("rulesWidened", rulesWidened("2026-12-21"));
for (const key of RULES_DATED_KEYS) sample(`rulesDated ${key}`, rulesDated(key, "2026-12-21"));
const CELL = { cases: 14, median_days: 12, too_few: false };
sample("checkSpeedLine plain", checkSpeedLine(CELL, 0, 0, "2026-12-21"));
sample("checkSpeedLine at first and waiting", checkSpeedLine(CELL, 2, 3, "2026-12-21"));
sample("checkSpeedLine singular", checkSpeedLine({ cases: 1, median_days: 1, too_few: false }, 1, 1, "2026-12-21"));
sample("checkSpeedLine zero days", checkSpeedLine({ cases: 8, median_days: 0, too_few: false }, 0, 8, "2026-12-21"));
sample("checkSpeedLine too few", checkSpeedLine({ cases: 3, median_days: null, too_few: true }, 0, 0, "2026-12-21"));
sample("checkSpeedLine too few, none, waiting", checkSpeedLine({ cases: 0, median_days: null, too_few: true }, 4, 0, "2026-12-21"));
sample("checkSpeedLine too few, one", checkSpeedLine({ cases: 1, median_days: null, too_few: true }, 1, 0, "2026-12-21"));
sample("ladderName with a route", ladderName("checked", "rerun"));
sample("ladderName off the ladder with a route", ladderName("retracted", "record"));

const TABLE: Sample[] = PAGE_TEXT_KEYS.map((key) => ({ name: key, text: PAGE_TEXT[key] }));
const ALL: Sample[] = [...TABLE, ...SAMPLES];

// ── The table ────────────────────────────────────────────────────────────────────────────────────

describe("PAGE_TEXT", () => {
  it("holds exactly the pinned keys, each with the pinned English and Chinese", () => {
    expect([...PAGE_TEXT_KEYS].sort()).toEqual(Object.keys(PINNED).sort());
    for (const key of PAGE_TEXT_KEYS) {
      expect([PAGE_TEXT[key].en, PAGE_TEXT[key].zh], key).toEqual([...PINNED[key]!]);
    }
  });

  it("lists its keys in the order the table writes them, each once, as `group.name` or `group.name.name`", () => {
    expect(PAGE_TEXT_KEYS).toEqual(Object.keys(PAGE_TEXT));
    expect(new Set(PAGE_TEXT_KEYS).size).toBe(PAGE_TEXT_KEYS.length);
    for (const key of PAGE_TEXT_KEYS) expect(key, key).toMatch(/^[a-z][A-Za-z0-9]*(?:\.[a-z][A-Za-z0-9]*){1}(?:\.[a-z][A-Za-z0-9_]*)?$/);
  });

  it("has both languages for every key, and the same Chinese as English only for the names and identifiers", () => {
    expect(PAGE_TEXT_KEYS.length).toBeGreaterThan(120);
    for (const key of PAGE_TEXT_KEYS) {
      expect(PAGE_TEXT[key].en, key).toMatch(/\S/);
      expect(PAGE_TEXT[key].zh, key).toMatch(/\S/);
    }
    expect(PAGE_TEXT_KEYS.filter((key) => PAGE_TEXT[key].en === PAGE_TEXT[key].zh)).toEqual([...SAME_IN_BOTH]);
  });

  it("holds Bilingual values, which an L10n can hold, under keys that are the type of a key", () => {
    expectTypeOf(PAGE_TEXT["nav.today"]).toExtend<Bilingual>();
    expectTypeOf<Bilingual>().toExtend<L10n>();
    expectTypeOf<"nav.today">().toExtend<PageTextKey>();
    expectTypeOf<"nope">().not.toExtend<PageTextKey>();
  });

  it("builds the strings that name a vocabulary's label from lib/vocab.ts, so that they cannot drift from it", () => {
    expect(PAGE_TEXT["brief.deepDive"]).toEqual({ en: FORMAT_INFO.sunday_deep_dive.en, zh: FORMAT_INFO.sunday_deep_dive.zh });
    expect(PAGE_TEXT["brief.review"]).toEqual({ en: FORMAT_INFO.monday_review.en, zh: FORMAT_INFO.monday_review.zh });
    expect(PAGE_TEXT["brief.deepDive"]).not.toHaveProperty("weekday");
    expect(PAGE_TEXT["fell.intro"].en).toContain(`${RUNG_INFO.disputed.en} or ${RUNG_INFO.retracted.en}`);
    expect(PAGE_TEXT["fell.intro"].zh).toContain(`「${RUNG_INFO.disputed.zh}」或「${RUNG_INFO.retracted.zh}」`);
    expect(PAGE_TEXT["review.countedNote"].en).toContain(`now ${RUNG_INFO.checked.en} or higher`);
    expect(PAGE_TEXT["review.countedNote"].zh).toContain(`「${RUNG_INFO.checked.zh}」`);
  });

  it("uses one Chinese word for one thing across the table and the vocabulary", () => {
    const zh = (key: PageTextKey): string => PAGE_TEXT[key].zh;
    expect(zh("charts.withoutAi")).toBe(AI_ROLE_INFO.none.zh);
    expect(zh("facet.role")).toBe("AI 角色");
    for (const key of ["nav.didntHoldUp", "empty.didntHoldUp", "review.fell"] as const) expect(zh(key), key).toContain(zh("charts.fell"));
    expect(zh("charts.d")).toContain(zh("charts.held"));
    for (const key of ["nav.ledger", "deepdive.why.rotation"] as const) expect(zh(key), key).toContain("發現紀錄");
    expect(zh("facet.rung")).toBe("層級");
    expect(zh("methodology.ladder")).toBe("查證階梯");
    expect(zh("charts.noPapers")).toBe("沒有論文");
  });
});

describe("pageText", () => {
  it("gives each key's string in each language", () => {
    for (const key of PAGE_TEXT_KEYS) for (const lang of LANGS) expect(pageText(key, lang), `${key} ${lang}`).toBe(PAGE_TEXT[key][lang]);
    expect(pageText("nav.today", "en")).toBe("This week");
    expect(pageText("nav.today", "zh")).toBe("本週");
  });

  it("throws on a key that is not in the table, whatever the language, and on a language that is not one of the two", () => {
    // @ts-expect-error an unknown key is a type error as well
    expect(() => pageText("nav.nope", "en")).toThrow(RangeError);
    for (const inherited of ["constructor", "toString", "hasOwnProperty", "__proto__", ""]) {
      expect(() => pageText(inherited as PageTextKey, "en"), inherited).toThrow(/Unknown page text key/);
    }
    // @ts-expect-error a language other than en or zh is a type error as well
    expect(() => pageText("nav.today", "fr")).toThrow(/Unknown language/);
    expect(() => pageText("nav.today", "toString" as "en")).toThrow(RangeError);
  });
});

// ── Hygiene, over every string in both languages ─────────────────────────────────────────────────

const HAN = /\p{Script=Han}/u;
/** The punctuation Chinese text uses, full-width; none belongs in an English string. */
const CHINESE_PUNCTUATION = /[，。、：；？！（）「」『』〔〕《》〈〉]/;
/** Strings with no Han character of their own: the names and identifiers, and a line that holds only the two names it is given (Latin here). */
const NAMES_ONLY: readonly string[] = [...SAME_IN_BOTH, "reactionLine"];
const SIMPLE_NUMBER_MARKS = /(?<=\d)[.,:](?=\d)/g;
const HAN_NEXT_TO_LATIN = /[A-Za-z0-9][\p{Script=Han}]|[\p{Script=Han}][A-Za-z0-9]/u;
const SPACE_BESIDE_FULL_WIDTH = / [，。：；？！）、」』〕》〉]|[（「『〔《〈] /;

describe("every string, in both languages", () => {
  it("is covered: the table and every example of every function", () => {
    expect(ALL.length).toBe(TABLE.length + SAMPLES.length);
    expect(SAMPLES.length).toBeGreaterThan(70);
    expect(new Set(ALL.map((a) => a.name)).size).toBe(ALL.length);
  });

  it("has English with no Han character, no full-width punctuation, no stray space, no line break and no curly quote", () => {
    for (const { name, text } of ALL) {
      expect(text.en, name).toMatch(/\S/);
      expect(text.en, name).toBe(text.en.trim());
      expect(text.en, name).not.toMatch(/\n| {2}/);
      expect(text.en, name).not.toMatch(HAN);
      expect(text.en, name).not.toMatch(CHINESE_PUNCTUATION);
      expect(text.en, name).not.toMatch(CURLY_QUOTE);
    }
  });

  it("has English with no em dash and no en dash outside digits (NO_EM_DASH), and no other dash than the hyphen", () => {
    for (const { name, text } of ALL) {
      const rest = text.en.replace(new RegExp(`(?<=\\d)${EN}(?=\\d)`, "g"), "");
      expect(rest, name).not.toContain(EM);
      expect(rest, name).not.toContain(EN);
      expect([...rest].filter((c) => /\p{Pd}/u.test(c) && c !== "-"), name).toEqual([]);
    }
  });

  it("has Chinese with Han characters (but for the names and identifiers), no stray space, no line break and no straight quote", () => {
    for (const { name, text } of ALL) {
      expect(text.zh, name).toMatch(/\S/);
      expect(text.zh, name).toBe(text.zh.trim());
      expect(text.zh, name).not.toMatch(/\n| {2}/);
      expect(text.zh, name).not.toMatch(/["']/);
      if (!NAMES_ONLY.includes(name)) expect(text.zh, name).toMatch(HAN);
    }
  });

  it("has Chinese with full-width marks only, half-width ones staying inside numbers", () => {
    for (const { name, text } of ALL) {
      expect(text.zh.replace(SIMPLE_NUMBER_MARKS, ""), name).not.toMatch(/[.,;:?!()]/);
    }
  });

  it("puts one space between a Han character and a Latin letter or digit, and none beside a full-width mark (STYLE-ZH.md §4)", () => {
    for (const { name, text } of ALL) {
      expect(text.zh, name).not.toMatch(HAN_NEXT_TO_LATIN);
      expect(text.zh, name).not.toMatch(SPACE_BESIDE_FULL_WIDTH);
    }
    expect(SPACE_BESIDE_FULL_WIDTH.test("甲 ，乙")).toBe(true);
    expect(HAN_NEXT_TO_LATIN.test("AI角色")).toBe(true);
    expect(HAN_NEXT_TO_LATIN.test("AI 角色")).toBe(false);
  });

  it("writes the week as 週 (STYLE-ZH.md), never 周", () => {
    for (const { name, text } of ALL) expect(text.zh, name).not.toContain("周");
    expect(longDateText("2026-11-08").zh).toContain("週日");
  });

  it("differs in the two languages, but for the names and identifiers", () => {
    for (const { name, text } of ALL) {
      if (!(SAME_IN_BOTH as readonly string[]).includes(name)) expect(text.en, name).not.toBe(text.zh);
    }
  });

  it("holds no URL, in either language", () => {
    for (const { name, text } of ALL) {
      expect(urlsIn(text.en), name).toEqual([]);
      expect(urlsIn(text.zh), name).toEqual([]);
      expect(`${text.en} ${text.zh}`, name).not.toMatch(/https?:|www\.|\.com\b|\.org\b|\/\//);
    }
  });
});

// ── The Chinese checks of lib/zh.ts (SPEC §0.4 row 84) ───────────────────────────────────────────

describe("the Chinese checks of lib/zh.ts, over every Chinese string", () => {
  it("holds no character that only simplified or only Japanese writing uses (ZH_TRADITIONAL)", () => {
    for (const { name, text } of ALL) expect(traditionalHits(text.zh, CONFIG.index).map((h) => h.char), name).toEqual([]);
  });

  it("holds no term that Taiwan does not use (ZH_AVOID)", () => {
    for (const { name, text } of ALL) expect(avoidHits(text.zh, CONFIG.termsZh).map((h) => h.term), name).toEqual([]);
  });

  it("holds no dash that ZH_NO_DASH refuses", () => {
    for (const { name, text } of ALL) expect(dashHits(text.zh).map((h) => h.codePoint), name).toEqual([]);
  });

  it("matches its English in numbers and has no URL or Latin word that the English lacks (ZH_PARITY)", () => {
    for (const { name, text } of ALL) {
      const p = parityProblems(text.en, text.zh);
      expect({ missing: p.missing.map((n) => n.key), extra: p.extra.map((n) => n.key), urls: p.urls, latin: p.latin }, name).toEqual({
        missing: [], extra: [], urls: [], latin: [],
      });
    }
  });

  it("holds the Taiwan form of every fixed term that its English holds (ZH_TERMS)", () => {
    for (const { name, text } of ALL) expect(fixedMissing(CONFIG.termsZh.fixed, text.en, text.zh, null).map((e) => e.en), name).toEqual([]);
  });

  it("catches a planted failure of each kind, so the checks above can fail", () => {
    expect(traditionalHits(`这${chr(0x500b)}`, CONFIG.index).map((h) => h.char)).toEqual(["这"]);
    expect(avoidHits("人工智能", CONFIG.termsZh).map((h) => h.taiwan)).toEqual(["人工智慧"]);
    expect(dashHits(`甲${EM}乙`).map((h) => h.codePoint)).toEqual(["U+2014"]);
    expect(dashHits(`2015${EN}2019`)).toEqual([]);
    expect(parityProblems("5 items", "6 項").missing.map((n) => n.key).length).toBeGreaterThan(0);
    expect(fixedMissing(CONFIG.termsZh.fixed, "the journal", "那本雜誌", null).map((e) => e.en)).toEqual(["journal"]);
    expect(urlsIn("see example.org/x")).toEqual(["example.org/x"]);
  });
});

// ── The spec's own quotes ────────────────────────────────────────────────────────────────────────

describe("the strings the spec quotes", () => {
  const QUOTED: readonly (readonly [key: PageTextKey, spec: string])[] = [
    ["empty.ledger", '"No findings yet."'],
    ["empty.trends", '"The Pace history is not available yet."'],
    ["empty.glossary", '"No terms yet."'],
    ["empty.didntHoldUp", '"Nothing has fallen yet."'],
    ["empty.archive", '"No editions yet."'],
    ["footer.written", 'Footer`:** "Written each morning by Claude, Anthropic\'s AI, without human review. Numbers are computed by scripts." (both languages)'],
    ["finding.readFull", '"Read the full explainer"'],
    ["finding.back", '"Back with new facts"'],
    ["ideas.unscored", 'the label "Unscored: arguments, not findings"'],
    ["deepdive.why.news", '("New this week", "Anniversary", "From the Ledger")'],
    ["charts.b", 'labelled "All papers: adoption, not discovery"'],
    ["charts.noPapers", 'its figure reads "no papers"'],
    ["charts.tooFew", '"too few to judge yet" while cases < 30'],
    ["change.byScript", '"(script)" when `by` is script'],
  ];

  it("appear in the spec as the table writes them", () => {
    for (const [key, quote] of QUOTED) {
      expect(SPEC, key).toContain(quote);
      expect(quote, key).toContain(PAGE_TEXT[key].en);
    }
    expect(SPEC).toContain("(`<page> · Unveiling Tracker`)");
  });

  it("are the table's English, exactly", () => {
    expect(pageText("footer.written", "en")).toBe("Written each morning by Claude, Anthropic's AI, without human review. Numbers are computed by scripts.");
    expect(pageText("charts.noPapers", "zh")).toBe("沒有論文");
    expect(SPEC).toContain("(「沒有論文」)");
    expect(["This week", "Issues", "Learn", "Ledger", "Trends", "Glossary", "What didn't hold up", "Archive", "Methodology", "About"].join(", ")).toBe(
      MAIN_TABS.map((tab) => pageText(tab.key, "en")).join(", "),
    );
    // §7's Masthead sentence lists the tabs (R2 folded the ten-tab row into "Page frame").
    expect(SPEC).toContain("This week, Issues, Learn, Ledger, Trends, Glossary, What didn't hold up, Archive, Methodology, About, labelled from `lib/page-text.ts`");
  });

  it("answer each empty state of the spec's route table, the home page's through noEditionYet()", () => {
    const table = SPEC.slice(SPEC.indexOf("### Route table"), SPEC.indexOf("**Link formats:**"));
    const empties = table.split("| ").filter((cell) => /^"[^"]+" \|?/.test(cell)).map((cell) => /^"([^"]+)"/.exec(cell)![1]);
    // The table lists `empty.issues` and `empty.learn` after the home page's row (R2, SPEC §6 "Route table"), then the older rows in their order.
    expect(empties).toEqual([
      noEditionYet(RUN.schedule.stale_after).en,
      pageText("empty.issues", "en"),
      pageText("empty.learn", "en"),
      pageText("empty.ledger", "en"),
      pageText("empty.trends", "en"),
      pageText("empty.glossary", "en"),
      pageText("empty.didntHoldUp", "en"),
      pageText("empty.archive", "en"),
    ]);
  });

  it("says in both languages that the Report an error link opens GitHub and needs a free GitHub account", () => {
    const link = PAGE_TEXT["finding.report"];
    expect(link.en).toMatch(/^Report an error \(opens GitHub, needs a free GitHub account\)$/);
    expect(link.zh).toMatch(/^回報錯誤（會開啟 GitHub，需要免費的 GitHub 帳號）$/);
    expect(SPEC).toContain("The link says, in both languages, that it opens GitHub and needs a free GitHub account.");
  });
});

// ── The tab rows ─────────────────────────────────────────────────────────────────────────────────

describe("the tab rows", () => {
  it("lists the ten main tabs in the spec's order, each with its route (§7 \"Page frame\")", () => {
    expect(MAIN_TABS.map((tab) => tab.key)).toEqual([
      "nav.today", "nav.issues", "nav.learn", "nav.ledger", "nav.trends", "nav.glossary", "nav.didntHoldUp", "nav.archive", "nav.methodology", "nav.about",
    ]);
    expect(MAIN_TABS.map((tab) => tab.path)).toEqual([
      "/", "/issues", "/learn", "/ledger", "/trends", "/glossary", "/didnt-hold-up", "/archive", "/methodology", "/about",
    ]);
    expect(SPEC).toContain("`MAIN_TABS` lists ten tabs: This week (`nav.today`, path `/`), Issues (`nav.issues`, `/issues`), Learn (`nav.learn`, `/learn`), Ledger, Trends, Glossary, What didn't hold up, Archive, Methodology, About");
    // The route table of §6 lists every tab's route.
    const table = SPEC.slice(SPEC.indexOf("### Route table"), SPEC.indexOf("**Link formats:**"));
    for (const tab of MAIN_TABS) expect(table, tab.path).toContain(`| \`${tab.path}\` |`);
    for (const lang of LANGS) expect(new Set(MAIN_TABS.map((tab) => pageText(tab.key, lang))).size).toBe(MAIN_TABS.length);
  });

  it("maps each route to its Chinese counterpart the way the language switch does", () => {
    expect(MAIN_TABS.map((tab) => hrefFor("zh", tab.path))).toEqual([
      "/zh", "/zh/issues", "/zh/learn", "/zh/ledger", "/zh/trends", "/zh/glossary", "/zh/didnt-hold-up", "/zh/archive", "/zh/methodology", "/zh/about",
    ]);
    expect(MAIN_TABS.map((tab) => hrefFor("en", hrefFor("zh", tab.path)))).toEqual(MAIN_TABS.map((tab) => tab.path));
  });

  it("lists the sibling tabs as the spec does, the first three from run.json's siblings and this site last", () => {
    expect(SIBLING_TABS.map((tab) => tab.id)).toEqual(["me", "europe", "cyber", "unveiling"]);
    expect(SIBLING_TABS.slice(0, 3).map((tab) => tab.id)).toEqual(Object.keys(RUN.siblings));
    for (const lang of LANGS) expect(SIBLING_TABS.map((tab) => pageText(tab.key, lang)).join(" · ")).toBe("ME · Europe · Cyber · Unveiling");
    expect(SPEC).toContain("(ME · Europe · Cyber · Unveiling, the current one marked");
  });
});

// ── Titles and descriptions (SPEC §6 Metadata) ───────────────────────────────────────────────────

describe("pageTitle and metaDescription", () => {
  it("writes `<page> · <site name>` in each language, for each main tab", () => {
    expect(pageTitle("Ledger", "Unveiling Tracker")).toBe("Ledger · Unveiling Tracker");
    expect(pageTitle("發現紀錄", "Unveiling Tracker")).toBe("發現紀錄 · Unveiling Tracker");
    for (const lang of LANGS) {
      for (const tab of MAIN_TABS) {
        const title = pageTitle(pageText(tab.key, lang), RUN.site.name);
        expect(title).toBe(`${pageText(tab.key, lang)} · Unveiling Tracker`);
        expect(title.endsWith(" · Unveiling Tracker")).toBe(true);
      }
    }
    expect(pageTitle(longDateText("2026-11-08").en, RUN.site.name)).toBe("Sunday 8 November 2026 · Unveiling Tracker");
    expect(pageTitle(longDateText("2026-11-08").zh, RUN.site.name)).toBe("2026 年 11 月 8 日（週日） · Unveiling Tracker");
  });

  it("trims the white space round a page name or site name", () => {
    expect(pageTitle("  Ledger\n", " Unveiling Tracker ")).toBe("Ledger · Unveiling Tracker");
  });

  it("refuses a blank page name or site name", () => {
    for (const blank of ["", " ", "\n"]) {
      expect(() => pageTitle(blank, "Unveiling Tracker"), JSON.stringify(blank)).toThrow(RangeError);
      expect(() => pageTitle("Ledger", blank), JSON.stringify(blank)).toThrow(RangeError);
    }
  });

  it("describes a page by its first sentence, else by the tagline in the page's language", () => {
    const sentence = "A model solved a long-open problem in algebra.";
    for (const lang of LANGS) {
      const tagline = RUN.site.tagline[lang]!;
      expect(metaDescription(sentence, tagline)).toBe(sentence);
      expect(metaDescription(`  ${sentence}\n`, tagline)).toBe(sentence);
      for (const none of [null, undefined, "", "  ", "\n\t"]) expect(metaDescription(none, tagline), JSON.stringify(none)).toBe(tagline);
    }
    expect(metaDescription(sentence, "")).toBe(sentence);
    expect(() => metaDescription(null, "  ")).toThrow(RangeError);
  });
});

// ── The page frame ───────────────────────────────────────────────────────────────────────────────

describe("the page frame's functions", () => {
  it("noEditionYet: the home page's empty state, with the stale hour of run.json (reworded in R2, SPEC §6 \"Route table\")", () => {
    expect(noEditionYet(RUN.schedule.stale_after)).toEqual({
      en: "Nothing published yet. The tracker is updated each morning before 08:00 Taipei.",
      zh: "還沒有任何發布的內容。本站每天早上會在台北時間 08:00 前更新。",
    });
    expect(SPEC).toContain("\"Nothing published yet. The tracker is updated each morning before 08:00 Taipei.\" (`noEditionYet()`: the hour is `schedule.stale_after`)");
    expect(noEditionYet("07:30").en).toContain("before 07:30 Taipei");
    expect(noEditionYet("07:30").zh).toContain("台北時間 07:30 前");
    for (const good of ["00:00", "04:30", "09:59", "10:00", "12:34", "19:59", "20:00", "23:59"]) {
      expect(noEditionYet(good).en, good).toBe(`Nothing published yet. The tracker is updated each morning before ${good} Taipei.`);
    }
    for (const bad of ["8:00", "24:00", "23:60", "08:60", "", "08:00 ", " 08:00", "0800", "08:00\n", "ab:cd", "08:0", "08:000", "008:00", "-1:00", "08-00"]) {
      expect(() => noEditionYet(bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });

  it("staleBanner: Cyber's words with the date and Taipei's time of the last edition", () => {
    const expected = {
      en: "Not updated today. Last edition: 7 Nov 2026, 05:12 Taipei",
      zh: "今天還沒有更新。最新一期：2026 年 11 月 7 日 05:12（台北時間）",
    };
    expect(staleBanner("2026-11-07", T_PLUS8)).toEqual(expected);
    expect(staleBanner("2026-11-07", T_UTC)).toEqual(expected);
    expect(staleBanner("2025-12-30", "2025-12-30T23:59:59+08:00")).toEqual({
      en: "Not updated today. Last edition: 30 Dec 2025, 23:59 Taipei",
      zh: "今天還沒有更新。最新一期：2025 年 12 月 30 日 23:59（台北時間）",
    });
    expect(staleBanner("2026-11-07", "2026-11-06T16:00:00Z").en).toBe("Not updated today. Last edition: 7 Nov 2026, 00:00 Taipei");
    expect(() => staleBanner("2026-02-30", T_PLUS8)).toThrow();
    expect(() => staleBanner("2026-11-07", "yesterday")).toThrow();
  });

  it("lastUpdated: the footer's time, written as the stale banner writes it", () => {
    expect(lastUpdated("2026-11-07", T_PLUS8)).toEqual({
      en: "Last updated: 7 Nov 2026, 05:12 Taipei",
      zh: "最後更新：2026 年 11 月 7 日 05:12（台北時間）",
    });
    expect(lastUpdated("2026-11-07", T_UTC).en).toBe("Last updated: 7 Nov 2026, 05:12 Taipei");
    expect(() => lastUpdated("2026-13-01", T_PLUS8)).toThrow();
  });

  it("longDateText: the long date in each language, with its weekday", () => {
    const week = [
      ["2026-11-08", "Sunday 8 November 2026", "2026 年 11 月 8 日（週日）"],
      ["2026-11-09", "Monday 9 November 2026", "2026 年 11 月 9 日（週一）"],
      ["2026-11-10", "Tuesday 10 November 2026", "2026 年 11 月 10 日（週二）"],
      ["2026-11-11", "Wednesday 11 November 2026", "2026 年 11 月 11 日（週三）"],
      ["2026-11-12", "Thursday 12 November 2026", "2026 年 11 月 12 日（週四）"],
      ["2026-11-13", "Friday 13 November 2026", "2026 年 11 月 13 日（週五）"],
      ["2026-11-14", "Saturday 14 November 2026", "2026 年 11 月 14 日（週六）"],
      ["2026-01-01", "Thursday 1 January 2026", "2026 年 1 月 1 日（週四）"],
    ] as const;
    for (const [date, en, zh] of week) expect(longDateText(date), date).toEqual({ en, zh });
    for (const bad of ["2026-13-01", "2026-02-30", "8 November 2026", ""]) expect(() => longDateText(bad), bad).toThrow();
  });

  it("editionTime: the masthead's edition time, in Taipei whatever offset the timestamp has, with (late) after the stale hour", () => {
    expect(editionTime("2026-11-08T04:12:00+08:00", false)).toEqual({ en: "Published 04:12 Taipei", zh: "台北時間 04:12 發布" });
    expect(editionTime("2026-11-07T20:12:00Z", false)).toEqual({ en: "Published 04:12 Taipei", zh: "台北時間 04:12 發布" });
    expect(editionTime("2026-11-08T09:40:00+08:00", true)).toEqual({ en: "Published 09:40 Taipei (late)", zh: "台北時間 09:40 發布（延遲）" });
    expect(() => editionTime("noon", false)).toThrow();
  });
});

describe("the counts and lines", () => {
  const COUNTS = [
    [0, "0 findings", "0 項發現", "0 editions, newest first.", "共 0 期簡報，由新到舊。", "0 findings, newest first, grouped by year.", "共 0 項發現，由新到舊，依年份分組。", "Sources (0)", "來源（0）"],
    [1, "1 finding", "1 項發現", "1 edition, newest first.", "共 1 期簡報，由新到舊。", "1 finding, newest first, grouped by year.", "共 1 項發現，由新到舊，依年份分組。", "Sources (1)", "來源（1）"],
    [2, "2 findings", "2 項發現", "2 editions, newest first.", "共 2 期簡報，由新到舊。", "2 findings, newest first, grouped by year.", "共 2 項發現，由新到舊，依年份分組。", "Sources (2)", "來源（2）"],
    [1284, "1,284 findings", "1,284 項發現", "1,284 editions, newest first.", "共 1,284 期簡報，由新到舊。", "1,284 findings, newest first, grouped by year.", "共 1,284 項發現，由新到舊，依年份分組。", "Sources (1,284)", "來源（1,284）"],
  ] as const;

  it("findingCount, editionsLine, ledgerLine and sourcesSummary: singular for one, grouped from a thousand, in both languages", () => {
    for (const [n, findingEn, findingZh, editionsEn, editionsZh, ledgerEn, ledgerZh, sourcesEn, sourcesZh] of COUNTS) {
      expect(findingCount(n), `findingCount ${n}`).toEqual({ en: findingEn, zh: findingZh });
      expect(editionsLine(n), `editionsLine ${n}`).toEqual({ en: editionsEn, zh: editionsZh });
      expect(ledgerLine(n), `ledgerLine ${n}`).toEqual({ en: ledgerEn, zh: ledgerZh });
      expect(sourcesSummary(n), `sourcesSummary ${n}`).toEqual({ en: sourcesEn, zh: sourcesZh });
    }
    expect(editionsLine(10).en).toBe("10 editions, newest first.");
    expect(findingCount(Number.MAX_SAFE_INTEGER).en).toBe("9,007,199,254,740,991 findings");
  });

  it("refuses a count that is not a whole number of 0 or more", () => {
    const refused = (call: () => unknown, label: string): void => {
      expect(call, label).toThrow(RangeError);
      expect(call, label).toThrow(/A count is a whole number, 0 or more/);
    };
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
      refused(() => findingCount(bad), `findingCount ${bad}`);
      refused(() => editionsLine(bad), `editionsLine ${bad}`);
      refused(() => ledgerLine(bad), `ledgerLine ${bad}`);
      refused(() => sourcesSummary(bad), `sourcesSummary ${bad}`);
      refused(() => fieldCount(bad, 0), `fieldCount reported ${bad}`);
      refused(() => fieldCount(0, bad), `fieldCount counted ${bad}`);
      refused(() => holdSummary({ cases: 1, held: bad, fell: 0, open: 0 }, 182), `holdSummary held ${bad}`);
      refused(() => holdSummary({ cases: 1, held: 0, fell: 0, open: 0 }, bad), `holdSummary days ${bad}`);
      refused(() => landmarkCompare({ year: 2026, ai: bad, all: 9 }, { ai: 1, all: 2 }), `landmarkCompare ai ${bad}`);
    }
  });

  it("fieldCount: `<n> reported, <m> counted` and 「報導 <n> 項，計入 <m> 項」, as the spec writes them", () => {
    expect(fieldCount(5, 2)).toEqual({ en: "5 reported, 2 counted", zh: "報導 5 項，計入 2 項" });
    expect(fieldCount(0, 0)).toEqual({ en: "0 reported, 0 counted", zh: "報導 0 項，計入 0 項" });
    expect(fieldCount(1200, 3)).toEqual({ en: "1,200 reported, 3 counted", zh: "報導 1,200 項，計入 3 項" });
    expect(SPEC).toContain("`<n> reported, <m> counted`, `報導 <n> 項，計入 <m> 項`");
  });

  it("editionLabel: the edition's label, then English-only when the Chinese is missing", () => {
    expect(editionLabel("full", false)).toEqual({ en: "Full", zh: "完整版" });
    expect(editionLabel("full", true)).toEqual({ en: "Full, English-only", zh: "完整版，僅英文版" });
    expect(editionLabel("partial", true)).toEqual({ en: "Partial, English-only", zh: "不完整版，僅英文版" });
    expect(editionLabel("data_only", false)).toEqual({ en: "Data-only", zh: "僅數據版" });
    expect(editionLabel("data_only", true)).toEqual({ en: "Data-only, English-only", zh: "僅數據版，僅英文版" });
    for (const edition of EDITIONS) {
      expect(editionLabel(edition, true).en).toBe(`${EDITION_INFO[edition].en}, ${ENGLISH_ONLY_LABEL.en}`);
      expect(editionLabel(edition, false)).not.toBe(EDITION_INFO[edition]);
    }
  });
});

describe("the chips and the findings' functions", () => {
  it("ladderName: the LadderBar's accessible name, with the step of five, and the rung alone for Disputed and Retracted", () => {
    expect(ladderName("claimed")).toEqual({ en: "Verification: Claimed (1 of 5)", zh: "查證：宣稱（第 1 階，共 5 階）" });
    expect(ladderName("preprint")).toEqual({ en: "Verification: Preprint (2 of 5)", zh: "查證：預印本（第 2 階，共 5 階）" });
    expect(ladderName("checked")).toEqual({ en: "Verification: Checked (3 of 5)", zh: "查證：已查核（第 3 階，共 5 階）" });
    expect(ladderName("confirmed")).toEqual({ en: "Verification: Confirmed (4 of 5)", zh: "查證：已證實（第 4 階，共 5 階）" });
    expect(ladderName("applied")).toEqual({ en: "Verification: Applied (5 of 5)", zh: "查證：已應用（第 5 階，共 5 階）" });
    expect(ladderName("disputed")).toEqual({ en: "Verification: Disputed", zh: "查證：有爭議" });
    expect(ladderName("retracted")).toEqual({ en: "Verification: Retracted", zh: "查證：已撤稿" });
    expect(SPEC).toContain('"Verification: Checked (3 of 5)"');
    expect(RUNGS).toHaveLength(5);
  });

  it("significanceChip: the pips and the word, in capitals in English", () => {
    expect(significanceChip("landmark")).toEqual({ en: "●●●● LANDMARK", zh: "●●●● 里程碑" });
    expect(significanceChip("major")).toEqual({ en: "●●●○ MAJOR", zh: "●●●○ 重大" });
    expect(significanceChip("notable")).toEqual({ en: "●●○○ NOTABLE", zh: "●●○○ 值得注意" });
    expect(significanceChip("watch")).toEqual({ en: "●○○○ WATCH", zh: "●○○○ 觀察中" });
    for (const level of SIGNIFICANCE) expect(significanceChip(level).en.startsWith(SIGNIFICANCE_INFO[level].pips + " ")).toBe(true);
    expect(SPEC).toContain("`●●●○ MAJOR`");
  });

  it("claimedBy: `claimed by <maker>`, with a space in Chinese only where Latin text meets a Han character", () => {
    expect(claimedBy("Google DeepMind")).toEqual({ en: "claimed by Google DeepMind", zh: "Google DeepMind 自稱" });
    expect(claimedBy("OpenAI").zh).toBe("OpenAI 自稱");
    expect(claimedBy("Lab 42").zh).toBe("Lab 42 自稱");
    expect(claimedBy("智譜")).toEqual({ en: "claimed by 智譜", zh: "智譜自稱" });
    expect(claimedBy("中研院 AI")).toEqual({ en: "claimed by 中研院 AI", zh: "中研院 AI 自稱" });
    expect(claimedBy("中研院 AI 計畫")).toEqual({ en: "claimed by 中研院 AI 計畫", zh: "中研院 AI 計畫自稱" });
    expect(claimedBy("Mestrovi\u0107").zh).toBe("Mestrovi\u0107 自稱");
    expect(claimedBy("DeepMind (Google)").zh).toBe("DeepMind (Google)自稱");
    expect(claimedBy("  OpenAI \n")).toEqual({ en: "claimed by OpenAI", zh: "OpenAI 自稱" });
    for (const blank of ["", " ", "\n"]) expect(() => claimedBy(blank), JSON.stringify(blank)).toThrow(RangeError);
    expect(SPEC).toContain("`claimed by <maker>`");
  });

  it("rungChange: `from → to` in words, in each language", () => {
    expect(rungChange("preprint", "checked")).toEqual({ en: "Preprint → Checked", zh: "預印本 → 已查核" });
    expect(rungChange("checked", "disputed")).toEqual({ en: "Checked → Disputed", zh: "已查核 → 有爭議" });
    expect(rungChange("disputed", "claimed")).toEqual({ en: "Disputed → Claimed", zh: "有爭議 → 宣稱" });
    expect(rungChange("confirmed", "retracted")).toEqual({ en: "Confirmed → Retracted", zh: "已證實 → 已撤稿" });
    expect(rungChange("checked", "applied").en).toContain(chr(0x2192));
  });

  it("argumentBy and reactionLine: who said it, with Chinese punctuation in Chinese", () => {
    expect(argumentBy("Ada Lovelace")).toEqual({ en: "Argued by Ada Lovelace", zh: "論點提出者：Ada Lovelace" });
    expect(reactionLine("Ada Lovelace", "University of London")).toEqual({ en: "Ada Lovelace, University of London", zh: "Ada Lovelace，University of London" });
    expect(reactionLine("王小明", "中央研究院")).toEqual({ en: "王小明, 中央研究院", zh: "王小明，中央研究院" });
    expect(reactionLine("Ada Lovelace", "中央研究院").zh).toBe("Ada Lovelace，中央研究院");
    expect(argumentBy("王小明")).toEqual({ en: "Argued by 王小明", zh: "論點提出者：王小明" });
    expect(argumentBy(" Ada Lovelace\n")).toEqual({ en: "Argued by Ada Lovelace", zh: "論點提出者：Ada Lovelace" });
    expect(reactionLine(" Ada Lovelace ", "\tUniversity of London")).toEqual({ en: "Ada Lovelace, University of London", zh: "Ada Lovelace，University of London" });
    expect(() => argumentBy(" ")).toThrow(RangeError);
    expect(() => reactionLine("", "University of London")).toThrow(RangeError);
    expect(() => reactionLine("Ada Lovelace", "\n")).toThrow(RangeError);
  });

  it("whyToday, correctionWord and reportStatus: one label for each value of the vocabulary, as a fresh copy", () => {
    expect(WHY_TODAY.map((why) => whyToday(why))).toEqual([
      { en: "New this week", zh: "本週新進展" }, { en: "Anniversary", zh: "週年紀念" }, { en: "From the Ledger", zh: "取自發現紀錄" },
    ]);
    expect(CORRECTION_TYPES.map((type) => correctionWord(type))).toEqual([
      { en: "Corrected", zh: "已更正" }, { en: "Clarified", zh: "已釐清" }, { en: "Updated", zh: "已更新" }, { en: "Text removed", zh: "已移除文字" },
    ]);
    expect(REPORT_STATUS.map((status) => reportStatus(status))).toEqual([
      { en: "Open", zh: "待查核" }, { en: "Upheld", zh: "成立" }, { en: "Rejected", zh: "不成立" },
    ]);
    expect(whyToday("news")).not.toBe(PAGE_TEXT["deepdive.why.news"]);
    expect(correctionWord("removed")).not.toBe(PAGE_TEXT["correction.removed"]);
    expect(reportStatus("open")).not.toBe(PAGE_TEXT["report.open"]);
  });

  it("figureCaption: the credit as written, then the licence, and never without a credit", () => {
    const credit = "Figure 2 from Parker et al., Science (2025), CC BY 4.0";
    expect(figureCaption(credit, "CC-BY-4.0")).toEqual({
      en: `Credit: ${credit} · Licence: CC BY 4.0`,
      zh: `圖片出處：${credit} · 授權：CC BY 4.0`,
    });
    expect(figureCaption("Figure 1", "CC-BY-SA-4.0")).toEqual({ en: "Credit: Figure 1 · Licence: CC BY-SA 4.0", zh: "圖片出處：Figure 1 · 授權：CC BY-SA 4.0" });
    expect(figureCaption("Figure 1", "CC0-1.0")).toEqual({ en: "Credit: Figure 1 · Licence: CC0 1.0", zh: "圖片出處：Figure 1 · 授權：CC0 1.0" });
    expect(figureCaption("Figure 1", "public-domain")).toEqual({ en: "Credit: Figure 1 · Licence: Public domain", zh: "圖片出處：Figure 1 · 授權：公有領域" });
    expect(FIGURE_LICENCES.map((licence) => figureCaption("x", licence).en.split("Licence: ")[1])).toEqual(["CC BY 4.0", "CC BY-SA 4.0", "CC0 1.0", "Public domain"]);
    expect(figureCaption("  Figure 1 \n", "CC0-1.0")).toEqual({ en: "Credit: Figure 1 · Licence: CC0 1.0", zh: "圖片出處：Figure 1 · 授權：CC0 1.0" });
    for (const blank of ["", "  ", "\n"]) expect(() => figureCaption(blank, "CC0-1.0"), JSON.stringify(blank)).toThrow(RangeError);
  });
});

describe("the Ledger's facets", () => {
  it("yearLabel: a year as itself in English and with 年 in Chinese, from four digits only", () => {
    expect(yearLabel(2026)).toEqual({ en: "2026", zh: "2026 年" });
    expect(yearLabel("2015")).toEqual({ en: "2015", zh: "2015 年" });
    for (const bad of [99, "99", 999, "999", "20260", 2026.5, -2026, "abcd", "", " 2026", "2026 ", "２０２６"]) expect(() => yearLabel(bad), String(bad)).toThrow(RangeError);
  });

  it("facetHeading: the facet's name, then its value in each language", () => {
    expect(facetHeading("field", FIELD_INFO.biology)).toEqual({ en: "Field: Biology and medicine", zh: "領域：生物與醫學" });
    expect(facetHeading("rung", RUNG_INFO.checked)).toEqual({ en: "Rung: Checked", zh: "層級：已查核" });
    expect(facetHeading("role", AI_ROLE_INFO.ai_solved)).toEqual({ en: "AI role: AI-solved", zh: "AI 角色：AI 解出" });
    expect(facetHeading("year", yearLabel(2026))).toEqual({ en: "Year: 2026", zh: "年份：2026 年" });
  });
});

describe("the charts and counters' functions", () => {
  it("breakdownLabel: the five keys of the spec from the table, a year as itself, anything else null", () => {
    expect(breakdownLabel("1")).toEqual({ en: "Phase 1", zh: "臨床第 1 期" });
    expect(breakdownLabel("2")).toEqual({ en: "Phase 2", zh: "臨床第 2 期" });
    expect(breakdownLabel("3")).toEqual({ en: "Phase 3", zh: "臨床第 3 期" });
    expect(breakdownLabel("approved")).toEqual({ en: "Approved", zh: "已核准" });
    expect(breakdownLabel("total")).toEqual({ en: "Total", zh: "總計" });
    expect(breakdownLabel("2025")).toEqual({ en: "2025", zh: "2025 年" });
    for (const other of ["", "4", "0", "Approved", "TOTAL", "12345", "202", "2025x", " 2025", "constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(breakdownLabel(other), JSON.stringify(other)).toBeNull();
    }
    expect(breakdownLabel("1")).not.toBe(PAGE_TEXT["counters.phase1"]);
    expect(SPEC).toContain("The `breakdown` keys `1`, `2`, `3`, `approved` and `total` take their labels from `lib/page-text.ts`");
  });

  it("counterAsOf: a counter's date, in each language", () => {
    expect(counterAsOf("2026-11-07")).toEqual({ en: "as of 7 Nov 2026", zh: "截至 2026 年 11 月 7 日" });
    expect(counterAsOf("2025-01-31")).toEqual({ en: "as of 31 Jan 2025", zh: "截至 2025 年 1 月 31 日" });
    expect(() => counterAsOf("2025-02-30")).toThrow();
  });

  it("landmarkCompare: C as counts, the spec's example first, and the words for a tally of no Landmark", () => {
    expect(landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 4, all: 46 })).toEqual({
      en: "5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019",
      zh: "2026 年至今 9 項中有 5 項，2015 至 2019 年為 46 項中有 4 項",
    });
    expect(SPEC).toContain('"5 of 9 in 2026 so far, against 4 of 46 in 2015 to 2019"');
    expect(landmarkCompare({ year: 2026, ai: 0, all: 0 }, { ai: 4, all: 46 })).toEqual({
      en: "no Landmarks in 2026 so far, against 4 of 46 in 2015 to 2019",
      zh: "2026 年至今還沒有里程碑發現，2015 至 2019 年為 46 項中有 4 項",
    });
    expect(landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 0, all: 0 })).toEqual({
      en: "5 of 9 in 2026 so far, against no Landmarks in 2015 to 2019",
      zh: "2026 年至今 9 項中有 5 項，2015 至 2019 年沒有里程碑發現",
    });
    expect(landmarkCompare({ year: 2026, ai: 0, all: 0 }, { ai: 0, all: 0 })).toEqual({
      en: "no Landmarks in 2026 so far or in 2015 to 2019",
      zh: "2026 年至今和 2015 至 2019 年都沒有里程碑發現",
    });
    expect(landmarkCompare({ year: 2027, ai: 0, all: 12 }, { ai: 1200, all: 1500 }).en).toBe("0 of 12 in 2027 so far, against 1,200 of 1,500 in 2015 to 2019");
    expect(landmarkCompare({ year: 2026, ai: 1200, all: 1500 }, { ai: 4, all: 46 })).toEqual({
      en: "1,200 of 1,500 in 2026 so far, against 4 of 46 in 2015 to 2019",
      zh: "2026 年至今 1,500 項中有 1,200 項，2015 至 2019 年為 46 項中有 4 項",
    });
    expect(landmarkCompare({ year: 2026, ai: 5, all: 9 }, { ai: 0, all: 46 })).toEqual({
      en: "5 of 9 in 2026 so far, against 0 of 46 in 2015 to 2019",
      zh: "2026 年至今 9 項中有 5 項，2015 至 2019 年為 46 項中有 0 項",
    });
    expect(() => landmarkCompare({ year: 26, ai: 1, all: 2 }, { ai: 1, all: 2 })).toThrow(RangeError);
    expect(() => landmarkCompare({ year: 2026, ai: -1, all: 2 }, { ai: 1, all: 2 })).toThrow(RangeError);
    expect(() => landmarkCompare({ year: 2026, ai: 1, all: 2 }, { ai: 1, all: 2.5 })).toThrow(RangeError);
  });

  it("holdSummary: D's counts in a sentence, singular for one, and what a case is when there is none", () => {
    expect(holdSummary({ cases: 23, held: 15, fell: 3, open: 5 }, 182)).toEqual({
      en: "Of 23 AI claims first briefed at least 182 days ago, 15 held up, 3 fell and 5 are still open.",
      zh: "首次報導至少 182 天的 23 項 AI 說法中，15 項經得起檢驗，3 項經不起檢驗，5 項尚未定論。",
    });
    expect(holdSummary({ cases: 1, held: 0, fell: 0, open: 1 }, 182)).toEqual({
      en: "Of 1 AI claim first briefed at least 182 days ago, 0 held up, 0 fell and 1 is still open.",
      zh: "首次報導至少 182 天的 1 項 AI 說法中，0 項經得起檢驗，0 項經不起檢驗，1 項尚未定論。",
    });
    expect(holdSummary({ cases: 2, held: 1, fell: 0, open: 1 }, 90).en).toBe("Of 2 AI claims first briefed at least 90 days ago, 1 held up, 0 fell and 1 is still open.");
    expect(holdSummary({ cases: 3, held: 2, fell: 1, open: 0 }, 182).en).toBe("Of 3 AI claims first briefed at least 182 days ago, 2 held up, 1 fell and 0 are still open.");
    expect(holdSummary({ cases: 3, held: 1, fell: 0, open: 2 }, 1)).toEqual({
      en: "Of 3 AI claims first briefed at least 1 day ago, 1 held up, 0 fell and 2 are still open.",
      zh: "首次報導至少 1 天的 3 項 AI 說法中，1 項經得起檢驗，0 項經不起檢驗，2 項尚未定論。",
    });
    expect(holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 1).en).toBe("No AI claims to judge yet. A case is a claim first briefed at least 1 day ago.");
    expect(holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 90)).toEqual({
      en: "No AI claims to judge yet. A case is a claim first briefed at least 90 days ago.",
      zh: "還沒有可判斷的 AI 說法。案例是指首次報導至少 90 天的說法。",
    });
    expect(holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 1500).zh).toBe("還沒有可判斷的 AI 說法。案例是指首次報導至少 1,500 天的說法。");
    expect(holdSummary({ cases: 3, held: 1, fell: 0, open: 2 }, 0).en).toBe("Of 3 AI claims first briefed at least 0 days ago, 1 held up, 0 fell and 2 are still open.");
    expect(holdSummary({ cases: 3, held: 1, fell: 0, open: 2 }, 1500).zh).toContain("首次報導至少 1,500 天的 3 項");
    expect(holdSummary({ cases: 1500, held: 1000, fell: 300, open: 200 }, 182).en).toContain("Of 1,500 AI claims");
    expect(holdSummary({ cases: 0, held: 0, fell: 0, open: 0 }, 182)).toEqual({
      en: "No AI claims to judge yet. A case is a claim first briefed at least 182 days ago.",
      zh: "還沒有可判斷的 AI 說法。案例是指首次報導至少 182 天的說法。",
    });
    expect(() => holdSummary({ cases: 3, held: 1, fell: 1, open: -1 }, 182)).toThrow(RangeError);
    expect(() => holdSummary({ cases: 3, held: 1, fell: 1, open: 1 }, 1.5)).toThrow(RangeError);
  });
});

describe("what every function returns", () => {
  it("is a Bilingual, which an L10n can hold", () => {
    expectTypeOf(noEditionYet("08:00")).toEqualTypeOf<Bilingual>();
    expectTypeOf(staleBanner("2026-11-07", T_PLUS8)).toEqualTypeOf<Bilingual>();
    expectTypeOf(breakdownLabel("1")).toEqualTypeOf<Bilingual | null>();
    expectTypeOf(pageTitle("a", "b")).toBeString();
    expectTypeOf(pageText("nav.today", "en")).toBeString();
    for (const { name, text } of SAMPLES) {
      expect(Object.keys(text).sort(), name).toEqual(["en", "zh"]);
      expect(typeof text.en, name).toBe("string");
      expect(typeof text.zh, name).toBe("string");
    }
  });
});

// ── R2's keys and builders (SPEC §7 "Page text", "R2's keys and builders" and "Builders") ─────────────────────────────

/** The rows of the spec's key tables, `| \`key\` | English |`, by key: the English cell as written, with a trailing note cut off at " (". */
function specRows(): Map<string, string> {
  const rows = new Map<string, string>();
  for (const line of read("SPEC.md").split("\n")) {
    const m = /^\| `([a-z][A-Za-z0-9]*\.[A-Za-z0-9_.]+)`(?: \([^)]*\))? \| (.+) \|$/.exec(line);
    if (m !== null && !rows.has(m[1]!)) rows.set(m[1]!, m[2]!);
  }
  return rows;
}

const R2_KEYS = PAGE_TEXT_KEYS.filter((key) => /^(?:front|issue|learn)\.|^(?:nav\.(?:issues|learn))$|^trend\.counter\./.test(key));

describe("R2's page text keys (SPEC §7 \"Page text\", \"R2's keys and builders\")", () => {
  it("holds every key of the spec's table with the English the spec writes, and both languages", () => {
    const rows = specRows();
    const expected = [
      "nav.today", "nav.issues", "nav.learn", "finding.bigIfHolds", "finding.released", "badge.openName", "brief.filed", "charts.checkSpeed",
      "charts.checkSpeedCaption", "charts.route", "charts.cases", "charts.median", "charts.atFirst", "charts.tooFewCell", "charts.allRoutes", "methodology.routes",
      "methodology.checkSpeedTitle", "empty.issues", "empty.learn", "log.issue", "log.learn", "trend.paceMeans", "trend.checkSpeedMeans", ...R2_KEYS,
    ];
    expect(R2_KEYS.length).toBeGreaterThanOrEqual(48);
    for (const key of new Set(expected)) {
      const cell = rows.get(key);
      expect(cell, `${key} is a row of the spec's table`).toBeDefined();
      const en = PAGE_TEXT[key as PageTextKey].en;
      // The cell is the English, or the English followed by a note in brackets (the table headers of the R2 keys table).
      expect(cell === en || cell!.startsWith(`${en} (`), `${key}: ${cell}`).toBe(true);
      expect(PAGE_TEXT[key as PageTextKey].zh, key).toMatch(/\S/);
    }
  });

  it("has a sentence for every counter of config/counters.json but the frozen erdos_ai, and none for it", () => {
    const counters = (JSON.parse(read("config/counters.json")) as { counters: { id: string }[] }).counters.map((c) => c.id);
    expect(counters).toContain("erdos_ai");
    for (const id of counters) {
      const key = `trend.counter.${id}`;
      if (id === "erdos_ai") expect(PAGE_TEXT_KEYS as readonly string[], key).not.toContain(key);
      else expect(PAGE_TEXT_KEYS as readonly string[], key).toContain(key);
    }
    for (const key of PAGE_TEXT_KEYS.filter((k) => k.startsWith("trend.counter."))) expect(counters, key).toContain(key.slice("trend.counter.".length));
    // The test would not notice a counter added later with no key unless it can fail: a made-up id has none.
    expect(PAGE_TEXT_KEYS as readonly string[]).not.toContain("trend.counter.made_up");
  });

  it("reads the ladder's group names from the rung labels, so they cannot drift from lib/vocab.ts", () => {
    expect(PAGE_TEXT["issue.ladderChecked"]).toEqual({ en: RUNG_INFO.checked.en, zh: RUNG_INFO.checked.zh });
    expect(PAGE_TEXT["issue.ladderConfirmed"].zh).toBe(`${RUNG_INFO.confirmed.zh}或${RUNG_INFO.applied.zh}`);
    expect(PAGE_TEXT["issue.ladderFell"].zh).toBe(`${RUNG_INFO.disputed.zh}或${RUNG_INFO.retracted.zh}`);
    expect(PAGE_TEXT["issue.ladderConfirmed"].en).toBe(`${RUNG_INFO.confirmed.en} or ${RUNG_INFO.applied.en.toLowerCase()}`);
    expect(PAGE_TEXT["issue.ladderFell"].en).toBe(`${RUNG_INFO.disputed.en} or ${RUNG_INFO.retracted.en.toLowerCase()}`);
  });

  it("says no text anywhere that a result checked when first public is left out or not timed (SPEC §7 \"Page text\", §5.10)", () => {
    for (const { name, text } of ALL) {
      expect(text.en.toLowerCase(), name).not.toContain("not timed");
      expect(text.en.toLowerCase(), name).not.toMatch(/left out of the median|not counted in the median|excluded from the median/);
    }
  });
});

describe("the dated sentences (SPEC §7 Page text: the rules date)", () => {
  it("are three keys that hold the token <date> once, and no other key holds it", () => {
    expect([...RULES_DATED_KEYS]).toEqual(["charts.landmarksOldBar", "methodology.checkSpeed", "methodology.rulesWidened"]);
    for (const key of PAGE_TEXT_KEYS) {
      const holds = PAGE_TEXT[key].en.includes("<date>");
      expect(holds, key).toBe((RULES_DATED_KEYS as readonly string[]).includes(key));
      expect(PAGE_TEXT[key].zh.includes("<date>"), key).toBe(holds);
      if (holds) {
        // Once in each language, as the title says (the sentences state one date).
        expect(PAGE_TEXT[key].en.split("<date>").length - 1, `${key} (en)`).toBe(1);
        expect(PAGE_TEXT[key].zh.split("<date>").length - 1, `${key} (zh)`).toBe(1);
      }
    }
  });

  it("rulesDated() writes the date in `shortDate()`'s form and in Chinese, the spec's sentences for 21 Dec 2026, and nothing else changes", () => {
    const c = rulesDated("charts.landmarksOldBar", "2026-12-21");
    expect(c.en).toBe("Counted by the Landmark bar in force before 21 Dec 2026, so the years compare fairly with 2015 to 2019. C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.");
    expect(c.zh).toBe("依 2026 年 12 月 21 日之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。");
    // The spec's key table writes the sentence as it prints for a file dated 21 Dec 2026 (SPEC §7 Page text).
    expect(specRows().get("charts.landmarksOldBar")).toBe(c.en);
    expect(rulesDated("charts.landmarksOldBar", "2026-12-10").en).toContain("before 10 Dec 2026,");
    const m = rulesDated("methodology.checkSpeed", "2026-12-21");
    expect(m.en).not.toContain("<date>");
    expect(SPEC).toContain(m.en);
    expect(m.zh).toContain("2026 年 12 月 21 日");
    const w = rulesDated("methodology.rulesWidened", "2026-12-21");
    expect(w.en).toContain("The rules widened on 21 Dec 2026.");
    expect(w.en).toContain("Pace C keeps counting by the Landmark bar in force before that date");
    expect(() => rulesDated("charts.landmarksCaption" as never, "2026-12-21")).toThrow(RangeError);
    expect(() => rulesDated("charts.landmarksOldBar", "2026-13-01")).toThrow();
  });

  it("methodology.checkSpeed names the window and the least number of results that run.json holds, so a changed setting fails here", () => {
    const run = JSON.parse(read("config/run.json")) as { pace: { check_speed_weeks: number; check_speed_min_cases: number } };
    const text = PAGE_TEXT["methodology.checkSpeed"];
    expect(text.en).toContain(`over the past ${run.pace.check_speed_weeks} weeks`);
    expect(text.en).toContain(`Below ${run.pace.check_speed_min_cases} results a figure reads too few to judge yet.`);
    expect(text.zh).toContain(`過去 ${run.pace.check_speed_weeks} 週`);
    expect(text.zh).toContain(`少於 ${run.pace.check_speed_min_cases} 項`);
    expect(PAGE_TEXT["charts.checkSpeedCaption"].en).toContain(`past ${run.pace.check_speed_weeks} weeks`);
    // The 0-day rule of §5.10 is said plainly.
    expect(text.en).toContain("counts as 0 days, and the table says how many did");
  });

  it("methodology.paceCD carries the old-bar fact without a date, since Methodology prints it with no metrics file at hand", () => {
    expect(PAGE_TEXT["methodology.paceCD"].en).toContain("keeps the Landmark bar in force before the rules widened");
    expect(PAGE_TEXT["methodology.paceCD"].en).not.toContain("<date>");
    expect(PAGE_TEXT["methodology.paceCD"].en).toContain("a year may list more AI Landmarks than C counts");
  });

  // C's 2026 row (SPEC §5.5 exclusion (c), §7 Page text): the same two sentences close C's caption and Methodology's C paragraph. The Ledger's own
  // 2026 lists are added in batches, so they must be true before the first batch, between batches and after the last: they name no end point, say
  // no "only" (a Landmark that a morning files and that is on no list counts too) and make no calendar claim, and the catch-up's findings stay out.
  const C_2026 = {
    en: "C's 2026 row takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches, so it can still change. The 2026 catch-up's findings stay out.",
    zh: "C 的 2026 年數字會納入發現紀錄自有名單上的 2026 年里程碑發現，這些發現是分批加入的，所以數字仍可能變動。2026 年補登專刊所報導的發現不計入 C。",
  } as const;
  const oneOf = (text: string, part: string): boolean => text.split(part).length - 1 === 1;

  it("charts.landmarksOldBar and methodology.paceCD each carry the two sentences on C's 2026 row once, in both languages (SPEC §5.5 exclusion (c), §7 Page text)", () => {
    for (const key of ["charts.landmarksOldBar", "methodology.paceCD"] as const) {
      expect(oneOf(PAGE_TEXT[key].en, C_2026.en), `${key} (en)`).toBe(true);
      expect(oneOf(PAGE_TEXT[key].zh, C_2026.zh), `${key} (zh)`).toBe(true);
    }
    // The dated key holds the old-bar sentence, then these two, and still holds its date token once in each language.
    expect(rulesDated("charts.landmarksOldBar", "2026-12-21").en).toBe(`Counted by the Landmark bar in force before 21 Dec 2026, so the years compare fairly with 2015 to 2019. ${C_2026.en}`);
    expect(rulesDated("charts.landmarksOldBar", "2026-12-21").zh).toBe(`依 2026 年 12 月 21 日之前施行的里程碑標準計算，使各年份能與 2015 至 2019 年公平比較。${C_2026.zh}`);
    // Methodology's paragraph puts them after the wider-bar sentence and before D.
    expect(PAGE_TEXT["methodology.paceCD"].en).toContain(`so a year may list more AI Landmarks than C counts. ${C_2026.en} D is the Hold rate`);
    expect(PAGE_TEXT["methodology.paceCD"].zh).toContain(`可能比 C 計算的更多。${C_2026.zh}D 是經得起檢驗的比率`);
    // A key that does not carry them fails the check above: the rules-widened note does not.
    expect(PAGE_TEXT["methodology.rulesWidened"].en).not.toContain("catch-up");
    expect(PAGE_TEXT["methodology.rulesWidened"].zh).not.toContain("補登");
  });

  it("claims no end point, no 'only' and no calendar for C's 2026 row, so it is true before the first batch, between batches, after the last and in later years", () => {
    // What the old wording did and this one must not: an end point ("until all of 2026's Landmarks ... are added", complete, closed), an
    // "only" (false for a Landmark a morning files that is on no list), a claim that the catch-up's own Landmarks wait to be counted, or a
    // calendar claim ("the year so far" is false from January 2027, when the 2026 row is a whole year).
    const END_POINT_EN = /\buntil\b|\ball of 2026\b|\bevery 2026\b|\bfull 2026\b|\bcomplete|\bfinished\b|\bclosed\b|\bonly\b/i;
    const END_POINT_ZH = /全部補齊|補齊之前|之前，C|完整|已補齊|僅|只有|只算/;
    const CALENDAR_EN = /\bso far\b|\bthis year\b|\bto date\b/i;
    const CALENDAR_ZH = /至今|今年|目前為止/;
    // The sentences of a key that speak of 2026, cut from the stored text itself (not from `C_2026`), so another sentence of the paragraph, such as
    // D's, is not judged here and a harmless edit to it cannot fail this test.
    const about2026 = (text: string, sentence: RegExp): string[] => text.split(sentence).filter((part) => part.includes("2026"));
    for (const key of ["charts.landmarksOldBar", "methodology.paceCD"] as const) {
      const en = about2026(PAGE_TEXT[key].en, /(?<=\.)\s+/);
      const zh = about2026(PAGE_TEXT[key].zh, /(?<=。)/);
      // Two sentences in each language, so the checks below cannot pass on an empty set.
      expect(en, `${key} (en)`).toHaveLength(2);
      expect(zh, `${key} (zh)`).toHaveLength(2);
      expect(en.join(" "), `${key} (en)`).not.toMatch(END_POINT_EN);
      expect(en.join(" "), `${key} (en)`).not.toMatch(CALENDAR_EN);
      expect(zh.join(""), `${key} (zh)`).not.toMatch(END_POINT_ZH);
      expect(zh.join(""), `${key} (zh)`).not.toMatch(CALENDAR_ZH);
      // What it does say: the Ledger's lists are added as they come, in batches, so the row can change, and the catch-up's findings stay out.
      for (const part of ["as they are added", "in batches", "so it can still change"]) expect(en[0], `${key} (en): ${part}`).toContain(part);
      expect(en[1], `${key} (en)`).toContain("catch-up's findings stay out");
      for (const part of ["分批加入", "仍可能變動"]) expect(zh[0], `${key} (zh): ${part}`).toContain(part);
      expect(zh[1], `${key} (zh)`).toContain("補登專刊");
      expect(zh[1], `${key} (zh)`).toContain("不計入 C");
      // In Chinese 補登 names the catch-up alone: the Ledger's batches are 加入, so the two sentences cannot read as one thing.
      expect(zh[0], `${key} (zh)`).not.toContain("補");
    }
    // The checks above can fail: the sentence this PR replaced and a "so far" sentence each trip them.
    expect("C leaves out every 2026 catch-up Landmark until all of 2026's Landmarks from the Ledger's own lists are added.").toMatch(END_POINT_EN);
    expect("在發現紀錄自有名單上的 2026 年里程碑發現全部補齊之前，C 不計入 2026 年補登的任何里程碑發現。").toMatch(END_POINT_ZH);
    expect("C's 2026 row is for the year so far: it takes in Landmarks from the Ledger's own 2026 lists as they are added, in batches.").toMatch(CALENDAR_EN);
    expect("C 的 2026 年數字是年初至今的累計：發現紀錄自有名單上的 2026 年里程碑發現，會隨著分批補入而陸續納入。").toMatch(CALENDAR_ZH);
  });

  it("rulesWidened() is the note of §7 Charts and takes any real date", () => {
    expect(rulesWidened("2026-12-21")).toEqual({
      en: "Rules widened on 21 Dec 2026: since then a result can reach Checked through any of five public outside checks, not mostly peer review.",
      zh: "規則於 2026 年 12 月 21 日放寬：自此，一項成果可以透過五種公開的外部查核中的任何一種達到「已查核」，不再主要依賴同儕審查。",
    });
    expect(SPEC).toContain('"Rules widened on 21 Dec 2026: since then a result can reach Checked through any of five public outside checks, not mostly peer review."');
    expect(rulesWidened("2027-01-05").en).toContain("on 5 Jan 2027:");
    expect(() => rulesWidened("2026-02-30")).toThrow();
  });
});

describe("checkSpeedLine() (SPEC §7 Page text)", () => {
  const SINCE = "2026-12-21";

  it("is the median sentence for a cell that is not too few, with the optional sentences after it", () => {
    expect(checkSpeedLine({ cases: 14, median_days: 12, too_few: false }, 0, 0, SINCE).en).toBe(
      "Check speed: a median of 12 days from a result's first public record to its first outside check, over 14 results in the past year.",
    );
    expect(checkSpeedLine({ cases: 14, median_days: 12, too_few: false }, 2, 3, SINCE).en).toBe(
      "Check speed: a median of 12 days from a result's first public record to its first outside check, over 14 results in the past year. "
      + "3 of them were already checked when first public. 2 claims from the past year are still waiting for a check.",
    );
    expect(checkSpeedLine({ cases: 14, median_days: 12, too_few: false }, 2, 0, SINCE).en).toBe(
      "Check speed: a median of 12 days from a result's first public record to its first outside check, over 14 results in the past year. "
      + "2 claims from the past year are still waiting for a check.",
    );
    expect(checkSpeedLine({ cases: 14, median_days: 12, too_few: false }, 0, 3, SINCE).en).toMatch(/ 3 of them were already checked when first public\.$/);
  });

  it("uses the singular forms for 1 and writes a median of 0 days", () => {
    expect(checkSpeedLine({ cases: 1, median_days: 1, too_few: false }, 1, 1, SINCE).en).toBe(
      "Check speed: a median of 1 day from a result's first public record to its first outside check, over 1 result in the past year. "
      + "1 of them was already checked when first public. 1 claim from the past year is still waiting for a check.",
    );
    expect(checkSpeedLine({ cases: 8, median_days: 0, too_few: false }, 0, 8, SINCE).en).toContain("a median of 0 days");
    expect(checkSpeedLine({ cases: 1234, median_days: 1200, too_few: false }, 0, 0, SINCE).en).toContain("a median of 1,200 days");
  });

  it("is the too-few form for a cell that is too few: its cases since the date, 'no results' for 0, then the waiting sentence and no at-first sentence", () => {
    expect(checkSpeedLine({ cases: 3, median_days: null, too_few: true }, 0, 2, SINCE).en).toBe("Check speed: too few to judge yet, with 3 results checked since 21 Dec 2026.");
    expect(checkSpeedLine({ cases: 1, median_days: null, too_few: true }, 1, 0, SINCE).en).toBe(
      "Check speed: too few to judge yet, with 1 result checked since 21 Dec 2026. 1 claim from the past year is still waiting for a check.",
    );
    expect(checkSpeedLine({ cases: 0, median_days: null, too_few: true }, 4, 0, SINCE).en).toBe(
      "Check speed: too few to judge yet, with no results checked since 21 Dec 2026. 4 claims from the past year are still waiting for a check.",
    );
    expect(checkSpeedLine({ cases: 0, median_days: null, too_few: true }, 0, 0, SINCE).en).not.toContain("waiting");
  });

  it("is in Chinese too, with the same figures", () => {
    expect(checkSpeedLine({ cases: 14, median_days: 12, too_few: false }, 2, 3, SINCE).zh).toBe(
      "查核速度：過去一年有 14 項成果，從首次公開紀錄到首次外部查核的中位數為 12 天。其中 3 項在首次公開時就已查核。過去一年有 2 項說法仍在等待查核。",
    );
    expect(checkSpeedLine({ cases: 3, median_days: null, too_few: true }, 0, 0, SINCE).zh).toBe("查核速度：案例太少，尚無法判斷；自 2026 年 12 月 21 日起，已查核的成果有 3 項。");
    expect(checkSpeedLine({ cases: 0, median_days: null, too_few: true }, 0, 0, SINCE).zh).toContain("還沒有已查核的成果");
  });

  it("throws for a cell that is not too few and has no median, and for a count that is not a whole number", () => {
    expect(() => checkSpeedLine({ cases: 5, median_days: null, too_few: false }, 0, 0, SINCE)).toThrow(RangeError);
    expect(() => checkSpeedLine({ cases: 5, median_days: 2, too_few: false }, -1, 0, SINCE)).not.toThrow();
    expect(() => checkSpeedLine({ cases: 5, median_days: 2, too_few: false }, 1.5, 0, SINCE)).toThrow(RangeError);
    expect(() => checkSpeedLine({ cases: 5, median_days: 2, too_few: false }, 0, 0, "2026-02-30")).not.toThrow();
    expect(() => checkSpeedLine({ cases: 3, median_days: null, too_few: true }, 0, 0, "2026-02-30")).toThrow();
  });
});

describe("the front page and issue builders (SPEC §7 \"Page text\", \"Builders\")", () => {
  it("frontSpan: the three kinds of week, as the spec writes them", () => {
    expect(frontSpan(ISSUE_OPEN).en).toBe("Since the issue of Saturday 12 December 2026");
    expect(frontSpan(ISSUE_DAY).en).toBe("The week of the issue of Saturday 12 December 2026");
    expect(frontSpan(DAYS_WEEK).en).toBe("The 7 days to Tuesday 15 December 2026");
    for (const quote of ["Since the issue of Saturday 12 December 2026", "The week of the issue of Saturday 12 December 2026", "The 7 days to Tuesday 15 December 2026"]) {
      expect(SPEC).toContain(`"${quote}"`);
    }
    expect(frontSpan(ISSUE_OPEN).zh).toBe("自 2026 年 12 月 12 日（週六）那期專刊起");
    expect(frontSpan(DAYS_WEEK).zh).toBe("截至 2026 年 12 月 15 日（週二）的 7 天");
    // An open or issue week with no issue is a mistake of the caller, not a line to print.
    expect(() => frontSpan({ kind: "open", from: "2026-12-13", to: "2026-12-15", issue: null })).toThrow(RangeError);
  });

  it("quietWeek: the three kinds, then the ranked count with its double-count clause when the status files hold one", () => {
    const none = { ranked: null, mornings: 0 };
    expect(quietWeek(ISSUE_OPEN, none).en).toBe("Nothing at Notable or above has been filed since the issue of 12 Dec.");
    expect(quietWeek(ISSUE_DAY, none).en).toBe("Nothing at Notable or above was filed in the week of the issue of 12 Dec.");
    expect(quietWeek(DAYS_WEEK, none).en).toBe("Nothing at Notable or above has been filed in the 7 days to 15 Dec.");
    expect(quietWeek(ISSUE_OPEN, { ranked: 780, mornings: 4 }).en).toBe(
      "Nothing at Notable or above has been filed since the issue of 12 Dec. Over 4 mornings the run ranked 780 candidates; a candidate can be ranked on more than one morning.",
    );
    expect(quietWeek(DAYS_WEEK, { ranked: 1, mornings: 1 }).en).toContain("Over 1 morning the run ranked 1 candidate;");
    expect(quietWeek(DAYS_WEEK, { ranked: 0, mornings: 2 }).en).toContain("ranked 0 candidates;");
    expect(quietWeek(DAYS_WEEK, { ranked: 12345, mornings: 7 }).en).toContain("ranked 12,345 candidates");
    expect(quietWeek(ISSUE_OPEN, { ranked: 780, mornings: 4 }).zh).toBe(
      "自 12 月 12 日那期專刊以來，沒有任何歸檔的發現達到「值得注意」或更高等級。這 4 個早晨共對 780 個候選項目排序；同一個候選項目可能在不止一個早晨被排序。",
    );
    // The line names the bar through the vocabulary, so a renamed level cannot drift.
    expect(quietWeek(DAYS_WEEK, none).en).toContain(SIGNIFICANCE_INFO.notable.en);
    expect(quietWeek(DAYS_WEEK, none).zh).toContain(SIGNIFICANCE_INFO.notable.zh);
  });

  it("issueTitle and specialIssueTitle: a weekly issue by its Saturday, a special one by its own title, and none for a special id nobody titled", () => {
    expect(issueTitle({ format: "weekly", id: "2026-12-12", date: "2026-12-12" }).en).toBe("Issue of Saturday 12 December 2026");
    expect(issueTitle({ format: "weekly", id: "2026-12-12", date: "2026-12-12" }).zh).toBe("2026 年 12 月 12 日（週六）專刊");
    expect(issueTitle({ format: "special", id: "2026-so-far", date: "2026-12-20" })).toEqual({ en: "2026 so far", zh: "2026 年至今" });
    expect(specialIssueTitle("2027-so-far").en).toBe("2027 so far");
    for (const id of ["2026-year-end", "so-far", "2026-so-far-2", "26-so-far", "", "2026-12-12"]) expect(() => specialIssueTitle(id), id).toThrow(/No title for the special issue/);
    expect(() => issueTitle({ format: "special", id: "2026-recap", date: "2026-12-20" })).toThrow(RangeError);
    // A weekly issue's title never reads its id: the date is the id's twin, and a special id is not a date.
    expect(issueTitle({ format: "weekly", id: "ignored", date: "2026-12-19" }).en).toBe("Issue of Saturday 19 December 2026");
  });

  it("issueCovers: a weekly issue names the days before its covers, a special one its covers as stored", () => {
    expect(issueCovers(WEEKLY).en).toBe("News of Saturday 5 to Friday 11 December 2026");
    expect(SPEC).toContain('"News of Saturday 5 to Friday 11 December 2026"');
    expect(issueCovers(MONTH_END).en).toBe("News of Saturday 28 November to Friday 4 December 2026");
    expect(issueCovers(YEAR_END).en).toBe("News of Saturday 26 December 2026 to Friday 1 January 2027");
    expect(issueCovers(SPECIAL).en).toBe("Results of 1 January to 7 December 2026");
    expect(SPEC).toContain('"Results of 1 January to 7 December 2026"');
    expect(issueCovers(SPECIAL_ONE_MONTH).en).toBe("Results of 1 to 7 December 2026");
    expect(issueCovers(WEEKLY).zh).toBe("2026 年 12 月 5 日（週六）至 12 月 11 日（週五）的消息");
    expect(issueCovers(SPECIAL).zh).toBe("2026 年 1 月 1 日至 12 月 7 日的成果");
    expect(issueCovers(YEAR_END).zh).toBe("2026 年 12 月 26 日（週六）至 2027 年 1 月 1 日（週五）的消息");
  });

  it("issueCoversShort names the same two days as issueCovers, for the chat edition", () => {
    expect(issueCoversShort(WEEKLY).en).toBe("5 Dec to 11 Dec 2026");
    expect(issueCoversShort(SPECIAL).en).toBe("1 Jan to 7 Dec 2026");
    expect(issueCoversShort(YEAR_END).en).toBe("26 Dec 2026 to 1 Jan 2027");
    expect(SPEC).toContain('weekly "5 Dec to 11 Dec 2026"; special "1 Jan to 7 Dec 2026"');
    expect(issueCoversShort(WEEKLY).zh).toBe("2026 年 12 月 5 日至 12 月 11 日");
    // The days of the long form are the days of the short one, for each shape of week.
    for (const issue of [WEEKLY, MONTH_END, YEAR_END, SPECIAL, SPECIAL_ONE_MONTH]) {
      const days = issueCoversShort(issue).en.split(" to ");
      const long = issueCovers(issue).en;
      expect(days.length, issue.id).toBe(2);
      const dayNumbers = (text: string) => [...text.matchAll(/\b(\d{1,2})\b(?! \d{4}\b)/g)].map((m) => m[1]);
      expect(dayNumbers(long.replace(/ (\d{4})\b/g, " Y$1")).sort(), issue.date).toEqual(dayNumbers(days.join(" to ").replace(/ (\d{4})\b/g, " Y$1")).sort());
    }
  });

  it("firstRecord, learnDates, waitingSince, andMore and catchUpLine: the spec's forms", () => {
    expect(firstRecord("2026-03-14").en).toBe("First record 14 Mar 2026");
    expect(learnDates("2026-12-12", "2026-12-19").en).toBe("Published 12 Dec 2026 · First used in the issue of 19 Dec 2026");
    expect(learnDates("2026-12-12", null).en).toBe("Published 12 Dec 2026 · Held for a later issue");
    expect(learnDates("2026-12-12", null).en).toContain(PAGE_TEXT["learn.unused"].en);
    expect(learnDates("2026-12-12", "2026-12-19").zh).toBe("發布於 2026 年 12 月 12 日 · 首次用於 2026 年 12 月 19 日的專刊");
    expect(waitingSince("2026-10-03").en).toBe("Waiting since 3 Oct 2026");
    expect(andMore(3).en).toBe("and 3 more");
    expect(andMore(1234).en).toBe("and 1,234 more");
    expect(() => andMore(-1)).toThrow(RangeError);
    expect(() => andMore(1.5)).toThrow(RangeError);
    expect(catchUpLine("2026-12-20", "2026-03-14").en).toBe("Catch-up: reported on 20 Dec 2026, first record 14 Mar 2026");
    for (const quote of ["First record 14 Mar 2026", "Waiting since 3 Oct 2026", "and 3 more", "Catch-up: reported on 20 Dec 2026, first record 14 Mar 2026"]) {
      expect(SPEC).toContain(`"${quote}"`);
    }
    expect(SPEC).toContain('"Published 12 Dec 2026 · First used in the issue of 19 Dec 2026"');
  });

  it("feedBreakingTitle and feedDayTitle: the feed's two new titles", () => {
    expect(feedBreakingTitle("A proof found by a computer").en).toBe("Breaking: A proof found by a computer");
    expect(feedBreakingTitle("  Padded  ").en).toBe("Breaking: Padded");
    expect(() => feedBreakingTitle("   ")).toThrow(RangeError);
    expect(feedDayTitle("2026-12-15", 2).en).toBe("Filed 2 findings: Tuesday 15 December 2026");
    expect(feedDayTitle("2026-12-15", 1).en).toBe("Filed 1 finding: Tuesday 15 December 2026");
    expect(feedDayTitle("2026-12-15", 2).zh).toBe("歸檔 2 項發現：2026 年 12 月 15 日（週二）");
    expect(SPEC).toContain('"Filed 2 findings: Tuesday 15 December 2026"');
  });

  it("ladderName with a route keeps today's sentence first and adds the route; with none it is exactly today's", () => {
    expect(ladderName("checked", "rerun").en).toBe("Verification: Checked (3 of 5), route: rerun by another team");
    expect(SPEC).toContain('"Verification: Checked (3 of 5), route: rerun by another team"');
    expect(ladderName("checked", null)).toEqual(ladderName("checked"));
    expect(ladderName("checked").en).toBe("Verification: Checked (3 of 5)");
    // A route's Chinese label is P6's: the Chinese sentence leaves the route out until then.
    expect(ladderName("checked", "rerun").zh).toBe(ladderName("checked").zh);
    for (const route of RUNG_ROUTES) {
      expect(ladderName("confirmed", route).en.startsWith(ladderName("confirmed").en), route).toBe(true);
      expect(ladderName("confirmed", route).en.endsWith(`route: ${RUNG_ROUTE_INFO[route].en}`), route).toBe(true);
    }
    expect(ladderName("retracted", "record").en).toBe("Verification: Retracted, route: publisher's record");
  });
});

// ── The source files ─────────────────────────────────────────────────────────────────────────────

describe("lib/page-text.ts and this test", () => {
  it("hold no em dash and no en dash outside digits (NO_EM_DASH), and no tab", () => {
    for (const [file, text] of [["lib/page-text.ts", SOURCE], ["tests/page-text.test.ts", THIS_FILE]] as const) {
      const rest = text.replace(new RegExp(`(?<=\\d)${EN}(?=\\d)`, "g"), "");
      expect(rest, file).not.toContain(EM);
      expect(rest, file).not.toContain(EN);
      expect(text, file).not.toContain("\t");
    }
  });

  it("is pure: it reads no config, no file, no clock and no environment, and imports no React", () => {
    expect(SOURCE).not.toMatch(/from "(?:node:|fs|path|react|next)/);
    expect(SOURCE).not.toMatch(/from "(?:\.\/|\.\.\/|@\/)(?:config|site|content)"/);
    expect(SOURCE).not.toMatch(/\bDate\.now\b|new Date\(|\bprocess\.|\brequire\(|\bfetch\(|Math\.random/);
    expect(SOURCE).not.toMatch(/dangerouslySetInnerHTML/);
    for (const m of SOURCE.matchAll(/^import (?:type )?\{[^}]*\} from "([^"]+)";/gms)) expect(m[1], m[0]).toMatch(/^\.\//);
  });

  it("has every exported function run by this test", () => {
    const names = [...SOURCE.matchAll(/^export function (\w+)/gm)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThanOrEqual(26);
    for (const name of names) expect(THIS_FILE, name).toMatch(new RegExp(`\\b${name}\\(`));
    for (const name of ["PAGE_TEXT", "PAGE_TEXT_KEYS", "MAIN_TABS", "SIBLING_TABS"]) expect(THIS_FILE, name).toContain(name);
  });

  it("names no URL", () => {
    expect(SOURCE).not.toMatch(/https?:\/\//);
  });
});

describe("the finding components' builders", () => {
  it("rungRecorded names the date and who recorded the rung, in both languages, one wording for each source", () => {
    expect(rungRecorded("agent", "2026-10-09")).toEqual({ en: "Recorded 9 Oct 2026 by Claude", zh: "2026 年 10 月 9 日由 Claude 記錄" });
    expect(rungRecorded("script", "2026-10-09")).toEqual({ en: "Recorded 9 Oct 2026 by script", zh: "2026 年 10 月 9 日由程式記錄" });
    expect(rungRecorded("seed", "2026-10-09")).toEqual({ en: "Recorded 9 Oct 2026 in the Ledger", zh: "2026 年 10 月 9 日記錄於發現紀錄" });
  });

  it("rungRecorded words a catch-up entry as a Ledger entry, as SPEC §7 says (no page throws on one)", () => {
    expect(rungRecorded("catch_up", "2026-10-09")).toEqual(rungRecorded("seed", "2026-10-09"));
  });

  it("rungRecorded refuses a date that does not exist and a source that is none of the four", () => {
    expect(() => rungRecorded("agent", "2026-02-30")).toThrow();
    expect(() => rungRecorded("agent", "not a date")).toThrow();
    expect(() => rungRecorded("human" as never, "2026-10-09")).toThrow(RangeError);
  });
});

describe("the brief components' builders", () => {
  it("readTitle names the title it leads to, in both languages, and refuses a blank one", () => {
    expect(readTitle("A tiling result")).toEqual({ en: "Read: A tiling result", zh: "閱讀：A tiling result" });
    expect(readTitle("  A tiling result  ").en).toBe("Read: A tiling result");
    for (const blank of ["", "   ", "\n"]) expect(() => readTitle(blank), JSON.stringify(blank)).toThrow(RangeError);
  });

  it("sourceNumber counts from the number it is given and refuses what is not a count", () => {
    expect(sourceNumber(3)).toEqual({ en: "Source 3", zh: "來源 3" });
    expect(sourceNumber(1284).en).toBe("Source 1,284");
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => sourceNumber(bad), String(bad)).toThrow(RangeError);
  });

  it("editionTarget writes the edition's long date and the word for an edition, and refuses a date that does not exist", () => {
    expect(editionTarget("2026-10-18")).toEqual({ en: "Sunday 18 October 2026 edition", zh: "2026 年 10 月 18 日（週日）簡報" });
    expect(editionTarget("2026-10-12").en).toBe("Monday 12 October 2026 edition");
    expect(() => editionTarget("2026-02-30")).toThrow();
    expect(() => editionTarget("not a date")).toThrow();
  });
});

describe("the charts' builders and shared words", () => {
  it("weeksText is a length in whole weeks, one word for each language, shared by the Methodology prose and the charts' summaries", () => {
    expect(weeksText(13)).toEqual({ en: "13 weeks", zh: "13 週" });
    expect(weeksText(1)).toEqual({ en: "1 week", zh: "1 週" });
    expect(weeksText(0)).toEqual({ en: "0 weeks", zh: "0 週" });
    expect(weeksText(1200).en).toBe("1,200 weeks");
    for (const bad of [-1, 1.5, Number.NaN]) expect(() => weeksText(bad), String(bad)).toThrow(RangeError);
  });

  it("frozenCounterLine is the line the spec quotes, with the counter's own unit, in both languages", () => {
    const line = frozenCounterLine(69, { en: "problems", zh: "個問題" }, "2026-06-30");
    expect(line).toEqual({ en: "69 problems, as of 2026-06-30; its source is no longer updated", zh: "69 個問題，截至 2026-06-30；其資料來源已不再更新" });
    expect(SPEC).toContain('("69 problems, as of 2026-06-30; its source is no longer updated")');
    expect(frozenCounterLine(1200, { en: "problems", zh: "個問題" }, "2026-06-30").en).toBe("1,200 problems, as of 2026-06-30; its source is no longer updated");
  });

  it("frozenCounterLine throws on a count that is not a whole number of 0 or more, and on a blank unit or date", () => {
    const unit = { en: "problems", zh: "個問題" };
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(() => frozenCounterLine(bad, unit, "2026-06-30"), String(bad)).toThrow(RangeError);
    expect(() => frozenCounterLine(1, { en: " ", zh: "個問題" }, "2026-06-30")).toThrow(/unit/i);
    expect(() => frozenCounterLine(1, { en: "problems", zh: " " }, "2026-06-30")).toThrow(/unit/i);
    expect(() => frozenCounterLine(1, unit, " ")).toThrow(/date/i);
  });

  it("the summaries' shared words are table strings, so they cannot drift from the table", () => {
    expect(pageText("charts.leadingJournals", "en")).toBe("Leading journals");
    expect(pageText("charts.allPapers", "zh")).toBe("所有論文");
    expect(pageText("charts.landmarksSummary", "en")).toBe("Landmarks with an AI role among all Landmarks, by year, oldest first.");
    expect(PAGE_TEXT["charts.b"].en.startsWith(PAGE_TEXT["charts.allPapers"].en)).toBe(true);
  });
});

describe("the strings of the Glossary, what fell, Methodology and About", () => {
  const RUN_PACE = CONFIG.run.pace;

  it("shortDateText: a date as a list prints it, in each language, and refuses one that does not exist", () => {
    expect(shortDateText("2026-11-07")).toEqual({ en: "7 Nov 2026", zh: "2026 年 11 月 7 日" });
    expect(shortDateText("2026-01-01").en).toBe("1 Jan 2026");
    expect(() => shortDateText("2026-02-30")).toThrow();
    expect(() => shortDateText("yesterday")).toThrow();
  });

  it("fellSince: the date the finding fell, after the word since (自 and 起 in Chinese)", () => {
    expect(fellSince("2026-11-07")).toEqual({ en: "since 7 Nov 2026", zh: "自 2026 年 11 月 7 日起" });
    expect(() => fellSince("2026-13-01")).toThrow();
  });

  it("paceWindows: the window and the provisional weeks come from the arguments, in both languages, and run.json's are 13 and 8", () => {
    expect(RUN_PACE.window_weeks).toBe(13);
    expect(RUN_PACE.provisional_weeks).toBe(8);
    const text = paceWindows(RUN_PACE.window_weeks, RUN_PACE.provisional_weeks);
    expect(text.en).toContain("the latest 13 weeks with 2015 to 2019");
    expect(text.en).toContain("the same 13 weeks a year earlier");
    expect(text.en).toContain("The newest 8 weeks are provisional");
    expect(text.zh).toContain("最近 13 週與 2015 至 2019 年");
    expect(text.zh).toContain("最新的 8 週屬於暫定");
    expect(paceWindows(4, 2).en).toContain("latest 4 weeks");
    expect(paceWindows(1, 1).en).toContain("latest 1 week with");
    expect(paceWindows(1, 1).en).toContain("The newest 1 week is provisional because OpenAlex is still adding papers to it: it is charted");
  });

  it("paceVerdicts: the 80% interval, the minimum ratio both ways and the minimum cases, from the arguments (run.json's are 30 and 1.25)", () => {
    expect(RUN_PACE.min_cases).toBe(30);
    expect(RUN_PACE.min_ratio).toBe(1.25);
    const text = paceVerdicts(RUN_PACE.min_cases, RUN_PACE.min_ratio);
    expect(text.en).toContain("80% interval");
    expect(text.en).toContain("at least 1.25 times the baseline's");
    expect(text.en).toContain("divided by 1.25");
    expect(text.en).toContain("fewer than 30 papers");
    expect(text.zh).toContain("80% 區間");
    expect(text.zh).toContain("至少是基準的 1.25 倍");
    expect(text.zh).toContain("少於 30 篇");
    expect(paceVerdicts(50, 1.5).en).toContain("fewer than 50 papers");
    expect(() => paceVerdicts(30, 1)).toThrow();
    expect(() => paceVerdicts(30, Number.NaN)).toThrow();
  });

  it("journalsCounted: says '16 leading journals' with the 14 left out and why, as the spec's route table does", () => {
    const text = journalsCounted(16, 14);
    expect(text.en).toContain("A compares 16 leading journals");
    expect(text.en).toContain("The other 14");
    expect(text.en).toContain("Nature, Cell, The Lancet");
    expect(text.en).toContain("lack abstracts in OpenAlex before 2021");
    expect(text.zh).toContain("A 比較 16 種主要期刊");
    expect(text.zh).toContain("另外 14 種期刊");
    expect(SPEC).toContain("16 leading journals");
    expect(SPEC).toContain("Nature, Cell, The Lancet and others lack abstracts in OpenAlex before 2021");
    expect(() => journalsCounted(-1, 0)).toThrow();
    expect(() => journalsCounted(1.5, 0)).toThrow();
  });

  it("journalsCounted: agrees in number and says nothing of journals left out when none is", () => {
    expect(journalsCounted(1, 0)).toEqual({ en: "A compares 1 leading journal.", zh: "A 比較 1 種主要期刊。" });
    expect(journalsCounted(30, 0).en).toBe("A compares 30 leading journals.");
    expect(journalsCounted(30, 0).en).not.toContain("left out");
    const one = journalsCounted(29, 1);
    expect(one.en).toContain("A compares 29 leading journals.");
    expect(one.en).toContain("The other journal that the tracker follows is left out of A: it lacks abstracts in OpenAlex before 2021");
    expect(one.en).not.toContain("Nature, Cell");
    expect(one.zh).toContain("另外一種期刊不納入 A：它在 OpenAlex 中");
    expect(one.zh).not.toContain("Nature");
    expect(journalsCounted(16, 14).en).toContain("The other 14 that the tracker follows are left out of A: Nature, Cell, The Lancet and others lack abstracts in OpenAlex before 2021");
  });

  it("allowlistGroup: each group's label with its size, in both languages", () => {
    expect(allowlistGroup("publishers", 36)).toEqual({ en: "Publishers (36)", zh: "出版機構（36）" });
    expect(allowlistGroup("registries", 7)).toEqual({ en: "Registries (7)", zh: "登錄平台（7）" });
    expect(allowlistGroup("resolvers", 4).en).toBe("Identifier resolvers (4)");
    expect(allowlistGroup("reactions", 1284).en).toBe("Expert-reaction sources (1,284)");
    expect(() => allowlistGroup("publishers", 1.5)).toThrow();
  });

  it("feedsNote, feedDaysOk and fewerStatusDays: the days, the dates and the counts, in both languages", () => {
    expect(feedsNote(14, "2026-10-05", "2026-10-18")).toEqual({
      en: "Each feed the tracker reads, from its last check on each of the 14 most recent days with a status file (5 Oct 2026 to 18 Oct 2026).",
      zh: "本站讀取的每個資料來源，取自最近 14 天中有狀態檔的每一天的最後一次檢查（2026 年 10 月 5 日至 2026 年 10 月 18 日）。",
    });
    expect(() => feedsNote(14, "2026-10-05", "2026-02-30")).toThrow();
    expect(feedDaysOk(11, 14)).toEqual({ en: "11 of 14 days ok", zh: "14 天中有 11 天正常" });
    expect(feedDaysOk(0, 0).en).toBe("0 of 0 days ok");
    expect(fewerStatusDays(14)).toEqual({ en: "Fewer than 14 days of status so far.", zh: "目前不到 14 天的狀態紀錄。" });
    expect(() => feedDaysOk(-1, 3)).toThrow();
  });

  it("feedStatusLabel: one label for each feed status of the status schema, and for a day that listed no feed, as fresh copies", () => {
    const labels = [...FEED_STATUS, "not_run"].map((status) => feedStatusLabel(status as "ok"));
    expect(labels.map((l) => l.en)).toEqual(["OK", "Stale", "Failed", "Skipped", "Not run"]);
    expect(new Set(labels.map((l) => l.zh)).size).toBe(5);
    expect(feedStatusLabel("ok")).toEqual({ en: PAGE_TEXT["feeds.ok"].en, zh: PAGE_TEXT["feeds.ok"].zh });
    expect(feedStatusLabel("ok")).not.toBe(PAGE_TEXT["feeds.ok"]);
  });

  it("reportDates: received while a report is open, and decided once it has a date", () => {
    expect(reportDates("2026-11-06", null)).toEqual({ en: "Received 6 Nov 2026", zh: "2026 年 11 月 6 日收到" });
    expect(reportDates("2026-11-06", "2026-11-07")).toEqual({ en: "Received 6 Nov 2026, decided 7 Nov 2026", zh: "2026 年 11 月 6 日收到，2026 年 11 月 7 日處理" });
    expect(() => reportDates("2026-11-31", null)).toThrow();
  });

  it("holds the spec's own figures where the prose quotes them: the uneven weeks of section 5.4 and the three fields of the report form", () => {
    expect(PAGE_TEXT["methodology.paceUneven"].en).toContain("1.7 to 2.1 times");
    expect(SPEC).toContain("1.7 to 2.1 times as many");
    expect(PAGE_TEXT["methodology.paceUneven"].en).toContain("4 weeks at a time");
    expect(PAGE_TEXT["about.reportText"].en).toContain("three things only");
    expect(PAGE_TEXT["about.reportText"].zh).toContain("三項");
    expect(PAGE_TEXT["about.how1"].en).toContain("preprint");
    expect(PAGE_TEXT["about.writer"].en).toContain("no person edits it");
  });

  it("keeps the About prose to the spec's own rule that the brief is written without human review, as the footer says", () => {
    expect(PAGE_TEXT["footer.written"].en).toContain("without human review");
    expect(PAGE_TEXT["about.writer"].en).toContain("Claude, Anthropic's AI");
    expect(PAGE_TEXT["about.writer"].zh).toContain("Anthropic 的 AI Claude");
  });

  it("about.how3 says what the drafting sandbox can do as routine/agent-settings.json and SPEC §9.4 grant it: it reads, searches and opens pages, runs no program and writes only its draft", () => {
    const settings = JSON.parse(read("routine/agent-settings.json")) as { permissions: { allow: string[]; deny: string[] } };
    const { allow, deny } = settings.permissions;
    // The claim is true only while the settings allow a search and a page fetch, and refuse a shell and a write outside the draft.
    expect(allow).toEqual(expect.arrayContaining(["WebSearch", "WebFetch", "Read"]));
    expect(deny).toContain("Bash");
    expect(allow.filter((rule) => /^(?:Write|Edit)\(/.test(rule))).toEqual(["Write(drafts/**)", "Edit(drafts/**)"]);
    expect(SPEC).toContain("--tools WebSearch,WebFetch,Read,Glob,Grep,Write,Edit");
    const { en, zh } = PAGE_TEXT["about.how3"];
    expect(en).toContain("search and open web pages");
    expect(en).toContain("cannot run programs or change the site");
    expect(en).toContain("primary record for every claim");
    expect(en).not.toMatch(/\bonly\b/);
    expect(zh).toContain("搜尋並開啟網頁");
    expect(zh).toContain("不能執行程式或更動網站");
    expect(zh).not.toContain("只能");
  });
});

describe("the layout's strings (the 404's second link and the feed's item title)", () => {
  it("notFound.home is the front-page link that sits beside the archive link, in both languages", () => {
    expect(pageText("notFound.home", "en")).toBe("Back to the home page");
    expect(pageText("notFound.home", "zh")).toBe("回到首頁");
    expect(pageText("notFound.home", "en")).not.toBe(pageText("notFound.link", "en"));
  });

  it("feedItemTitle: the long date alone for a full edition, and the kind after it for any other", () => {
    expect(feedItemTitle("2026-10-18", "full")).toEqual({ en: "Sunday 18 October 2026", zh: "2026 年 10 月 18 日（週日）" });
    expect(feedItemTitle("2026-10-15", "data_only")).toEqual({ en: "Thursday 15 October 2026 · Data-only", zh: "2026 年 10 月 15 日（週四），僅數據版" });
    expect(feedItemTitle("2026-10-16", "partial")).toEqual({ en: "Friday 16 October 2026 · Partial", zh: "2026 年 10 月 16 日（週五），不完整版" });
  });

  it("feedItemTitle: a full edition's title is its page's title text (longDateText), and the kind is the vocabulary's label", () => {
    for (const date of ["2026-10-12", "2026-10-18", "2026-12-31"]) {
      expect(feedItemTitle(date, "full")).toEqual({ en: longDateText(date).en, zh: longDateText(date).zh });
      for (const edition of ["partial", "data_only"] as const) {
        expect(feedItemTitle(date, edition).en).toBe(`${longDateText(date).en} · ${EDITION_INFO[edition].en}`);
        expect(feedItemTitle(date, edition).zh).toBe(`${longDateText(date).zh}，${EDITION_INFO[edition].zh}`);
      }
    }
  });

  it("feedItemTitle: throws on a date that does not exist, so a bad edition never reaches the feed", () => {
    expect(() => feedItemTitle("2026-02-30", "full")).toThrow();
    expect(() => feedItemTitle("tomorrow", "data_only")).toThrow();
  });
});
