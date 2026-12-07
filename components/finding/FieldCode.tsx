// The field's code in mono capitals (SPEC §7 "FindingBlock", Appendix A.3 "Field"): MATH, PHYS, CHEM, BIO, EARTH, SOC or HUM, on a
// Chinese page the field's Chinese label (`fieldGlyph()` of lib/vocab.ts). The neutral label chip, with the field's full name as its
// title for a pointer. A `title` reaches neither a touch reader nor every screen reader, so the code is hidden from them and the full
// name, visually hidden, stands in its place: "Biology and medicine" is read where "BIO" is seen (`normal-case`: the chip's capitals would
// otherwise reach the reader's text). The look is the code alone. Props: components/finding/props.ts.
//
// New for this project; Cyber has no counterpart.
import { FIELD_INFO, fieldGlyph } from "@/lib/vocab";
import type { FieldCodeProps } from "./props";

export function FieldCode({ field, lang }: FieldCodeProps) {
  const code = fieldGlyph(field, lang);
  const name = FIELD_INFO[field][lang];
  return (
    <span className="chip chip-neutral" title={name}>
      {/* A Chinese page's code is the field's name already: nothing to add. */}
      {code === name ? code : <><span aria-hidden="true">{code}</span><span className="sr-only normal-case">{name}</span></>}
    </span>
  );
}
