import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { makeTempHome, makeTempRepo } from "./helpers.mjs";
import { projectDir } from "../src/core/paths.mjs";
import * as s from "../src/core/state.mjs";

test("config defaults and patch", () => {
  makeTempHome();
  assert.deepEqual(s.readConfig(), { mode: "opt-in", lang: "en" });
  s.writeConfig({ lang: "tr" });
  assert.equal(s.readConfig().lang, "tr");
  assert.equal(s.readConfig().mode, "opt-in");
});
test("tracking: opt-in needs init; all mode tracks everything", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(s.isTracking(r.dir), false);
  s.enableRepo(r.dir);
  assert.equal(s.isTracking(r.dir), true);
  s.disableRepo(r.dir);
  assert.equal(s.isTracking(r.dir), false);
  s.writeConfig({ mode: "all" });
  assert.equal(s.isTracking(r.dir), true);
});
test("watermark: markDone twice counts 2, branches isolated", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(s.readWatermark(r.dir, "main").last_checkin_sha, null);
  s.markDone(r.dir, "main", "aaaaaaa");
  s.markDone(r.dir, "main", "bbbbbbb");
  const w = s.readWatermark(r.dir, "main");
  assert.equal(w.total_checkins, 2);
  assert.equal(w.last_checkin_sha, "bbbbbbb");
  assert.ok(w.last_checkin_ts);
  assert.equal(s.readWatermark(r.dir, "feat/x").total_checkins, 0);
});
test("corrupt state.json resets instead of throwing", () => {
  makeTempHome();
  const r = makeTempRepo();
  mkdirSync(projectDir(r.dir), { recursive: true });
  writeFileSync(join(projectDir(r.dir), "state.json"), "{{{");
  assert.equal(s.readWatermark(r.dir, "main").total_checkins, 0);
  s.markDone(r.dir, "main", "ccccccc");
  assert.equal(s.readWatermark(r.dir, "main").last_checkin_sha, "ccccccc");
});
test("corrupt config.json falls back to defaults", () => {
  const home = makeTempHome();
  writeFileSync(join(home, "config.json"), "nope");
  assert.equal(s.readConfig().mode, "opt-in");
});

test("tracking ignores drive-letter case on Windows (review #3)", { skip: process.platform !== "win32" }, () => {
  makeTempHome();
  const r = makeTempRepo();
  s.enableRepo(r.dir);
  const c = r.dir[0];
  const flipped = (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase()) + r.dir.slice(1);
  assert.equal(s.isTracking(flipped), true);
  s.disableRepo(flipped);
  assert.equal(s.isTracking(r.dir), false);
});
