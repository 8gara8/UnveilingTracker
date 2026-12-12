// The name of a ledger-frame batch (the 2026 Landmark frame for Pace C): a leaf module with no imports, so that the publish path
// (scripts/publish.ts), the frame tool and the tests all read one rule and one folder. A batch is a folder `seed/ledger-frame/<batch>/`
// that holds findings only, and its name is the whole variable part of its commit's subject, `ledger-frame: <batch>`. Nothing a page,
// a feed or a model wrote can reach a subject, since a name that is no batch is refused where the subject is made. Pure.
// New for this project; Cyber has no frame.

/** The pattern of a batch's name without its anchors, so that the commit subject's pattern (scripts/publish.ts) is built from this one. */
export const FRAME_BATCH_PATTERN = "[a-z0-9]+(?:-[a-z0-9]+)*";

/** A batch's name: lower-case words and digits joined by single hyphens, none at either end (`pw-top10`, `casp17-vesuvius`). */
export const FRAME_BATCH_RE = new RegExp(`^${FRAME_BATCH_PATTERN}$`);

/** The longest batch name, in characters. */
export const FRAME_BATCH_MAX = 30;

/** The folder, relative to the checkout's root, that holds one folder for each batch. */
export const FRAME_FOLDER = "seed/ledger-frame";

/** What every ledger-frame commit's subject starts with, space included. */
export const FRAME_SUBJECT_PREFIX = "ledger-frame: ";

/** Whether `value` is a batch's name: a string that matches FRAME_BATCH_RE and is at most FRAME_BATCH_MAX characters. */
export function isFrameBatch(value: unknown): boolean {
  return typeof value === "string" && value.length <= FRAME_BATCH_MAX && FRAME_BATCH_RE.test(value);
}

/** The folder of a batch, `seed/ledger-frame/<batch>`; a name that is no batch (a path, a dot, a space, a capital, a long name) throws a RangeError. */
export function frameBatchFolder(batch: string): string {
  if (!isFrameBatch(batch)) throw new RangeError(`not a ledger-frame batch: ${JSON.stringify(String(batch).slice(0, 40))}`);
  return `${FRAME_FOLDER}/${batch}`;
}
