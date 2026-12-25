import { collect } from "../core/collector.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function collectCmd(args, io) {
  const f = args.flags;
  let scope = "watermark";
  if (f.pr || f.branch) scope = "pr";
  else if (f.weekly) scope = "weekly";
  else if (f.since) scope = "since";
  const out = collect(process.cwd(), { scope, since: typeof f.since === "string" ? f.since : undefined, lang: langOf(args) });
  if (out.meta.anchor_unresolved) io.err(t("collect.anchor_unresolved", {}, out.meta.lang) + "\n");
  io.out(JSON.stringify(out) + "\n");
  return 0;
}
