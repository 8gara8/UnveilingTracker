// The share preview of an edition (SPEC section 6 route table, section 7 "Share previews", §12.5 "Routes added or changed"): a 1200 x 630 PNG made with
// `next/og`, `force-static` with `generateStaticParams()` over every valid brief and day file, so each is built once with the site. Language-neutral: the
// wordmark, the date in digits and the edition's lead finding's field code and significance pips (app/og/card.tsx draws it and holds the colours and
// fonts); an edition with no lead finding shows the wordmark and the date alone. The lead finding of a stored brief is the story's, else the first the
// Lead cites, else the first item; of a day file the Breaking one, else the first of its items.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { briefByDate } from "@/lib/site-data";
import { briefCard, briefPreview, cardResponse } from "@/app/og/card";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { date: string }[] {
  return loadContent().briefs.map((b) => ({ date: b.date }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ date: string }> }): Promise<Response> {
  const { date } = await params;
  const content = loadContent();
  const brief = briefByDate(content, date);
  if (brief === undefined) return new Response("Not found", { status: 404 });
  return cardResponse(briefCard(briefPreview(content, brief)));
}
