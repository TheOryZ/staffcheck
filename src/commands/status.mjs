import { reposUnder, staffcheckHome } from "../core/paths.mjs";
import { trackingReason, trackingSummary } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

// Read-only: shows exactly what is being tracked, so that is never a guess.
export default async function status(args, io) {
  const lang = langOf(args);
  const s = trackingSummary();
  const list = (items, fmt) => (items.length ? items.map(fmt) : [t("status.none", {}, lang)]);
  const lines = [
    t("status.mode", { mode: s.mode }, lang),
    "",
    t("status.roots", {}, lang),
    ...list(s.roots, (dir) => t("status.root_item", { dir, n: reposUnder(dir).length }, lang)),
    "",
    t("status.repos", {}, lang),
    ...list(s.repos, (p) => `  ${p}`),
  ];
  if (s.disabled.length) lines.push("", t("status.disabled", {}, lang), ...s.disabled.map((p) => `  ${p}`));
  const here = trackingReason(process.cwd());
  const key = { all: "here_all", repo: "here_repo", root: "here_root", disabled: "here_disabled", none: "here_none", "no-repo": "here_norepo" }[here.reason];
  lines.push("", t(`status.${key}`, { dir: here.root ?? "" }, lang), t("status.data", { path: staffcheckHome() }, lang));
  io.out(lines.join("\n") + "\n");
  return 0;
}
