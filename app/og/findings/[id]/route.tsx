// STUB (foundation): lane tools replaces this file. SPEC §7 "Share previews": a 1200 x 630 PNG for each finding made with `next/og`,
// `force-static` with `generateStaticParams()` (each valid finding), language-neutral (the wordmark, the field code, the significance pips,
// the ladder bar and the date in digits; no other words). The stub answers each finding's path with a placeholder PNG.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { placeholderResponse } from "@/lib/og-stub";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().findings.map((f) => ({ id: f.id }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  await params;
  return placeholderResponse();
}
