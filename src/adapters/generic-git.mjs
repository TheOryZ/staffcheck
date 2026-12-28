import { join, resolve, dirname } from "node:path";
import { readFileSync, writeFileSync, existsSync, mkdirSync, chmodSync, unlinkSync } from "node:fs";
import { git, isRepo, fastHead } from "../core/git.mjs";
import { repoRoot } from "../core/paths.mjs";
import { clean } from "../core/sanitize.mjs";
import { hookCommand } from "./bin.mjs";
import { inspectHookCommands } from "./_shared.mjs";

const NAME = "generic-git";
const START = "# >>> staffcheck >>>";
const END = "# <<< staffcheck <<<";
const BLOCK_RE = /# >>> staffcheck >>>[\s\S]*?# <<< staffcheck <<<\n?/;
const block = () => `${START}\n${hookCommand(NAME, "commit")} >/dev/null 2>&1 || true\n${END}\n`;

function hookFile(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const out = git(cwd, ["rev-parse", "--git-path", "hooks"]);
  const dir = out && out.trim() ? resolve(cwd, out.trim()) : join(root, ".git", "hooks");
  return join(dir, "post-commit");
}

function normalizeEvent(event, _payload, cwd = process.cwd()) {
  if (event !== "commit") return null;
  const head = fastHead(cwd);
  const subject = (git(cwd, ["log", "-1", "--format=%s"]) ?? "").trim();
  return {
    ts: new Date().toISOString(),
    adapter: NAME,
    type: "commit",
    session_id: "",
    branch: head.branch,
    head_sha: head.sha ?? "",
    data: { message_first_line: clean(subject) },
  };
}

// A custom core.hooksPath (husky, lefthook, ...) points inside the work tree or a managed dir:
// writing there would pollute the repo, so we leave it alone.
function hooksPathSet(cwd) {
  return Boolean((git(cwd, ["config", "--get", "core.hooksPath"]) ?? "").trim());
}

function install({ cwd = process.cwd() } = {}) {
  if (!isRepo(cwd)) return { changed: false, files: [] };
  if (hooksPathSet(cwd)) return { changed: false, files: [], skipped: "hooksPath" };
  const file = hookFile(cwd);
  mkdirSync(dirname(file), { recursive: true });
  let text = existsSync(file) ? readFileSync(file, "utf8") : "#!/bin/sh\n";
  const next = BLOCK_RE.test(text)
    ? text.replace(BLOCK_RE, block())
    : (text.endsWith("\n") ? text : text + "\n") + block();
  if (next === text && existsSync(file)) return { changed: false, files: [file] };
  writeFileSync(file, next);
  try { chmodSync(file, 0o755); } catch {}
  return { changed: true, files: [file] };
}

function uninstall({ cwd = process.cwd() } = {}) {
  const file = isRepo(cwd) && !hooksPathSet(cwd) ? hookFile(cwd) : null;
  if (!file || !existsSync(file)) return { changed: false };
  const text = readFileSync(file, "utf8");
  if (!BLOCK_RE.test(text)) return { changed: false };
  const rest = text.replace(BLOCK_RE, "");
  if (rest.trim() === "" || rest.trim() === "#!/bin/sh") unlinkSync(file);
  else writeFileSync(file, rest);
  return { changed: true };
}

function inspect({ cwd = process.cwd() } = {}) {
  if (!isRepo(cwd)) return { detected: true, status: "no_repo" };
  if (hooksPathSet(cwd)) return { detected: true, status: "skipped_hookspath" };
  const path = hookFile(cwd);
  if (!path || !existsSync(path)) return { detected: true, status: "not_installed", path };
  const text = readFileSync(path, "utf8");
  const m = text.match(BLOCK_RE);
  if (!m) return { detected: true, status: "not_installed", path };
  const cmdLine = m[0].split("\n").find((l) => l.trim().startsWith("node ")) ?? "";
  return { detected: true, path, ...inspectHookCommands(cmdLine ? [cmdLine.trim()] : []) };
}

export default { name: NAME, detect: () => true, normalizeEvent, install, uninstall, inspect };
