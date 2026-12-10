// Writes cache/snapshots/ from the Kobol cards (docs/reports/catchup/cards/*.json): one snapshot for each source page the cards read (status 200,
// no login wall, at least one passage), its text the passages joined, so the page-text checks judge what Kobol actually read. Run from the repo root:
//   npx tsx <this file> [--root /home/user/unveilingtracker]
import fs from "node:fs";
import path from "node:path";
import { snapshotFile } from "/home/user/unveilingtracker/scripts/lib/snapshot";
import { textSha256 } from "/home/user/unveilingtracker/lib/html-text";

const root = process.argv.includes("--root") ? process.argv[process.argv.indexOf("--root") + 1]! : "/home/user/unveilingtracker";
const cards = path.join(root, "docs/reports/catchup/cards");
type Src = { url: string; final_url?: string; status?: number; fetched_at?: string; article_types?: string[]; via?: string; passages?: string[]; login_wall?: boolean };
const write = (s: Src, tag: string, seen: Set<string>): number => {
  const passages = s.passages ?? [];
  if (s.status !== 200 || s.login_wall === true || passages.length === 0) return 0;
  let n = 0;
  for (const url of new Set([s.url, s.final_url ?? s.url])) {
    const file = snapshotFile(root, url);
    const text = passages.join("\n\n");
    const prev = seen.has(file);
    seen.add(file);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // A page that two cards read is the union of what they read.
    let body = text;
    if (prev && fs.existsSync(file)) {
      const old = JSON.parse(fs.readFileSync(file, "utf8")) as { text: string };
      const have = new Set(old.text.split("\n\n"));
      body = [...old.text.split("\n\n"), ...passages.filter((p) => !have.has(p))].join("\n\n");
    }
    const snap = {
      url, final_url: s.final_url ?? s.url, status: 200, fetched_at: s.fetched_at ?? "2026-12-10T12:00:00+08:00", content_type: "text/html",
      text_sha256: textSha256(body), article_types: s.article_types ?? [], ...(s.via ? { via: s.via } : {}), text: body, _from_card: tag,
    };
    fs.writeFileSync(file, JSON.stringify(snap, null, 2));
    n++;
  }
  return n;
};
const seen = new Set<string>();
let total = 0;
for (const f of fs.readdirSync(cards).sort()) {
  if (!f.endsWith(".json")) continue;
  const card = JSON.parse(fs.readFileSync(path.join(cards, f), "utf8"));
  if (f === "learn-concepts.json") {
    for (const list of Object.values(card.concepts ?? {}) as Src[][]) for (const s of list) total += write(s, f, seen);
  } else {
    for (const s of (card.sources ?? []) as Src[]) total += write(s, f, seen);
  }
}
console.log(`snapshots written: ${total} files for ${seen.size} URLs`);
