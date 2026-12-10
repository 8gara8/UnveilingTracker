# JL's decisions on the 2026 catch-up shortlist

This file is the list `catchup-2026` writes from (SPEC §12.7, "Saved decision"). It is filled in as JL answers.

## The question: non-AI Landmarks for Pace C

**JL answered Drop, on a decision card, on 2026-12-10 at 10:45 Taipei (02:45 UTC).** The card asked "Should 2026 Landmarks without
an AI role count in Pace C?" and the chosen option was "Drop non-AI Landmarks". This is also the spec's default.

What it means, and what the build must do:

- 2026's Landmarks with no AI role are **not read and not written**. The longlist's separate non-AI section was never needed and
  stays empty.
- Every catch-up file is written with `ledger_frame` null, so **Pace C counts no 2026 catch-up Landmark at all**, AI-aided or not,
  until a later PR adds the frame's whole 2026 set.
- `charts.landmarksOldBar`, `methodology.paceCD` (SPEC §7) and `docs/CATCHUP.md` say so in words.
- Each card and `docs/LEDGER.md` still keep an item's frame entry, so that later PR has what it needs.
- `catchup --verify` fails any file with a non-null `ledger_frame`, since this file records Drop.

## The shortlist marks

**Not yet given.** JL has the Doc (https://claude.ai/artifact/VnotEMoGyyC4RLZacMH8ST) with 46 rows to mark Keep or Drop, and 22
more below them. A row left unmarked is dropped (SPEC §12.7). Nothing is written until the marks are here.

## Other answers still open

- **The bacteriophage paper** (Science, 2026-08-06), left off the shortlist because writing it means describing how whole working
  genomes were made. The default is to leave it out. If JL asks for it, it is written by its significance alone, with no method.
- **`math.inc`** for the sphere-packing formalisation: keeping that result needs a `checkers.json` entry, which is a config PR
  after a Kobol read.
