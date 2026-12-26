# staffcheck

**English** · [Türkçe](README.tr.md)

> A calm, 3-minute **Staff Engineer check-in** for people who code with AI agents.

AI agents ship code fast, but you slowly lose the mental model of what was decided: the decisions you approved *and* the **silent micro-decisions** the agent made alone (an in-memory cache, a hardcoded timeout, a swallowed exception, a security default). That gap is **comprehension debt**.

`staffcheck` is an open-source, zero-dependency Node.js CLI that:

1. **Captures** decision telemetry while you work: no LLM calls, no network, nothing in your repo.
2. **Collects** a token-budgeted JSON of what changed and what is risky, on demand.
3. Lets **any agent** run a short, friendly check-in with you (max 4 turns, never an exam), then produces a **PR summary**, a **Micro-ADR**, and an optional 2-page **Engineering Ownership Brief** (HTML / PDF).

- Node.js 20+ built-ins only. No runtime dependencies. No bash, no `jq`.
- Fail-open: hooks never block or crash your agent or git.
- Private: state lives in `~/.staffcheck/`; secrets, `.env` files and file bodies are never stored.
- English and Turkish (`--lang en|tr`).

## Status

| Agent / mode | Status |
|---|---|
| Claude Code (hooks + skill) | ✅ 0.1 |
| Any agent via git (`collect --pr`, `--weekly`, optional post-commit hook) | ✅ 0.1 |
| Cursor (hooks + skill) | 🧪 experimental: written from docs, not yet run in a real Cursor. No question events, so the check-in rests on code changes only. Install with `staffcheck install --agent cursor`; a plain `install` adds it only if `~/.cursor` exists. Cursor can also import Claude Code hooks, so installing both may log an edit twice |
| Antigravity CLI (hooks + skill) | 🧪 experimental: checked against a real `agy` 1.5.32 run on Windows (session, file edits and `ask_question` are logged). No session-end event exists. Install with `staffcheck install --agent antigravity`; a plain `install` adds it only if `~/.gemini` exists. Restart `agy` after installing |
| Windows 10/11 | ✅ tested manually and in CI |
| macOS, Linux | ✅ tested in CI (macOS, Ubuntu; Node 20 and 22); not yet used by hand |

## Quick start

```bash
git clone https://github.com/TheOryZ/staffcheck.git
cd staffcheck
npm link                      # or call: node bin/staffcheck.mjs <command>

cd your-project
staffcheck install            # Claude Code hooks + skill, plus a git post-commit hook in THIS repo
                              # (skipped if the repo sets core.hooksPath, e.g. husky)
staffcheck init               # tracking is opt-in per repository
```

Work with your agent as usual. When you want a check-in, ask it: **"run the staffcheck skill"** (Claude Code) or just run:

```bash
staffcheck collect            # since your last check-in
staffcheck collect --pr       # everything on this branch vs main
staffcheck collect --weekly   # last 7 days
staffcheck collect --since 2026-01-01   # or 7d, or a commit sha
staffcheck collect --repo ../other-project   # from a parent folder, pick a repo
```

**Several projects from one folder:** you can start your agent in a parent folder (e.g. `source/repos`). Edits are attributed to the repository that contains the edited file, and questions you answered are kept per session and shown in every repository that session touched. Tracking stays opt-in. The simplest setup is one command: `staffcheck init --root ~/source/repos` tracks every repository below that folder, at any depth, including ones you clone later (`node_modules` and dot-folders are skipped). `staffcheck disable` inside a repo opts just that one out; `staffcheck disable --root <folder>` removes the folder. `staffcheck status` shows exactly what is tracked and why. Alternatives: `init --recursive` (one-time, one level) or `init` in a single repo; `staffcheck install --recursive` in the parent adds the git hook to every repo below it.

The agent reads that JSON and talks it through with you. At the end it runs `staffcheck mark-done` and can export:

```bash
staffcheck export --format md   --input checkin.json          # PR-ready summary
staffcheck export --format adr  --input checkin.json          # docs/adr/NNNN-<slug>.md
staffcheck export --format pdf  --input checkin.json --lang tr
```

PDF export uses an installed Chrome, Chromium or Edge in headless mode. If none is found you get the standalone `.html` and a hint to print it from any browser.

## Commands

| Command | What it does |
|---|---|
| `install [--agent claude-code\|git\|all] [--recursive] [--lang en\|tr]` | Idempotent; merges into `~/.claude/settings.json` without touching your other hooks |
| `uninstall [--agent …] [--purge-data]` | Removes hooks and skill; keeps `~/.staffcheck/` unless `--purge-data` |
| `init [--root [dir]] [--recursive]` / `disable [--root [dir]]` | Turn tracking on/off for the current repo, or for every repo below a folder (`--root`) |
| `help [command]` | Lists every command with a one-line description; `help <command>` (or `<command> --help`) shows that command's options |
| `status` | Shows the mode, tracked folders, opted-out repos and whether the current folder is tracked |
| `log --adapter <name> --event <e>` | Used by hooks. Reads the native payload from stdin; always exits 0 |
| `collect [--pr\|--branch\|--weekly\|--since X] [--repo path] [--lang]` | Prints the check-in JSON (≤ ~28 KB) |
| `mark-done [--sha]` | Advances this branch's watermark |
| `export --format md\|html\|pdf\|adr --input file.json [--out] [--lang]` | Writes the summary, ADR or brief |

Set `STAFFCHECK_HOME` to move the data directory. Config lives in `~/.staffcheck/config.json` (`mode`: `opt-in` or `all`).

## How the risk triage works (no LLM)

`collect` diffs the **net** change (`git diff -w`, so reverted experiments never come up), drops noise (lockfiles, snapshots, minified and binary files, whitespace-only edits; all listed under `excluded_summary` for transparency) and scores each hunk by priority: **security/auth** > **data/persistence** > **error handling/resilience** > **dependencies/infra** > **business logic**. If the output would exceed ~28 KB, the lowest-scoring hunks are trimmed first and `meta.truncated` is set.

## The check-in, in short

- **Decision verification (1-2 turns):** a multiple-choice question about a decision you approved, with a *"different reason / I don't recall"* option that gets a calm 2-sentence explanation.
- **Silent micro-decisions (1-2 turns):** what the agent added, the production risk in two bullets, then `[Approve]`, `[Revise]` or `[Explain]`. You are never quizzed on things you did not decide.
- Decisions older than 24 hours (`needs_priming`) get a one-sentence reminder first.

## Data contracts

The JSON shapes (`NormalizedEvent`, `collect` output, check-in result) are defined in the source: `src/core/telemetry.mjs`, `src/core/collector.mjs` and `src/core/reporter.mjs` (`validateCheckin`). `collect` output carries `schema_version: 1`.

## Privacy

Telemetry stores only sanitized paths, event types, branch/sha and short redacted strings (≤ 200 chars). `.env*` touches are dropped, tokens/keys/passwords are redacted, file contents are never written. Nothing leaves your machine.

## Development

```bash
node --test          # all tests, no dependencies to install
```

See [CONTRIBUTING.md](CONTRIBUTING.md) to add an agent adapter or a language.

## License

MIT
