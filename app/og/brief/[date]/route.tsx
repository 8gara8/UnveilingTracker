// STUB (foundation): lane tools replaces this file. SPEC §7 "Share previews": a 1200 x 630 PNG for each edition made with `next/og`,
// `force-static` with `generateStaticParams()` (each valid brief), language-neutral (the wordmark, the date in digits and the
// edition's story as its field code, pips and ladder bar; no other words). The stub answers each edition's path with a placeholder PNG.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { placeholderResponse } from "@/lib/og-stub";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { date: string }[] {
  return loadContent().briefs.map((b) => ({ date: b.date }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ date: string }> }): Promise<Response> {
  await params;
  return placeholderResponse();
}
