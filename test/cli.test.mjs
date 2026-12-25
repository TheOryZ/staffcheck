import { test } from "node:test";
import assert from "node:assert/strict";
import { runCli } from "./helpers.mjs";

test("--version prints 0.1.0", () => {
  const r = runCli(["--version"]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "0.1.0");
});
test("unknown command exits 1 with stderr", () => {
  const r = runCli(["nope"]);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.length > 0);
});
test("no args prints usage", () => {
  const r = runCli([]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /staffcheck/);
});
