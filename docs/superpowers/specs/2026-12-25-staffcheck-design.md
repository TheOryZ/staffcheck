# staffcheck — Design

Date: 2026-12-25 · Status: awaiting approval · Source brief: `Desktop/staffcheck_open_source_agent_prompt.md`

## 1. Intent and why

Developers working with AI coding agents accumulate "comprehension debt": code passes tests, but they lose the mental model of (a) decisions they approved and (b) silent micro-decisions the agent made alone (in-memory cache, hardcoded timeout, swallowed exception, security default).

`staffcheck` is an **open-source** (MIT), zero-dependency Node.js CLI that passively logs decision telemetry (no LLM calls), then on demand lets any agent run a calm 3-minute "Staff Engineer" check-in and emit a PR summary, Micro-ADR and optional 2-page PDF brief.

The author wants to publish it publicly, so quality of README, tests and contributor docs matter as much as the code.

## 2. Goals / non-goals / anti-goals

Goals
- Capture is free: no LLM, no network, <50 ms per event, never blocks the agent.
- Check-in is useful in 3 minutes (max 4 turns).
- Works the same on any OS (code is platform-neutral from day one).

Non-goals (phase 1)
- Cursor adapter, Antigravity adapter (phase 2).
- Verified macOS/Linux support (phase 2: CI matrix; code is already written neutrally).
- Any GUI, server, or cloud component.

Anti-goals (failure even if it "works")
- Feels like an exam ("wrong answer", scores).
- Pollutes the user's repo or leaks secrets/file bodies into logs.
- Crashes or slows an agent session or git workflow.

## 3. Phasing (decided)

**Phase 1 (this build, verified on Windows 10/11):** core CLI, `claude-code` adapter, `generic-git` adapter, i18n `en`+`tr`, Micro-ADR, HTML + headless PDF export, full `node --test` suite.
**Phase 2:** macOS/Linux verification via GitHub Actions matrix, `antigravity` adapter, `cursor` adapter, CONTRIBUTING guide for adapters/locales extended with real examples.

## 4. Constraints (from brief, unchanged)

Node 20+ built-ins only, ESM, no bash/jq. Fail-open (`exit 0`) on bad stdin / no git / I/O error in `log`. State under `~/.staffcheck/projects/<repo>-<8hash>/`; nothing written into user repos except `docs/adr/` on explicit export. Secrets never persisted. All output strings via i18n.

## 5. Approaches considered

| | What | Trade-off |
|---|---|---|
| **A (chosen)** | Vertical slice: core + claude-code + generic-git in phase 1 | Whole flow proven end to end with the best-understood hook system; Cursor users use generic-git until phase 2 |
| B | Core + Cursor in phase 1 too | Wider audience, but Cursor hook format must be verified first; slower |
| C | Core + generic-git only | Fastest, but loses automatic silent-decision capture, the product's differentiator |

Chosen by the author: **A**, Cursor and Antigravity in phase 2.

## 6. Repository layout

As in the brief §3, minus `adapters/cursor.mjs` and `adapters/antigravity.mjs` and their tests in phase 1 (registry leaves room for them). Add `.github/workflows/ci.yml` in phase 1 running on windows-latest only; matrix widened in phase 2.

## 7. CLI surface (phase 1)

`install`, `uninstall`, `init`, `disable`, `log`, `collect`, `mark-done`, `export` exactly as in the brief §4A, with `--agent` accepting `claude-code|git|all` in phase 1 (`cursor`/`antigravity` return a localized "coming in a later release" message, exit 0).

## 8. JSON contracts (the point the brief asked to confirm)

### 8.1 NormalizedEvent (JSONL line)
```json
{ "ts":"ISO-8601Z", "adapter":"claude-code", "type":"session_start|hitl_decision|plan_approved|file_touch|compact_snapshot|session_end|commit",
  "session_id":"string", "branch":"string", "head_sha":"7+ chars", "data":{} }
```
`data` per type (all sanitized, truncated to 200 chars per string):
- `session_start`: `{ base_sha }`
- `hitl_decision`: `{ question, options:[string], chosen }`
- `plan_approved`: `{ plan_summary }`
- `file_touch`: `{ path, tool, is_dependency_file:boolean }` (never content)
- `compact_snapshot` / `session_end`: `{ turns, files_touched }`
- `commit`: `{ message_first_line }`

### 8.2 `collect` output (stdout, ≤ ~28 KB)
```json
{
  "schema_version": 1,
  "meta": { "repo":"", "branch":"", "scope":"watermark|pr|weekly|since", "from_sha":"", "to_sha":"HEAD", "generated_at":"", "lang":"en|tr",
            "truncated":false, "bytes":0, "anchor_unresolved":false, "diff_truncated":false, "stats":{"files":0,"insertions":0,"deletions":0} },
  "hitl_events": [ { "id":"h1", "ts":"", "age_hours":0, "needs_priming":false, "type":"hitl_decision|plan_approved",
                     "question":"", "options":[], "chosen":"", "related_files":[] } ],
  "silent_candidates": [ { "id":"s1", "file":"", "lines":"12-30", "category":"security|data|resilience|dependency|business",
                           "score":0, "signals":["timeout","catch"], "hunk":"redacted+trimmed diff", "risk_note":"" } ],
  "excluded_summary": [ { "reason":"lockfile|generated|minified|binary|whitespace_only|env_file", "count":0, "paths":["..."] } ]
}
```
Rules: `silent_candidates` sorted by `score` desc (category priority security > data > resilience > dependency > business, then signal count); when over budget drop lowest-score hunks first, set `meta.truncated=true`; `stats` and `excluded_summary` are never trimmed. `needs_priming = age_hours > 24`.

### 8.3 Check-in result (input to `export --input`)
The agent writes this after the check-in; reporter never reads `collect` output directly.
```json
{
  "schema_version": 1,
  "meta": { "repo":"", "branch":"", "from_sha":"", "to_sha":"", "date":"", "lang":"en|tr" },
  "decisions": [ { "id":"h1", "title":"", "verdict":"understood|clarified", "rationale":"" } ],
  "silent_reviews": [ { "id":"s1", "title":"", "file":"", "line":0, "category":"", "risk":"high|medium|low",
                        "verdict":"approve|revise|explain", "note":"" } ],
  "coverage": { "before":0, "after":0 },
  "blockers": [ { "id":"s1", "summary":"", "file":"", "line":0 } ],
  "excluded": [ { "reason":"", "count":0, "paths":[] } ]
}
```
`coverage` = percent of surfaced items the user can now explain/own; computed by the agent per the skill text.

## 9. Behaviours left exactly as in the brief

Scope resolution rules (§5A), `git diff -w` net diff and noise exclusion, risk scoring order, token cap, persona and 4-turn flow (§5B), A4 2-page report and Chrome/Chromium/Edge detection with HTML fallback (§5C), test list (§6, minus Cursor/Antigravity).

## 10. Builder's calls (mine; tell me if you disagree)

- Claude Code hook payload fields (`session_id`, `transcript_path`, `tool_name`, `tool_input`) are verified against current docs at build time; adapter fails open if fields are missing.
- Default tracking mode in `config.json` is `opt-in` (safer for a public tool); `staffcheck init` enables a repo.
- `main` branch detection: try `origin/HEAD`, then `main`, then `master`.
- Event files rotate monthly; reader scans only months overlapping the scope.
- Test hooks write to a temp `HOME`/`USERPROFILE` (override via `STAFFCHECK_HOME`) so tests never touch real `~/.claude`.
- Version starts at `0.1.0`; README in English only, Turkish only in CLI/report strings.
- Project lives at `C:\Users\kadir\source\repos\staffcheck`, `git init` at build start.

## 11. Open for the builder

Exact regexes for signal detection and noise patterns, hunk trimming algorithm, HTML/CSS styling, README wording.
