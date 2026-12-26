import { t } from "./i18n/index.mjs";

// Flags are code, not prose, so the usage lines are not translated; descriptions are (help.cmd.<name>).
export const COMMAND_USAGE = {
  install: ["staffcheck install [--agent claude-code|antigravity|cursor|git|all] [--recursive] [--lang en|tr]"],
  uninstall: ["staffcheck uninstall [--agent <name>|all] [--purge-data]"],
  init: ["staffcheck init                     # this repository", "staffcheck init --root [dir]         # every repository below a folder, any depth", "staffcheck init --recursive         # repositories one level below the current folder"],
  disable: ["staffcheck disable                  # this repository", "staffcheck disable --root [dir]      # stop tracking a folder"],
  status: ["staffcheck status"],
  log: ["staffcheck log --adapter <name> --event <event>   # run by hooks, reads the payload from stdin"],
  collect: ["staffcheck collect [--pr | --branch | --weekly | --since <date|7d|sha>] [--repo <path>] [--lang en|tr]"],
  "mark-done": ["staffcheck mark-done [--sha <sha>]"],
  export: ["staffcheck export --format md|html|pdf|adr --input <file.json> [--out <path>] [--lang en|tr]"],
};

export function generalHelp(names, lang, version) {
  const width = Math.max(...names.map((n) => n.length)) + 2;
  return [
    t("cli.version", { v: version }, lang),
    t("cli.usage", {}, lang),
    "",
    t("help.commands", {}, lang),
    ...names.map((n) => `  ${n.padEnd(width)}${t(`help.cmd.${n}`, {}, lang)}`),
    "",
    t("help.more", {}, lang),
    t("help.start", {}, lang),
    "",
  ].join("\n");
}

export function commandHelp(name, lang) {
  return [t(`help.cmd.${name}`, {}, lang), "", t("help.usage", {}, lang), ...COMMAND_USAGE[name].map((u) => `  ${u}`), ""].join("\n");
}
