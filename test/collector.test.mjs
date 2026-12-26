import { test } from "node:test";
import assert from "node:assert/strict";
import { makeTempHome, makeTempRepo } from "./helpers.mjs";
import { collect, MAX_BYTES } from "../src/core/collector.mjs";
import { appendEvent } from "../src/core/telemetry.mjs";
import { markDone } from "../src/core/state.mjs";
import { headSha, currentBranch } from "../src/core/git.mjs";

const hours = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const ev = (cwd, over) => appendEvent(cwd, { adapter: "claude-code", type: "hitl_decision", session_id: "s1", branch: currentBranch(cwd), head_sha: "abc1234", data: { question: "Cache?", options: ["A", "B"], chosen: "A" }, ...over });

test("default scope starts at the watermark", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n" });
  r.commit("c2", { "old.js": "jwt.verify(x)\n" });
  markDone(r.dir, "main", headSha(r.dir));
  r.write({ "new.js": "function f() { try {} catch (e) {} }\n" });
  const out = collect(r.dir, {});
  const files = out.silent_candidates.map((c) => c.file);
  assert.ok(files.includes("new.js"));
  assert.ok(!files.includes("old.js"));
  assert.equal(out.schema_version, 1);
  assert.equal(out.meta.scope, "watermark");
});
test("pr scope anchors at merge-base with main", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.txt": "1\n" });
  r.git("checkout", "-q", "-b", "feat/x");
  r.commit("add auth", { "b.js": "jwt.verify(token);\n" });
  const out = collect(r.dir, { scope: "pr" });
  assert.equal(out.meta.scope, "pr");
  assert.deepEqual(out.silent_candidates.map((c) => c.file), ["b.js"]);
  assert.equal(out.silent_candidates[0].category, "security");
});
test("weekly includes 6-day-old events but not 9-day-old", () => {
  makeTempHome();
  const r = makeTempRepo();
  ev(r.dir, { ts: hours(24 * 6) });
  ev(r.dir, { ts: hours(24 * 9) });
  const out = collect(r.dir, { scope: "weekly" });
  assert.equal(out.hitl_events.length, 1);
});
test("since accepts 7d, a sha and a date", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.txt": "1\n" });
  const base = headSha(r.dir);
  r.commit("c2", { "b.js": "const b = 1;\n" });
  assert.equal(collect(r.dir, { scope: "since", since: "7d" }).meta.scope, "since");
  assert.deepEqual(collect(r.dir, { scope: "since", since: base }).silent_candidates.map((c) => c.file), ["b.js"]);
  assert.ok(collect(r.dir, { scope: "since", since: "2000-01-01" }).meta.stats.files >= 2);
});
test("noise is excluded and audited; reverted code vanishes", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n", "keep.js": "x\n" });
  markDone(r.dir, "main", headSha(r.dir));
  r.write({ "package-lock.json": "{}\n", "dist/app.min.js": "x\n", "keep.js": "y\n" });
  r.write({ "keep.js": "x\n" });
  const out = collect(r.dir, {});
  assert.deepEqual(out.silent_candidates, []);
  const reasons = out.excluded_summary.map((e) => e.reason).sort();
  assert.deepEqual(reasons, ["lockfile", "minified"]);
  assert.equal(out.meta.stats.files, 2);
});
test("whitespace-only change is audited as excluded", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "a  b\n" });
  markDone(r.dir, "main", headSha(r.dir));
  r.write({ "a.js": "a b\n" });
  const out = collect(r.dir, {});
  assert.deepEqual(out.silent_candidates, []);
  assert.deepEqual(out.excluded_summary.map((e) => e.reason), ["whitespace_only"]);
});
test("needs_priming flips at 24h", () => {
  makeTempHome();
  const r = makeTempRepo();
  ev(r.dir, { ts: hours(30), data: { question: "old" } });
  ev(r.dir, { ts: hours(2), data: { question: "new" } });
  const h = collect(r.dir, { scope: "weekly" }).hitl_events;
  assert.equal(h.find((x) => x.question === "old").needs_priming, true);
  assert.equal(h.find((x) => x.question === "new").needs_priming, false);
  assert.ok(h.find((x) => x.question === "old").age_hours > 24);
});
test("empty repo and detached HEAD give valid output", () => {
  makeTempHome();
  const r = makeTempRepo(null);
  const out = collect(r.dir, {});
  assert.equal(out.schema_version, 1);
  assert.deepEqual(out.silent_candidates, []);
  const r2 = makeTempRepo();
  r2.git("checkout", "-q", "--detach");
  assert.equal(collect(r2.dir, {}).meta.branch, "HEAD");
});
test("lang is carried into meta", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(collect(r.dir, { lang: "tr" }).meta.lang, "tr");
});
test("huge diff stays within budget, stats and exclusions intact", () => {
  makeTempHome();
  const r = makeTempRepo({ "seed.txt": "s\n" });
  markDone(r.dir, "main", headSha(r.dir));
  const files = {};
  for (let i = 0; i < 2990; i++) files[`gen/f${i}.js`] = `if (token${i}) { throw new Error("jwt ${i}"); }\n`;
  for (let i = 0; i < 10; i++) files[`vendor/v${i}.min.js`] = "x\n";
  r.write(files);
  const out = collect(r.dir, {});
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= MAX_BYTES);
  assert.equal(out.meta.truncated, true);
  assert.equal(out.meta.stats.files, 3000);
  assert.equal(out.excluded_summary.find((e) => e.reason === "minified").count, 10);
  const scores = out.silent_candidates.map((c) => c.score);
  assert.deepEqual(scores, [...scores].sort((a, b) => b - a));
});

test("unresolvable anchors are reported, not read as the whole tree (review #4)", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "1\n" });
  r.git("branch", "-m", "trunk");
  r.commit("x", { "b.js": "jwt.verify(t)\n" });
  const pr = collect(r.dir, { scope: "pr" });
  assert.equal(pr.meta.anchor_unresolved, true);
  assert.deepEqual(pr.silent_candidates, []);
  const typo = collect(r.dir, { scope: "since", since: "no-such-ref" });
  assert.equal(typo.meta.anchor_unresolved, true);
  assert.equal(typo.meta.stats.files, 0);
  assert.equal(collect(r.dir, {}).meta.anchor_unresolved, false);
});
test("PEM keys longer than the hunk cap are fully redacted (review #6a)", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "1\n" });
  markDone(r.dir, "main", headSha(r.dir));
  const body = Array.from({ length: 60 }, (_, i) => "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC" + i).join("\n");
  r.write({ "key.txt": `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----\n` });
  assert.ok(!JSON.stringify(collect(r.dir, {})).includes("MIIEvQIBADANBgkq"));
});
test("env files never reach the output, only the audit trail (review #6b)", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "1\n" });
  markDone(r.dir, "main", headSha(r.dir));
  r.write({ ".env.development": "DATABASE_URL=postgres://u:pass@h/db\n" });
  const out = collect(r.dir, {});
  assert.ok(!JSON.stringify(out).includes("postgres://"));
  assert.deepEqual(out.excluded_summary.map((e) => e.reason), ["env_file"]);
});
test("hitl events count toward the byte budget (review #7)", () => {
  makeTempHome();
  const r = makeTempRepo();
  for (let i = 0; i < 30; i++) {
    ev(r.dir, { ts: hours(1 + i / 100), data: { question: "q".repeat(300), options: Array.from({ length: 10 }, () => "o".repeat(300)), chosen: "c".repeat(300) } });
  }
  const out = collect(r.dir, { scope: "weekly" });
  assert.ok(Buffer.byteLength(JSON.stringify(out)) <= MAX_BYTES);
  assert.ok(out.hitl_events.length > 0);
  assert.equal(out.meta.truncated, true);
});

test("meta.diff_truncated is set when git output overflows", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.txt": "one\n" });
  const base = headSha(r.dir);
  r.write({ "a.txt": "two\n".repeat(5000) });
  assert.equal(collect(r.dir, { scope: "since", since: base }).meta.diff_truncated, false);
  process.env.STAFFCHECK_GIT_MAXBUFFER = "1024";
  try { assert.equal(collect(r.dir, { scope: "since", since: base }).meta.diff_truncated, true); } finally { delete process.env.STAFFCHECK_GIT_MAXBUFFER; }
});

test("fallback anchor uses a rolling 24h window, not UTC midnight (review #14)", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n" });
  const base = headSha(r.dir);
  r.commit("later", { "b.js": "const b = 1;\n" });
  const now = new Date("2026-12-25T01:00:00Z");
  appendEvent(r.dir, { ts: "2026-12-24T22:00:00Z", adapter: "claude-code", type: "session_start", branch: currentBranch(r.dir), data: { base_sha: base } });
  assert.equal(collect(r.dir, { now }).meta.from_sha, base);
});

test("markdown never becomes a silent candidate but is audited", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n" });
  const base = headSha(r.dir);
  r.commit("adr", { "docs/adr/0001.md": "# jwt token secret crypto\n" });
  const out = collect(r.dir, { scope: "since", since: base });
  assert.deepEqual(out.silent_candidates, []);
  assert.deepEqual(out.excluded_summary.map((e) => e.reason), ["documentation"]);
});
