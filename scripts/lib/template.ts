// Fills the routine prompts (SPEC §8.5, §11): the `{{NAME}}` variables of routine/PROMPT.md and routine/REPAIR.md, and the one function
// that renders a template. It throws on a stray "{{", an unknown variable or a missing value, so a prompt never reaches the agent with a
// hole in it. Pure: no file, clock or network; scripts/daily.ts and scripts/agent-check.ts compute the values (SPEC §8.5 says what each is).
//
// Cyber's scripts/lib/agent.ts `renderTemplate()` at the fork commit 3ced1fb, adapted: its rules and messages are Cyber's and the scan is one
// regular expression instead of a loop (the same checks, no arithmetic to get wrong); it is moved here so that the prompts' test (tests/prompts.test.ts) holds it apart from the agent harness; `PROMPT_VARS` and `REPAIR_VARS` are
// this project's lists (`FORMAT` and `MAX_FINDINGS` take the place of Cyber's `WEEKLY` and `MAX_ITEMS`). The Saturday issue pass has its
// own two lists beside them (`ISSUE_PROMPT_VARS` for routine/PROMPT-ISSUE.md and `ISSUE_REPAIR_VARS` for routine/REPAIR-ISSUE.md, SPEC §8.5).
// P6 adds the Chinese prompts' lists beside them (SPEC §8.5: `ZH_CONTEXT_PATH`, `ZH_SCHEMA_PATH`, `STYLE_ZH_PATH`, `ZH_DRAFT_PATH`,
// `ZH_FETCH_BUDGET`, `EN_GENERATED_AT`) and uses `renderTemplate()` as it stands.

/** The `{{NAME}}` variables of routine/PROMPT.md (SPEC §8.5). */
export const PROMPT_VARS = [
  "DATE", "FORMAT", "WINDOW_START", "WINDOW_END", "DEADLINE_LOCAL", "DRAFT_PATH", "CONTEXT_PATH", "PACK_MD_PATH", "SCHEMA_PATH",
  "STYLE_PATH", "FETCH_BUDGET", "MAX_FINDINGS",
] as const;

/** The `{{NAME}}` variables of routine/REPAIR.md (SPEC §8.5): the repair is a resumed session, so it needs no window, pack or format. */
export const REPAIR_VARS = [
  "DATE", "DEADLINE_LOCAL", "DRAFT_PATH", "CONTEXT_PATH", "SCHEMA_PATH", "STYLE_PATH", "FETCH_BUDGET", "ERRORS_JSON",
] as const;

/**
 * The `{{NAME}}` variables of routine/PROMPT-ISSUE.md (SPEC §8.5): the Saturday issue pass writes one file from the issue context, so it needs
 * no window, pack, format or finding count. `ISSUE_CONTEXT_PATH` is `drafts/issue-context.json`, `ISSUE_SCHEMA_PATH` the issue draft's JSON
 * Schema, `ISSUE_DRAFT_PATH` the file the pass writes, `DEADLINE_LOCAL` the issue context's `deadline` as HH:MM Taipei, and `FETCH_BUDGET`
 * the fetches the pass may spend on a new Learn piece (`issue_fetches`).
 */
export const ISSUE_PROMPT_VARS = [
  "DATE", "ISSUE_CONTEXT_PATH", "ISSUE_SCHEMA_PATH", "STYLE_PATH", "ISSUE_DRAFT_PATH", "FETCH_BUDGET", "DEADLINE_LOCAL",
] as const;

/** The `{{NAME}}` variables of routine/REPAIR-ISSUE.md (SPEC §8.5): the issue pass's list and the validator's findings, as `REPAIR_VARS` does for the day draft. */
export const ISSUE_REPAIR_VARS = [
  "DATE", "ISSUE_CONTEXT_PATH", "ISSUE_SCHEMA_PATH", "STYLE_PATH", "ISSUE_DRAFT_PATH", "FETCH_BUDGET", "DEADLINE_LOCAL", "ERRORS_JSON",
] as const;

export type PromptVar = (typeof PROMPT_VARS)[number];
export type RepairVar = (typeof REPAIR_VARS)[number];
export type IssuePromptVar = (typeof ISSUE_PROMPT_VARS)[number];
export type IssueRepairVar = (typeof ISSUE_REPAIR_VARS)[number];

/**
 * Fills a routine template. Every "{{" must open a `{{NAME}}` placeholder with NAME in [A-Z_]+ and a string value of its own in `vars`; the
 * template is scanned for that first, so a prompt never reaches the agent half filled. Then every placeholder is filled in one pass, so a
 * value may itself hold "{{" (ERRORS_JSON quotes the agent's own text) and is never filled again, and a value holding "$&" or "$1" is
 * inserted as written. Throws Error("Template: ...") naming the first problem and its line (counted from 1).
 */
export function renderTemplate(template: string, vars: Readonly<Record<string, string>>): string {
  // "{{", then NAME and "}}" when they follow: a match without a NAME is a stray "{{".
  const opening = /\{\{(?:([A-Z_]+)\}\})?/g;
  const lineOf = (index: number): number => template.slice(0, index).split("\n").length;
  for (const m of template.matchAll(opening)) {
    const name = m[1];
    if (name === undefined) throw new Error(`Template: a stray "{{" on line ${lineOf(m.index)} that is not a {{NAME}} placeholder.`);
    if (!Object.hasOwn(vars, name)) throw new Error(`Template: unknown variable {{${name}}} on line ${lineOf(m.index)}.`);
    if (typeof vars[name] !== "string") throw new Error(`Template: variable {{${name}}} on line ${lineOf(m.index)} has no value.`);
  }
  return template.replace(opening, (_, name: string) => vars[name]!);
}
