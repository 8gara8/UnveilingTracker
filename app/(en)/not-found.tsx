// SPEC §6: the 404 page, for an unknown route (`dynamicParams` false on every dynamic one) and for `notFound()`. The main tab row marks no
// tab on it. Owner: lane pages (a foundation stub of the shape). With one root layout in a route group, Next.js 16 needs the
// verification SPEC §6 asks for: the build's output shows which 404 an unmatched URL gets.
//
// Cyber's app/not-found.tsx at the fork commit 3ced1fb, adapted: its words are `notFound.*` of lib/page-text.ts.
import Link from "next/link";
import { PageHeader } from "@/components/layout/chrome";
import { pageText } from "@/lib/page-text";

export default function NotFound() {
  return (
    <div className="column">
      <PageHeader title={pageText("notFound.title", "en")} />
      <p className="text-[15px]">{pageText("notFound.body", "en")} <Link href="/archive">{pageText("notFound.link", "en")}</Link></p>
    </div>
  );
}
