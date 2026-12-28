import { t } from "./i18n/index.mjs";

// Flags are code, so usage lines are not translated; a line may carry a translated note (help.note.<key>).
// Plain strings have no note.
export const COMMAND_USAGE = {
  install: ["staffcheck install [--agent claude-code|antigravity|cursor|git|all] [--recursive] [--lang en|tr]"],
  uninstall: ["staffcheck uninstall [--agent <name>|all] [--purge-data]"],
  init: [["staffcheck init", "init.here"], ["staffcheck init --root [dir]", "init.root"], ["staffcheck init --recursive", "init.recursive"]],
  disable: [["staffcheck disable", "disable.here"], ["staffcheck disable --root [dir]", "disable.root"]],
  status: ["staffcheck status"],
  doctor: ["staffcheck doctor [--repo <path>] [--lang en|tr]"],
  log: [["staffcheck log --adapter <name> --event <event>", "log.hooks"]],
  collect: ["staffcheck collect [--pr | --branch | --weekly | --since <date|7d|sha>] [--repo <path>] [--lang en|tr]"],
  "mark-done": ["staffcheck mark-done [--sha <sha>] [--repo <path>]"],
  export: ["staffcheck export --format md|html|pdf|adr --input <file.json> [--out <path>] [--repo <path>] [--lang en|tr]"],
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
  const rows = COMMAND_USAGE[name].map((u) => (typeof u === "string" ? [u, null] : u));
  const width = Math.max(...rows.map(([line]) => line.length)) + 2;
  const lines = rows.map(([line, note]) => "  " + (note ? line.padEnd(width) + "# " + t(`help.note.${note}`, {}, lang) : line));
  return [t(`help.cmd.${name}`, {}, lang), "", t("help.usage", {}, lang), ...lines, ""].join("\n");
}
