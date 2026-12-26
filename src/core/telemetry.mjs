import { appendFileSync, readFileSync, readdirSync, mkdirSync, writeFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { projectDir, staffcheckHome } from "./paths.mjs";
import { cleanDeep } from "./sanitize.mjs";

const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/;
const sessionsDir = () => join(staffcheckHome(), "sessions");
const sessionFile = (sid, ext) => (SESSION_ID.test(String(sid)) ? join(sessionsDir(), sid + ext) : null);

const monthOf = (iso) => String(iso).slice(0, 7);

export function appendEvent(cwd, ev) {
  try {
    const dir = projectDir(cwd);
    if (!dir) return false;
    const rec = {
      ts: ev.ts ?? new Date().toISOString(),
      adapter: ev.adapter,
      type: ev.type,
      session_id: ev.session_id ?? "",
      branch: ev.branch ?? "HEAD",
      head_sha: ev.head_sha ?? "",
      data: cleanDeep(ev.data ?? {}),
    };
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, `events-${monthOf(rec.ts)}.jsonl`), JSON.stringify(rec) + "\n");
    return true;
  } catch {
    return false;
  }
}

export function readEvents(cwd, { sinceIso, branch } = {}) {
  const dir = projectDir(cwd);
  if (!dir) return [];
  let files;
  try {
    files = readdirSync(dir).filter((f) => /^events-\d{4}-\d{2}\.jsonl$/.test(f));
  } catch {
    return [];
  }
  const minMonth = sinceIso ? monthOf(sinceIso) : null;
  const out = [];
  for (const f of files.sort()) {
    if (minMonth && f.slice(7, 14) < minMonth) continue;
    let text;
    try { text = readFileSync(join(dir, f), "utf8"); } catch { continue; }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (!e || typeof e.ts !== "string" || typeof e.type !== "string") continue;
      if (sinceIso && e.ts < sinceIso) continue;
      if (branch && e.branch !== branch) continue;
      out.push(e);
    }
  }
  return out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
}

// Session-level state: which tracked repos a session touched, and the events
// that cannot be tied to one repo (questions, plans). Lives under ~/.staffcheck/sessions/.
// Session files are only useful while a check-in could still need them.
export function pruneSessions(maxAgeDays = 30) {
  try {
    const cutoff = Date.now() - maxAgeDays * 86400e3;
    for (const f of readdirSync(sessionsDir())) {
      if (!/\.jsonl?$/.test(f) || !SESSION_ID.test(f.replace(/\.jsonl?$/, ""))) continue;
      try { if (statSync(join(sessionsDir(), f)).mtimeMs < cutoff) unlinkSync(join(sessionsDir(), f)); } catch {}
    }
  } catch {}
}

export function readSessionRepos(sid) {
  const f = sessionFile(sid, ".json");
  if (!f) return [];
  try {
    const v = JSON.parse(readFileSync(f, "utf8"));
    return Array.isArray(v.repos) ? v.repos : [];
  } catch {
    return [];
  }
}

export function addSessionRepo(sid, key) {
  const f = sessionFile(sid, ".json");
  if (!f) return;
  try {
    const repos = readSessionRepos(sid);
    if (repos.includes(key)) return;
    mkdirSync(sessionsDir(), { recursive: true });
    writeFileSync(f, JSON.stringify({ repos: [...repos, key] }));
  } catch {}
}

export function appendSessionEvent(sid, ev) {
  const f = sessionFile(sid, ".jsonl");
  if (!f) return false;
  try {
    mkdirSync(sessionsDir(), { recursive: true });
    const rec = { ts: ev.ts ?? new Date().toISOString(), adapter: ev.adapter, type: ev.type, session_id: sid, branch: ev.branch ?? "HEAD", head_sha: ev.head_sha ?? "", data: cleanDeep(ev.data ?? {}) };
    appendFileSync(f, JSON.stringify(rec) + "\n");
    return true;
  } catch {
    return false;
  }
}

export function readSessionEvents(sid, { sinceIso } = {}) {
  const f = sessionFile(sid, ".jsonl");
  if (!f) return [];
  let text;
  try { text = readFileSync(f, "utf8"); } catch { return []; }
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e.ts === "string" && typeof e.type === "string" && (!sinceIso || e.ts >= sinceIso)) out.push(e);
    } catch {}
  }
  return out;
}
