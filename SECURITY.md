# Security Policy

## Supported Versions

Security fixes are provided for the latest `0.1.x` release.

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Security & Privacy Model

`staffcheck` is designed to be local-only, zero-dependency, and fail-open:

- **No network traffic:** `staffcheck` itself never opens sockets, makes HTTP requests, or sends telemetry anywhere.
- **Local state only:** Configuration and event logs live under `~/.staffcheck/` (or `$STAFFCHECK_HOME`), never inside your repositories (except explicit `export --format adr` or `--out` targets you request).
- **Minimal capture:** Hooks store only repo-relative paths, event types, branch/SHA metadata, and short redacted strings (≤ 200 chars). File contents are never stored and `.env*` files are dropped.
- **Redaction is a safety net, not a guarantee:** Pattern-based secret redaction (`src/core/sanitize.mjs`) catches common credentials (PEM keys, Bearer tokens, AWS/GitHub/API keys, `key=value` assignments), but cannot guarantee catching every secret format.
- **Agent model boundary:** When you run `/staffcheck`, your AI coding agent reads the `staffcheck collect` JSON output (small redacted diff excerpts, ≤ ~28 KB). Those excerpts are sent to whichever model provider your agent is configured to use, just like the code your agent already reads. Track only repositories that comply with your or your employer's security policy.
- **Safe settings merging:** `install` backs up agent config files before its first edit (`*.staffcheck.bak`), refuses to touch unparseable JSON, and refuses to write hooks from ephemeral `npx`/`dlx` cache paths.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities (such as command injection in hook/git handling, path traversal, or secret leakage bypassing redaction).

Instead, report privately via [GitHub Security Advisories](https://github.com/TheOryZ/staffcheck/security/advisories/new).

Please include:
- A clear description of the issue and potential impact.
- Reproduction steps or a minimal proof-of-concept.
- Your OS, Node.js version, and `staffcheck --version`.

We aim to acknowledge reports within 72 hours and coordinate a fix and disclosure timeline with you.
