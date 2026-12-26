import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, realpathSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { makeTempHome, makeTempRepo, BIN } from "./helpers.mjs";
import { getAdapter, listAdapters, resolveAgents } from "../src/adapters/index.mjs";
import agy, { antigravityHooksPath } from "../src/adapters/antigravity.mjs";

// Payload shapes captured from a real `agy` 1.5.32 run (print mode).
const base = (repo, extra) => ({ conversationId: "conv-1", hookEventName: "PostToolUse", cwd: repo.dir, workspacePaths: [repo.dir], error: "", ...extra });
const norm = (repo, event, payload) => agy.normalizeEvent(event, base(repo, payload), repo.dir);
const read = () => JSON.parse(readFileSync(antigravityHooksPath(), "utf8"));
const ours = (s) => JSON.stringify(s).split("--adapter antigravity").length - 1;
const real = (p) => realpathSync(p);

test("antigravity is registered and no longer planned", () => {
  assert.ok(listAdapters().includes("antigravity"));
  assert.equal(getAdapter("antigravity").name, "antigravity");
  assert.deepEqual(resolveAgents("antigravity"), ["antigravity"]);
});

test("SessionStart -> session_start using conversationId", () => {
  const r = makeTempRepo();
  const e = norm(r, "session-start", { hookEventName: "SessionStart" });
  assert.equal(e.type, "session_start");
  assert.equal(e.adapter, "antigravity");
  assert.equal(e.session_id, "conv-1");
  assert.match(e.data.base_sha, /^[0-9a-f]{7}$/);
});

test("write_file and edit_file -> file_touch with a relative path and no content", () => {
  const r = makeTempRepo();
  const w = norm(r, "tool-use", { toolCall: { name: "write_file", args: { Content: "SECRET_BODY", Overwrite: true, Path: join(r.dir, "src", "a.js") } }, result: "Created file." });
  assert.equal(w.type, "file_touch");
  assert.equal(w.data.path, "src/a.js");
  assert.equal(w.data.tool, "write_file");
  const e = norm(r, "tool-use", { toolCall: { name: "edit_file", args: { Path: join(r.dir, "package.json"), Target: "SECRET_OLD", Replacement: "SECRET_NEW" } } });
  assert.equal(e.data.is_dependency_file, true);
  assert.ok(!JSON.stringify([w, e]).includes("SECRET"));
});

test("env files, read-only tools, failed edits and unknown events are dropped", () => {
  const r = makeTempRepo();
  const tc = (name, Path) => ({ toolCall: { name, args: { Path } } });
  assert.equal(norm(r, "tool-use", tc("write_file", join(r.dir, ".env"))), null);
  assert.equal(norm(r, "tool-use", tc("read_file", join(r.dir, "a.js"))), null);
  assert.equal(norm(r, "tool-use", { ...tc("edit_file", join(r.dir, "a.js")), error: "no match for Target" }), null);
  assert.equal(norm(r, "tool-use", {}), null);
  assert.equal(norm(r, "bogus", {}), null);
});

test("ask_question -> hitl_decision, answer parsed from the 'A1: ' result", () => {
  const r = makeTempRepo();
  const q = { questions: [{ is_multi_select: false, options: ["Blue", "Red"], question: "What is your favourite colour?" }] };
  const e = norm(r, "tool-use", { toolCall: { name: "ask_question", args: q }, result: "A1: Red" });
  assert.equal(e.type, "hitl_decision");
  assert.equal(e.data.question, "What is your favourite colour?");
  assert.deepEqual(e.data.options, ["Blue", "Red"]);
  assert.equal(e.data.chosen, "Red");
  assert.equal(norm(r, "tool-use", { toolCall: { name: "ask_question", args: q }, result: "A1: " }).data.chosen, "");
});

// Shapes taken from a real interactive agy session: one ask_question call carrying two questions.
const REAL_RESULT = "Created At: 2026-12-26T17:45:48+03:00\nCompleted At: 2026-12-26T17:46:13+03:00\nDuration: 25s\nA1: (Recommended) Add a cap\nA2: Keep current scope";
const TWO_Q = [
  { is_multi_select: false, options: ["(Recommended) Add a cap", "Sweep"], question: "Cache growth?" },
  { is_multi_select: false, options: ["JWT claims", "Keep current scope"], question: "Next priority?" },
];

test("one ask_question call with two questions -> two hitl_decisions with their own answers", () => {
  const r = makeTempRepo();
  const evs = norm(r, "tool-use", { toolCall: { name: "ask_question", args: { questions: TWO_Q } }, result: REAL_RESULT });
  assert.ok(Array.isArray(evs));
  assert.deepEqual(evs.map((e) => e.type), ["hitl_decision", "hitl_decision"]);
  assert.deepEqual(evs.map((e) => e.data.question), ["Cache growth?", "Next priority?"]);
  assert.deepEqual(evs.map((e) => e.data.chosen), ["(Recommended) Add a cap", "Keep current scope"]);
  assert.deepEqual(evs[1].data.options, ["JWT claims", "Keep current scope"]);
});

test("questions given as a JSON string (as in the transcript) are accepted; metadata lines are never an answer", () => {
  const r = makeTempRepo();
  const evs = norm(r, "tool-use", { toolCall: { name: "ask_question", args: { questions: JSON.stringify(TWO_Q) } }, result: "Duration: 25s" });
  assert.equal(evs.length, 2);
  assert.deepEqual(evs.map((e) => e.data.chosen), ["", ""]);
});

test("repo comes from the edited file's Path, else cwd/workspacePaths", () => {
  const a = makeTempRepo();
  const b = makeTempRepo();
  const p = { toolCall: { name: "write_file", args: { Path: join(b.dir, "x.js") } } };
  assert.equal(real(agy.resolveRepoDir("tool-use", p, a.dir)), real(b.dir));
  assert.equal(agy.resolveRepoDir("tool-use", { toolCall: { name: "ask_question", args: {} } }, a.dir), a.dir);
  assert.equal(agy.cwdOf({ cwd: "/x/y", workspacePaths: ["/w"] }), "/x/y");
  assert.equal(agy.cwdOf({ cwd: "", workspacePaths: ["/w"] }), "/w");
  assert.equal(agy.cwdOf({}), undefined);
  assert.equal(agy.sessionId({ conversationId: "c", rootConversationId: "r" }), "c");
});

test("install adds one 'staffcheck' definition and leaves other hooks alone; idempotent; clean uninstall", () => {
  makeTempHome();
  mkdirSync(join(antigravityHooksPath(), ".."), { recursive: true });
  const original = { "my-linter": { PostToolUse: [{ matcher: "edit_file", hooks: [{ command: "echo lint" }] }] }, other: { enabled: false } };
  writeFileSync(antigravityHooksPath(), "﻿" + JSON.stringify(original));
  assert.equal(agy.install({ lang: "en" }).changed, true);
  const s = read();
  assert.deepEqual(s["my-linter"], original["my-linter"]);
  assert.deepEqual(s.other, original.other);
  const d = s.staffcheck;
  assert.ok(d.SessionStart[0].command.startsWith("node "));
  assert.equal(d.SessionStart[0].type, "command");
  assert.match(d.PostToolUse[0].matcher, /write_file/);
  assert.match(d.PostToolUse[0].matcher, /edit_file/);
  assert.match(d.PostToolUse[0].matcher, /ask_question/);
  assert.ok(d.PostToolUse[0].hooks[0].command.includes("--adapter antigravity --event tool-use"));
  assert.equal(ours(s), 2);
  assert.ok(existsSync(antigravityHooksPath() + ".staffcheck.bak"));
  const skill = join(antigravityHooksPath(), "..", "skills", "staffcheck", "SKILL.md");
  assert.match(readFileSync(skill, "utf8"), /^---\nname: staffcheck\n/);
  assert.equal(agy.install({ lang: "en" }).changed, false);
  assert.equal(ours(read()), 2);
  assert.equal(agy.uninstall().changed, true);
  assert.deepEqual(read(), original);
  assert.ok(!existsSync(join(antigravityHooksPath(), "..", "skills", "staffcheck")));
});

test("install creates a fresh hooks.json; refuses unparseable, oddly shaped or foreign 'staffcheck' files", () => {
  makeTempHome();
  agy.install({ lang: "en" });
  assert.ok(read().staffcheck);
  makeTempHome();
  mkdirSync(join(antigravityHooksPath(), ".."), { recursive: true });
  for (const bad of ["{ not json", "[]", JSON.stringify({ staffcheck: { SessionStart: { command: "x" } } }), JSON.stringify({ staffcheck: { PostToolUse: [{ matcher: "x", hooks: [{ command: "user thing" }] }] } })]) {
    writeFileSync(antigravityHooksPath(), bad);
    assert.throws(() => agy.install({ lang: "en" }), (e) => e.name === "SettingsUnparseable", bad);
    assert.equal(readFileSync(antigravityHooksPath(), "utf8"), bad);
  }
});

test("`install` (all) skips antigravity without ~/.gemini; --agent antigravity installs it", () => {
  makeTempHome();
  const run = (...a) => spawnSync(process.execPath, [BIN, "install", ...a], { env: { ...process.env }, encoding: "utf8", cwd: makeTempRepo().dir });
  run();
  assert.ok(!existsSync(antigravityHooksPath()));
  const r = run("--agent", "antigravity");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(antigravityHooksPath()));
});

test("end to end: hook commands log events for the workspace repo, even when run from elsewhere", () => {
  const home = makeTempHome();
  const repo = makeTempRepo();
  const env = { ...process.env };
  const elsewhere = mkdtempSync(join(tmpdir(), "sc-agyhook-")); // real hook processes start in .agents/
  const cli = (args, input, cwd = repo.dir) => spawnSync(process.execPath, [BIN, ...args], { env, input, encoding: "utf8", cwd });
  assert.equal(cli(["init"]).status, 0);
  const payload = (o) => JSON.stringify(base(repo, o));
  const log = (event, o) => assert.equal(cli(["log", "--adapter", "antigravity", "--event", event], payload(o), elsewhere).status, 0);
  log("session-start", { hookEventName: "SessionStart" });
  log("tool-use", { toolCall: { name: "write_file", args: { Content: "x", Path: join(repo.dir, "lib", "z.js") } }, result: "Created file." });
  log("tool-use", { toolCall: { name: "ask_question", args: { questions: [{ question: "Cache?", options: ["Redis", "Memory"] }] } }, result: "A1: Redis" });
  const proj = join(home, "projects");
  const files = readdirSync(proj, { recursive: true }).filter((f) => /events-.*\.jsonl$/.test(f));
  assert.equal(files.length, 1);
  const evs = readFileSync(join(proj, files[0]), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(evs.map((x) => x.type), ["session_start", "file_touch", "hitl_decision"]);
  assert.equal(evs[1].data.path, "lib/z.js");
  assert.equal(evs[2].data.chosen, "Redis");
  assert.ok(evs.every((x) => x.adapter === "antigravity" && x.session_id === "conv-1"));
});

test("end to end: a two-question ask_question lands as two decisions in the session log and the repo log", () => {
  const home = makeTempHome();
  const repo = makeTempRepo();
  const run = (args, input) => spawnSync(process.execPath, [BIN, ...args], { env: { ...process.env }, input, encoding: "utf8", cwd: repo.dir });
  assert.equal(run(["init"]).status, 0);
  const payload = JSON.stringify(base(repo, { toolCall: { name: "ask_question", args: { questions: TWO_Q } }, result: REAL_RESULT }));
  assert.equal(run(["log", "--adapter", "antigravity", "--event", "tool-use"], payload).status, 0);
  const lines = (p) => readFileSync(p, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const sess = lines(join(home, "sessions", "conv-1.jsonl"));
  assert.deepEqual(sess.map((e) => e.data.chosen), ["(Recommended) Add a cap", "Keep current scope"]);
  const files = readdirSync(join(home, "projects"), { recursive: true }).filter((f) => /events-.*\.jsonl$/.test(f));
  assert.equal(lines(join(home, "projects", files[0])).filter((e) => e.type === "hitl_decision").length, 2);
});
