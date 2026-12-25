import { appendFileSync, readFileSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { projectDir } from "./paths.mjs";
import { cleanDeep } from "./sanitize.mjs";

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
