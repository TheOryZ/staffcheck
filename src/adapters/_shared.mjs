import { dirname, isAbsolute, join, relative } from "node:path";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { realPathLoose, repoRoot } from "../core/paths.mjs";
import { buildStaffPrompt } from "../prompts/staff-engineer.mjs";
import { isEphemeralBin } from "./bin.mjs";

export class SettingsUnparseable extends Error {
  constructor(path) {
    super(`Cannot parse ${path}; refusing to modify it.`);
    this.name = "SettingsUnparseable";
  }
}

export function readJsonObject(path) {
  if (!existsSync(path)) return { exists: false, data: {} };
  try {
    const raw = readFileSync(path, "utf8").replace(/^\uFEFF/, "");
    if (!raw.trim()) return { exists: true, data: {} };
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("not an object");
    return { exists: true, data };
  } catch {
    throw new SettingsUnparseable(path);
  }
}

export function writeJsonWithBackup(path, data, existed) {
  mkdirSync(dirname(path), { recursive: true });
  if (existed) {
    const bak = path + ".staffcheck.bak";
    if (!existsSync(bak)) copyFileSync(path, bak);
  }
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

export function relPath(file, cwd) {
  const root = repoRoot(cwd) ?? cwd;
  let p = String(file);
  if (isAbsolute(p)) {
    // repoRoot() is symlink-resolved (macOS /var -> /private/var), so resolve the file the same way.
    const r = relative(root, realPathLoose(p));
    if (r && !r.startsWith("..") && !isAbsolute(r)) p = r;
  }
  return p.replace(/\\/g, "/");
}

export function writeSkillFile(skillDir, lang, format = "skill") {
  const skill = join(skillDir, "SKILL.md");
  const text = buildStaffPrompt(lang, { format });
  let changed = true;
  try { changed = readFileSync(skill, "utf8") !== text; } catch {}
  if (changed) {
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(skill, text);
  }
  return { skill, changed };
}

export function removeSkillDir(skillDir) {
  if (!existsSync(skillDir)) return false;
  rmSync(skillDir, { recursive: true, force: true });
  return true;
}

// Extract the script path from `node "<bin>" log --adapter ...` and check whether it is usable.
export function extractBinFromCommand(cmd) {
  const m = String(cmd ?? "").match(/^node\s+"([^"]+)"/);
  return m ? m[1] : null;
}

export function inspectHookCommands(commands) {
  if (!commands.length) return { status: "not_installed" };
  for (const cmd of commands) {
    const bin = extractBinFromCommand(cmd);
    if (!bin) continue;
    if (isEphemeralBin(bin)) return { status: "ephemeral_bin", bin };
    if (!existsSync(bin)) return { status: "broken_bin", bin };
  }
  return { status: "ok", count: commands.length };
}
