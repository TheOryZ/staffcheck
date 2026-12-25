import { collect } from "../core/collector.mjs";
import { langOf } from "./util.mjs";

export default async function collectCmd(args, io) {
  const f = args.flags;
  let scope = "watermark";
  if (f.pr || f.branch) scope = "pr";
  else if (f.weekly) scope = "weekly";
  else if (f.since) scope = "since";
  const out = collect(process.cwd(), { scope, since: typeof f.since === "string" ? f.since : undefined, lang: langOf(args) });
  io.out(JSON.stringify(out) + "\n");
  return 0;
}
