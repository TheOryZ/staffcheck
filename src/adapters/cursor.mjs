import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { existsSync } from "node:fs";
import { fastHead } from "../core/git.mjs";
import { repoRootOfPath } from "../core/paths.mjs";
import { DEPENDENCY_FILE } from "../core/risk.mjs";
import { isEnvPath } from "../core/sanitize.mjs";
import { hookCommand } from "./bin.mjs";
import { SettingsUnparseable, readJsonObject, writeJsonWithBackup, relPath, writeSkillFile, removeSkillDir, inspectHookCommands } from "./_shared.mjs";

const NAME = "cursor";
const MARK = `log --adapter ${NAME}`;
// [Cursor hook name, staffcheck --event value]
const HOOKS = [
  ["sessionStart", "session-start"],
  ["afterFileEdit", "file-edit"],
  ["preCompact", "pre-compact"],
  ["sessionEnd", "session-end"],
];

const cursorDir = () => join(process.env.STAFFCHECK_CURSOR_HOME || homedir(), ".cursor");
export const cursorHooksPath = () => join(cursorDir(), "hooks.json");
const skillDir = () => join(cursorDir(), "skills", "staffcheck");
const commandFor = (event) => hookCommand(NAME, event);
const isOurs = (h) => typeof h?.command === "string" && h.command.includes(MARK);

function readHooksFile() {
  const p = cursorHooksPath();
  const res = readJsonObject(p);
  if (res.data.hooks !== undefined && (!res.data.hooks || typeof res.data.hooks !== "object" || Array.isArray(res.data.hooks))) {
    throw new SettingsUnparseable(p);
  }
  return res;
}

// Only the path is kept: the edit bodies (old_string/new_string) are never stored.
function normalizeEvent(event, payload = {}, cwd = process.cwd()) {
  const head = fastHead(cwd);
  const base = {
    ts: new Date().toISOString(),
    adapter: NAME,
    session_id: sessionId(payload),
    branch: head.branch,
    head_sha: head.sha ?? "",
  };
  const make = (type, data) => ({ ...base, type, data });
  switch (event) {
    case "session-start":
      return make("session_start", { base_sha: head.sha ?? "" });
    case "pre-compact":
      return make("compact_snapshot", {});
    case "session-end":
      return make("session_end", {});
    case "file-edit": {
      const file = payload.file_path;
      if (typeof file !== "string" || !file || isEnvPath(file)) return null;
      const path = relPath(file, cwd);
      return make("file_touch", { path, tool: "Edit", is_dependency_file: DEPENDENCY_FILE.test(path) });
    }
    default:
      return null;
  }
}

// conversation_id is on every Cursor hook; session_id only on session events.
function sessionId(payload = {}) {
  return String(payload.conversation_id ?? payload.session_id ?? "");
}

// User-level hooks run from ~/.cursor, so the working directory says nothing about the project.
function cwdOf(payload = {}) {
  const root = payload.workspace_roots?.[0];
  return typeof root === "string" && root ? root : undefined;
}

function resolveRepoDir(event, payload = {}, cwd = process.cwd()) {
  if (event !== "file-edit") return cwd;
  const file = payload.file_path;
  if (typeof file !== "string" || !file) return cwd;
  return repoRootOfPath(isAbsolute(file) ? file : join(cwd, file)) ?? cwd;
}

function install({ lang = "en" } = {}) {
  const p = cursorHooksPath();
  const { exists, data } = readHooksFile();
  let changed = false;
  if (data.version === undefined) { data.version = 1; changed = true; }
  data.hooks = data.hooks ?? {};
  for (const [name, arg] of HOOKS) {
    if (data.hooks[name] !== undefined && !Array.isArray(data.hooks[name])) throw new SettingsUnparseable(p);
    const arr = data.hooks[name] ?? [];
    const command = commandFor(arg);
    const mine = arr.find(isOurs);
    if (mine) {
      if (mine.command !== command) { mine.command = command; changed = true; }
    } else {
      arr.push({ command });
      changed = true;
    }
    data.hooks[name] = arr;
  }
  if (changed) writeJsonWithBackup(p, data, exists);

  const { skill, changed: skillChanged } = writeSkillFile(skillDir(), lang);
  return { changed: changed || skillChanged, files: [p, skill] };
}

function uninstall() {
  let changed = false;
  const p = cursorHooksPath();
  if (existsSync(p)) {
    const { data } = readHooksFile();
    if (data.hooks) {
      for (const name of Object.keys(data.hooks)) {
        const arr = data.hooks[name];
        if (!Array.isArray(arr)) continue;
        const kept = arr.filter((h) => !isOurs(h));
        if (kept.length === arr.length) continue;
        changed = true;
        if (kept.length) data.hooks[name] = kept; else delete data.hooks[name];
      }
      if (Object.keys(data.hooks).length === 0) delete data.hooks;
    }
    if (changed) writeJsonWithBackup(p, data, true);
  }
  if (removeSkillDir(skillDir())) changed = true;
  return { changed };
}

function inspect() {
  const detected = existsSync(cursorDir());
  const path = cursorHooksPath();
  const skill = existsSync(join(skillDir(), "SKILL.md"));
  if (!existsSync(path)) return { detected, status: "not_installed", path, skill };
  try {
    const { data } = readHooksFile();
    const cmds = [];
    if (data.hooks) {
      for (const arr of Object.values(data.hooks)) {
        if (!Array.isArray(arr)) continue;
        for (const h of arr) if (isOurs(h)) cmds.push(h.command);
      }
    }
    return { detected, path, skill, ...inspectHookCommands(cmds) };
  } catch {
    return { detected, status: "parse_error", path, skill };
  }
}

export default {
  name: NAME,
  optionalInAll: true,
  sessionId,
  cwdOf,
  resolveRepoDir,
  detect: () => existsSync(cursorDir()),
  normalizeEvent,
  install,
  uninstall,
  inspect,
};
