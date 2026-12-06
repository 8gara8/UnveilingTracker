// STUB (foundation): the placeholder every lane stub renders, `TODO(<lane>): <what>`, so a build before the lanes land shows what is
// missing and where. A lane deletes its stubs' use of it; the integration pass checks that no `Todo` is left (tests/site.test.tsx
// lists the files that still hold one). Text only: `what` is a fixed label or an id, never content. Owner: P4 foundation.
//
// New for this project; Cyber's lanes had no stubs.

export interface TodoProps {
  /** The lane that replaces the stub: finding, brief, charts, pages or tools. */
  lane: "finding" | "brief" | "charts" | "pages" | "tools";
  /** What is missing: the component's name, with an id or a date that helps a reader of the page find it. */
  what: string;
}

export function Todo({ lane, what }: TodoProps) {
  return <span data-todo={lane} className="kicker">TODO({lane}): {what}</span>;
}
