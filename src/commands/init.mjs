import { basename } from "node:path";
import { childRepos, repoRoot } from "../core/paths.mjs";
import { enableRepo } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function init(args, io) {
  const lang = langOf(args);
  const cwd = process.cwd();
  const root = repoRoot(cwd);
  // --recursive from a parent folder: enable every repository one level below.
  if (args.flags.recursive && !root) {
    const repos = childRepos(cwd);
    if (repos.length === 0) {
      io.err(t("init.no_repos_below", {}, lang) + "\n");
      return 1;
    }
    for (const dir of repos) {
      enableRepo(dir);
      io.out(t("init.enabled", { repo: basename(dir) }, lang) + "\n");
    }
    return 0;
  }
  if (!root) {
    io.err(t("init.not_repo", {}, lang) + "\n");
    return 1;
  }
  enableRepo(cwd);
  io.out(t("init.enabled", { repo: basename(root) }, lang) + "\n");
  return 0;
}
