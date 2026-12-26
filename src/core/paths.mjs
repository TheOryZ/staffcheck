import { homedir } from "node:os";
import { join, basename, dirname } from "node:path";
import { realpathSync, existsSync, readdirSync } from "node:fs";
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

// realpath that tolerates a not-yet-existing tail (new files and directories).
export function realPathLoose(p) {
  let head = p;
  const tail = [];
  for (;;) {
    try {
      return join(realpathSync(head), ...tail.reverse());
    } catch {
      const parent = dirname(head);
      if (parent === head) return p;
      tail.push(basename(head));
      head = parent;
    }
  }
}

// Repo containing a file path, even if the file or its directories do not exist yet.
export function repoRootOfPath(file) {
  let dir = dirname(file);
  for (;;) {
    if (existsSync(dir)) return repoRoot(dir);
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Git repositories directly below `dir` (one level, no dot-dirs or node_modules).
export function childRepos(dir) {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules" && existsSync(join(dir, d.name, ".git")))
      .map((d) => join(dir, d.name))
      .sort();
  } catch {
    return [];
  }
}

// Git repositories at any depth below `dir`. Dot-dirs and node_modules are skipped, repositories are not
// entered (submodules, vendored clones), and the walk is bounded so a huge tree cannot stall a command.
export function reposUnder(dir, { maxDepth = 8, maxDirs = 20000 } = {}) {
  const out = [];
  let seen = 0;
  const walk = (d, depth) => {
    if (depth > maxDepth || seen++ > maxDirs) return;
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".") || e.name === "node_modules") continue;
      const p = join(d, e.name);
      if (existsSync(join(p, ".git"))) out.push(p);
      else walk(p, depth + 1);
    }
  };
  walk(dir, 0);
  return out.sort();
}

export function projectDir(cwd) {
  const root = repoRoot(cwd);
  if (!root) return null;
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const hash = createHash("sha1").update(key).digest("hex").slice(0, 8);
  return join(staffcheckHome(), "projects", `${basename(root)}-${hash}`);
}
