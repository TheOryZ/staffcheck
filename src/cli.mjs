import { readFileSync } from "node:fs";
import { t } from "./i18n/index.mjs";
import { commandHelp, generalHelp } from "./help.mjs";

export const COMMAND_NAMES = ["install", "uninstall", "init", "disable", "status", "log", "collect", "mark-done", "export"];

export function parseArgs(argv) {
  const flags = {};
  let cmd;
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) flags[a.slice(2)] = argv[++i];
      else flags[a.slice(2)] = true;
    } else if (cmd === undefined) cmd = a;
    else rest.push(a);
  }
  return { cmd, flags, rest };
}

export function version() {
  const pkg = new URL("../package.json", import.meta.url);
  return JSON.parse(readFileSync(pkg, "utf8")).version;
}

export async function run(argv, io = {}) {
  const out = io.stdout ?? ((s) => process.stdout.write(s));
  const err = io.stderr ?? ((s) => process.stderr.write(s));
  const args = parseArgs(argv);
  if (args.flags.version || args.cmd === "version") {
    out(version() + "\n");
    return 0;
  }
  const lang = typeof args.flags.lang === "string" ? args.flags.lang : "en";
  // `help <command>` and `<command> --help` describe one command; bare help lists them all.
  const target = args.cmd === "help" ? args.rest[0] : args.flags.help && COMMAND_NAMES.includes(args.cmd) ? args.cmd : undefined;
  if (target !== undefined) {
    if (!COMMAND_NAMES.includes(target)) {
      err(`staffcheck: ${t("cli.unknown_command", { cmd: target }, lang)}\n`);
      return 1;
    }
    out(commandHelp(target, lang));
    return 0;
  }
  if (args.cmd === undefined || args.flags.help || args.cmd === "help") {
    out(generalHelp(COMMAND_NAMES, lang, version()));
    return 0;
  }
  if (!COMMAND_NAMES.includes(args.cmd)) {
    err(`staffcheck: ${t("cli.unknown_command", { cmd: args.cmd }, typeof args.flags.lang === "string" ? args.flags.lang : "en")}\n`);
    return 1;
  }
  const mod = await import(`./commands/${args.cmd}.mjs`);
  return mod.default(args, { out, err, stdin: io.stdin });
}
