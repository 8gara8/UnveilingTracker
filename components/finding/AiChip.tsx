// The AI role chip (SPEC §7 "AiChip", Appendix A.3): the role's label, always in words. Filled dawn gold only when the confidence is
// confirmed; a gold-ink outline when it is claimed, followed by `claimed by <maker>` in muted text when a system is named (with no named
// system there is no "claimed by" part); a muted outline "No AI role" for `none`. Gold means AI and nothing else (A.1). A role with no
// confidence, which a correction of `ai.role` alone can leave (`filedAs()`, SPEC §4.10), is drawn as an outline too: a fill says confirmed
// and nothing here confirms it. Props: components/finding/props.ts.
//
// Cyber's components/ui/AIChip.tsx at the fork commit 3ced1fb, adapted: the filled chip for confirmed and the outline plus muted claimant
// for claimed are Cyber's; the vocabulary is this project's (`AI_ROLE_INFO`, no "unassessed"), the claimant text is `claimedBy()` of
// lib/page-text.ts, and `none` is a grey outline chip with words instead of nothing.
import { PlainText } from "@/components/ui/PlainText";
import { claimedBy } from "@/lib/page-text";
import { AI_ROLE_INFO } from "@/lib/vocab";
import type { AiChipProps } from "./props";

export function AiChip({ role, confidence, maker, lang }: AiChipProps) {
  const label = AI_ROLE_INFO[role][lang];
  if (role === "none") return <span className="chip chip-ai-none">{label}</span>;
  if (confidence === "confirmed") return <span className="chip chip-ai">{label}</span>;
  const named = confidence === "claimed" && maker !== null && maker.trim() !== "" ? maker : null;
  return (
    <>
      <span className="chip chip-ai-claimed">{label}</span>
      {named === null ? null : (
        <span className="font-mono text-[12px] leading-none tracking-[0.08em] text-muted"><PlainText text={claimedBy(named)[lang]} /></span>
      )}
    </>
  );
}
