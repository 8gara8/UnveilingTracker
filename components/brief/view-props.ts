// What the two routes (`/` and `/brief/[date]`) hand to `BriefView` (SPEC §6 route table, §7 "BriefView and section order"): the props
// of components/brief/props.ts (`briefPropsFor()`, frozen) with the two things that file does not supply, so that no caller can leave
// them out. First, the edition's own corrections (`correctionsForEdition()`: the loaded corrections whose `edition_date` is this
// edition's date, which SPEC §4.10 shows as banners on that edition's page). Second, the brief's corrections without those that name a
// glossary term the loader did not keep: a hidden term's id holds the name that failed DUAL_USE or BLOCKED_HOST (§8.9), so the id is
// never printed and its glossary page does not exist. `lib/chat.ts` leaves such a correction out of the chat edition the same way, and the
// finding lane's pages never show one. Both belong in `briefPropsFor()`: the request to the foundation says so, and when it lands this
// file shrinks to a call of it. Pure over a loaded `Content`; no file, clock or network.
//
// New for this project; Cyber has no counterpart.
import type { Content } from "@/lib/content";
import type { Lang } from "@/lib/i18n";
import type { IsoDate } from "@/lib/schema/common";
import { correctionsForEdition, termById } from "@/lib/site-data";
import type { BriefViewComponentProps } from "./BriefView";
import { briefPropsFor } from "./props";

/** Everything `BriefView` needs for one date, or null when no loaded brief has it (the route then renders the 404). */
export function briefViewPropsFor(content: Content, date: IsoDate, lang: Lang = "en"): BriefViewComponentProps | null {
  const props = briefPropsFor(content, date, lang);
  if (props === null) return null;
  return {
    ...props,
    corrections: props.corrections.filter((c) => c.term_id === null || termById(content, c.term_id) !== undefined),
    editionCorrections: correctionsForEdition(content, date),
  };
}
