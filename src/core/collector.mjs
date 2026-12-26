import { basename } from "node:path";
import * as g from "./git.mjs";
import { repoRoot } from "./paths.mjs";
import { readWatermark, readConfig } from "./state.mjs";
import { readEvents, readSessionEvents } from "./telemetry.mjs";
import { scoreHunk, isExcluded } from "./risk.mjs";
import { redact } from "./sanitize.mjs";
import { t } from "../i18n/index.mjs";

export const MAX_BYTES = 28 * 1024;
const MAX_HUNK_LINES = 40;
const MAX_HUNK_CHARS = 1500;
const MAX_EXCLUDED_PATHS = 10;
const MAX_HITL = 30;
const MAX_HITL_BYTES = 8 * 1024;
const DAY = 86400e3;

function splitHunks(patch) {
  const parts = patch.split(/^(?=@@ )/m).slice(1);
  return parts.map((p) => {
    const [header, ...rest] = p.split("\n");
    const m = header.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    const start = m ? Number(m[1]) : 1;
    const len = m && m[2] !== undefined ? Number(m[2]) : 1;
    const lines = len <= 1 ? String(start) : `${start}-${start + len - 1}`;
    return { lines, body: rest.join("\n").replace(/\n+$/, "") };
  });
}

function trimHunk(body) {
  // Redact the whole hunk first: multi-line secrets (PEM keys) must not be cut before their END marker.
  const r = redact(body).split("\n").slice(0, MAX_HUNK_LINES).join("\n");
  return r.length > MAX_HUNK_CHARS ? r.slice(0, MAX_HUNK_CHARS) + "…" : r;
}

function resolveScope(cwd, opts, branch, now) {
  const wm = readWatermark(cwd, branch);
  const iso = (ms) => new Date(ms).toISOString();
  const scope = opts.scope ?? "watermark";
  if (scope === "weekly") {
    return { scope, from: g.shaAtOrBefore(cwd, iso(now - 7 * DAY)), sinceIso: iso(now - 7 * DAY), branchOnly: false };
  }
  if (scope === "since") {
    const s = String(opts.since ?? "7d");
    let ms = null;
    if (/^\d{1,4}d$/.test(s)) ms = now - Number(s.slice(0, -1)) * DAY;
    else if (/^\d{4}-\d{2}-\d{2}/.test(s)) ms = Date.parse(s);
    if (ms !== null && !Number.isNaN(ms)) return { scope, from: g.shaAtOrBefore(cwd, iso(ms)), sinceIso: iso(ms), branchOnly: false };
    const sha = g.resolveSha(cwd, s);
    return { scope, from: sha, unresolved: !sha, sinceIso: iso(now - 7 * DAY), branchOnly: false };
  }
  if (scope === "pr") {
    const main = g.mainBranch(cwd);
    const base = main ? g.mergeBase(cwd, main, "HEAD") : null;
    // No main/master (or no common ancestor): do not fall back to "the whole work tree".
    return { scope, from: base, unresolved: !base, sinceIso: iso(now - 7 * DAY), branchOnly: true };
  }
  // watermark (default)
  if (wm.last_checkin_sha && g.resolveSha(cwd, wm.last_checkin_sha)) {
    return { scope: "watermark", from: wm.last_checkin_sha, sinceIso: wm.last_checkin_ts ?? iso(now - DAY), branchOnly: true };
  }
    const starts = readEvents(cwd, { sinceIso: iso(now - DAY), branch }).filter((e) => e.type === "session_start" && e.data?.base_sha);
  const base = starts[0] ? g.resolveSha(cwd, starts[0].data.base_sha) : null;
  return { scope: "watermark", from: base ?? g.shaAtOrBefore(cwd, iso(now - DAY)), sinceIso: iso(now - DAY), branchOnly: true };
}

export function collect(cwd, opts = {}) {
  const now = (opts.now ?? new Date()).getTime();
  const lang = opts.lang ?? readConfig().lang;
  const branch = g.currentBranch(cwd);
  const sc = resolveScope(cwd, opts, branch, now);

  const repoEvents = readEvents(cwd, { sinceIso: sc.sinceIso, branch: sc.branchOnly ? branch : undefined });
  // Questions and plans are stored per session; pull in those of sessions that worked on this repo.
  const seen = new Set(repoEvents.map((e) => `${e.ts}|${e.type}|${e.session_id}`));
  const sessionEvents = [];
  for (const sid of new Set(repoEvents.map((e) => e.session_id).filter(Boolean))) {
    for (const e of readSessionEvents(sid, { sinceIso: sc.sinceIso })) {
      if ((e.type !== "hitl_decision" && e.type !== "plan_approved") || seen.has(`${e.ts}|${e.type}|${e.session_id}`)) continue;
      sessionEvents.push(e);
    }
  }
  const events = [...repoEvents, ...sessionEvents].sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const touches = events.filter((e) => e.type === "file_touch");
  const hitl_events = events
    .filter((e) => e.type === "hitl_decision" || e.type === "plan_approved")
    .slice(-MAX_HITL)
    .map((e, i) => {
      const age = Math.max(0, (now - Date.parse(e.ts)) / 3600e3);
      return {
        id: `h${i + 1}`,
        ts: e.ts,
        age_hours: Math.round(age * 10) / 10,
        needs_priming: age > 24,
        type: e.type,
        question: e.data?.question ?? e.data?.plan_summary ?? "",
        options: Array.isArray(e.data?.options) ? e.data.options : [],
        chosen: e.data?.chosen ?? "",
        related_files: [...new Set(touches.filter((x) => x.session_id === e.session_id).map((x) => x.data?.path).filter(Boolean))].slice(0, 5),
      };
    });

  // Keep the hitl list inside its share of the byte budget (oldest dropped first).
  let truncated = false;
  while (hitl_events.length && Buffer.byteLength(JSON.stringify(hitl_events)) > MAX_HITL_BYTES) {
    hitl_events.shift();
    truncated = true;
  }

  const { files, truncated: diffTruncated } = sc.unresolved ? { files: [], truncated: false } : g.netDiff(cwd, sc.from);
  const stats = { files: files.length, insertions: 0, deletions: 0 };
  const excluded = new Map();
  const candidates = [];
  for (const f of files) {
    stats.insertions += f.insertions;
    stats.deletions += f.deletions;
    const reason = isExcluded(f.path, f.patch, f.binary, f.status === "M" ? f : null);
    if (reason) {
      const e = excluded.get(reason) ?? { reason, count: 0, paths: [] };
      e.count++;
      if (e.paths.length < MAX_EXCLUDED_PATHS) e.paths.push(f.path);
      excluded.set(reason, e);
      continue;
    }
    for (const h of splitHunks(f.patch)) {
      const s = scoreHunk(f.path, h.body);
      candidates.push({ file: f.path, lines: h.lines, category: s.category, score: s.score, signals: s.signals, hunk: trimHunk(h.body), risk_note: t(`risk.${s.category}`, {}, lang) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);

  const out = {
    schema_version: 1,
    meta: {
      repo: basename(repoRoot(cwd) ?? cwd), branch, scope: sc.scope,
      from_sha: sc.from ?? "", to_sha: "HEAD", generated_at: new Date(now).toISOString(),
      lang, truncated, bytes: 0, stats, anchor_unresolved: Boolean(sc.unresolved), diff_truncated: Boolean(diffTruncated),
    },
    hitl_events,
    silent_candidates: [],
    excluded_summary: [...excluded.values()],
  };
  const size = (o) => Buffer.byteLength(JSON.stringify(o));
  let used = size(out) + 64;
  const kept = [];
  for (const c of candidates) {
    const withId = { id: `s${kept.length + 1}`, ...c };
    const add = Buffer.byteLength(JSON.stringify(withId)) + 1;
    if (used + add > MAX_BYTES) { out.meta.truncated = true; continue; }
    used += add;
    kept.push(withId);
  }
  out.silent_candidates = kept;
  out.meta.bytes = size(out);
  return out;
}
