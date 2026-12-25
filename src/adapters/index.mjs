import claudeCode from "./claude-code.mjs";
import genericGit from "./generic-git.mjs";

const REGISTRY = { "claude-code": claudeCode, "generic-git": genericGit };
export const PLANNED_AGENTS = ["cursor", "antigravity"];

export function getAdapter(name) {
  return REGISTRY[name === "git" ? "generic-git" : name] ?? null;
}

export function listAdapters() {
  return Object.keys(REGISTRY);
}

// Returns installable adapter names for a --agent flag; planned (phase 2) agents resolve to [].
export function resolveAgents(flag = "all") {
  if (flag === "all") return listAdapters();
  const a = getAdapter(flag);
  return a ? [a.name] : [];
}
