import { rmSync } from "node:fs";
import { getAdapter, resolveAgents } from "../adapters/index.mjs";
import { staffcheckHome } from "../core/paths.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

export default async function uninstall(args, io) {
  const lang = langOf(args);
  const agent = typeof args.flags.agent === "string" ? args.flags.agent : "all";
  let code = 0;
  for (const name of resolveAgents(agent)) {
    try {
      const res = getAdapter(name).uninstall({ cwd: process.cwd() });
      io.out(t(res.changed ? "uninstall.removed" : "uninstall.nothing", { agent: name }, lang) + "\n");
    } catch (e) {
      if (e?.name === "SettingsUnparseable") {
        io.err(t("install.settings_error", { path: e.message.replace(/^Cannot parse (.*?);.*$/, "$1") }, lang) + "\n");
        code = 1;
      } else throw e;
    }
  }
  if (args.flags["purge-data"]) {
    const home = staffcheckHome();
    rmSync(home, { recursive: true, force: true });
    io.out(t("uninstall.purged", { path: home }, lang) + "\n");
  }
  return code;
}
