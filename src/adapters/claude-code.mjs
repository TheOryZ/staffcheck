import { homedir } from "node:os";
import { join, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, renameSync, openSync, readSync, closeSync } from "node:fs";
import { fastHead } from "../core/git.mjs";
import { realPathLoose, repoRoot, repoRootOfPath } from "../core/paths.mjs";
import { clean, isEnvPath } from "../core/sanitize.mjs";
import { buildStaffPrompt } from "../prompts/staff-engineer.mjs";

const NAME = "claude-code";
const BIN = fileURLToPath(new URL("../../bin/staffcheck.mjs", import.meta.url)).replace(/\\/g, "/");
const MARK = `log --adapter ${NAME}`;
const POST_MATCHER = "AskUserQuestion|ExitPlanMode|Write|Edit|MultiEdit";
const HOOKS = [
  ["SessionStart", undefined, "session-start"],
  ["PostToolUse", POST_MATCHER, "tool-use"],
  ["PreCompact", undefined, "pre-compact"],
  ["SessionEnd", undefined, "session-end"],
];
const DEP_FILES = /(^|\/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|Dockerfile|[^/]+\.csproj)$/i;

const claudeDir = () => join(process.env.STAFFCHECK_CLAUDE_HOME || homedir(), ".claude");
export const claudeSettingsPath = () => join(claudeDir(), "settings.json");
const skillDir = () => join(claudeDir(), "skills", "staffcheck");
const commandFor = (event) => `node "${BIN}" ${MARK} --event ${event}`;
const isOurs = (h) => typeof h?.command === "string" && h.command.includes(MARK);

class SettingsUnparseable extends Error {
  constructor(path) {
    super(`Cannot parse ${path}; refusing to modify it.`);
    this.name = "SettingsUnparseable";
  }
}

function readSettings() {
  const p = claudeSettingsPath();
  if (!existsSync(p)) return { exists: false, data: {} };
  try {
    const raw = readFileSync(p, "utf8").replace(/^﻿/, "");
    if (!raw.trim()) return { exists: true, data: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
    return { exists: true, data };
  } catch {
    throw new SettingsUnparseable(p);
  }
}

function writeSettings(data, existed) {
  const p = claudeSettingsPath();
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
    // repoRoot() is symlink-resolved (macOS /var -> /private/var), so resolve the file the same way.
    const r = relative(root, realPathLoose(p));
    if (r && !r.startsWith("..") && !isAbsolute(r)) p = r;
  }
  return p.replace(/\\/g, "/");
}

function firstAnswer(resp) {
  if (typeof resp === "string") return resp;
  const a = resp?.answers;
  if (a && typeof a === "object") {
    const v = Object.values(a)[0];
    return Array.isArray(v) ? v.join(", ") : String(v ?? "");
  }
  return typeof resp?.answer === "string" ? resp.answer : "";
}

// Visit a file line by line in 256 KB chunks so a huge transcript never sits in memory whole.
function forEachLine(path, fn) {
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.alloc(256 * 1024);
    let carry = Buffer.alloc(0);
    let n;
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) {
      let chunk = Buffer.concat([carry, buf.subarray(0, n)]);
      let nl;
      while ((nl = chunk.indexOf(10)) !== -1) {
        fn(chunk.subarray(0, nl).toString("utf8"));
        chunk = chunk.subarray(nl + 1);
      }
      carry = Buffer.from(chunk);
    }
    if (carry.length) fn(carry.toString("utf8"));
  } finally {
    closeSync(fd);
  }
}

function transcriptCounts(path) {
  const out = { turns: 0, files_touched: 0 };
  if (typeof path !== "string" || !existsSync(path)) return out;
  try {
    const files = new Set();
    forEachLine(path, (line) => {
      if (!line.trim()) return;
      let e;
      try { e = JSON.parse(line); } catch { return; }
      const c = e?.message?.content;
      if (e?.type === "user" && (typeof c === "string" || (Array.isArray(c) && c.some((x) => x?.type === "text")))) out.turns++;
      if (e?.type === "assistant" && Array.isArray(c)) {
        for (const x of c) if (x?.type === "tool_use" && typeof x.input?.file_path === "string") files.add(x.input.file_path);
      }
    });
    out.files_touched = files.size;
  } catch {}
  return out;
}

function normalizeEvent(event, payload = {}, cwd = process.cwd()) {
  const head = fastHead(cwd);
  const base = {
    ts: new Date().toISOString(),
    adapter: NAME,
    session_id: String(payload.session_id ?? ""),
    branch: head.branch,
    head_sha: head.sha ?? "",
  };
  const make = (type, data) => ({ ...base, type, data });
  switch (event) {
    case "session-start":
      return make("session_start", { base_sha: head.sha ?? "" });
    case "pre-compact":
      return make("compact_snapshot", transcriptCounts(payload.transcript_path));
    case "session-end":
      return make("session_end", transcriptCounts(payload.transcript_path));
    case "tool-use": {
      const tool = payload.tool_name;
      const input = payload.tool_input ?? {};
      if (tool === "AskUserQuestion") {
        const q = input.questions?.[0] ?? input;
        const options = (q.options ?? []).map((o) => clean(typeof o === "string" ? o : o?.label ?? ""));
        return make("hitl_decision", { question: clean(q.question ?? ""), options, chosen: clean(firstAnswer(payload.tool_response)) });
      }
      if (tool === "ExitPlanMode") return make("plan_approved", { plan_summary: clean(input.plan ?? "") });
      if (tool === "Write" || tool === "Edit" || tool === "MultiEdit") {
        const file = input.file_path;
        if (typeof file !== "string" || !file || isEnvPath(file)) return null;
        const path = relPath(file, cwd);
        return make("file_touch", { path, tool, is_dependency_file: DEP_FILES.test(path) });
      }
      return null;
    }
    default:
      return null;
  }
}

function install({ lang = "en" } = {}) {
  const { exists, data } = readSettings();
  let changed = false;
  data.hooks = data.hooks && typeof data.hooks === "object" ? data.hooks : {};
  for (const [eventName, matcher, arg] of HOOKS) {
    if (data.hooks[eventName] !== undefined && !Array.isArray(data.hooks[eventName])) throw new SettingsUnparseable(claudeSettingsPath());
    const arr = data.hooks[eventName] ?? [];
    const command = commandFor(arg);
    const group = arr.find((g) => Array.isArray(g?.hooks) && g.hooks.some(isOurs));
    if (group) {
      const h = group.hooks.find(isOurs);
      // Only our own entry is touched; the group matcher may have been tuned by the user.
      if (h.command !== command || h.type !== "command") {
        h.command = command; h.type = "command";
        changed = true;
      }
    } else {
      arr.push({ ...(matcher ? { matcher } : {}), hooks: [{ type: "command", command }] });
      changed = true;
    }
    data.hooks[eventName] = arr;
  }
  if (changed) writeSettings(data, exists);

  const skill = join(skillDir(), "SKILL.md");
  const text = buildStaffPrompt(lang, { format: "skill" });
  let skillChanged = true;
  try { skillChanged = readFileSync(skill, "utf8") !== text; } catch {}
  if (skillChanged) {
    mkdirSync(skillDir(), { recursive: true });
    writeFileSync(skill, text);
  }
  return { changed: changed || skillChanged, files: [claudeSettingsPath(), skill] };
}

function uninstall() {
  let changed = false;
  const p = claudeSettingsPath();
  if (existsSync(p)) {
    const { data } = readSettings();
    if (data.hooks && typeof data.hooks === "object") {
      for (const eventName of Object.keys(data.hooks)) {
        const arr = data.hooks[eventName];
        if (!Array.isArray(arr)) continue;
        const kept = [];
        for (const g of arr) {
          if (Array.isArray(g?.hooks) && g.hooks.some(isOurs)) {
            changed = true;
            const rest = g.hooks.filter((h) => !isOurs(h));
            if (rest.length) kept.push({ ...g, hooks: rest });
          } else kept.push(g);
        }
        if (kept.length) data.hooks[eventName] = kept; else delete data.hooks[eventName];
      }
      if (Object.keys(data.hooks).length === 0) delete data.hooks;
    }
    if (changed) writeSettings(data, true);
  }
  if (existsSync(skillDir())) {
    rmSync(skillDir(), { recursive: true, force: true });
    changed = true;
  }
  return { changed };
}

// Edits belong to the repo that contains the edited file, which may differ from the
// session cwd (e.g. a session opened in a parent folder holding several repos).
function resolveRepoDir(event, payload = {}, cwd = process.cwd()) {
  if (event !== "tool-use") return cwd;
  const tool = payload.tool_name;
  if (tool !== "Write" && tool !== "Edit" && tool !== "MultiEdit") return cwd;
  const file = payload.tool_input?.file_path;
  if (typeof file !== "string" || !file) return cwd;
  return repoRootOfPath(isAbsolute(file) ? file : join(cwd, file)) ?? cwd;
}

export default {
  name: NAME,
  resolveRepoDir,
  detect: () => existsSync(claudeDir()),
  normalizeEvent,
  install,
  uninstall,
};
