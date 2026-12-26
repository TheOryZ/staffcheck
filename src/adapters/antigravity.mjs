import { homedir } from "node:os";
import { join, dirname, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync, rmSync, renameSync } from "node:fs";
import { fastHead } from "../core/git.mjs";
import { realPathLoose, repoRoot, repoRootOfPath } from "../core/paths.mjs";
import { clean, isEnvPath } from "../core/sanitize.mjs";
import { buildStaffPrompt } from "../prompts/staff-engineer.mjs";

const NAME = "antigravity";
const DEF = "staffcheck"; // the one hook definition we own inside hooks.json
const BIN = fileURLToPath(new URL("../../bin/staffcheck.mjs", import.meta.url)).replace(/\\/g, "/");
const MARK = `log --adapter ${NAME}`;
const EDIT_TOOLS = new Set(["write_file", "edit_file"]);
const MATCHER = "write_file|edit_file|ask_question";
const DEP_FILES = /(^|\/)(package\.json|pyproject\.toml|go\.mod|Cargo\.toml|Dockerfile|[^/]+\.csproj)$/i;

const geminiDir = () => join(process.env.STAFFCHECK_ANTIGRAVITY_HOME || homedir(), ".gemini");
export const antigravityHooksPath = () => join(geminiDir(), "config", "hooks.json");
const skillDir = () => join(geminiDir(), "config", "skills", "staffcheck");
// Bare `node` first: Antigravity runs hooks through cmd.exe on Windows and sh elsewhere.
const commandFor = (event) => `node "${BIN}" ${MARK} --event ${event}`;
const isOurs = (def) => JSON.stringify(def ?? null).includes(MARK);

class SettingsUnparseable extends Error {
  constructor(path) {
    super(`Cannot parse ${path}; refusing to modify it.`);
    this.name = "SettingsUnparseable";
  }
}

function readHooksFile() {
  const p = antigravityHooksPath();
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

function writeHooksFile(data, existed) {
  const p = antigravityHooksPath();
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
    return make("file_touch", { path, tool: name, is_dependency_file: DEP_FILES.test(path) });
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
  const { exists, data } = readHooksFile();
  const current = data[DEF];
  if (current !== undefined && !isOurs(current)) throw new SettingsUnparseable(antigravityHooksPath());
  const wanted = {
    ...(current && typeof current.enabled === "boolean" ? { enabled: current.enabled } : {}),
    SessionStart: [{ type: "command", command: commandFor("session-start") }],
    PostToolUse: [{ matcher: MATCHER, hooks: [{ type: "command", command: commandFor("tool-use") }] }],
  };
  let changed = JSON.stringify(current) !== JSON.stringify(wanted);
  if (changed) {
    data[DEF] = wanted;
    writeHooksFile(data, exists);
  }

  const skill = join(skillDir(), "SKILL.md");
  const text = buildStaffPrompt(lang, { format: "skill" });
  let skillChanged = true;
  try { skillChanged = readFileSync(skill, "utf8") !== text; } catch {}
  if (skillChanged) {
    mkdirSync(skillDir(), { recursive: true });
    writeFileSync(skill, text);
  }
  return { changed: changed || skillChanged, files: [antigravityHooksPath(), skill] };
}

function uninstall() {
  let changed = false;
  if (existsSync(antigravityHooksPath())) {
    const { data } = readHooksFile();
    if (isOurs(data[DEF])) {
      delete data[DEF];
      writeHooksFile(data, true);
      changed = true;
    }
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
  detect: () => existsSync(geminiDir()),
  normalizeEvent,
  install,
  uninstall,
};
