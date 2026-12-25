# staffcheck Review Follow-ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or subagent-driven-development). Steps use checkbox syntax.

**Goal:** Fix the 9 minor findings deferred from the phase 1 whole-branch review (#8–#16), each with a failing-first test.

**Architecture:** No new modules. Each task is a small, independent change to an existing file plus a regression test. Order is by user impact: silent data loss first, cosmetic last.

**Tech Stack:** Node 20+ built-ins only, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-25-staffcheck-design.md` (English wins over `.tr.md`).

## Global Constraints

- Zero runtime dependencies; Node 20+ ESM; `execFileSync("git", [...])`, never a shell string.
- `log` always exits 0, prints nothing, stays fail-open and under 50 ms of our own work.
- `collect` output stays within `MAX_BYTES` (28 KB).
- No secrets or file bodies stored. Every user-visible string goes through `t()`; `en` and `tr` keys stay in parity.
- Full suite (`node --test`) green after every task; baseline is 97 passing.
- One branch `fix/review-followups`, one commit per task, one PR.

## Review Focus

- A huge diff must be visibly flagged, never silently empty (Task 1).
- Redaction must not eat code that merely mentions a secret-like word (Task 2).
- Hand-edited or partial `settings.json` and check-in files must produce a clear message, not a crash or data loss (Tasks 6, 8).
- A browser failure must never be reported as a successful PDF (Task 5).

---

### Task 1: Flag git output overflow (#8)

**Files:** Modify `src/core/git.mjs:11` and `src/core/collector.mjs`; Test `test/git.test.mjs`, `test/collector.test.mjs`

**Interfaces:**
- Produces: `netDiff(...)` result gains `truncated: boolean`; `collect()` sets `meta.diff_truncated: true` when set.

- [ ] **Step 1:** Write failing test `netDiff reports truncated when git output exceeds maxBuffer` (make the buffer limit injectable via an optional `opts.maxBuffer`, small value in the test) and `collect meta.diff_truncated is true then`.
- [ ] **Step 2:** Run `node --test test/git.test.mjs test/collector.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** In `git()` catch `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`, return a marker; `netDiff` surfaces `truncated`; `collect` copies it into `meta`. Add `diff_truncated` to spec §8.2 (both languages).
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `fix: flag diffs that exceed the git output buffer`.

### Task 2: Stop redaction from mangling comparisons (#9)

**Files:** Modify `src/core/sanitize.mjs:9`; Test `test/sanitize.test.mjs`

- [ ] **Step 1:** Failing tests: `token === expected` and `if (password == null)` are unchanged; `token=abc123`, `password: "x y"`, `API_KEY=sk_live` are still redacted.
- [ ] **Step 2:** Run `node --test test/sanitize.test.mjs`. Expected: FAIL on the first two.
- [ ] **Step 3:** In the generic assignment rule, require the operator to be a single `=` or `:` not followed by another `=` (negative lookahead `(?!=)`) and not preceded by `=`/`!`/`<`/`>`. Keep the existing patterns otherwise.
- [ ] **Step 4:** Run the test file, then the full suite. Expected: PASS.
- [ ] **Step 5:** Commit `fix: do not redact comparison operators`.

### Task 3: Right-bounded risk keywords (#11)

**Files:** Modify `src/core/risk.mjs`; Test `test/risk.test.mjs`

- [ ] **Step 1:** Failing tests: a hunk touching `author` or `locale` scores no security/resilience signal; `auth`, `authz`, `lock(`, `mutex` still score.
- [ ] **Step 2:** Run `node --test test/risk.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Add a right boundary to the keyword regexes (`\b` or a non-letter lookahead), keeping common suffixes (`auth(n|z|enticat\w*)`, `locks?`, `locked`).
- [ ] **Step 4:** Run the test file and the full suite. Expected: PASS; no existing triage test regresses.
- [ ] **Step 5:** Commit `fix: add right word boundary to risk keywords`.

### Task 4: Safer watermark and fallback anchor (#10, #14)

**Files:** Modify `src/core/state.mjs` (watermark sha), `src/adapters/claude-code.mjs` (session_start fallback); Test `test/state.test.mjs`, `test/adapters.test.mjs`

- [ ] **Step 1:** Failing tests: a watermark stores the full sha and resolves it; a legacy 7-char watermark still resolves. The session_start fallback anchor uses local-midnight (or `now - 24h`), not UTC midnight, so a late-evening local session is not cut off.
- [ ] **Step 2:** Run both test files. Expected: FAIL.
- [ ] **Step 3:** Store the full sha, keep short display in output only. Replace UTC-midnight with `now - 24h` as the fallback.
- [ ] **Step 4:** Run both files and the full suite. Expected: PASS.
- [ ] **Step 5:** Commit `fix: full-sha watermark and rolling 24h fallback anchor`.

### Task 5: Honest `export` for html/pdf (#12)

**Files:** Modify `src/commands/export.mjs`, `src/core/reporter.mjs:84-113`; Test `test/reporter.test.mjs`, `test/commands.test.mjs`

- [ ] **Step 1:** Failing tests: (a) with a stale PDF at the target path and a browser that fails, `exportPdf` returns a failure, not `pdf:true`; (b) after a successful PDF, the intermediate `.html` is removed; (c) default output for html/pdf lands in the project's reports dir under `~/.staffcheck/`, not cwd.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Delete a pre-existing target before spawning; check the browser exit status; write the intermediate html in a temp dir and remove it on success; default `out` to `<projectDir>/reports/`.
- [ ] **Step 4:** Run both files and the full suite. Expected: PASS.
- [ ] **Step 5:** Commit `fix: export no longer reports stale PDFs as success`.

### Task 6: Gentler `claude install` merge (#13)

**Files:** Modify `src/adapters/claude-code.mjs` (settings merge ~lines 39-160); Test `test/adapters.test.mjs`

- [ ] **Step 1:** Failing tests: a non-array `hooks[Event]` is refused with a clear message instead of replaced; a user-edited matcher on our group is preserved; a 0-byte `settings.json` is treated as `{}`.
- [ ] **Step 2:** Run `node --test test/adapters.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Refuse (exit non-zero, `t()` message) on non-array hooks; update only our command entry and leave group matchers alone; map empty/whitespace-only files to `{}`.
- [ ] **Step 4:** Run the file and the full suite. Expected: PASS; idempotence and BOM tests still green.
- [ ] **Step 5:** Commit `fix: make claude settings merge non-destructive`.

### Task 7: Stream transcripts (#16)

**Files:** Modify `src/adapters/claude-code.mjs:84`; Test `test/adapters.test.mjs`

- [ ] **Step 1:** Failing test: reading a transcript with a very long line and 50 000 lines keeps heap growth bounded and still returns the last relevant entry. (Assert result correctness; a large fixture generated in the test.)
- [ ] **Step 2:** Run `node --test test/adapters.test.mjs`. Expected: FAIL or slow baseline noted.
- [ ] **Step 3:** Read only the tail (last N KB via `fs.openSync`/`readSync`) or iterate with `readline`; keep the same output.
- [ ] **Step 4:** Run the file and the full suite. Expected: PASS.
- [ ] **Step 5:** Commit `perf: read transcript tail instead of whole file`.

### Task 8: Validate check-in array elements (#15)

**Files:** Modify `src/core/reporter.mjs:10-21`; Test `test/reporter.test.mjs`

- [ ] **Step 1:** Failing tests: `decisions: [null]`, `silent_reviews: ["x"]`, `blockers: [1]` each yield `ok:false` with a path like `decisions[0]`; `export` prints a clear message and exits non-zero instead of throwing.
- [ ] **Step 2:** Run `node --test test/reporter.test.mjs test/commands.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Require plain objects for `decisions` and `silent_reviews` elements and strings for `blockers`/`excluded` reasons; report the first bad index.
- [ ] **Step 4:** Run both files and the full suite. Expected: PASS.
- [ ] **Step 5:** Commit `fix: validate check-in array elements`.

### Task 9: Wrap-up

- [ ] Run `node --test`; expect all green (97 + new tests).
- [ ] Update README "Known limits" if any item there is now fixed.
- [ ] Open one PR `fix/review-followups` → `main`; wait for CI (Node 20 and 22) before merge.

## Self-review

- Spec coverage: #8→T1, #9→T2, #10 and #14→T4, #11→T3, #12→T5, #13→T6, #15→T8, #16→T7. All 9 covered.
- Line numbers are from the merged `main` and may drift; locate by symbol.
- Task 1 needs a spec addition (`diff_truncated`); everything else is internal.
