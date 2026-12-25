import { homedir } from "node:os";
import { join, basename, dirname } from "node:path";
import { realpathSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";

export function staffcheckHome() {
  return process.env.STAFFCHECK_HOME || join(homedir(), ".staffcheck");
}

// Walk up looking for a .git entry (a directory, or a file for worktrees and
// submodules). No process spawn: keeps `log` well under the 50 ms budget.
export function repoRoot(cwd) {
  try {
    let dir = realpathSync(cwd);
    for (;;) {
      if (existsSync(join(dir, ".git"))) return dir;
      const parent = dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  } catch {
    return null;
  }
}

export function projectDir(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const hash = createHash("sha1").update(key).digest("hex").slice(0, 8);
  return join(staffcheckHome(), "projects", `${basename(root)}-${hash}`);
}
