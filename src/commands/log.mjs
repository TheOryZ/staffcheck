import { getAdapter } from "../adapters/index.mjs";
import { projectDir } from "../core/paths.mjs";
import { isTracking } from "../core/state.mjs";
import { addSessionRepo, appendEvent, appendSessionEvent, readSessionRepos } from "../core/telemetry.mjs";
import { readStdinText } from "./util.mjs";

// Questions and plans cannot be tied to one repo, so they are kept per session
// and resolved against the repos the session touched when `collect` runs.
const SESSION_LEVEL = new Set(["hitl_decision", "plan_approved"]);

// Fail-open by contract: never throws, never prints, always exits 0.
export default async function log(args, io) {
  try {
    const adapter = getAdapter(String(args.flags.adapter ?? ""));
    const event = String(args.flags.event ?? "");
    if (!adapter || !event) return 0;
    let payload = {};
    try {
      const parsed = JSON.parse(readStdinText(io.stdin).replace(/^\uFEFF/, "") || "{}");
      if (parsed && typeof parsed === "object") payload = parsed;
    } catch {}
    const cwd = adapter.cwdOf?.(payload) ?? (typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd());
    const dir = adapter.resolveRepoDir?.(event, payload, cwd) ?? cwd;
    const sid = adapter.sessionId ? adapter.sessionId(payload) : typeof payload.session_id === "string" ? payload.session_id : "";
    const tracked = isTracking(dir);
    const linked = sid ? readSessionRepos(sid) : [];
    const cwdTracked = dir === cwd ? tracked : isTracking(cwd);
    if (!tracked && !cwdTracked && linked.length === 0) return 0;

    const ev = adapter.normalizeEvent(event, payload, dir);
    if (!ev) return 0;

    if (SESSION_LEVEL.has(ev.type)) {
      if (sid) appendSessionEvent(sid, ev);
      if (cwdTracked) appendEvent(cwd, ev);
      return 0;
    }
    if (!tracked) return 0;

    const key = projectDir(dir);
    if (sid && key && !linked.includes(key)) {
      // First sight of a repo other than the cwd repo: its own session_start never fired.
      if (ev.type !== "session_start" && key !== projectDir(cwd)) appendEvent(dir, { ...ev, type: "session_start", data: { base_sha: ev.head_sha ?? "" } });
      addSessionRepo(sid, key);
    }
    appendEvent(dir, ev);
  } catch {}
  return 0;
}
