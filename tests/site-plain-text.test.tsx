// components/ui/PlainText.tsx (SPEC §7 "Untrusted text", §4.12 "Cost"): the split of a stored string into plain runs and defanged tokens
// reads the string in linear time, whatever it holds, and gives what Cyber's one pattern `\S*(?:marker)\S*` gave on every input. The speed
// cases use a token far longer than any real one with a bound that the old pattern misses by a wide margin (it took seconds at 100,000
// characters and grows with the square of the length) and a linear scan meets with room to spare; the equivalence cases run the old
// pattern beside the new scan on every short string made of the markers, near-misses of them and each kind of white space.
//
// New for this project: Cyber's component has no test of its own for this.
import { describe, expect, it } from "vitest";
import { DEFANGED_FORM, PlainText, plainTextParts } from "@/components/ui/PlainText";
import { dom, html } from "@/tests/helpers/site-render";

/** Cyber's split, as it was: kept here as the reference the linear scan must agree with. */
function referenceParts(text: string): { code: boolean; text: string }[] {
  const out: { code: boolean; text: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(/\S*(?:hxxps?:\/\/|\[\.\]|\(\.\)|\[@\]|\[:\])\S*/g)) {
    if (m[0] === "") continue;
    if (m.index > last) out.push({ code: false, text: text.slice(last, m.index) });
    out.push({ code: true, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}

const joined = (parts: { text: string }[]): string => parts.map((p) => p.text).join("");

describe("plainTextParts", () => {
  it("puts each whitespace-delimited token that holds a defanged form in code and leaves the rest as plain runs, in order", () => {
    expect(plainTextParts("See hxxps://example[.]org and a(.)b, mail me[@]example[.]org or x[:]y now.")).toEqual([
      { code: false, text: "See " },
      { code: true, text: "hxxps://example[.]org" },
      { code: false, text: " and " },
      { code: true, text: "a(.)b," },
      { code: false, text: " mail " },
      { code: true, text: "me[@]example[.]org" },
      { code: false, text: " or " },
      { code: true, text: "x[:]y" },
      { code: false, text: " now." },
    ]);
  });

  it.each([
    ["markers at the start and the end", "hxxp://a[.]b"],
    ["a marker alone", "[.]"],
    ["tokens separated by a no-break space, a line separator and a newline", "x\u00a0hxxps://a[.]b\u2028c(.)d\ne"],
    ["no marker", "plain text with a . and a : and an @ and (brackets) and [more]"],
    ["near misses of each marker", "hxxp:/ hxxps: [.) (.] [@) [:) hxx://x h[.]"],
    ["the empty string", ""],
    ["white space only", " \n\t\u3000"],
  ])("agrees with the pattern it replaces: %s", (_name, text) => {
    expect(plainTextParts(text)).toEqual(referenceParts(text));
    expect(joined(plainTextParts(text))).toBe(text);
  });

  it("agrees with the pattern it replaces on 20,000 strings built from the markers, their near misses and every kind of white space", () => {
    const atoms = [
      "hxxp://", "hxxps://", "hxxp:/", "hxxps:", "[.]", "(.)", "[@]", "[:]", "[", "]", "(", ")", ".", "@", ":", "h", "x", "a", " ", "\n", "\t",
      "\u00a0", "\u2028", "\ufeff", "\u3000", "\u200b", "\u0085", "\u180e", "\u{1f600}", "\u4e2d", "hxxps", "//",
    ];
    let seed = 20_261_206;
    const next = (): number => {
      seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
      return seed / 4_294_967_296;
    };
    for (let i = 0; i < 20_000; i++) {
      let text = "";
      for (let n = 1 + Math.floor(next() * 12); n > 0; n--) text += atoms[Math.floor(next() * atoms.length)];
      expect(plainTextParts(text), JSON.stringify(text)).toEqual(referenceParts(text));
    }
  });

  it("holds the form it looks for in one non-global pattern, so that a test of a token keeps no state between calls", () => {
    expect(DEFANGED_FORM.global).toBe(false);
    expect(DEFANGED_FORM.sticky).toBe(false);
    for (let i = 0; i < 3; i++) expect(DEFANGED_FORM.test("a[.]b")).toBe(true);
    for (const form of ["hxxp://", "hxxps://", "[.]", "(.)", "[@]", "[:]"]) expect(DEFANGED_FORM.test(`x${form}y`), form).toBe(true);
    for (const miss of ["http://", "https://", "[ . ]", "hxxp:", "(. )", "@", ":"]) expect(DEFANGED_FORM.test(miss), miss).toBe(false);
  });
});

describe("plainTextParts on a hostile string (SPEC §4.12 'Cost': a stored string has no length cap)", () => {
  // 200,000 characters: the old pattern needs about twenty seconds here, a linear scan a few milliseconds. The bound is generous for a
  // slow machine and still far under the old time, and the result is checked too, so that a fast wrong answer does not pass.
  const LONG = 200_000;
  const BOUND_MS = 2_000;

  it.each([
    ["letters with no white space and no marker", "a".repeat(LONG), (text: string) => [{ code: false, text }]],
    ["opening brackets with no white space", "[".repeat(LONG), (text: string) => [{ code: false, text }]],
    ["opening parentheses with no white space", "(".repeat(LONG), (text: string) => [{ code: false, text }]],
    ["the start of a marker, over and over", "hxxp:/".repeat(LONG / 6), (text: string) => [{ code: false, text }]],
    ["a long token that ends in a marker", `${"a".repeat(LONG)}[.]`, (text: string) => [{ code: true, text }]],
    ["a long token that holds a marker at its start", `[.]${"a".repeat(LONG)}`, (text: string) => [{ code: true, text }]],
    ["a long token that ends in the start of a marker", `${"a".repeat(LONG)}[.`, (text: string) => [{ code: false, text }]],
  ])("splits %s in well under a second, and gives the right parts", (_name, text, expected) => {
    const started = performance.now();
    const parts = plainTextParts(text);
    const took = performance.now() - started;
    expect(parts).toEqual(expected(text));
    expect(took).toBeLessThan(BOUND_MS);
  });

  it("splits many long tokens with a marker in some, in linear time, and keeps the runs between them", () => {
    const token = "b".repeat(5_000);
    const text = Array.from({ length: 40 }, (_, i) => (i % 5 === 0 ? `${token}[:]` : token)).join(" ");
    const started = performance.now();
    const parts = plainTextParts(text);
    expect(performance.now() - started).toBeLessThan(BOUND_MS);
    expect(joined(parts)).toBe(text);
    expect(parts.filter((p) => p.code)).toHaveLength(8);
  });

  it("renders a long token through the component in the same bound, as text and never as markup", () => {
    const text = `<b>${"a".repeat(LONG)}</b>`;
    const started = performance.now();
    const markup = html(<PlainText text={text} />);
    expect(performance.now() - started).toBeLessThan(BOUND_MS);
    expect(markup).toBe(`&lt;b&gt;${"a".repeat(LONG)}&lt;/b&gt;`);
  });
});

describe("PlainText", () => {
  it("renders a defanged token as <code> and every other character as escaped text, with a language only when one is given", () => {
    const $ = dom(<PlainText text={"<script>x</script> hxxps://evil[.]example/x & more"} lang="en" />);
    expect($("span[lang=en] code").text()).toBe("hxxps://evil[.]example/x");
    expect($("script")).toHaveLength(0);
    expect($("span").text()).toBe("<script>x</script> hxxps://evil[.]example/x & more");
    expect(html(<PlainText text="a b" />)).toBe("a b");
  });
});
