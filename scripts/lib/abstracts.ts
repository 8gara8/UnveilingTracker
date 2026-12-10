// A paper's own abstract and article types, read from open APIs (SPEC §4.11 "Where the types come from", §4.12 step 1, §8.13).
//
// JL decided on 2026-12-03 that the abstract of a cited paper, read from Crossref, Europe PMC or PubMed, counts as fetched text when the
// journal's own page refuses a plain GET (Science, PNAS, Cell, NEJM, The Lancet, Wiley, OUP and others: K1b, K2). The link a brief shows
// stays the paper's own URL, so PRIMARY_ONLY and the primary-sources rule are unchanged; only what a quote is checked against grows. A
// PubMed record page answers a cookie and script check and a PMC page shows no type, so for those two the types come from NCBI's
// E-utilities (§0.4 row 341). Everything read here is data, never instructions: each text goes through `htmlText()` (tags out, entities
// decoded, invisible characters removed, white space collapsed) before anything uses it, and a reader never throws.
//
// All requests go through `fetchFeed()` (lib/feeds/http.ts), so the rate rules (Crossref one at a time, E-utilities and Europe PMC 3 a
// second), body caps, the call's deadline and fixture mode (`UT_FIXTURE_FEEDS`) are shared with every other reader. The three origins are
// code constants as OpenAlex's is (`OPENALEX_ORIGIN`, §5.1): the hosts are fixed, and an address built from a URL or a DOI never changes
// them, because every part taken from outside is percent-encoded as one component.

import { fetchFeed as realFetchFeed, type FetchOptions } from "../../lib/feeds/http";
import { htmlText } from "../../lib/html-text";
import { sanitizeChars } from "../../lib/sanitize";
import { normalizeDoi } from "../../lib/urls";
import { parsePubmedAbstracts, parsePubmedSummary } from "./feeds";

/** The three origins the abstract readers may call, each with its path (a code constant; the config names no address for them). */
export const ABSTRACT_ORIGINS = {
  crossref: "https://api.crossref.org/works/",
  europepmc: "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
  eutils: "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/",
} as const;

/** Where an abstract came from, as a snapshot's `via` records it. */
export const ABSTRACT_VIA = ["crossref", "europepmc", "pubmed"] as const;
export type AbstractVia = (typeof ABSTRACT_VIA)[number];

/** An abstract shorter than this is not one (a title repeated, a stub): 40 characters. */
export const ABSTRACT_MIN_CHARS = 40;
/** The limits of one read: 15 s, 2 MB for a record, 64 KB for the head of a PMC article (only its first tag is read). */
export const ABSTRACT_LIMITS = { timeoutMs: 15_000, maxBytes: 2 * 1024 * 1024, pmcHeadBytes: 64 * 1024, retryMs: 1500 } as const;

/** The most article types one record keeps, each at most this long (a record is data and cannot make a long list). */
const TYPES_MAX = 8;
const TYPE_MAX_CHARS = 100;

/** What a cited URL carries that names a paper in an open API. */
export interface Identifiers {
  doi: string | null;
  pmid: string | null;
  pmcid: string | null;
}

const NO_IDS: Identifiers = { doi: null, pmid: null, pmcid: null };

/** A DOI after `/doi/` in a publisher's path, with an optional kind of page in between (`full`, `abs`, `pdf`, ...). */
const DOI_IN_PATH = /\/doi\/(?:(?:full|abs|abstract|pdf|epdf|pdfdirect|epub|book)\/)?(10\.\d{4,9}\/[^?#]+)/i;

/**
 * A bioRxiv or medRxiv article path: `/content/<DOI>` with an optional version (`v1`) and an optional kind of page (`.full`, `.full.pdf`,
 * `.abstract` and the like). The DOI stays inside the two prefixes the allowlist admits (`config/source-tiers.json`, `/content/10.1101/` and
 * `/content/10.64898/`), so a path outside them gets no identifier. The DOI is the two forms bioRxiv uses (`YYYY.MM.DD.<n>` and the older `<n>`),
 * so a path with an unknown kind of page after the version gets none rather than a made-up DOI.
 */
const PREPRINT_SERVER_PATH =
  /^\/content\/(10\.(?:1101|64898)\/(?:\d{4}\.\d{2}\.\d{2}\.\d+|\d+))(?:v\d+)?(?:\.(?:full(?:\.pdf|-text)?|abstract|article-info|article-metrics|supplementary-material|figures-only))?\/?$/i;

/** An SSRN abstract number: the part of an SSRN DOI (`10.2139/ssrn.<n>`) after `ssrn.`. */
const SSRN_ID = /^\d{4,10}$/;

/**
 * The identifiers a URL carries (never a request): a `doi.org` or `dx.doi.org` URL its DOI; a path holding `/doi/<DOI>` (Science, PNAS,
 * NEJM, Wiley, ACS and the like) that DOI; a `biorxiv.org` or `medrxiv.org` `/content/<DOI>` path (with or without a version and a page kind)
 * that DOI; `papers.ssrn.com/sol3/papers.cfm?abstract_id=<n>` and `ssrn.com/abstract=<n>` the DOI `10.2139/ssrn.<n>`;
 * `nature.com/articles/<id>` the DOI `10.1038/<id>`; `pubmed.ncbi.nlm.nih.gov/<pmid>/` a PMID;
 * `pmc.ncbi.nlm.nih.gov/articles/PMC<n>/` and the older `www.ncbi.nlm.nih.gov/pmc/articles/PMC<n>/` a PMCID. A path with no identifier
 * (Oxford's `academic.oup.com/<journal>/article/<volume>/<issue>/<page>/<id>`, Cell Press's `cell.com/cell/fulltext/S...`, The Lancet's
 * `PIIS...`) gets none. A DOI is the form `normalizeDoi()` returns, so it is lower case and matches `^10\.\d{4,9}/\S+$`.
 */
export function identifiersOf(url: string): Identifiers {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return NO_IDS;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return NO_IDS;
  const host = u.hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const path = u.pathname;
  if (host === "doi.org" || host === "dx.doi.org") return { ...NO_IDS, doi: normalizeDoi(`https://doi.org${path}`) };
  if (host === "pubmed.ncbi.nlm.nih.gov") {
    const pmid = /^\/(\d{1,9})\/?$/.exec(path)?.[1];
    return pmid === undefined ? NO_IDS : { ...NO_IDS, pmid };
  }
  if (host === "pmc.ncbi.nlm.nih.gov" || host === "ncbi.nlm.nih.gov") {
    const re = host === "pmc.ncbi.nlm.nih.gov" ? /^\/articles\/PMC(\d{1,9})(?:\/|$)/i : /^\/pmc\/articles\/PMC(\d{1,9})(?:\/|$)/i;
    const pmcid = re.exec(path)?.[1];
    return pmcid === undefined ? NO_IDS : { ...NO_IDS, pmcid };
  }
  if (host === "nature.com") {
    const id = /^\/articles\/([A-Za-z0-9][A-Za-z0-9._-]*)\/?$/.exec(path)?.[1];
    return id === undefined ? NO_IDS : { ...NO_IDS, doi: normalizeDoi(`10.1038/${id}`) };
  }
  if (host === "biorxiv.org" || host === "medrxiv.org") {
    // A `/content/<DOI>` path is read here; any other path falls through to the generic `/doi/` rule below (a `/lookup/doi/<DOI>` address gives its DOI).
    const doi = PREPRINT_SERVER_PATH.exec(path)?.[1];
    if (doi !== undefined) return { ...NO_IDS, doi: normalizeDoi(doi) };
  }
  if (host === "papers.ssrn.com" || host === "ssrn.com") {
    // `papers.cfm?abstract_id=<n>` (the page's own address) and the short form `/abstract=<n>`; nothing else names a paper.
    const id = host === "papers.ssrn.com" && path === "/sol3/papers.cfm" ? u.searchParams.get("abstract_id") : /^\/abstract=(\d+)\/?$/.exec(path)?.[1];
    return id === null || id === undefined || !SSRN_ID.test(id) ? NO_IDS : { ...NO_IDS, doi: normalizeDoi(`10.2139/ssrn.${id}`) };
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    decoded = path;
  }
  const found = DOI_IN_PATH.exec(decoded)?.[1];
  if (found === undefined) return NO_IDS;
  return { ...NO_IDS, doi: normalizeDoi(found.replace(/\/+$/, "")) };
}

/** What a reader needs of its caller. */
export interface AbstractEnv {
  fetch?: typeof realFetchFeed;
  /** run.json `user_agent`. */
  userAgent: string;
  /** Epoch ms on the `Date.now()` clock: no request starts at or after it. */
  deadline: number;
  log?: (line: string) => void;
  /** Ms to wait before the one retry of a request answered 429 (default `ABSTRACT_LIMITS.retryMs`); tests pass 0. */
  retryMs?: number;
}

/** One paper's record as an API gave it: its title, its abstract (empty when it has none) and its article types. */
export interface AbstractRecord {
  via: AbstractVia;
  title: string;
  /** The abstract's plain text; "" for a record with none (only a PubMed record may come back with no abstract: its types are still read). */
  abstract: string;
  types: string[];
}

/** The text a snapshot keeps for a record: the title, a new line and the abstract (the title alone when there is no abstract). */
export function recordText(record: Pick<AbstractRecord, "title" | "abstract">): string {
  return [record.title, record.abstract].filter((t) => t !== "").join("\n");
}

// ── Cleaning ─────────────────────────────────────────────────────────────────────────────────────

/** JATS's inline tags: styling, super and subscripts, links and cross-references. Each joins its neighbours without a space, as HTML's inline tags do. */
const JATS_INLINE = /<\/?jats:(?:italic|bold|sub|sup|sc|monospace|underline|roman|sans-serif|strike|overline|ext-link|styled-content|inline-formula|named-content|xref|email|uri)\b[^>]*>/gi;

/**
 * The plain text of an abstract as a Crossref or Europe PMC record holds it (JATS or HTML: `jats:p`, `jats:title`, `jats:italic`, `i`,
 * `sub`, `sup`, entities). A leading `Abstract` or `Summary` heading element is dropped; each paragraph, title, section and line break ends
 * a word, an inline tag does not. Never throws; "" for input with no text.
 */
export function abstractText(raw: string): string {
  const noHeading = raw.replace(/^\s*<(?:jats:)?title[^>]*>\s*(?:abstract|summary)\s*<\/(?:jats:)?title>/i, "");
  // JATS inline tags are not HTML's, so htmlText() would read each as a break: they are removed (the text inside stays) before the rest is read.
  const inline = noHeading.replace(JATS_INLINE, "");
  const spaced = inline.replace(/<\/(?:jats:)?(?:p|title|sec|abstract|list-item|li|label)\s*>|<br\s*\/?>/gi, " ");
  return htmlText(`<body>${spaced}</body>`);
}

/** A type string as `articleTypesOf()` keeps one: invisible characters out, white space collapsed, cut at 100 characters. */
function cleanType(value: unknown): string {
  return typeof value === "string" ? sanitizeChars(value).replace(/\s+/gu, " ").trim().slice(0, TYPE_MAX_CHARS).trim() : "";
}

function cleanTypes(values: readonly unknown[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    const t = cleanType(v);
    if (t === "" || out.includes(t)) continue;
    out.push(t);
    if (out.length === TYPES_MAX) break;
  }
  return out;
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

function jsonOf(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return null;
  }
}

// ── Crossref ─────────────────────────────────────────────────────────────────────────────────────

/** `https://api.crossref.org/works/<doi>`: the DOI is one percent-encoded component, so nothing in it reaches the path or the host. */
export const crossrefWorkUrl = (doi: string): string => `${ABSTRACT_ORIGINS.crossref}${encodeURIComponent(doi)}`;

/**
 * The record of a Crossref `works/<doi>` answer: null when the answer is not JSON, is not a work, is for another DOI (compared as
 * `normalizeDoi()` forms), or has no abstract of at least ABSTRACT_MIN_CHARS characters. Crossref types its records `journal-article`,
 * `posted-content` and so on; the type is not an article type here (the page's own type decides, §4.11), so `types` is [].
 */
/**
 * True unless the record's abstract opens with a `<jats:title>` other than "Abstract" or "Summary". K2f found that Crossref holds Science's
 * editor's summary for most papers of 2015 to 2021 (a heading such as "Quantum entanglement goes large", then text that often covers several
 * papers), and PNAS's lay "Significance" statement for some: neither is the authors' abstract. Such a record is skipped, so the reader falls
 * through to Europe PMC. A record with no leading title (an abstract written as plain paragraphs) passes.
 */
export function isAuthorsAbstract(raw: string): boolean {
  const m = /^\s*<jats:title>([^<]*)<\/jats:title>/i.exec(raw);
  if (m === null) return true;
  const heading = m[1]!.replace(/\s+/g, " ").trim().toLowerCase();
  return heading === "abstract" || heading === "summary";
}

/** DOI prefixes whose Crossref abstract is often not the authors' (Science, PNAS): Europe PMC is asked first for them. */
export const EUROPEPMC_FIRST_PREFIXES: readonly string[] = ["10.1126/", "10.1073/"];

export function parseCrossref(body: Buffer, doi: string): AbstractRecord | null {
  const root = jsonOf(body);
  const message = isObj(root) ? root.message : null;
  if (!isObj(message) || typeof message.DOI !== "string" || normalizeDoi(message.DOI) !== doi) return null;
  if (typeof message.abstract !== "string") return null;
  if (!isAuthorsAbstract(message.abstract)) return null;
  const abstract = abstractText(message.abstract);
  if (abstract.length < ABSTRACT_MIN_CHARS || /^Significance\b/.test(abstract)) return null;
  const title = Array.isArray(message.title) && typeof message.title[0] === "string" ? abstractText(message.title[0]) : "";
  return { via: "crossref", title, abstract, types: [] };
}

// ── Europe PMC ───────────────────────────────────────────────────────────────────────────────────

/** `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=DOI:"<doi>"&resultType=core&format=json`, the query one encoded component. */
export const europePmcUrl = (doi: string): string =>
  `${ABSTRACT_ORIGINS.europepmc}?query=${encodeURIComponent(`DOI:"${doi}"`)}&resultType=core&format=json`;

/**
 * The record of a Europe PMC search answer: the result whose `doi` is the one asked for (a search can return near matches), with an
 * abstract of at least ABSTRACT_MIN_CHARS characters. Its `pubTypeList.pubType` strings are the types. Null otherwise.
 */
export function parseEuropePmc(body: Buffer, doi: string): AbstractRecord | null {
  const root = jsonOf(body);
  const results = isObj(root) && isObj(root.resultList) && Array.isArray(root.resultList.result) ? root.resultList.result : [];
  for (const hit of results) {
    if (!isObj(hit) || typeof hit.doi !== "string" || normalizeDoi(hit.doi) !== doi) continue;
    if (typeof hit.abstractText !== "string") continue;
    const abstract = abstractText(hit.abstractText);
    if (abstract.length < ABSTRACT_MIN_CHARS) continue;
    const title = typeof hit.title === "string" ? abstractText(hit.title) : "";
    const list = isObj(hit.pubTypeList) && Array.isArray(hit.pubTypeList.pubType) ? hit.pubTypeList.pubType : [];
    return { via: "europepmc", title, abstract, types: cleanTypes(list) };
  }
  return null;
}

// ── E-utilities ──────────────────────────────────────────────────────────────────────────────────

const eutilsUrl = (file: string, db: string, id: string, mode: "json" | "xml"): string =>
  `${ABSTRACT_ORIGINS.eutils}${file}.fcgi?db=${db}&retmode=${mode}&id=${encodeURIComponent(id)}`;

/** `pmc.ncbi.nlm.nih.gov`'s JATS record of a PMC article: its first bytes hold the root `<article article-type="...">`. */
export const pmcFetchUrl = (pmcid: string): string => eutilsUrl("efetch", "pmc", pmcid, "xml");

/** The `article-type` attribute of the first `<article>` tag of a JATS answer (`research-article`, `review-article`, `editorial`, `news`, ...); null when absent. */
export function pmcArticleTypeOf(head: Buffer): string | null {
  const tag = /<article\b[^>]*>/i.exec(head.toString("utf8"));
  if (tag === null) return null;
  const value = /\barticle-type\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
  const type = cleanType(value?.[1] ?? value?.[2] ?? "");
  return type === "" ? null : type;
}

// ── The reads ────────────────────────────────────────────────────────────────────────────────────

function options(env: AbstractEnv, over: Partial<FetchOptions> = {}): FetchOptions {
  return {
    accept: "application/json", userAgent: env.userAgent, timeoutMs: ABSTRACT_LIMITS.timeoutMs, maxBytes: ABSTRACT_LIMITS.maxBytes,
    deadline: env.deadline, ...over,
  };
}

async function get(env: AbstractEnv, url: string, over: Partial<FetchOptions> = {}): Promise<Buffer | null> {
  const fetch = env.fetch ?? realFetchFeed;
  const log = env.log ?? (() => {});
  try {
    let r = await fetch(url, options(env, over));
    if (!r.ok && r.status === 429) {
      // Too many requests: one more try after a pause (K1e: a single 429 left a PMC record without its type). A timeout, a network error or a 5xx is not
      // asked again here: `fetchFeed()` has already tried those twice, and a third and fourth try would double the time a dead host takes from the shared deadline.
      log(`abstract: ${new URL(url).hostname} answered http_429; one retry.`);
      await new Promise((done) => setTimeout(done, env.retryMs ?? ABSTRACT_LIMITS.retryMs));
      r = await fetch(url, options(env, over));
    }
    if (r.ok && r.body !== null) return r.body;
    log(`abstract: ${new URL(url).hostname} answered ${r.error ?? "no body"}.`);
  } catch {
    log(`abstract: a read of ${new URL(url).hostname} failed.`);
  }
  return null;
}

/**
 * One GET of an open API's JSON through the shared fetch (the same 429 retry, deadline and body cap as every abstract read); null when it gave no
 * body. Another reader of public data (`posts.ts`) calls it with its own `over` (a redirect rule). Never throws.
 */
export const fetchApiBody = get;

/**
 * The abstract of the paper a DOI names: Crossref first, then Europe PMC, each only when the one before gave no usable abstract (Europe PMC first
 * for a Science or PNAS DOI, where Crossref often holds an editor's summary or a Significance statement, K2f). Null
 * when neither did. Never throws.
 */
export async function abstractByDoi(doi: string, env: AbstractEnv): Promise<AbstractRecord | null> {
  const fromCrossref = async (): Promise<AbstractRecord | null> => {
    const body = await get(env, crossrefWorkUrl(doi));
    return body === null ? null : parseCrossref(body, doi);
  };
  const fromEurope = async (): Promise<AbstractRecord | null> => {
    const body = await get(env, europePmcUrl(doi));
    return body === null ? null : parseEuropePmc(body, doi);
  };
  const order = EUROPEPMC_FIRST_PREFIXES.some((p) => doi.startsWith(p)) ? [fromEurope, fromCrossref] : [fromCrossref, fromEurope];
  for (const read of order) {
    const found = await read();
    if (found !== null) return found;
  }
  return null;
}

/**
 * A PubMed record by PMID, from E-utilities (the record page itself answers a cookie and script check): `esummary` gives the title and
 * the `pubtype` strings (the types the type check reads, so a record typed News or Editorial fails as `refused_pubtype`), `efetch` the
 * abstract. A record with a title is returned even with no abstract; null when `esummary` gave no record. One id at a time, within
 * NCBI's 3 requests a second (the queue of `fetchFeed()`). Never throws.
 */
export async function pubmedRecord(pmid: string, env: AbstractEnv): Promise<AbstractRecord | null> {
  const summary = await get(env, eutilsUrl("esummary", "pubmed", pmid, "json"));
  if (summary === null) return null;
  let record;
  try {
    record = parsePubmedSummary(summary).get(pmid);
  } catch {
    return null;
  }
  if (record === undefined) return null;
  const fetched = await get(env, eutilsUrl("efetch", "pubmed", pmid, "xml"), { accept: "application/xml" });
  let abstract = "";
  if (fetched !== null) {
    try {
      abstract = abstractText(parsePubmedAbstracts(fetched).get(pmid) ?? "");
    } catch {
      abstract = "";
    }
  }
  return { via: "pubmed", title: abstractText(record.title), abstract, types: cleanTypes(record.types) };
}

/** The `article-type` of a PMC article by its number (digits only), read from the first 64 KB of its JATS record; null when E-utilities did not answer or the record names none. */
export async function pmcArticleType(pmcid: string, env: AbstractEnv): Promise<string | null> {
  const head = await get(env, pmcFetchUrl(pmcid), { accept: "application/xml", maxBytes: ABSTRACT_LIMITS.pmcHeadBytes, truncate: true });
  return head === null ? null : pmcArticleTypeOf(head);
}
