import { basename } from "node:path";
import { isEphemeralBin } from "../adapters/bin.mjs";
import { getAdapter, resolveAgents, PLANNED_AGENTS } from "../adapters/index.mjs";
import { childRepos } from "../core/paths.mjs";
import { writeConfig } from "../core/state.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function install(args, io) {
  const agent = typeof args.flags.agent === "string" ? args.flags.agent : "all";
  const lang = langOf(args);
  if (isEphemeralBin()) {
    io.err(t("install.ephemeral_bin", {}, lang) + "\n");
    return 1;
  }
  if (PLANNED_AGENTS.includes(agent)) {
    io.out(t("cli.coming_later", { agent }, lang) + "\n");
    return 0;
  }
  const names = resolveAgents(agent);
  if (names.length === 0) {
    io.err(t("cli.unknown_command", { cmd: agent }, lang) + "\n");
    return 1;
  }
  if (typeof args.flags.lang === "string") writeConfig({ lang });
  let code = 0;
  const here = process.cwd();
  for (const name of names) {
    // Repo-scoped adapters (git hook) run once per repo with --recursive; the rest run once.
    const dirs = args.flags.recursive && name === "generic-git" ? childRepos(here) : [here];
    try {
      for (const dir of dirs) {
        const label = dir === here ? name : `${name} (${basename(dir)})`;
        const res = getAdapter(name).install({ lang, cwd: dir });
        if (res.skipped === "hooksPath") io.out(t("install.skipped_hookspath", { agent: label }, lang) + "\n");
        else if (name === "generic-git" && res.files.length === 0) io.out(t("install.skipped_git", { agent: label }, lang) + "\n");
        else io.out(t(res.changed ? "install.installed" : "install.uptodate", { agent: label }, lang) + "\n");
      }
    } catch (e) {
      if (e?.name === "SettingsUnparseable") {
        io.err(t("install.settings_error", { path: e.message.replace(/^Cannot parse (.*?);.*$/, "$1") }, lang) + "\n");
        code = 1;
      } else throw e;
    }
  }
  if (code === 0) io.out(t("install.next", {}, lang) + "\n");
  return code;
}
