import { basename, resolve } from "node:path";
import { statSync } from "node:fs";
import { childRepos, repoRoot, reposUnder } from "../core/paths.mjs";
import { addRoot, enableRepo } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function init(args, io) {
  const lang = langOf(args);
  const cwd = process.cwd();
  const root = repoRoot(cwd);
  // --root [dir]: track every repository below a folder, at any depth, including ones added later.
  if (args.flags.root) {
    const dir = typeof args.flags.root === "string" ? resolve(args.flags.root) : cwd;
    let isDir = false;
    try { isDir = statSync(dir).isDirectory(); } catch {}
    if (!isDir) {
      io.err(t("init.root_missing", { dir }, lang) + "\n");
      return 1;
    }
    const stored = addRoot(dir);
    io.out(t("init.root_added", { dir: stored, n: reposUnder(stored).length }, lang) + "\n");
    return 0;
  }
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
