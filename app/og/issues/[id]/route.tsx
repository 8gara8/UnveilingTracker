// The share preview of an issue (SPEC §12.5 "Share previews" and "Routes added or changed"): a 1200 x 630 PNG made with `next/og`, `force-static` with
// `generateStaticParams()` over every loaded issue, weekly or special, so each is built once with the site. Language-neutral and wordless: the wordmark,
// the issue's `date` in digits, and its first development's field code and pips from the development's own snapshot (app/og/card.tsx draws it and holds
// the colours and fonts); an issue with no development shows the wordmark and the date alone. A special issue's card is the same, with its publish date.
//
// New for this project; Cyber has no counterpart.
import { loadContent } from "@/lib/content";
import { issueById } from "@/lib/site-data";
import { cardResponse, issueCard, issuePreview } from "@/app/og/card";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams(): { id: string }[] {
  return loadContent().issues.map((issue) => ({ id: issue.id }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  const issue = issueById(loadContent(), id);
  if (issue === undefined) return new Response("Not found", { status: 404 });
  return cardResponse(issueCard(issuePreview(issue)));
}
