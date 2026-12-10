// catchUpArchive() keeps an address's newest refs to ARCHIVE_REFS_MAX, the constant the ArchiveIndex schema holds the list to (SPEC §4.1 "archive index", §8.14
// "Ids and dates the push writes"), not a number of its own. A test in tests/catchup.test.ts cannot show it: the constant is 20 there, and a literal 20 would pass. This file
// lowers the constant to 3 for the module under test (the schema was built with the real 20 before the mock, so the stored form still parses), so only code that reads the constant keeps 3.
// New for this project.
import { describe, expect, it, vi } from "vitest";
import { compareFindingIds } from "@/lib/ids";
import { ARCHIVE_REFS_MAX, type ArchiveIndex } from "@/lib/schema/misc";
import type { Finding } from "@/lib/schema/finding";
import { catchUpArchive } from "@/scripts/lib/catchup";
import { PROTEIN, clone, issueOf, storedWorld } from "./helpers/stored-world";

vi.mock("@/lib/schema/misc", async (original) => ({ ...(await original<typeof import("@/lib/schema/misc")>()), ARCHIVE_REFS_MAX: 3 }));

describe("catchUpArchive's refs list", () => {
  const D = "2026-12-10";
  const findingWith = (id: string, url: string): Finding => {
    const f = clone(storedWorld().findings.find((x) => x.id === PROTEIN)!);
    return { ...f, id, sources: [{ ...f.sources[0]!, url }] } as Finding;
  };
  const URL = "https://journals.plos.org/plosone/article/ut-sample-archive-cap";
  const archiveWith = (refs: string[]): ArchiveIndex => ({
    schema_version: 1, editions: [], issues: [], learn: [],
    urls: { [URL]: { first_cited: "2026-11-01", refs, sha256: null, hashed_at: null, last_check: null } },
  });
  const issue = issueOf();

  it("A1 the constant the module reads is the 3 this file gives it, not the schema's 20, so a literal 20 in the code would show", () => {
    expect(ARCHIVE_REFS_MAX).toBe(3);
  });

  it("A2 keeps the newest ARCHIVE_REFS_MAX refs of an address cited by more findings than that, in finding-id order", () => {
    const prev = archiveWith(["bio-2026-0001", "bio-2026-0002", "bio-2026-0003"]);
    const next = catchUpArchive(prev, { date: D, findings: [findingWith("bio-2026-0004", URL), findingWith("bio-2026-0005", URL)], learn: [], issue, hashes: {} });
    expect(next.urls[URL]!.refs).toEqual(["bio-2026-0003", "bio-2026-0004", "bio-2026-0005"]);
    expect(next.urls[URL]!.refs).toHaveLength(ARCHIVE_REFS_MAX);
    // An older finding id is the one cut, whichever order the findings come in.
    const reversed = catchUpArchive(prev, { date: D, findings: [findingWith("bio-2026-0005", URL), findingWith("bio-2026-0004", URL)], learn: [], issue, hashes: {} });
    expect(reversed.urls[URL]!.refs).toEqual(next.urls[URL]!.refs);
    expect([...next.urls[URL]!.refs].sort(compareFindingIds)).toEqual(next.urls[URL]!.refs);
  });

  it("A3 an address with fewer refs than the limit keeps them all", () => {
    const next = catchUpArchive(archiveWith(["bio-2026-0001"]), { date: D, findings: [findingWith("bio-2026-0004", URL)], learn: [], issue, hashes: {} });
    expect(next.urls[URL]!.refs).toEqual(["bio-2026-0001", "bio-2026-0004"]);
  });
});
