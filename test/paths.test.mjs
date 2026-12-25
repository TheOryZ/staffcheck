import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempHome, makeTempRepo } from "./helpers.mjs";
import { projectDir, repoRoot, staffcheckHome } from "../src/core/paths.mjs";

test("projectDir is stable, hashed and under STAFFCHECK_HOME", () => {
  const home = makeTempHome();
  const r = makeTempRepo();
  const a = projectDir(r.dir);
  assert.match(a, /-[0-9a-f]{8}$/);
  assert.equal(a, projectDir(r.dir));
  assert.ok(a.startsWith(join(home, "projects")));
  assert.equal(staffcheckHome(), home);
});
test("two repos with same basename get different dirs", () => {
  makeTempHome();
  const a = makeTempRepo(), b = makeTempRepo();
  assert.notEqual(projectDir(a.dir), projectDir(b.dir));
});
test("outside git returns null", () => {
  const d = mkdtempSync(join(tmpdir(), "sc-nogit-"));
  assert.equal(projectDir(d), null);
  assert.equal(repoRoot(d), null);
});
