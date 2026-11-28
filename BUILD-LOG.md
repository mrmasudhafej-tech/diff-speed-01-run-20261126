# BUILD-LOG — diff-speed-01-run-20261126

Built 2026-11-28 (Dhaka) by the build coordinator subagent. Local build and
verification only: nothing pushed, nothing submitted, no keypair used.

## What it is

A faster drop-in for makefun-diff 1.0.0. `solve.js` exports `run(input)`,
which returns makefun-diff's patch of `{ old, new }` as one string;
`main.ts` is the harness driver (`node /bot/main.ts`, reads
`/input/cases.json`, writes `/output/answers.json`, `--no-incremental-marking`
set before importing `solve.js`, as the rules allow).

## Algorithm (original code, written in this session)

1. **Line interning.** Each text is scanned once with `indexOf("\n")`;
   lines keep their trailing `\n` except a final bare line, so equality
   includes newline-or-absence exactly as specified. Lines are interned
   into one `Map` shared by both texts, giving small integer ids; every
   later comparison is one integer compare.
2. **Prefix/suffix trim.** Longest common prefix of ids, then longest
   common suffix of what is left.
3. **Myers search on the middle.** Greedy search over edit distance `d`
   and diagonals `k = x - y`, storing one `Int32Array` frontier row per
   `d` (furthest old-text position per diagonal, `-1` = no path, two
   spare `-1` sentinels per side so predecessor lookups need no bounds
   checks). A step takes the deletion candidate (`V[k-1] + 1`, only if
   its source is short of the old end) or the insertion candidate
   (`V[k+1]`, only if its source is short of the new end), whichever
   reaches further into the old text, deletion winning ties; then the
   snake follows equal lines to its end. First path reaching both ends
   wins. Backtracking replays the same tie-break from the stored rows,
   so the recovered script is exactly the search's first reaching path.
4. **Patch formatting.** Runs are grouped into change runs (deletions
   before insertions), hunks merge runs at most 6 kept lines apart with
   up to 3 context lines each side, header
   `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`, `@` hunk
   lines, and a `%` line after any emitted line with no trailing
   newline. Identical texts yield the header alone.
5. **No state between cases.** Each `run()` call builds a fresh intern
   table; nothing is cached or shared across cases. No dependencies.

## Files

- `solve.js` — the implementation (entrypoint logic, ES module).
- `main.ts` — harness driver.
- `package.json` — `{"type": "module"}` so `solve.js` loads as ESM.
- `LICENSE` — MIT, with an `SPDX-License-Identifier: MIT` line.
- `.makefun/owner.json` — `{"wallet": "4EhxVZfJc3nTtq9xVzqnboKZ1AFqzziaz1dcyBjLra75"}`.
- `README.md` — follows the requirements' `readme_template`: the 3
  live make.fun badges (owner `mrmasudhafej-tech`, repo
  `diff-speed-01-run-20261126`), description, run command.
- `BUILD-LOG.md` — this file.

Total repo size 12,905 bytes, far under the 1 MiB cap.

## Verification

- **Reference contract:** read `RULES.txt` and `competition.yaml` in full,
  plus the baseline driver/scorer and the reference's header rule. The
  implementation was written from the spec, not copied from the
  reference (different structure: interned ids, flat frontier rows,
  replay backtrack vs the reference's linked path objects).
- **Edge + fuzz differential tests** vs the reference `diffPatch`
  (497 cases, script kept at
  `~/workspace/makefun/tmp-verify/diff-test.mjs`): empty/empty,
  empty/non-empty, identical, bare vs newline endings, `\r`/`\r\n`
  lines, all-different, insert/delete/replace/swap, repeated-line
  runs grown/shrunk, blank lines, moved blocks, duplicate-line
  tie-breaks, long repeated runs, unicode, 400 seeded random
  mutate-fuzz cases, 60 structured 300-line cases with moved blocks —
  **497/497 byte-identical, 0 mismatches.**
- **Practice set** (kit `practice/`, 4 cases, 21,584–31,524 old lines
  each) run through `main.ts` with `MAKEFUN_INPUT_DIR` /
  `MAKEFUN_OUTPUT_DIR`: **4/4 byte-identical** to
  `practice/reference/expected.json` (compared as JSON strings, and
  the written `answers.json` byte-identical to the expected answers),
  and equal to the house baseline's own outputs. Deterministic across
  repeated runs.
- **Speed** (this machine, Node v24.22.1; harness uses Node 22):
  diff-only, cases pre-parsed, 5 iterations — mine 385–455 ms/set vs
  reference 1,297–1,433 ms/set, i.e. **~3.2–3.4x faster** on the diff
  work. Whole process via `main.ts`, median of 5 runs — mine 0.86 s
  CPU vs house baseline 1.73 s CPU (~2.0x; the gap narrows because
  JSON parse/stringify and startup are common to both and are netted
  off by the null-entry control in the heat).
- **Not run:** the kit's `grade-local` (Docker driver) and any
  make.fun CLI check/submit — out of scope for the build coordinator
  (no push/submit). The local verification above is the harness-
  equivalent: same driver contract, same practice inputs, comparison
  against the kit's own expected outputs.
- **Kit gates:** `competition.yaml` sets `transcripts_required: false`
  and `min_authored_coverage: 0`, so no transcript/authorship gate
  applies to this competition; no secrets are used (env_secrets false).

## Known limits

Speed on the scored set depends on its draw (same generator, same
edit budgets, so similar scale is expected). The frontier-row memory
grows with the square of the edit distance; at the generator's
~1,200–2,000 changed lines per case (D ≈ 3,800) it is tens of MB,
well inside the 1,024 MB limit.
