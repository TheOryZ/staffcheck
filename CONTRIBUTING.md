# Contributing to staffcheck

**English** · [Türkçe](CONTRIBUTING.tr.md)

Thanks for helping! Ground rules (they keep the tool trustworthy):

- **Node 20+ built-ins only.** No runtime dependencies, no shell scripts, no `bash`/`jq`.
- **Capture is fail-open and fast.** Anything on the `log` path must never throw, print, or call the network or an LLM.
- **No secrets, no file bodies** in telemetry. Pass data through `src/core/sanitize.mjs`.
- **Every user-visible string goes through `t()`** and exists in every locale.
- **Tests first.** `node --test` must stay green; use temp repos and `STAFFCHECK_HOME` (see `test/helpers.mjs`), never your real home.

## Adding an agent adapter

An adapter is one file in `src/adapters/` exporting a default object:

```js
export default {
  name: "my-agent",
  detect() {},                                  // -> boolean: is this agent installed?
  normalizeEvent(event, payload, cwd) {},       // native hook payload -> NormalizedEvent | null
  install({ lang, cwd }) {},                    // idempotent -> { changed, files }
  uninstall({ cwd }) {},                        // removes only what install added -> { changed }
  inspect({ cwd }) {},                          // optional: health info for `staffcheck doctor`
};
```

1. Map native events onto the canonical types: `session_start`, `hitl_decision`, `plan_approved`, `file_touch`, `compact_snapshot`, `session_end`, `commit`. See the existing adapters (`src/adapters/claude-code.mjs`) and `src/core/telemetry.mjs` for the `data` of each.
2. Never record file contents; for file touches keep only the path (drop `.env*` via `isEnvPath`).
3. Read branch and sha with `fastHead(cwd)` from `src/core/git.mjs` (no process spawn).
4. Reuse the shared helpers in `src/adapters/_shared.mjs` (`readJsonObject`, `writeJsonWithBackup`, `relPath`, `writeSkillFile`, `removeSkillDir`, `inspectHookCommands`) and `src/adapters/bin.mjs` (`hookCommand`) so settings merging, backup creation, unparseable-file guards, and `doctor` diagnostics stay consistent. `buildStaffPrompt(lang, { format: "skill" | "rule" })` gives you the localized Staff Engineer instructions.
5. Register it in `src/adapters/index.mjs` and add tests next to `test/adapters.test.mjs` (normalization, safe merge, idempotence, clean uninstall).

Existing adapters to copy from: `claude-code`, `cursor` (user-level hooks, repo resolved from the payload via the optional `cwdOf`, `sessionId` and `resolveRepoDir` hooks). `antigravity` is a good model for agents with tool events (it owns one named definition inside `hooks.json`).

## Adding a language

1. Copy `src/i18n/en.mjs` to `src/i18n/<code>.mjs` and translate the values (keep `{placeholders}` unchanged).
2. Register it in `src/i18n/index.mjs` (`dicts` and `availableLangs`).
3. `test/i18n.test.mjs` fails if any key is missing or placeholders differ.

## Pull requests

Small, focused PRs with tests. Describe the user-visible behavior change. Please run `node --test` on your OS first; macOS/Linux reports are very welcome.

You do not need to update Turkish documentation (`README.tr.md`, `CONTRIBUTING.tr.md`) in English PRs — maintainers keep doc translations in sync on a best-effort basis. For new CLI strings in `src/i18n/en.mjs`, add matching keys to `src/i18n/tr.mjs` (even English placeholders are fine if you don't speak Turkish, and maintainers will translate them).
