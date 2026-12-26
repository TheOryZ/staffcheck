import { readFileSync, writeFileSync, renameSync, mkdirSync, unlinkSync } from "node:fs";
import { join, dirname, relative, isAbsolute } from "node:path";
import { staffcheckHome, projectDir, repoRoot, realPathLoose } from "./paths.mjs";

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

const norm = (p) => (process.platform === "win32" ? String(p).toLowerCase() : String(p));
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const under = (root, key) => {
  const r = relative(norm(root), norm(key));
  return r === "" || (!r.startsWith("..") && !isAbsolute(r));
};

// Why a repository is (not) tracked: "all" | "repo" | "root" | "disabled" | "none" | "no-repo".
export function trackingReason(cwd) {
  const key = repoKey(cwd);
  if (!key) return { tracked: false, reason: "no-repo" };
  const raw = readJson(configFile(), {});
  if (readConfig().mode === "all") return { tracked: true, reason: "all" };
  if (strings(raw.disabled_repos).some((p) => norm(p) === key)) return { tracked: false, reason: "disabled" };
  if (strings(raw.enabled_repos).includes(key)) return { tracked: true, reason: "repo" };
  const root = strings(raw.roots).find((r) => under(r, key));
  if (root) return { tracked: true, reason: "root", root };
  return { tracked: false, reason: "none" };
}

export const isTracking = (cwd) => trackingReason(cwd).tracked;

function setEnabled(cwd, on) {
  const key = repoKey(cwd);
  if (!key) return;
  const raw = readJson(configFile(), {});
  const enabled = new Set(strings(raw.enabled_repos));
  const disabled = strings(raw.disabled_repos).filter((p) => norm(p) !== key);
  if (on) enabled.add(key);
  else {
    enabled.delete(key);
    // Opting out of a repository that a tracked folder covers must be remembered explicitly.
    if (strings(raw.roots).some((r) => under(r, key))) disabled.push(repoRoot(cwd));
  }
  atomicWriteJson(configFile(), { ...DEFAULT_CONFIG, ...raw, enabled_repos: [...enabled], disabled_repos: disabled });
}
export const enableRepo = (cwd) => setEnabled(cwd, true);
export const disableRepo = (cwd) => setEnabled(cwd, false);

// A tracked folder covers every repository below it, now and later.
export function addRoot(dir) {
  const root = realPathLoose(dir);
  const raw = readJson(configFile(), {});
  const roots = strings(raw.roots).filter((r) => norm(r) !== norm(root));
  atomicWriteJson(configFile(), { ...DEFAULT_CONFIG, ...raw, roots: [...roots, root] });
  return root;
}

export function removeRoot(dir) {
  const root = realPathLoose(dir);
  const raw = readJson(configFile(), {});
  const before = strings(raw.roots);
  const roots = before.filter((r) => norm(r) !== norm(root));
  if (roots.length !== before.length) atomicWriteJson(configFile(), { ...DEFAULT_CONFIG, ...raw, roots });
  return { root, removed: roots.length !== before.length };
}

export function trackingSummary() {
  const raw = readJson(configFile(), {});
  return { mode: readConfig().mode, roots: strings(raw.roots), repos: strings(raw.enabled_repos), disabled: strings(raw.disabled_repos) };
}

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
