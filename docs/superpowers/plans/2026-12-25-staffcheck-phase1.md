# staffcheck Phase 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `staffcheck` 0.1.0: zero-dependency Node CLI with core engine, `claude-code` + `generic-git` adapters, en/tr i18n, Micro-ADR and HTML/PDF export, verified on Windows.

**Architecture:** One CLI (`bin/staffcheck.mjs`) dispatches to commands built on small core modules (paths, git, sanitize, state, telemetry, collector, adr, reporter). Adapters only normalize native events to `NormalizedEvent` and install agent files. The collector emits JSON (§8.2); the agent writes a check-in result (§8.3); the reporter reads only the latter.

**Tech Stack:** Node 20+ built-ins only (`node:fs`, `node:path`, `node:child_process` `execFileSync`, `node:test`, `node:crypto`, `node:os`), ESM.

**Spec:** `docs/superpowers/specs/2026-12-25-staffcheck-design.md` (Turkish copy: `.tr.md`; English wins). Brief: `Desktop/staffcheck_open_source_agent_prompt.md`.

## Global Constraints

- Node 20+, ESM (`"type":"module"`), `dependencies`/`devDependencies` empty. No bash/jq; git only via `execFileSync("git", [...])` (never a shell string).
- `log` always exits `0` (malformed stdin, no git repo, I/O error); event handling <50 ms; no network, no LLM.
- State only under `~/.staffcheck/projects/<repo-name>-<8char-hash>/`; override root with env `STAFFCHECK_HOME`. Never write into user repos except `docs/adr/` on explicit `export --format adr`.
- Never persist `.env` content, API keys, Bearer tokens, credentials, file bodies. Strings in event `data` truncated to 200 chars.
- `collect` JSON ≤ ~28 KB (28 * 1024 bytes); `needs_priming = age_hours > 24`; event files `events-YYYY-MM.jsonl`.
- Risk priority: security > data > resilience > dependency > business. Net diff via `git diff -w`; excluded: `package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, snapshots (`*.snap`, `__snapshots__/`), `*.min.*`, binary, whitespace-only.
- Default tracking mode `opt-in`; main branch detection `origin/HEAD` → `main` → `master`.
- Locales `en` (default) and `tr`; every user-visible string via `t(key, vars)`; `--lang en|tr`.
- Phase 1 `--agent` accepts `claude-code|git|all`; `cursor`/`antigravity` print localized "coming later" and exit 0.
- Claude hooks: `SessionStart`, `PostToolUse` (matcher `AskUserQuestion|ExitPlanMode|Write|Edit|MultiEdit`), `PreCompact`, `SessionEnd`, each calling `staffcheck log --adapter claude-code --event <type>`.
- PDF: headless `--headless=new --print-to-pdf=<out> --no-pdf-header-footer` with Chrome/Chromium/Edge auto-detect; HTML fallback + localized hint.
- Tests run with `node --test`; every test uses a temp `STAFFCHECK_HOME` and temp git repos, never the real home.

## Review Focus

- Empty git repo (no commits) or detached HEAD → `collect` returns valid JSON (`branch:"HEAD"` for detached), no crash.
- Corrupt line in `events-*.jsonl` or corrupt `state.json` → skipped/reset, `collect` still works.
- `~/.claude/settings.json` that is invalid JSON or has a BOM → `install` refuses (BOM tolerated), writes a `.bak`, never overwrites unparseable content.
- Windows paths with spaces/unicode and CRLF line endings in diffs → paths and hunks come through unchanged.
- Huge diff (thousands of files) → output stays under budget, `meta.truncated=true`, `stats` and `excluded_summary` intact.

---

### Task 1: Scaffold, CLI dispatcher, test helpers

**Files:**
- Create: `package.json`, `.gitignore`, `bin/staffcheck.mjs`, `src/cli.mjs`, `test/helpers.mjs`, `test/cli.test.mjs`

**Interfaces:**
- Produces: `run(argv: string[], io?: {stdout, stderr, stdin}): Promise<number>` in `src/cli.mjs` (exit code); command registry `const commands: Record<string, (args: ParsedArgs, io) => Promise<number>>`; `parseArgs(argv): {cmd: string|undefined, flags: Record<string,string|boolean>}`. `test/helpers.mjs` exports `makeTempHome(): string` (sets `process.env.STAFFCHECK_HOME`) and `makeTempRepo(files?: Record<string,string>): {dir, commit(msg, files), git(...args)}` and `runCli(args, {stdin?, cwd?, env?}): {code, stdout, stderr}` (spawns `node bin/staffcheck.mjs`).

- [ ] **Step 1: Write failing test** `test/cli.test.mjs`: `runCli(["--version"])` → code 0, stdout trimmed `0.1.0`; `runCli(["nope"])` → code 1 and stderr non-empty; `runCli([])` → code 0 and stdout contains `staffcheck`.
- [ ] **Step 2: Run** `node --test test/cli.test.mjs` → FAIL (files missing).
- [ ] **Step 3: Implement** `package.json` (`name:"staffcheck"`, `version:"0.1.0"`, `type:"module"`, `bin`, `engines.node:">=20"`, `license:"MIT"`, `scripts.test:"node --test"`), `.gitignore` (`node_modules`, `*.pdf`), `bin/staffcheck.mjs` (shebang, calls `run(process.argv.slice(2))`), `src/cli.mjs` with `parseArgs` (`--k v`, `--flag`, `--k=v`) and an empty registry; unknown command → stderr + code 1; `log` is exempt from non-zero exits (enforced in Task 9).
- [ ] **Step 4: Run** same test → PASS.
- [ ] **Step 5: Commit** `git add -A && git commit -m "feat: scaffold CLI dispatcher and test helpers"`

### Task 2: paths + i18n

**Files:**
- Create: `src/core/paths.mjs`, `src/i18n/index.mjs`, `src/i18n/en.mjs`, `src/i18n/tr.mjs`, `test/paths.test.mjs`, `test/i18n.test.mjs`

**Interfaces:**
- Produces: `staffcheckHome(): string` (`STAFFCHECK_HOME` or `os.homedir()/.staffcheck`); `repoRoot(cwd): string|null`; `projectDir(cwd): string|null` → `<home>/projects/<basename>-<first 8 hex of sha1(repo root real path, lowercased on win32)>`; `t(key: string, vars?: Record<string,string|number>, lang?: "en"|"tr"): string`; `setLang(lang)`; `availableLangs: ["en","tr"]`; locale modules `export default { key: "string with {var}" }`.

- [ ] **Step 1: Failing tests.** paths: `projectDir` of a temp repo matches `/-[0-9a-f]{8}$/`, is stable across calls, differs between two repos with the same basename, returns `null` outside git. i18n: `Object.keys(en)` equals `Object.keys(tr)` (sorted); `t("cli.version", {v:"1"}, "tr")` interpolates; unknown key returns the key; no value is empty.
- [ ] **Step 2: Run** both → FAIL.
- [ ] **Step 3: Implement.** Seed `en`/`tr` with every key used by Tasks 1, 8–11 as you add them (rule: any new `t()` call adds both locales in the same commit). Seed keys now: `cli.version`, `cli.usage`, `cli.unknown_command`, `cli.coming_later`, `report.*` stubs deferred to Task 10.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add paths and i18n`

### Task 3: sanitize

**Files:**
- Create: `src/core/sanitize.mjs`, `test/sanitize.test.mjs`

**Interfaces:**
- Produces: `redact(s: string): string`; `truncate(s: string, max = 200): string` (adds `…`); `clean(s: string, max = 200): string` (redact then truncate); `cleanDeep(value: unknown, max = 200): unknown` (recurses objects/arrays, cleans strings, drops keys named `content|file_text|new_string|old_string|text|body`); `isEnvPath(p: string): boolean`.

- [ ] **Step 1: Failing tests** with these assertions: `redact("Authorization: Bearer abc.def.ghi")` contains `Bearer [REDACTED]`; `redact("OPENAI_API_KEY=sk-live123456789012345")` has no `sk-live`; `redact("ghp_" + "a".repeat(36))` → `[REDACTED]`; `redact("password: hunter2")` loses `hunter2`; `clean("x".repeat(500)).length <= 201`; `cleanDeep({path:"a.js", content:"SECRET"})` has no `content` key; `isEnvPath(".env.local")` true, `isEnvPath("src/env.ts")` false.
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** with regexes for Bearer, `sk-`/`ghp_`/`AKIA` style keys, `key|token|secret|password|passwd` `[:=]` pairs, and PEM blocks. **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat: add secret sanitization`

### Task 4: git helpers

**Files:**
- Create: `src/core/git.mjs`, `test/git.test.mjs`

**Interfaces:**
- Consumes: `makeTempRepo` from Task 1.
- Produces (all return `null`/`[]` on failure, never throw): `git(cwd, args: string[]): string|null`; `isRepo(cwd): boolean`; `currentBranch(cwd): string` (`"HEAD"` when detached or no commits); `headSha(cwd): string|null` (7 chars); `mainBranch(cwd): string|null` (`origin/HEAD`→`main`→`master`); `mergeBase(cwd, a, b): string|null`; `commitsSince(cwd, since: string): string[]`; `netDiff(cwd, fromSha: string|null): {files: Array<{path, status, insertions, deletions, binary, patch}>}` using `git diff -w --no-color --numstat` plus per-file patch, covering committed range → working tree (fromSha null → empty tree `4b825dc642cb6eb9a060e54bf8d69288fbb2dd7` when repo has commits); `shaAtOrBefore(cwd, iso: string): string|null`.

- [ ] **Step 1: Failing tests:** (a) non-git dir → `isRepo` false, `currentBranch` `"HEAD"`, no throw; (b) repo with commit, edit then revert in working tree → `netDiff` has no file; (c) whitespace-only change → file reported with 0 insertions/deletions; (d) file `dir with space/ünï.txt` appears with that exact path; (e) CRLF file diff patch retains `\r`-free hunk text (normalize `\r\n`→`\n` in patch).
- [ ] **Step 2–4:** Run/FAIL, implement with `execFileSync("git", args, {cwd, encoding:"utf8", maxBuffer: 64*1024*1024, windowsHide:true, stdio:["ignore","pipe","ignore"]})`, run/PASS.
- [ ] **Step 5: Commit** `feat: add safe git helpers`

### Task 5: state (config + watermark)

**Files:**
- Create: `src/core/state.mjs`, `test/state.test.mjs`

**Interfaces:**
- Consumes: `projectDir`, `staffcheckHome` (Task 2).
- Produces: `readConfig(): {mode:"opt-in"|"all", lang:"en"|"tr"}` (defaults `opt-in`, `en`); `writeConfig(patch): void`; `isTracking(cwd): boolean` (mode `all`, or repo enabled via `init`); `enableRepo(cwd)`, `disableRepo(cwd)`; `readWatermark(cwd, branch): {last_checkin_sha:string|null, last_checkin_ts:string|null, total_checkins:number}`; `markDone(cwd, branch, sha): void`; `atomicWriteJson(file, obj): void` (write temp in same dir, `renameSync`).

- [ ] **Step 1: Failing tests:** defaults; `markDone` twice → `total_checkins===2` and sha updated; two branches isolated; corrupt `state.json` (write `{{{`) → `readWatermark` returns defaults, no throw, and next `markDone` succeeds; `isTracking` false before `enableRepo`, true after, false after `disableRepo`.
- [ ] **Steps 2–4:** FAIL → implement (JSON with try/catch, atomic rename) → PASS. **Step 5: Commit** `feat: add config and watermark state`

### Task 6: telemetry

**Files:**
- Create: `src/core/telemetry.mjs`, `test/telemetry.test.mjs`

**Interfaces:**
- Consumes: `cleanDeep` (Task 3), `projectDir` (Task 2).
- Produces: `type NormalizedEvent` as spec §8.1; `appendEvent(cwd, ev: NormalizedEvent): boolean` (sanitizes `data`, appends one JSON line to `<projectDir>/events-YYYY-MM.jsonl`, returns false on any error); `readEvents(cwd, {sinceIso?: string, branch?: string}): NormalizedEvent[]` (scans only overlapping months, skips unparseable lines, sorted by `ts`).

- [ ] **Step 1: Failing tests:** event with `data.content:"password=abc"` and `Bearer xyz` in a question is persisted without either (read raw file); two months written by faking `ts` → `readEvents({sinceIso})` returns only in-range; a garbage line in the file is skipped and others returned; `appendEvent` into a read-only/missing project (cwd not a repo) returns `false` without throw; 100 appends complete in <1000 ms.
- [ ] **Steps 2–4:** FAIL → implement with `appendFileSync` → PASS. **Step 5: Commit** `feat: add JSONL telemetry`

### Task 7: collector

**Files:**
- Create: `src/core/collector.mjs`, `src/core/risk.mjs`, `test/collector.test.mjs`, `test/risk.test.mjs`

**Interfaces:**
- Consumes: git (Task 4), state (Task 5), telemetry (Task 6).
- Produces: `scoreHunk(path: string, patch: string): {category, score:number, signals:string[]}` in `risk.mjs`; `isExcluded(path: string, patch: string, binary: boolean): string|null` (reason `lockfile|generated|minified|binary|whitespace_only` or null); `collect(cwd, opts: {scope?: "watermark"|"pr"|"weekly"|"since", since?: string, lang?: "en"|"tr", now?: Date}): CollectOutput` exactly per spec §8.2; `MAX_BYTES = 28 * 1024`.

- [ ] **Step 1: Failing tests (risk):** patch containing `jwt.verify` → `security`; `CREATE INDEX` → `data`; `catch (e) {}` and `timeout: 30000` → `resilience`; `package.json` path → `dependency`; plain function change → `business`; security outranks resilience when both match (score comparison).
- [ ] **Step 2: Failing tests (collector)** using `makeTempRepo` + `appendEvent`: default scope after `markDone` only includes later changes; `pr` scope anchors at merge-base with `main`; `weekly` includes events 6 days old but not 9; `since:"7d"` and `since:<sha>` and `since:"2026-01-01"`; lockfile + `.min.js` appear only in `excluded_summary`; intermediate edit reverted → no candidate; event 30h old → `needs_priming:true`, 2h → false; empty repo (no commits) → valid output, `branch:"HEAD"` when detached; 3000 generated changed files → `JSON.stringify(out).length <= MAX_BYTES`, `meta.truncated===true`, `meta.stats.files===3000`, `excluded_summary` present; output sorted by `score` desc.
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement** scope resolution per brief §5A (no watermark → earliest `session_start.data.base_sha` today, else `shaAtOrBefore(now-24h)`), hunk splitting by `@@`, trimming lowest score first, `lines` from hunk header, `risk_note` from `t("risk.<category>")`. **Step 5: Run** → PASS.
- [ ] **Step 6: Commit** `feat: add collector with deterministic risk triage`

### Task 8: adapters (claude-code, generic-git)

**Files:**
- Create: `src/adapters/index.mjs`, `src/adapters/claude-code.mjs`, `src/adapters/generic-git.mjs`, `src/prompts/staff-engineer.mjs`, `test/adapters.test.mjs`, `test/prompt.test.mjs`

**Interfaces:**
- Consumes: sanitize (Task 3), git (Task 4), telemetry types (Task 6), i18n (Task 2).
- Produces: adapter shape `{name: string, detect(): boolean, normalizeEvent(event: string, payload: object, cwd: string): NormalizedEvent|null, install(opts:{lang}): {changed:boolean, files:string[]}, uninstall(): {changed:boolean}}`; `getAdapter(name)`, `listAdapters()`, `resolveAgents(flag: "claude-code"|"git"|"all"|"cursor"|"antigravity"): string[]`; `buildStaffPrompt(lang, {format:"skill"|"rule"}): string`; `claudeSettingsPath(): string` (`<home>/.claude/settings.json`, where `<home>` = `STAFFCHECK_HOME`'s sibling override `STAFFCHECK_CLAUDE_HOME` or `os.homedir()`).
- Mapping (claude-code): `AskUserQuestion`→`hitl_decision` (`question`, `options` labels, `chosen` from tool response), `ExitPlanMode`→`plan_approved`, `Write|Edit|MultiEdit`→`file_touch` (path, tool, `is_dependency_file`; never content); `SessionStart`→`session_start` (`base_sha`); `PreCompact`/`SessionEnd` → `compact_snapshot`/`session_end` with `turns` and `files_touched` counted from `transcript_path` (missing file → zeros).

- [ ] **Step 1: Failing tests:** normalize each of the 7 native payloads above to the exact §8.1 shape; `Write` payload with `content:"SECRET"` yields data without it; `file_touch` events for `.env*` paths are dropped (`normalizeEvent` returns `null`, via `isEnvPath`). Install into temp settings containing an unrelated hook and a custom key → both preserved after install; second `install` → `changed:false` (idempotent, no duplicate entries); `uninstall` removes only staffcheck entries and the skill dir; invalid-JSON settings → `install` throws a typed error `SettingsUnparseable`, file untouched, `.bak` not required; BOM-prefixed valid settings → handled. `generic-git` install writes `.git/hooks/post-commit` that calls `staffcheck log --adapter generic-git --event commit`, appends instead of clobbering an existing hook, is idempotent, and uninstall removes only its block. Prompt test: `buildStaffPrompt("en"/"tr")` contains `mark-done`, `[Approve]`, `[Revise]`, `[Explain]`, `D)`, the 4-turn cap, 24-hour priming rule, and none of `Wrong answer`/`Yanlış cevap`.
- [ ] **Steps 2–4:** FAIL → implement (hook command string: `staffcheck log --adapter claude-code --event <type>`; skill at `<claudeHome>/.claude/skills/staffcheck/SKILL.md` with frontmatter `name: staffcheck`) → PASS.
- [ ] **Step 5: Commit** `feat: add claude-code and generic-git adapters with staff engineer prompt`

### Task 9: ADR + reporter

**Files:**
- Create: `src/core/adr.mjs`, `src/core/reporter.mjs`, `test/reporter.test.mjs`, `test/adr.test.mjs`

**Interfaces:**
- Consumes: i18n (Task 2); check-in result spec §8.3.
- Produces: `validateCheckin(obj: unknown): {ok:boolean, errors:string[]}`; `renderMarkdown(result, lang): string` (PR summary); `renderAdr(result, lang, {number:number, slug:string}): string`; `writeAdr(cwd, result, lang, slug?): string` (path `docs/adr/NNNN-<slug>.md`, next free number); `renderHtml(result, lang): string` (standalone, `@media print`, A4, 2 pages: page 1 header + 4 KPI cards + coverage bar + tables A/B; page 2 sections C/D); `findBrowser(env?): string|null`; `exportPdf(result, lang, outPath): {pdf:boolean, html:string, hint?:string}`.

- [ ] **Step 1: Failing tests:** `validateCheckin` rejects missing `meta`; `renderHtml` output starts with `<!doctype html>`, contains `@page` with `A4`, no `<script src=` / `http` stylesheet links, and in `tr` contains the Turkish title key's value; HTML-escapes `<script>` inside a `note`; `writeAdr` twice yields `0001-…` then `0002-…`; `findBrowser({PATH:"", ...})` with no candidates returns `null` and `exportPdf` then returns `{pdf:false}` with a hint and the `.html` written; with a fake browser script injected via env `STAFFCHECK_BROWSER` pointing to a Node script that writes the `--print-to-pdf=` target → `pdf:true` and file exists.
- [ ] **Steps 2–4:** FAIL → implement (candidate paths for win32 Program Files/LocalAppData Chrome+Edge, darwin `/Applications/...`, linux `which`-free PATH scan of `google-chrome|chromium|chromium-browser|microsoft-edge`) → PASS.
- [ ] **Step 5: Commit** `feat: add ADR and HTML/PDF reporter`

### Task 10: wire all commands

**Files:**
- Modify: `src/cli.mjs` (register commands)
- Create: `src/commands/{install,uninstall,init,disable,log,collect,mark-done,export}.mjs`, `test/commands.test.mjs`

**Interfaces:**
- Consumes: everything above. Each command module exports `default async function (args: ParsedArgs, io): Promise<number>`.
- Behaviour: `install --agent X --lang L` (default `all`; `cursor|antigravity` → `t("cli.coming_later")`, exit 0; installs for `claude-code` and `git` in current repo; sets config lang); `uninstall [--purge-data]`; `init`/`disable` toggle tracking for cwd repo; `log --adapter A --event E` reads stdin JSON, `try{}` everything, **always** returns 0 and prints nothing, skips when `!isTracking(cwd)`; `collect` prints §8.2 JSON; `mark-done [--sha]` advances watermark (default `headSha`); `export --format md|html|pdf|adr --input path [--out] [--lang]` validates with `validateCheckin` (invalid → exit 1 with localized errors).

- [ ] **Step 1: Failing tests (via `runCli`):** `log` with stdin `"not json"` → code 0, stdout empty; `log` in a non-git cwd → code 0; `log` before `init` writes nothing; after `init` and a valid `PostToolUse` Write payload, file `events-*.jsonl` exists with one line; `mark-done` then `collect` excludes earlier changes; `export --format md` of a sample result prints Markdown; `install --agent cursor` exits 0 with the coming-later message; `collect --lang tr` sets `meta.lang:"tr"`.
- [ ] **Steps 2–4:** FAIL → implement → PASS (also add `commands` keys to both locales).
- [ ] **Step 5: Commit** `feat: wire CLI commands`

### Task 11: end-to-end flow, docs, CI

**Files:**
- Create: `test/e2e.test.mjs`, `README.md`, `CONTRIBUTING.md`, `.github/workflows/ci.yml`

- [ ] **Step 1: Failing e2e test** in a temp repo and temp home: `init` → commit A → `log` (SessionStart, HITL `AskUserQuestion`, `Write` touching `src/auth.js`) → commit B adding `jwt` + `catch {}` plus a reverted edit → `collect` (default) shows `src/auth.js` as `security` candidate, the HITL event, no reverted file → `mark-done` → `collect` now empty of candidates → create branch + commit → `collect --pr` shows it → `collect --weekly` runs → `export --format html --input sample.json` produces HTML. Also: `STAFFCHECK_CLAUDE_HOME` temp dir `install --agent all` / second install / `uninstall` leaves a pre-existing unrelated hook intact.
- [ ] **Step 2: Run** `node --test` → FAIL where gaps remain; fix gaps in the owning module, not in the test.
- [ ] **Step 3: Write** README (what/why, quick start `npx`-free: `node bin/staffcheck.mjs install`, multi-agent status table showing Cursor/Antigravity "phase 2", example check-in, JSON contracts link, i18n, privacy), CONTRIBUTING (adapter shape from Task 8, adding a locale, running tests), and `ci.yml` (`windows-latest`, Node 20 and 22, `node --test`).
- [ ] **Step 4: Run** `node --test` → all PASS; manually run `node bin/staffcheck.mjs collect` in this repo to confirm valid JSON.
- [ ] **Step 5: Commit and push** `git add -A && git commit -m "feat: e2e test, docs, CI" && git push -u origin main`

---

## Self-review

- **Spec coverage:** §3 phase 1 scope → Tasks 1–11; §6 layout → file lists (cursor/antigravity omitted); §7 CLI → Task 10; §8.1 → Tasks 6, 8; §8.2 → Task 7; §8.3 → Task 9; §9 behaviours → Tasks 7–9; §10 builder's calls → Tasks 2, 4, 5, 8 (`STAFFCHECK_HOME`, opt-in, main detection) and Global Constraints; phase 2 explicitly excluded. Gap fixed: the Windows-only CI line is in Task 11.
- **Type consistency:** `NormalizedEvent`, `CollectOutput`, check-in result shapes defined once (spec §8) and referenced by name; `projectDir`/`isTracking`/`markDone` signatures match across Tasks 5–10.
- **Proportion:** plan is task-level signatures and assertions only; bodies left to the implementer.
