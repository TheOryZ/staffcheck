import { basename, resolve } from "node:path";
import { repoRoot } from "../core/paths.mjs";
import { disableRepo, removeRoot } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function disable(args, io) {
  const lang = langOf(args);
  if (args.flags.root) {
    const dir = typeof args.flags.root === "string" ? resolve(args.flags.root) : process.cwd();
    const res = removeRoot(dir);
    io.out(t(res.removed ? "disable.root_removed" : "disable.root_none", { dir: res.root }, lang) + "\n");
    return 0;
  }
  const root = repoRoot(process.cwd());
  if (!root) {
    io.err(t("init.not_repo", {}, lang) + "\n");
    return 1;
  }
  disableRepo(process.cwd());
  io.out(t("disable.disabled", { repo: basename(root) }, lang) + "\n");
  return 0;
}
