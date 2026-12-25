import { readFileSync, writeFileSync, renameSync, mkdirSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { staffcheckHome, projectDir, repoRoot } from "./paths.mjs";

export function atomicWriteJson(file, obj) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(obj, null, 2));
  try {
    renameSync(tmp, file);
  } catch (e) {
    try { unlinkSync(tmp); } catch {}
    throw e;
  }
}

function readJson(file, fallback) {
  try {
    const v = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
    return v && typeof v === "object" ? v : fallback;
  } catch {
    return fallback;
  }
}

const configFile = () => join(staffcheckHome(), "config.json");
const DEFAULT_CONFIG = { mode: "opt-in", lang: "en" };

export function readConfig() {
  const c = readJson(configFile(), {});
  return {
    mode: c.mode === "all" ? "all" : "opt-in",
    lang: c.lang === "tr" ? "tr" : "en",
  };
}

export function writeConfig(patch) {
  const raw = readJson(configFile(), {});
  atomicWriteJson(configFile(), { ...DEFAULT_CONFIG, ...raw, ...patch });
}

// Same normalisation as projectDir(): Windows paths are case-insensitive.
function repoKey(cwd) {
  const root = repoRoot(cwd);
  return root && process.platform === "win32" ? root.toLowerCase() : root;
}

export function isTracking(cwd) {
  if (readConfig().mode === "all") return true;
  const key = repoKey(cwd);
  if (!key) return false;
  const raw = readJson(configFile(), {});
  return Array.isArray(raw.enabled_repos) && raw.enabled_repos.includes(key);
}

function setEnabled(cwd, on) {
  const key = repoKey(cwd);
  if (!key) return;
  const raw = readJson(configFile(), {});
  const set = new Set(Array.isArray(raw.enabled_repos) ? raw.enabled_repos : []);
  on ? set.add(key) : set.delete(key);
  atomicWriteJson(configFile(), { ...DEFAULT_CONFIG, ...raw, enabled_repos: [...set] });
}
export const enableRepo = (cwd) => setEnabled(cwd, true);
export const disableRepo = (cwd) => setEnabled(cwd, false);

const stateFile = (cwd) => {
  const d = projectDir(cwd);
  return d ? join(d, "state.json") : null;
};
const EMPTY_WM = () => ({ last_checkin_sha: null, last_checkin_ts: null, total_checkins: 0 });

export function readWatermark(cwd, branch) {
  const f = stateFile(cwd);
  if (!f) return EMPTY_WM();
  const st = readJson(f, {});
  return { ...EMPTY_WM(), ...(st.branches?.[branch] ?? {}) };
}

export function markDone(cwd, branch, sha) {
  const f = stateFile(cwd);
  if (!f) return;
  const st = readJson(f, {});
  const branches = st.branches && typeof st.branches === "object" ? st.branches : {};
  const prev = { ...EMPTY_WM(), ...(branches[branch] ?? {}) };
  branches[branch] = {
    last_checkin_sha: sha,
    last_checkin_ts: new Date().toISOString(),
    total_checkins: (Number(prev.total_checkins) || 0) + 1,
  };
  atomicWriteJson(f, { ...st, branches });
}
