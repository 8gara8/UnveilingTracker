// The share preview of a Learn piece (SPEC §12.5 "Share previews" and "Routes added or changed"): a 1200 x 630 PNG made with `next/og`, `force-static`
// with `generateStaticParams()` over every loaded piece, so each is built once with the site. Language-neutral and wordless: the wordmark, the piece's
// `published` date in digits, and its first `based_on` finding's field code and pips as `filedFindingById()` files it on the newest edition's date
// (app/og/card.tsx draws it and holds the colours and fonts); a concept card with no `based_on` shows the wordmark and the date alone.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { learnById } from "@/lib/site-data";
import { cardResponse, learnCard, learnPreview } from "@/app/og/card";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().learn.map((piece) => ({ id: piece.id }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const content = loadContent();
  const piece = learnById(content, id);
  if (piece === undefined) return new Response("Not found", { status: 404 });
  return cardResponse(learnCard(learnPreview(content, piece)));
}
