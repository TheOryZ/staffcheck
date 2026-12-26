import claudeCode from "./claude-code.mjs";
import antigravity from "./antigravity.mjs";
import cursor from "./cursor.mjs";
import genericGit from "./generic-git.mjs";

const REGISTRY = { "claude-code": claudeCode, "generic-git": genericGit, cursor, antigravity };
export const PLANNED_AGENTS = [];

export function getAdapter(name) {
  return REGISTRY[name === "git" ? "generic-git" : name] ?? null;
}

export function listAdapters() {
  return Object.keys(REGISTRY);
}

// Returns installable adapter names for a --agent flag ("all" skips optional agents that are not installed); planned (phase 2) agents resolve to [].
export function resolveAgents(flag = "all") {
  if (flag === "all") return listAdapters().filter((n) => !REGISTRY[n].optionalInAll || REGISTRY[n].detect());
  const a = getAdapter(flag);
  return a ? [a.name] : [];
}
