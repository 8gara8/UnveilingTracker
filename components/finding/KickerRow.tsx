// The kicker row of a finding (SPEC §7 "FindingBlock", "FindingPage"): the field's code, the significance pips, the AI role chip and the
// ladder bar, in that order, as `FindingBlock` and `FindingPage` both draw it. It reads the finding as `filedFinding()` files it (SPEC §6),
// so a correction of the field, the significance or the AI role shows here. Every chip carries words (Appendix A.3).
//
// New for this project; Cyber's cardKicker() line (components/brief/item-parts.tsx at the fork commit 3ced1fb) is the pattern.
import type { Lang } from "@/lib/i18n";
import type { Finding } from "@/lib/schema/finding";
import { AiChip } from "./AiChip";
import { FieldCode } from "./FieldCode";
import { LadderBar } from "./LadderBar";
import { SignificancePips } from "./SignificancePips";

export interface KickerRowProps {
  /** The finding as filed on the newest edition's date. */
  finding: Pick<Finding, "field" | "significance" | "rung" | "ai">;
  /** `makerShown()`: the maker a claimed AI role names, or null. */
  maker: string | null;
  lang: Lang;
  className?: string;
}

/** The row's own classes, whole tokens: Tailwind finds a class only when it stands alone in the source, never glued to a `${...}`. */
const BASE = "flex flex-wrap items-center gap-x-2 gap-y-2";

export function KickerRow({ finding, maker, lang, className }: KickerRowProps) {
  return (
    <div className={className ? `${BASE} ${className}` : BASE}>
      <FieldCode field={finding.field} lang={lang} />
      <SignificancePips significance={finding.significance} lang={lang} />
      <AiChip role={finding.ai.role} confidence={finding.ai.confidence} maker={maker} lang={lang} />
      <LadderBar rung={finding.rung} lang={lang} />
    </div>
  );
}
