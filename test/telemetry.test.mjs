import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempHome, makeTempRepo } from "./helpers.mjs";
import { projectDir } from "../src/core/paths.mjs";
import { appendEvent, readEvents } from "../src/core/telemetry.mjs";

const ev = (over = {}) => ({
  ts: new Date().toISOString(), adapter: "claude-code", type: "hitl_decision",
  session_id: "s1", branch: "main", head_sha: "abcdef1", data: {}, ...over,
});
const rawFiles = (dir) => readdirSync(projectDir(dir)).filter((f) => f.startsWith("events-"));

test("secrets and bodies are never persisted", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(appendEvent(r.dir, ev({ data: { question: "use Bearer abc123tok?", content: "password=hunter2", chosen: "A" } })), true);
  const raw = rawFiles(r.dir).map((f) => readFileSync(join(projectDir(r.dir), f), "utf8")).join("");
  assert.ok(!raw.includes("abc123tok"));
  assert.ok(!raw.includes("hunter2"));
  assert.ok(!raw.includes('"content"'));
});
test("monthly files and sinceIso filter", () => {
  makeTempHome();
  const r = makeTempRepo();
  appendEvent(r.dir, ev({ ts: "2026-01-10T10:00:00Z" }));
  appendEvent(r.dir, ev({ ts: "2026-03-05T10:00:00Z" }));
  assert.deepEqual(rawFiles(r.dir).sort(), ["events-2026-01.jsonl", "events-2026-03.jsonl"]);
  assert.equal(readEvents(r.dir, { sinceIso: "2026-02-01T00:00:00Z" }).length, 1);
  assert.equal(readEvents(r.dir, {}).length, 2);
});
test("branch filter and chronological order", () => {
  makeTempHome();
  const r = makeTempRepo();
  appendEvent(r.dir, ev({ ts: "2026-03-05T10:00:00Z", branch: "a" }));
  appendEvent(r.dir, ev({ ts: "2026-03-04T10:00:00Z", branch: "b" }));
  assert.equal(readEvents(r.dir, { branch: "a" }).length, 1);
  const all = readEvents(r.dir, {});
  assert.ok(all[0].ts < all[1].ts);
});
test("garbage lines are skipped", () => {
  makeTempHome();
  const r = makeTempRepo();
  appendEvent(r.dir, ev({ ts: "2026-03-05T10:00:00Z" }));
  appendFileSync(join(projectDir(r.dir), "events-2026-03.jsonl"), "{{garbage\n");
  appendEvent(r.dir, ev({ ts: "2026-03-06T10:00:00Z" }));
  assert.equal(readEvents(r.dir, {}).length, 2);
});
test("append outside a repo returns false without throwing", () => {
  makeTempHome();
  assert.equal(appendEvent(mkdtempSync(join(tmpdir(), "sc-nogit-")), ev()), false);
});
test("100 appends are fast", () => {
  makeTempHome();
  const r = makeTempRepo();
  const t0 = Date.now();
  for (let i = 0; i < 100; i++) appendEvent(r.dir, ev());
  assert.ok(Date.now() - t0 < 1000);
});
