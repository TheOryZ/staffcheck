import { homedir } from "node:os";
import { join, basename } from "node:path";
import { realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export function staffcheckHome() {
  return process.env.STAFFCHECK_HOME || join(homedir(), ".staffcheck");
}

export function repoRoot(cwd) {
  try {
    const out = execFileSync("git", ["rev-parse", "--show-toplevel"], {
      cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true,
    }).trim();
    return out ? realpathSync(out) : null;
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
