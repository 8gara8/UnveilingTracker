// A maker of records from schemas (as tests/rules-strings.test.ts makes them): every key filled, every list two long, every string
// different. Shared by the tests of the new records (rules-strings-r1, rules-words-r1).

import type { z } from "zod";
import { formatPath } from "@/lib/rules/types";

interface Def {
  type: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  innerType?: z.ZodType;
  options?: z.ZodType[];
  entries?: Record<string, string>;
  values?: unknown[];
  in?: z.ZodType;
  items?: z.ZodType[];
}
const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def;
export type Segment = string | number;

/** The generic paths (an index written `*`) and the leaf text of a record made from `schema`: every key filled, every list two long. */
export function make<T>(schema: z.ZodType, pick = 0): { value: T; leaves: { segments: Segment[]; side: "en" | "zh" | null; text: string }[] } {
  let n = 0;
  const leaves: { segments: Segment[]; side: "en" | "zh" | null; text: string }[] = [];
  const fresh = (): string => `y${++n}`;
  const walk = (s: z.ZodType, at: Segment[]): unknown => {
    const def = defOf(s);
    switch (def.type) {
      case "object": {
        if (Object.keys(def.shape ?? {}).join(",") === "en,zh" && defOf(def.shape!.en!).type === "string") {
          const value = { en: fresh(), zh: fresh() };
          leaves.push({ segments: at, side: "en", text: value.en }, { segments: at, side: "zh", text: value.zh });
          return value;
        }
        return Object.fromEntries(Object.entries(def.shape!).map(([key, child]) => [key, walk(child, [...at, key])]));
      }
      case "array": return [0, 1].map((i) => walk(def.element!, [...at, i]));
      case "tuple": return def.items!.map((child, i) => walk(child, [...at, i]));
      case "nullable": case "default": case "optional": return walk(def.innerType!, at);
      case "union": return walk(def.options![pick % def.options!.length]!, at);
      case "pipe": return walk(def.in!, at);
      case "enum": { const v = Object.values(def.entries!)[0]!; leaves.push({ segments: at, side: null, text: v }); return v; }
      case "literal": { const v = def.values![0]; if (typeof v === "string") leaves.push({ segments: at, side: null, text: v }); return v; }
      case "string": { const v = fresh(); leaves.push({ segments: at, side: null, text: v }); return v; }
      case "number": return 1;
      case "boolean": return true;
      default: throw new Error(`The schema walk met a ${def.type} at ${formatPath(at)}`);
    }
  };
  return { value: walk(schema, []) as T, leaves };
}

