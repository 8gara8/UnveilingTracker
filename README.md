# Unveiling Tracker

What AI is helping us discover, explained.

A morning scan, on Taipei time, of what AI is helping humanity discover in science, mathematics, the
social sciences, theology and the humanities. Each finding is explained in plain words, linked to its
primary sources and marked with how sure we are. The site files what the scan finds every morning, and
one weekly issue is published on Saturday morning, which is also the chat edition. The other mornings
get a one-line reply. It is in English; the Traditional Chinese edition and pages follow in P6.

Status: built in phases (SPEC.md §10). The Foundation, the data contract, the feeds and the Landmark
Ledger, the English morning pipeline, the English site, the supervised go-live, the evidence rules and
records of design v0.5 (R1), the new site (R2), the 2026 catch-up and the weekly pipeline (R3) are merged.
The morning runs the weekly pipeline from Sunday 2026-12-13: a one-line reply each morning, and the first
weekly issue on Saturday 2026-12-19. Kobol's checks of R3 found three things that
needed fixing, which PR #21 fixed on 2026-12-12 (SPEC.md §10, R3).

- Design: [docs/DESIGN.md](docs/DESIGN.md) (v0.5, frozen; v0.4 below it as history)
- Build spec: [SPEC.md](SPEC.md)
- Agent guide: [AGENTS.md](AGENTS.md)
- What came from CyberTracker: [docs/PROVENANCE.md](docs/PROVENANCE.md)

Data credits: every source's terms and credit line are listed in `docs/SOURCES.md`; the site's About page
lists the credits too.

Commands (Node from `/opt/homebrew/bin` on Kobol; SPEC.md §8.1 has the full list as it grows):

- `npm ci`: install the pinned dependencies
- `npm run check`: what CI runs, before every push
