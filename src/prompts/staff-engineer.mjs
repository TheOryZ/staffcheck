import { t } from "../i18n/index.mjs";

const KEYS = ["collect", "cap", "priming", "pool1", "pool2", "end", "export"];

export function buildStaffPrompt(lang = "en", { format = "skill" } = {}) {
  const body =
    [`# ${t("prompt.title", {}, lang)}`, "", t("prompt.persona", {}, lang), "", ...KEYS.map((k) => t(`prompt.${k}`, {}, lang))].join("\n") + "\n";
  const description = t("prompt.description", {}, lang);
  if (format === "rule") return `---\ndescription: ${description}\nalwaysApply: false\n---\n\n${body}`;
  return `---\nname: staffcheck\ndescription: ${description}\n---\n\n${body}`;
}
