import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempHome, makeTempRepo, runCli } from "./helpers.mjs";
import { claudeSettingsPath } from "../src/adapters/claude-code.mjs";

test("doctor succeeds on a fresh repo and explains how to get started", () => {
  makeTempHome();
  const r = makeTempRepo();
  const res = runCli(["doctor"], { cwd: r.dir });
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /Environment:/);
  assert.match(res.stdout, /Adapters:/);
  assert.match(res.stdout, /no hooks are installed yet/i);
  assert.match(res.stdout, /no problems found/i);
});

test("doctor reports healthy hooks, recorded events and watermark", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "export const a = 1;\n" });
  assert.equal(runCli(["install", "--agent", "claude-code"], { cwd: r.dir }).code, 0);
  assert.equal(runCli(["init"], { cwd: r.dir }).code, 0);
  const payload = JSON.stringify({ session_id: "s1", cwd: r.dir, tool_name: "Write", tool_input: { file_path: join(r.dir, "a.js") } });
  assert.equal(runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: r.dir, stdin: payload }).code, 0);
  assert.equal(runCli(["mark-done"], { cwd: r.dir }).code, 0);

  const res = runCli(["doctor"], { cwd: r.dir });
  assert.equal(res.code, 0, res.stderr);
  assert.match(res.stdout, /\[OK\] claude-code: hooks installed \(4\) \(skill present\)/);
  assert.match(res.stdout, /Recorded events: 1 .*claude-code \/ file_touch/);
  assert.match(res.stdout, /Last check-in on main:/);
  assert.match(res.stdout, /no problems found/i);

  const tr = runCli(["doctor", "--lang", "tr"], { cwd: r.dir });
  assert.equal(tr.code, 0);
  assert.match(tr.stdout, /Ortam:/);
  assert.match(tr.stdout, /sorun bulunmadı/);
});

test("doctor flags missing hook binary, ephemeral npx binary and invalid settings with exit 1", () => {
  makeTempHome();
  const r = makeTempRepo();
  const p = claudeSettingsPath();
  mkdirSync(join(p, ".."), { recursive: true });

  // Missing binary path
  writeFileSync(p, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: 'node "/does/not/exist/staffcheck.mjs" log --adapter claude-code --event session-start' }] }] } }));
  const broken = runCli(["doctor"], { cwd: r.dir });
  assert.equal(broken.code, 1);
  assert.match(broken.stdout, /\[FAIL\] claude-code:.*missing binary/);

  // Ephemeral npx path
  writeFileSync(p, JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: 'node "/home/u/.npm/_npx/123/bin/staffcheck.mjs" log --adapter claude-code --event session-start' }] }] } }));
  const eph = runCli(["doctor"], { cwd: r.dir });
  assert.equal(eph.code, 1);
  assert.match(eph.stdout, /\[FAIL\] claude-code:.*npx\/dlx/);

  // Invalid JSON
  writeFileSync(p, "{ broken json");
  const bad = runCli(["doctor"], { cwd: r.dir });
  assert.equal(bad.code, 1);
  assert.match(bad.stdout, /\[FAIL\] claude-code:.*not valid JSON/);
});

test("doctor supports --repo from outside the repository", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(runCli(["init"], { cwd: r.dir }).code, 0);
  const res = runCli(["doctor", "--repo", r.dir], { cwd: join(r.dir, "..") });
  assert.equal(res.code, 0);
  assert.match(res.stdout, /tracked \(enabled for this repository\)/);
});
