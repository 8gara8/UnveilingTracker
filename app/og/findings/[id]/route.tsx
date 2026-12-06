// The share preview of a finding (SPEC section 6 route table, section 7 "Share previews"): a 1200 x 630 PNG made with `next/og`, `force-static`
// with `generateStaticParams()` over every valid finding, so each is built once with the site. Language-neutral: the wordmark, the field code,
// the significance pips, the ladder bar without its word and the date in digits (app/og/card.tsx draws it and holds the colours and fonts).
// The finding is read as `filedFinding()` files it on the newest edition's date (SPEC section 6), as its page is, and the date shown is its
// `first_published`.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { filedFindingById } from "@/lib/site-data";
import { cardResponse, findingCard, findingPreview } from "@/app/og/card";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().findings.map((f) => ({ id: f.id }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const finding = filedFindingById(loadContent(), id);
  if (finding === undefined) return new Response("Not found", { status: 404 });
  return cardResponse(findingCard(findingPreview(finding)));
}
