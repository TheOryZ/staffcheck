import { homedir } from "node:os";
import { join, isAbsolute } from "node:path";
import { existsSync } from "node:fs";
import { fastHead } from "../core/git.mjs";
import { repoRootOfPath } from "../core/paths.mjs";
import { DEPENDENCY_FILE } from "../core/risk.mjs";
import { clean, isEnvPath } from "../core/sanitize.mjs";
import { hookCommand } from "./bin.mjs";
import { SettingsUnparseable, readJsonObject, writeJsonWithBackup, relPath, writeSkillFile, removeSkillDir, inspectHookCommands } from "./_shared.mjs";

const NAME = "antigravity";
const DEF = "staffcheck"; // the one hook definition we own inside hooks.json
const MARK = `log --adapter ${NAME}`;
const EDIT_TOOLS = new Set(["write_file", "edit_file"]);
const MATCHER = "write_file|edit_file|ask_question";

const geminiDir = () => join(process.env.STAFFCHECK_ANTIGRAVITY_HOME || homedir(), ".gemini");
export const antigravityHooksPath = () => join(geminiDir(), "config", "hooks.json");
const skillDir = () => join(geminiDir(), "config", "skills", "staffcheck");
const commandFor = (event) => hookCommand(NAME, event);
const isOurs = (def) => JSON.stringify(def ?? null).includes(MARK);

// The result is multi-line ("Created At: ...", "Duration: 25s", then "A1: ...", "A2: ..."):
// only the A<n> lines are answers, keyed by question number.
function answersOf(result) {
  const out = new Map();
  for (const line of String(result ?? "").split(/\r?\n/)) {
    const m = /^A(\d+):\s*(.*)$/.exec(line);
    if (m) out.set(Number(m[1]), m[2]);
  }
  return out;
}

// args.questions is an array in the hook payload but a JSON string in the transcript.
function questionsOf(args) {
  let q = args?.questions;
  if (typeof q === "string") { try { q = JSON.parse(q); } catch { q = []; } }
  return Array.isArray(q) ? q : [];
}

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
  if (event === "session-start") return make("session_start", { base_sha: head.sha ?? "" });
  if (event !== "tool-use") return null;
  const name = payload.toolCall?.name;
  const args = payload.toolCall?.args ?? {};
  if (EDIT_TOOLS.has(name)) {
    const file = args.Path;
    if (payload.error || typeof file !== "string" || !file || isEnvPath(file)) return null;
    const path = relPath(file, cwd);
    // Content, Target and Replacement are never read, so they cannot be stored.
    return make("file_touch", { path, tool: name, is_dependency_file: DEPENDENCY_FILE.test(path) });
  }
  if (name === "ask_question") {
    const answers = answersOf(payload.result);
    const evs = questionsOf(args).map((q, i) => {
      const options = (Array.isArray(q?.options) ? q.options : []).map((o) => clean(typeof o === "string" ? o : o?.label ?? ""));
      return make("hitl_decision", { question: clean(q?.question ?? ""), options, chosen: clean(answers.get(i + 1) ?? "") });
    });
    return evs.length === 0 ? null : evs.length === 1 ? evs[0] : evs;
  }
  return null;
}

const sessionId = (payload = {}) => String(payload.conversationId ?? "");

// The hook process starts inside .agents/, so only the payload says where the project is.
function cwdOf(payload = {}) {
  if (typeof payload.cwd === "string" && payload.cwd) return payload.cwd;
  const root = payload.workspacePaths?.[0];
  return typeof root === "string" && root ? root : undefined;
}

function resolveRepoDir(event, payload = {}, cwd = process.cwd()) {
  if (event !== "tool-use" || !EDIT_TOOLS.has(payload.toolCall?.name)) return cwd;
  const file = payload.toolCall?.args?.Path;
  if (typeof file !== "string" || !file) return cwd;
  return repoRootOfPath(isAbsolute(file) ? file : join(cwd, file)) ?? cwd;
}

function install({ lang = "en" } = {}) {
  const p = antigravityHooksPath();
  const { exists, data } = readJsonObject(p);
  const current = data[DEF];
  if (current !== undefined && !isOurs(current)) throw new SettingsUnparseable(p);
  const wanted = {
    ...(current && typeof current.enabled === "boolean" ? { enabled: current.enabled } : {}),
    SessionStart: [{ type: "command", command: commandFor("session-start") }],
    PostToolUse: [{ matcher: MATCHER, hooks: [{ type: "command", command: commandFor("tool-use") }] }],
  };
  const changed = JSON.stringify(current) !== JSON.stringify(wanted);
  if (changed) {
    data[DEF] = wanted;
    writeJsonWithBackup(p, data, exists);
  }

  const { skill, changed: skillChanged } = writeSkillFile(skillDir(), lang);
  return { changed: changed || skillChanged, files: [p, skill] };
}

function uninstall() {
  let changed = false;
  const p = antigravityHooksPath();
  if (existsSync(p)) {
    const { data } = readJsonObject(p);
    if (isOurs(data[DEF])) {
      delete data[DEF];
      writeJsonWithBackup(p, data, true);
      changed = true;
    }
  }
  if (removeSkillDir(skillDir())) changed = true;
  return { changed };
}

function inspect() {
  const detected = existsSync(geminiDir());
  const path = antigravityHooksPath();
  const skill = existsSync(join(skillDir(), "SKILL.md"));
  if (!existsSync(path)) return { detected, status: "not_installed", path, skill };
  try {
    const { data } = readJsonObject(path);
    const def = data[DEF];
    if (!def || !isOurs(def)) return { detected, status: "not_installed", path, skill };
    const cmds = [];
    for (const entry of Array.isArray(def.SessionStart) ? def.SessionStart : []) if (typeof entry?.command === "string") cmds.push(entry.command);
    for (const group of Array.isArray(def.PostToolUse) ? def.PostToolUse : []) {
      for (const h of Array.isArray(group?.hooks) ? group.hooks : []) if (typeof h?.command === "string") cmds.push(h.command);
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
  detect: () => existsSync(geminiDir()),
  normalizeEvent,
  install,
  uninstall,
  inspect,
};
