import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const BIN = join(ROOT, "bin", "staffcheck.mjs");

export function makeTempHome() {
  const dir = mkdtempSync(join(tmpdir(), "sc-home-"));
  process.env.STAFFCHECK_HOME = dir;
  process.env.STAFFCHECK_CLAUDE_HOME = mkdtempSync(join(tmpdir(), "sc-claude-"));
  process.env.STAFFCHECK_CURSOR_HOME = mkdtempSync(join(tmpdir(), "sc-cursor-"));
  process.env.STAFFCHECK_ANTIGRAVITY_HOME = mkdtempSync(join(tmpdir(), "sc-agy-"));
  return dir;
}

export function makeTempRepo(files = { "README.md": "hello\n" }) {
  const dir = mkdtempSync(join(tmpdir(), "sc-repo-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  const write = (f) => {
    for (const [p, c] of Object.entries(f)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true });
      writeFileSync(join(dir, p), c);
    }
  };
  const commit = (msg, f = {}) => {
    write(f);
    git("add", "-A");
    git("commit", "-q", "-m", msg);
    return git("rev-parse", "--short=7", "HEAD");
  };
  if (files) commit("initial", files);
  return { dir, git, write, commit };
}

export function runCli(args, { stdin, cwd, env } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd: cwd ?? ROOT,
    input: stdin ?? "",
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}
