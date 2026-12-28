# Changelog

All notable changes to `staffcheck` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-28

### Added
- Zero-dependency Node.js 20+ CLI (`install`, `uninstall`, `init`, `disable`, `status`, `doctor`, `log`, `collect`, `mark-done`, `export`, `help`).
- Agent adapters for **Claude Code** (including multi-question `AskUserQuestion` support), **Antigravity CLI**, **Cursor** (experimental), and **generic git** (`post-commit` hook, respecting `core.hooksPath`), backed by shared adapter helpers (`src/adapters/_shared.mjs`).
- `staffcheck doctor` command to inspect hook installations, binary paths, skill files, tracking status, recorded events, and check-in watermarks.
- Opt-in repository tracking with single-repo `init`, folder-wide `init --root`, per-repo opt-out `disable`, and `status`.
- Multi-repo session attribution and `--repo <path>` support across `collect`, `mark-done`, `export`, and `doctor`.
- Local, LLM-free risk triage (`security` > `data` > `resilience` > `dependency` > `business`) with net-diff (`git diff -w`), lockfile/noise exclusion audit trail, and ~28 KB token budget.
- Staff Engineer check-in skill prompt in English and Turkish (`--lang en|tr`) with an explicit export JSON schema and deterministic ownership coverage calculation.
- Exporters for PR-ready Markdown (`md`), sequential Micro-ADRs (`docs/adr/NNNN-<slug>.md`), standalone print-ready HTML, and 2-page PDF via headless Chrome/Chromium/Edge.
- Ephemeral `npx`/`dlx` install guard so hooks are never pointed at temporary cache directories.
- Cross-platform test suite (Windows, macOS, Ubuntu on Node 20 and 22) and `SECURITY.md`.
