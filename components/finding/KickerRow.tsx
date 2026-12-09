// The kicker row of a finding (SPEC §7 "BriefView and section order" (FindingBlock), "FindingPage", §7 "BriefView and section order" (KickerRow, LadderBar, OpenBadge)): the field's code, the significance pips, the AI
// role chip, the ladder bar with its route badge and, last, the Open badge when the finding is Open (`isOpen()`), in that order, as
// `FindingBlock` and `FindingPage` both draw it. It reads the finding as `filedFinding()` files it (SPEC §6), so a correction of the field,
// the significance or the AI role shows here. Every chip carries words (Appendix A.3). The row wraps between chips and never inside one: each
// chip is `white-space: nowrap`, and the longest ladder badge fits a 320 px line on its own (see ./LadderBar.tsx).
//
// New for this project; Cyber's cardKicker() line (components/brief/item-parts.tsx at the fork commit 3ced1fb) is the pattern.
import type { Lang } from "@/lib/i18n";
import { isOpen } from "@/lib/items";
import type { Finding } from "@/lib/schema/finding";
import type { RungRoute } from "@/lib/vocab";
import { AiChip } from "./AiChip";
import { FieldCode } from "./FieldCode";
import { LadderBar } from "./LadderBar";
import { OpenBadge } from "./OpenBadge";
import { SignificancePips } from "./SignificancePips";

export interface KickerRowProps {
  /**
   * The finding as filed on the newest edition's date. With its `artefacts` the row can show the Open badge (`isOpen()`); a caller that has only
   * a snapshot of a finding (an issue's development) leaves `artefacts` out and gets no Open badge.
   */
  finding: Pick<Finding, "field" | "significance" | "rung" | "ai"> & Partial<Pick<Finding, "artefacts">>;
  /** The route of the entry that put the finding on its rung (`findingRoute()`, or `FindingView.route`); null on a rung with no route. */
  route: RungRoute | null;
  /** `makerShown()`: the maker a claimed AI role names, or null. */
  maker: string | null;
  lang: Lang;
  className?: string;
}

/** The row's own classes, whole tokens: Tailwind finds a class only when it stands alone in the source, never glued to a `${...}`. */
const BASE = "flex flex-wrap items-center gap-x-2 gap-y-2";

export function KickerRow({ finding, route, maker, lang, className }: KickerRowProps) {
  return (
    <div className={className ? `${BASE} ${className}` : BASE}>
      <FieldCode field={finding.field} lang={lang} />
      <SignificancePips significance={finding.significance} lang={lang} />
      <AiChip role={finding.ai.role} confidence={finding.ai.confidence} maker={maker} lang={lang} />
      <LadderBar rung={finding.rung} route={route} lang={lang} />
      {finding.artefacts !== undefined && isOpen({ artefacts: finding.artefacts }) ? <OpenBadge lang={lang} /> : null}
    </div>
  );
}
