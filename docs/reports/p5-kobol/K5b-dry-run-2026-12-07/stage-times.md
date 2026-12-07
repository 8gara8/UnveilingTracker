# Stage times, dry run of 2026-12-07 (Taipei)

Run `20261207-103936`, `zsh scripts/daily.sh --dry-run --no-deadline`, on `1d7132d`. From `logs/2026-12-07.status.json` and
`logs/2026-12-07.daily.log`.

| Stage | Status | Start | End | Seconds | Note |
|---|---|---|---|---|---|
| preflight | ok | 10:39:36 | 10:39:38 | 2 | Dry run: the branch and uncommitted files were left as they were |
| collect | ok | 10:39:38 | 10:40:31 | 53 | 33 candidates (12 read closely) from 53 of 54 feeds |
| metrics | ok | 10:40:31 | 10:40:47 | 16 | Pace from the cache: 0 requests, 36 cached, 0 credits |
| recheck | ok | 10:40:47 | 10:40:50 | 3 | 57 of 57 findings checked, 0 changes, 3 proposals |
| data_only | ok | 10:40:50 | 10:40:50 | 0 | 6 files in `logs/dry-run/2026-12-07` |
| draft | ok | 10:40:50 | 10:42:57 | 127 | Attempt 1: exit 0, 18 turns, Read 6, WebFetch 10, Write 1 |
| validate | ok | 10:42:57 | 10:43:10 | 13 | 4 errors, repair 1, then 0 errors and 0 warnings |
| zh | skipped | | | | Chinese not run (P6) |
| publish | ok | 10:43:10 | 10:43:10 | 0 | Dry run: partial, English-only edition, 5 files |
| deploy | skipped | | | | Not run in a dry run |
| links | skipped | | | | Not run in a dry run |
| **Whole run** | dry_run | 10:39:36 | 10:43:10 | 214 | Exit 0 |
