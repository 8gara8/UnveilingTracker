# Unveiling Tracker

What AI is helping us discover, explained.

A daily morning brief, on Taipei time, on what AI is helping humanity discover in science, mathematics,
the social sciences, theology and the humanities. Each finding is explained in plain words, linked to its
primary sources and marked with how sure we are. It starts in English; the Traditional Chinese edition
and pages follow in P6.

Status: being built, in phases (SPEC.md §10). The Foundation (the repository's scaffolding, forked from
CyberTracker's machinery), the data contract, the feeds and the Landmark Ledger, and the English morning
pipeline are merged. The English site (P4) is being built; the first brief follows the supervised go-live
in P5.

- Design: [docs/DESIGN.md](docs/DESIGN.md) (settled v0.4, frozen)
- Build spec: [SPEC.md](SPEC.md)
- Agent guide: [AGENTS.md](AGENTS.md)
- What came from CyberTracker: [docs/PROVENANCE.md](docs/PROVENANCE.md)

Data credits: every source's terms and credit line are listed in `docs/SOURCES.md`; the site's About page
lists the credits too.

Commands (Node from `/opt/homebrew/bin` on Kobol; SPEC.md §8.1 has the full list as it grows):

- `npm ci`: install the pinned dependencies
- `npm run check`: what CI runs, before every push
