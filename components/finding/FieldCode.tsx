// The field's code in mono capitals (SPEC §7 "FindingBlock", Appendix A.3 "Field"): MATH, PHYS, CHEM, BIO, EARTH, SOC or HUM, on a
// Chinese page the field's Chinese label (`fieldGlyph()` of lib/vocab.ts). The neutral label chip, with the field's full name as its
// title. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { FIELD_INFO, fieldGlyph } from "@/lib/vocab";
import type { FieldCodeProps } from "./props";

export function FieldCode({ field, lang }: FieldCodeProps) {
  return <span className="chip chip-neutral" title={FIELD_INFO[field][lang]}>{fieldGlyph(field, lang)}</span>;
}
