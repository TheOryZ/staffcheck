import { resolve } from "node:path";
import { collect } from "../core/collector.mjs";
import { childRepos, repoRoot } from "../core/paths.mjs";
import { isTracking } from "../core/state.mjs";
import { pruneSessions } from "../core/telemetry.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function collectCmd(args, io) {
  const f = args.flags;
  let scope = "watermark";
  if (f.pr || f.branch) scope = "pr";
  else if (f.weekly) scope = "weekly";
  else if (f.since) scope = "since";
  const lang = langOf(args);
  const target = typeof f.repo === "string" ? resolve(f.repo) : process.cwd();
  if (!repoRoot(target)) {
    // Opened in a parent folder: say which tracked repos are below instead of returning silence.
    const tracked = childRepos(target).filter((d) => isTracking(d));
    if (tracked.length) io.err(t("collect.not_a_repo", { repos: tracked.join(", ") }, lang) + "\n");
  }
  pruneSessions();
  const out = collect(target, { scope, since: typeof f.since === "string" ? f.since : undefined, lang });
  if (out.meta.anchor_unresolved) io.err(t("collect.anchor_unresolved", {}, out.meta.lang) + "\n");
  io.out(JSON.stringify(out) + "\n");
  return 0;
}
