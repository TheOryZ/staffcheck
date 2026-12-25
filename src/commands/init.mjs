import { basename } from "node:path";
import { repoRoot } from "../core/paths.mjs";
import { enableRepo } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function init(args, io) {
  const lang = langOf(args);
  const root = repoRoot(process.cwd());
  if (!root) {
    io.err(t("init.not_repo", {}, lang) + "\n");
    return 1;
  }
  enableRepo(process.cwd());
  io.out(t("init.enabled", { repo: basename(root) }, lang) + "\n");
  return 0;
}
