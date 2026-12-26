import { homedir } from "node:os";
import { join, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, renameSync } from "node:fs";
import { fastHead } from "../core/git.mjs";
import { realPathLoose, repoRoot, repoRootOfPath } from "../core/paths.mjs";
import { isEnvPath } from "../core/sanitize.mjs";
import { buildStaffPrompt } from "../prompts/staff-engineer.mjs";

const NAME = "cursor";
const BIN = fileURLToPath(new URL("../../bin/staffcheck.mjs", import.meta.url)).replace(/\\/g, "/");
const MARK = `log --adapter ${NAME}`;
// [Cursor hook name, staffcheck --event value]
const HOOKS = [
  ["sessionStart", "session-start"],
  ["afterFileEdit", "file-edit"],
  ["preCompact", "pre-compact"],
  ["sessionEnd", "session-end"],
];
const DEP_FILES = /(^|\/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|Dockerfile|[^/]+\.csproj)$/i;

const cursorDir = () => join(process.env.STAFFCHECK_CURSOR_HOME || homedir(), ".cursor");
export const cursorHooksPath = () => join(cursorDir(), "hooks.json");
const skillDir = () => join(cursorDir(), "skills", "staffcheck");
// Starts with a bare `node` so it also works when Cursor runs hooks through PowerShell.
const commandFor = (event) => `node "${BIN}" ${MARK} --event ${event}`;
const isOurs = (h) => typeof h?.command === "string" && h.command.includes(MARK);

class SettingsUnparseable extends Error {
  constructor(path) {
    super(`Cannot parse ${path}; refusing to modify it.`);
    this.name = "SettingsUnparseable";
  }
}

function readHooksFile() {
  const p = cursorHooksPath();
  if (!existsSync(p)) return { exists: false, data: {} };
  try {
    const raw = readFileSync(p, "utf8").replace(/^﻿/, "");
    if (!raw.trim()) return { exists: true, data: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
    if (data.hooks !== undefined && (!data.hooks || typeof data.hooks !== "object" || Array.isArray(data.hooks))) throw new Error("hooks not an object");
    return { exists: true, data };
  } catch {
    throw new SettingsUnparseable(p);
  }
}

function writeHooksFile(data, existed) {
  const p = cursorHooksPath();
  mkdirSync(dirname(p), { recursive: true });
  if (existed) {
    const bak = p + ".staffcheck.bak";
    if (!existsSync(bak)) copyFileSync(p, bak);
  }
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, p);
}

function relPath(file, cwd) {
  const root = repoRoot(cwd) ?? cwd;
  let p = String(file);
  if (isAbsolute(p)) {
    const r = relative(root, realPathLoose(p));
    if (r && !r.startsWith("..") && !isAbsolute(r)) p = r;
  }
  return p.replace(/\\/g, "/");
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
      return make("file_touch", { path, tool: "Edit", is_dependency_file: DEP_FILES.test(path) });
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
  const { exists, data } = readHooksFile();
  let changed = false;
  if (data.version === undefined) { data.version = 1; changed = true; }
  data.hooks = data.hooks ?? {};
  for (const [name, arg] of HOOKS) {
    if (data.hooks[name] !== undefined && !Array.isArray(data.hooks[name])) throw new SettingsUnparseable(cursorHooksPath());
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
  if (changed) writeHooksFile(data, exists);

  const skill = join(skillDir(), "SKILL.md");
  const text = buildStaffPrompt(lang, { format: "skill" });
  let skillChanged = true;
  try { skillChanged = readFileSync(skill, "utf8") !== text; } catch {}
  if (skillChanged) {
    mkdirSync(skillDir(), { recursive: true });
    writeFileSync(skill, text);
  }
  return { changed: changed || skillChanged, files: [cursorHooksPath(), skill] };
}

function uninstall() {
  let changed = false;
  if (existsSync(cursorHooksPath())) {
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
    if (changed) writeHooksFile(data, true);
  }
  if (existsSync(skillDir())) {
    rmSync(skillDir(), { recursive: true, force: true });
    changed = true;
  }
  return { changed };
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
};
