import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { repoRoot } from "./paths.mjs";


function run(cwd, args) {
  const maxBuffer = Number(process.env.STAFFCHECK_GIT_MAXBUFFER) || 256 * 1024 * 1024;
  try {
    // Neutralise user diff config (mnemonic/no prefixes, external diff tools) so parsing is stable.
    const out = execFileSync("git", ["-c", "core.quotepath=false", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", ...args], {
      cwd, encoding: "utf8", maxBuffer, windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    return { out, overflow: false };
  } catch (e) {
    return { out: null, overflow: e?.code === "ENOBUFS" || e?.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" };
  }
}

export function git(cwd, args) {
  return run(cwd, args).out;
}

const line = (s) => (s == null ? null : s.trim() || null);

export function isRepo(cwd) {
  return line(git(cwd, ["rev-parse", "--is-inside-work-tree"])) === "true";
}

export function currentBranch(cwd) {
  const b = line(git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]));
  return b ?? "HEAD";
}

export function headSha(cwd) {
  return line(git(cwd, ["rev-parse", "--short=7", "HEAD"]));
}

export function fullHeadSha(cwd) {
  return line(git(cwd, ["rev-parse", "HEAD"]));
}

export function mainBranch(cwd) {
  const origin = line(git(cwd, ["symbolic-ref", "--short", "-q", "refs/remotes/origin/HEAD"]));
  if (origin) return origin;
  for (const b of ["main", "master"]) {
    if (git(cwd, ["rev-parse", "--verify", "-q", b]) !== null) return b;
  }
  return null;
}

export function mergeBase(cwd, a, b) {
  const s = line(git(cwd, ["merge-base", a, b]));
  return s ? s.slice(0, 7) : null;
}

export function commitsSince(cwd, since) {
  const out = git(cwd, ["log", `--since=${since}`, "--format=%h"]);
  return out ? out.split("\n").filter(Boolean) : [];
}

export function shaAtOrBefore(cwd, iso) {
  const s = line(git(cwd, ["rev-list", "-1", `--before=${iso}`, "HEAD"]));
  return s ? s.slice(0, 7) : null;
}

export function resolveSha(cwd, ref) {
  const s = line(git(cwd, ["rev-parse", "--verify", "-q", `${ref}^{commit}`]));
  return s ? s.slice(0, 7) : null;
}

function splitPatches(full) {
  const map = new Map();
  const parts = full.split(/^diff --git /m).slice(1);
  for (const p of parts) {
    const text = p.replace(/\r/g, "");
    let path = null;
    const plus = text.match(/^\+\+\+ b\/(.+)$/m);
    const minus = text.match(/^--- a\/(.+)$/m);
    // git appends a TAB to ---/+++ lines when the path contains a space.
    if (plus) path = plus[1].replace(/\t+$/, "");
    else if (minus) path = minus[1].replace(/\t+$/, "");
    else {
      const h = text.split("\n")[0].match(/^a\/(.+) b\/(.+)$/);
      if (h) path = h[2];
    }
    if (!path) continue;
    let status = "M";
    if (/^new file mode/m.test(text)) status = "A";
    else if (/^deleted file mode/m.test(text)) status = "D";
    map.set(path, { patch: "diff --git " + text, status });
  }
  return map;
}

function addedFiles(cwd, lsArgs) {
  const out = git(cwd, ["ls-files", ...lsArgs, "--exclude-standard"]);
  const files = [];
  for (const path of out ? out.split("\n").filter(Boolean) : []) {
    let buf;
    try {
      const abs = join(cwd, path);
      if (statSync(abs).size > 2 * 1024 * 1024) { files.push({ path, status: "A", insertions: 0, deletions: 0, binary: true, patch: "" }); continue; }
      buf = readFileSync(abs);
    } catch { continue; }
    if (buf.includes(0)) { files.push({ path, status: "A", insertions: 0, deletions: 0, binary: true, patch: "" }); continue; }
    const text = buf.toString("utf8").replace(/\r/g, "");
    const lines = text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    const patch = `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n` + lines.map((l) => "+" + l).join("\n") + "\n";
    files.push({ path, status: "A", insertions: lines.length, deletions: 0, binary: false, patch });
  }
  return files;
}

export function netDiff(cwd, fromSha) {
  if (!isRepo(cwd)) return { files: [], truncated: false };
  let truncated = false;
  const hasCommits = headSha(cwd) !== null;
  const files = [];
  if (hasCommits && fromSha) {
    const base = ["diff", "-w", "--no-color", "--no-ext-diff", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/", fromSha];
    const numRun = run(cwd, [...base, "--numstat"]);
    if (numRun.overflow) truncated = true;
    const numstat = numRun.out ?? "";
    const patchRun = run(cwd, base);
    if (patchRun.overflow) truncated = true;
    const patches = splitPatches(patchRun.out ?? "");
    for (const l of numstat.split("\n").filter(Boolean)) {
      const m = l.match(/^(\S+)\t(\S+)\t(.+)$/);
      if (!m) continue;
      const binary = m[1] === "-";
      const p = patches.get(m[3]);
      files.push({
        path: m[3],
        status: p?.status ?? "M",
        insertions: binary ? 0 : Number(m[1]),
        deletions: binary ? 0 : Number(m[2]),
        binary,
        patch: p?.patch ?? "",
      });
    }
    // git -w drops whitespace-only files entirely; list them so they can be audited.
    const seen = new Set(files.map((f) => f.path));
    const plain = git(cwd, ["diff", "--no-color", "--no-renames", "--numstat", fromSha]) ?? "";
    for (const l of plain.split("\n").filter(Boolean)) {
      const m = l.match(/^(\S+)\t(\S+)\t(.+)$/);
      if (m && m[1] !== "-" && !seen.has(m[3])) files.push({ path: m[3], status: "M", insertions: 0, deletions: 0, binary: false, patch: "" });
    }
    for (const u of addedFiles(cwd, ["--others"])) if (!files.some((f) => f.path === u.path)) files.push(u);
  } else {
    // No anchor (or no commits): everything in the work tree counts as added.
    // The empty-tree hash is not resolvable by every git version, so avoid it.
    files.push(...addedFiles(cwd, ["--cached", "--others"]));
  }
  return { files, truncated };
}

// Read branch and short HEAD sha straight from .git (no process spawn, ~1 ms).
// Falls back to git itself if the layout is unusual.
export function fastHead(cwd) {
  const root = repoRoot(cwd);
  if (!root) return { branch: "HEAD", sha: null };
  try {
    let gitDir = join(root, ".git");
    if (statSync(gitDir).isFile()) {
      const m = readFileSync(gitDir, "utf8").match(/^gitdir:\s*(.+)$/m);
      if (!m) throw new Error("bad .git file");
      gitDir = resolve(root, m[1].trim());
    }
    let commonDir = gitDir;
    try { commonDir = resolve(gitDir, readFileSync(join(gitDir, "commondir"), "utf8").trim()); } catch {}
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    const ref = head.match(/^ref:\s*(.+)$/);
    if (!ref) return { branch: "HEAD", sha: head.slice(0, 7) };
    const name = ref[1].trim();
    const branch = name.replace(/^refs\/heads\//, "");
    let sha = null;
    for (const dir of [gitDir, commonDir]) {
      try { sha = readFileSync(join(dir, name), "utf8").trim(); break; } catch {}
    }
    if (!sha) {
      try {
        const packed = readFileSync(join(commonDir, "packed-refs"), "utf8").split("\n");
        const hit = packed.find((l) => l.endsWith(" " + name));
        if (hit) sha = hit.split(" ")[0];
      } catch {}
    }
    return { branch, sha: sha ? sha.slice(0, 7) : null };
  } catch {
    return { branch: currentBranch(cwd), sha: headSha(cwd) };
  }
}
