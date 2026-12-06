// STUB (foundation): lane tools replaces this file.
// SPEC Appendix A.5, `npm run color:check` (a step of `npm run check` from P4). The tools lane writes the real check
// (Cyber's scripts/color-check.ts at the fork commit 3ced1fb, adapted): it reads the token blocks of `app/globals.css`
// (`:root`, `.night` and `html[data-accent="blue"]`), resolves `var()` per scope and checks every pair of A.5 and A.3.
// Until then this stub only lets `npm run check` keep working: it prints that it is a stub and exits 0.
// TODO(tools): replace with the contrast check; keep the exit codes (0 passed, 1 a failed pair, 2 a usage error).

console.log("color:check is a stub (foundation); the tools lane writes the contrast check.");
process.exit(0);
