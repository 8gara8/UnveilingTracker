// Checks ONE catch-up finding file the way `npm run catchup -- --verify` would, over the snapshots build-snapshots.ts made from the Kobol cards
// (so every quote and number must sit in a passage the card holds). Usage, from /home/user/unveilingtracker:
//   npx tsx <this file> <path to the finding .json> [--date 2026-12-11]
// Exit 0 no error, 1 errors. It judges the file alone: the special issue, the Learn pieces and the other findings are not here (ids, `related`,
// developments and DUPLICATE against the other catch-up files are the integration pass's).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "/home/user/unveilingtracker/lib/config";
import { buildEvidence } from "/home/user/unveilingtracker/scripts/lib/evidence";
import { readSnapshot } from "/home/user/unveilingtracker/scripts/lib/snapshot";
import { normalizeUrl } from "/home/user/unveilingtracker/lib/urls";
import { catchUpSpanIssues } from "/home/user/unveilingtracker/lib/rules/catchup";
import {
  catchUpFindingOf, dryRunStamp, judgeCatchUpFinding, planIds, readCatchUpFiles, readDecided, readStored, structureIssues,
} from "/home/user/unveilingtracker/scripts/lib/catchup";
import { error, type ValidationIssue } from "/home/user/unveilingtracker/lib/rules/types";

const root = "/home/user/unveilingtracker";
const argv = process.argv.slice(2);
const di = argv.indexOf("--date");
const date = di >= 0 ? argv[di + 1]! : "2026-12-11";
const file = argv.find((a, i) => !a.startsWith("--") && i !== (di >= 0 ? di + 1 : -99));
if (!file) { console.error("usage: cu-check.ts <finding.json> [--date D]"); process.exit(2); }

const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { first_published?: string };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cu-check-"));
fs.mkdirSync(path.join(tmp, "findings"));
fs.copyFileSync(file, path.join(tmp, "findings", `${raw.first_published ?? "0000-00-00"}-01.json`));
const { folder, issues: readIssues } = readCatchUpFiles(tmp);
const issues: ValidationIssue[] = [...readIssues.filter((i) => !/issue\.json/.test(i.path))];

if (folder.findings.length === 1) {
  const item = folder.findings[0]!;
  const config = loadConfig(path.join(root, "config"));
  const decided = readDecided(root);
  const stored = readStored(path.join(root, config.run.paths.content_dir));
  if (decided.decided !== null) {
    issues.push(...structureIssues(folder, decided.decided, stored).filter((i) => i.path.startsWith("findings/") && !/developments|based_on/.test(i.path)));
  } else issues.push(...decided.issues);
  // The pages: every cited URL must be one the Kobol cards read.
  const snaps = item.file.sources.map((s) => ({ s, snap: readSnapshot(root, s.url) }));
  for (const [k, { s, snap }] of snaps.entries()) {
    if (snap === null) issues.push(error("SEED_SOURCES", `sources[${k}].url`, `Source ${s.id} (${s.url}) is not a page the Kobol cards read, so no snapshot stands for it: cite only a url or final_url of a card source with status 200.`));
  }
  if (snaps.every((x) => x.snap !== null)) {
    const evidence = buildEvidence({ snapshots: snaps.map((x) => x.snap!), resolved: {} });
    issues.push(...judgeCatchUpFinding(item, { config, date, evidence, related: [], stored: { findings: stored.findings, corrections: stored.corrections, terms: stored.terms } }));
  }
  issues.push(...catchUpSpanIssues(item.file, date));
  try {
    const plan = planIds(folder, stored.findings.map((f) => f.id));
    catchUpFindingOf(item, plan.ids.get(item.stem)!, [], dryRunStamp(date, "0".repeat(40)), config);
  } catch (e) {
    issues.push(error("SCHEMA", "(finding)", `The file does not make a stored finding: ${(e as Error).message.slice(0, 600)}`));
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
const errors = issues.filter((i) => i.severity === "error");
const warnings = issues.filter((i) => i.severity !== "error");
for (const i of [...errors, ...warnings]) console.log(`${i.severity.toUpperCase()} ${i.code} ${i.path.replace(/^findings\/[^:]*: /, "")}\n    ${i.message.slice(0, 700)}${i.hint ? `\n    fix: ${i.hint.slice(0, 300)}` : ""}`);
console.log(errors.length === 0 ? `OK: no error (${warnings.length} warning${warnings.length === 1 ? "" : "s"})` : `FAIL: ${errors.length} error${errors.length === 1 ? "" : "s"}, ${warnings.length} warning${warnings.length === 1 ? "" : "s"}`);
process.exit(errors.length === 0 ? 0 : 1);
