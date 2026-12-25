import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempRepo } from "./helpers.mjs";
import * as g from "../src/core/git.mjs";

test("non-git dir never throws", () => {
  const d = mkdtempSync(join(tmpdir(), "sc-nogit-"));
  assert.equal(g.isRepo(d), false);
  assert.equal(g.currentBranch(d), "HEAD");
  assert.equal(g.headSha(d), null);
  assert.deepEqual(g.netDiff(d, null).files, []);
});
test("empty repo without commits works", () => {
  const r = makeTempRepo(null);
  assert.equal(g.isRepo(r.dir), true);
  assert.equal(g.headSha(r.dir), null);
  r.write({ "a.txt": "x\n" });
  const files = g.netDiff(r.dir, null).files;
  assert.deepEqual(files.map((f) => f.path), ["a.txt"]);
});
test("edit then revert yields no net diff", () => {
  const r = makeTempRepo({ "a.txt": "one\n" });
  const base = g.headSha(r.dir);
  r.write({ "a.txt": "two\n" });
  r.write({ "a.txt": "one\n" });
  assert.deepEqual(g.netDiff(r.dir, base).files, []);
});
test("whitespace-only change has zero counts", () => {
  const r = makeTempRepo({ "a.txt": "a b\n" });
  const base = g.headSha(r.dir);
  r.write({ "a.txt": "a   b\n" });
  const f = g.netDiff(r.dir, base).files.find((x) => x.path === "a.txt");
  if (f) assert.equal(f.insertions + f.deletions, 0);
});
test("spaces and unicode paths survive; untracked files included", () => {
  const r = makeTempRepo({ "x.txt": "1\n" });
  const base = g.headSha(r.dir);
  r.write({ "dir with space/ünï.txt": "hello\n" });
  const f = g.netDiff(r.dir, base).files.find((x) => x.path === "dir with space/ünï.txt");
  assert.ok(f);
  assert.equal(f.status, "A");
  assert.equal(f.insertions, 1);
});
test("CRLF is normalised in patch", () => {
  const r = makeTempRepo({ "a.txt": "a\r\n" });
  const base = g.headSha(r.dir);
  r.write({ "a.txt": "a\r\nb\r\n" });
  const f = g.netDiff(r.dir, base).files[0];
  assert.ok(!f.patch.includes("\r"));
  assert.equal(f.insertions, 1);
});
test("branch, mergeBase, mainBranch, commitsSince", () => {
  const r = makeTempRepo({ "a.txt": "1\n" });
  assert.equal(g.currentBranch(r.dir), "main");
  assert.equal(g.mainBranch(r.dir), "main");
  const base = g.headSha(r.dir);
  r.git("checkout", "-q", "-b", "feat/x");
  r.commit("c2", { "b.txt": "2\n" });
  assert.equal(g.currentBranch(r.dir), "feat/x");
  assert.equal(g.mergeBase(r.dir, "main", "HEAD"), base);
  assert.equal(g.commitsSince(r.dir, "1 day ago").length, 2);
  assert.equal(g.shaAtOrBefore(r.dir, new Date(Date.now() + 86400000).toISOString()), g.headSha(r.dir));
});
test("detached HEAD reports HEAD", () => {
  const r = makeTempRepo({ "a.txt": "1\n" });
  r.git("checkout", "-q", "--detach");
  assert.equal(g.currentBranch(r.dir), "HEAD");
});

test("fastHead reads branch and sha without spawning git", () => {
  const r = makeTempRepo({ "a.txt": "1\n" });
  const full = g.fastHead(r.dir);
  assert.equal(full.branch, "main");
  assert.equal(full.sha, g.headSha(r.dir));
  r.git("pack-refs", "--all");
  assert.equal(g.fastHead(r.dir).sha, g.headSha(r.dir));
  r.git("checkout", "-q", "--detach");
  const d = g.fastHead(r.dir);
  assert.equal(d.branch, "HEAD");
  assert.equal(d.sha, g.headSha(r.dir));
  assert.deepEqual(g.fastHead(mkdtempSync(join(tmpdir(), "sc-nogit-"))), { branch: "HEAD", sha: null });
});

test("tracked file with a space in its path keeps its patch (review #1)", () => {
  const r = makeTempRepo({ "My Notes/auth.js": "a\n" });
  const base = g.headSha(r.dir);
  r.write({ "My Notes/auth.js": "a\nif (token) {}\n" });
  const f = g.netDiff(r.dir, base).files.find((x) => x.path === "My Notes/auth.js");
  assert.ok(f.patch.includes("@@"), "patch present");
  assert.equal(f.insertions, 1);
});
test("user diff config cannot blank the patches (review #2)", () => {
  for (const [k, v] of [["diff.mnemonicPrefix", "true"], ["diff.noprefix", "true"]]) {
    const r = makeTempRepo({ "a.js": "a\n" });
    r.git("config", k, v);
    const base = g.headSha(r.dir);
    r.write({ "a.js": "a\nb\n" });
    const f = g.netDiff(r.dir, base).files.find((x) => x.path === "a.js");
    assert.ok(f.patch.includes("@@"), k);
  }
});
test("netDiff reports truncated when git output exceeds maxBuffer", () => {
  const r = makeTempRepo({ "a.txt": "one\n" });
  const base = g.headSha(r.dir);
  r.write({ "a.txt": "two\n".repeat(5000) });
  assert.equal(g.netDiff(r.dir, base).truncated, false);
  process.env.STAFFCHECK_GIT_MAXBUFFER = "1024";
  try { assert.equal(g.netDiff(r.dir, base).truncated, true); } finally { delete process.env.STAFFCHECK_GIT_MAXBUFFER; }
});
