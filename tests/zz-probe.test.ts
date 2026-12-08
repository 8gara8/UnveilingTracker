import { it, vi } from "vitest";
vi.mock("@/lib/schema/draft", async (orig) => {
  const m = await orig<typeof import("@/lib/schema/draft")>();
  return { ...m, DraftBrief: Object.assign(Object.create(m.DraftBrief), { parse: (x: unknown) => x }) };
});
import { editionDraft } from "@/fixtures/src/drafts";
import { worldState } from "@/fixtures/src/site";
import { applyDraft, missingPaceInput } from "@/lib/apply";
import { fixtureConfig } from "@/fixtures/src/inputs";
import { Finding } from "@/lib/schema/finding";
import { Brief } from "@/lib/schema/brief";
import { Term } from "@/lib/schema/glossary";
it("probe", () => {
  const out: string[] = [];
  const d: any = editionDraft("weekday");
  for (const f of d.new_findings) {
    f.big_if_holds = null;
    for (const r of f.rung_history) { const k = f.sources.find((x:any)=>x.id===r.source_id).kind; r.route = r.rung === "checked" ? (k==="paper"?"peer_review":"record") : r.rung==="confirmed" ? "independent_paper" : null; r.checks = []; }
    for (const s of f.sources) s.affiliation = null;
    for (const r of f.reactions) r.affiliation ??= null;
    f.artefacts.released = f.artefacts.released ?? [];
  }
  for (const r of d.returning) { r.released = []; if (r.rung) { r.rung.route = null; r.rung.checks = []; } }
  for (const r of d.rung_changes) { r.rung.route = r.rung.rung==="confirmed" ? "independent_paper" : null; r.rung.checks = []; }
  for (const c of d.corrections) { c.issue_id = null; c.learn_id = null; }
  for (const s of d.sources) s.affiliation ??= null;
  const st: any = worldState("weekday");
  const world = {
    findings: st.findings.map((f: unknown) => Finding.parse(f)),
    glossary: st.glossary.map((t: unknown) => Term.parse({ first_learn: null, ...(t as object) })),
    corrections: st.corrections, reports: st.reports,
    briefs: st.briefs.map((b: unknown) => Brief.parse(b)), archive: null,
  };
  try {
    const m = applyDraft({ date: d.date, edition: "full", draft: d, world: world as any, config: fixtureConfig(), pace: missingPaceInput(d.date), publishedAt: `${d.date}T03:30:00+08:00`, runId: "20261014-031500", codeCommit: "a".repeat(40) });
    out.push("ok " + m.validation.ok + " " + JSON.stringify(m.validation.errors.slice(0, 6)).slice(0, 1500));
  } catch (e) { out.push("err " + String((e as Error).message).slice(0, 1500)); }
  out.push(JSON.stringify((d.new_findings.map((f:any)=>[f.ref,f.rung_history.map((r:any)=>[r.rung,r.route,r.source_id])]))));
  out.push(JSON.stringify(d.returning.map((r:any)=>[r.finding_id,r.rung&&[r.rung.rung,r.rung.source_id]])));
  out.push(JSON.stringify(d.rung_changes.map((r:any)=>[r.finding_id,r.rung.rung,r.rung.source_id])));
  out.push(JSON.stringify(d.new_findings.filter((f:any)=>f.ref==="new-3"||f.ref==="new-2").map((f:any)=>f.sources.map((s:any)=>[s.kind,s.publisher]))));
  throw new Error(out.join("\n"));
});
