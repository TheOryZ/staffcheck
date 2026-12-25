import { getAdapter } from "../adapters/index.mjs";
import { isTracking } from "../core/state.mjs";
import { appendEvent } from "../core/telemetry.mjs";
import { readStdinText } from "./util.mjs";

// Fail-open by contract: never throws, never prints, always exits 0.
export default async function log(args, io) {
  try {
    const adapter = getAdapter(String(args.flags.adapter ?? ""));
    const event = String(args.flags.event ?? "");
    if (!adapter || !event) return 0;
    let payload = {};
    try {
      const parsed = JSON.parse(readStdinText(io.stdin).replace(/^﻿/, "") || "{}");
      if (parsed && typeof parsed === "object") payload = parsed;
    } catch {}
    const cwd = typeof payload.cwd === "string" && payload.cwd ? payload.cwd : process.cwd();
    if (!isTracking(cwd)) return 0;
    const ev = adapter.normalizeEvent(event, payload, cwd);
    if (ev) appendEvent(cwd, ev);
  } catch {}
  return 0;
}
