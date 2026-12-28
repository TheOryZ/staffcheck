import { resolve } from "node:path";
import { currentBranch, fullHeadSha } from "../core/git.mjs";
import { markDone } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function markDoneCmd(args, io) {
  const lang = langOf(args);
  const target = typeof args.flags.repo === "string" ? resolve(args.flags.repo) : process.cwd();
  const sha = typeof args.flags.sha === "string" ? args.flags.sha : fullHeadSha(target);
  if (!sha) {
    io.out(t("markdone.no_head", {}, lang) + "\n");
    return 0;
  }
  const branch = currentBranch(target);
  markDone(target, branch, sha);
  io.out(t("markdone.done", { branch, sha: sha.slice(0, 7) }, lang) + "\n");
  return 0;
}
