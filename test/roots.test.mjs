import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { makeTempHome, BIN } from "./helpers.mjs";
import { isTracking } from "../src/core/state.mjs";

const gitInit = (dir) => { mkdirSync(dir, { recursive: true }); execFileSync("git", ["init", "-q", dir]); return dir; };
const cli = (args, cwd) => {
  const r = spawnSync(process.execPath, [BIN, ...args], { cwd, env: { ...process.env }, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
// parent/{a, group/b, group/deep/c, node_modules/x, .hidden/y} plus an unrelated repo and a "repos2" sibling.
function layout() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), "sc-roots-")));
  const parent = join(base, "repos");
  const repos = {
    a: gitInit(join(parent, "a")),
    b: gitInit(join(parent, "group", "b")),
    c: gitInit(join(parent, "group", "deep", "c")),
    nm: gitInit(join(parent, "node_modules", "x")),
    hidden: gitInit(join(parent, ".hidden", "y")),
    other: gitInit(join(base, "other")),
    sibling: gitInit(join(base, "repos2", "s")),
  };
  return { base, parent, repos };
}

test("init --root tracks repos at any depth, including ones created later, and nothing outside", () => {
  makeTempHome();
  const { parent, repos } = layout();
  const r = cli(["init", "--root", parent], parent);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /3/); // a, b, c; node_modules and dot-dirs are skipped
  for (const k of ["a", "b", "c"]) assert.equal(isTracking(repos[k]), true, k);
  assert.equal(isTracking(repos.other), false);
  assert.equal(isTracking(repos.sibling), false, "a sibling folder sharing the name prefix is not under the root");
  const later = gitInit(join(parent, "newproject"));
  assert.equal(isTracking(later), true);
});

test("init --root without a path uses the current folder; a missing folder is an error", () => {
  makeTempHome();
  const { parent, repos } = layout();
  assert.equal(cli(["init", "--root"], parent).code, 0);
  assert.equal(isTracking(repos.a), true);
  const bad = cli(["init", "--root", join(parent, "nope")], parent);
  assert.equal(bad.code, 1);
  assert.ok(bad.err.length > 0);
});

test("disable inside a rooted repo opts only that repo out; init brings it back", () => {
  makeTempHome();
  const { parent, repos } = layout();
  cli(["init", "--root", parent], parent);
  assert.equal(cli(["disable"], repos.b).code, 0);
  assert.equal(isTracking(repos.b), false);
  assert.equal(isTracking(repos.a), true);
  assert.equal(isTracking(repos.c), true);
  assert.equal(cli(["init"], repos.b).code, 0);
  assert.equal(isTracking(repos.b), true);
});

test("disable --root stops tracking everything that only the root covered", () => {
  makeTempHome();
  const { parent, repos } = layout();
  cli(["init", "--root", parent], parent);
  cli(["init"], repos.c); // explicitly enabled on its own
  assert.equal(cli(["disable", "--root", parent], parent).code, 0);
  assert.equal(isTracking(repos.a), false);
  assert.equal(isTracking(repos.c), true);
});

test("status lists mode, roots with repo counts, explicit and disabled repos, and the current folder", () => {
  makeTempHome();
  const { parent, repos } = layout();
  cli(["init", "--root", parent], parent);
  cli(["disable"], repos.b);
  const inA = cli(["status"], repos.a);
  assert.equal(inA.code, 0, inA.err);
  assert.ok(inA.out.includes(parent), inA.out);
  assert.ok(inA.out.includes(repos.b), "disabled repo is listed");
  assert.match(inA.out, /opt-in/);
  const inOther = cli(["status"], repos.other);
  assert.match(inOther.out, /not tracked|izlenmiyor/i);
  const tr = cli(["status", "--lang", "tr"], repos.a);
  assert.match(tr.out, /izleniyor|İzleme|izleme/);
});

test("status on a fresh install says nothing is tracked and how to start", () => {
  makeTempHome();
  const { repos } = layout();
  const r = cli(["status"], repos.other);
  assert.equal(r.code, 0);
  assert.match(r.out, /init/);
});
