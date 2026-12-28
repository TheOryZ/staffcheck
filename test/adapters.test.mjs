import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { makeTempHome, makeTempRepo } from "./helpers.mjs";
import { getAdapter, listAdapters, resolveAgents } from "../src/adapters/index.mjs";
import claude, { claudeSettingsPath } from "../src/adapters/claude-code.mjs";
import gitAdapter from "../src/adapters/generic-git.mjs";

const norm = (repo, event, payload) => claude.normalizeEvent(event, { session_id: "s1", ...payload }, repo.dir);

test("registry and agent resolution", () => {
  makeTempHome(); // hermetic: no ~/.cursor, so "all" leaves the optional cursor adapter out
  assert.deepEqual(listAdapters().sort(), ["antigravity", "claude-code", "cursor", "generic-git"]);
  assert.equal(getAdapter("claude-code").name, "claude-code");
  assert.deepEqual(resolveAgents("all").sort(), ["claude-code", "generic-git"]);
  assert.deepEqual(resolveAgents("git"), ["generic-git"]);
  assert.deepEqual(resolveAgents("cursor"), ["cursor"]);
  assert.deepEqual(resolveAgents("nope"), []);
});
test("session-start captures base_sha", () => {
  const r = makeTempRepo();
  const e = norm(r, "session-start", {});
  assert.equal(e.type, "session_start");
  assert.equal(e.adapter, "claude-code");
  assert.equal(e.branch, "main");
  assert.match(e.data.base_sha, /^[0-9a-f]{7}$/);
  assert.equal(e.session_id, "s1");
});
test("AskUserQuestion -> hitl_decision (single and multi-question)", () => {
  const r = makeTempRepo();
  const e = norm(r, "tool-use", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Cache strategy?", options: [{ label: "In-memory" }, { label: "Redis" }] }] }, tool_response: { answers: { "Cache strategy?": "Redis" } } });
  assert.equal(e.type, "hitl_decision");
  assert.deepEqual(e.data, { question: "Cache strategy?", options: ["In-memory", "Redis"], chosen: "Redis" });

  const multi = norm(r, "tool-use", {
    tool_name: "AskUserQuestion",
    tool_input: {
      questions: [
        { question: "Cache strategy?", options: [{ label: "In-memory" }, { label: "Redis" }] },
        { question: "Retry policy?", options: [{ label: "None" }, { label: "Exponential" }] },
      ],
    },
    tool_response: { answers: { "Retry policy?": "Exponential", "Cache strategy?": "In-memory" } },
  });
  assert.ok(Array.isArray(multi));
  assert.equal(multi.length, 2);
  assert.deepEqual(multi.map((x) => x.data.question), ["Cache strategy?", "Retry policy?"]);
  assert.deepEqual(multi.map((x) => x.data.chosen), ["In-memory", "Exponential"]);
});
test("ExitPlanMode -> plan_approved", () => {
  const r = makeTempRepo();
  const e = norm(r, "tool-use", { tool_name: "ExitPlanMode", tool_input: { plan: "Add webhook sync" } });
  assert.equal(e.type, "plan_approved");
  assert.equal(e.data.plan_summary, "Add webhook sync");
});
test("Write/Edit/MultiEdit -> file_touch with path only", () => {
  const r = makeTempRepo();
  for (const tool of ["Write", "Edit", "MultiEdit"]) {
    const e = norm(r, "tool-use", { tool_name: tool, tool_input: { file_path: join(r.dir, "src", "a.js"), content: "SECRET", new_string: "SECRET" } });
    assert.equal(e.type, "file_touch");
    assert.deepEqual(e.data, { path: "src/a.js", tool, is_dependency_file: false });
  }
  const dep = norm(r, "tool-use", { tool_name: "Write", tool_input: { file_path: join(r.dir, "package.json") } });
  assert.equal(dep.data.is_dependency_file, true);
});
test(".env touches and unknown tools are dropped", () => {
  const r = makeTempRepo();
  assert.equal(norm(r, "tool-use", { tool_name: "Write", tool_input: { file_path: join(r.dir, ".env.local") } }), null);
  assert.equal(norm(r, "tool-use", { tool_name: "Bash", tool_input: { command: "ls" } }), null);
  assert.equal(norm(r, "tool-use", {}), null);
});
test("pre-compact/session-end count turns and files from transcript, never content", () => {
  const r = makeTempRepo();
  const tp = join(r.dir, "t.jsonl");
  writeFileSync(tp, [
    JSON.stringify({ type: "user", message: { content: "hi SECRET" } }),
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "a.js" } }] } }),
    JSON.stringify({ type: "user", message: { content: "again" } }),
    "{garbage",
  ].join("\n"));
  const c = norm(r, "pre-compact", { transcript_path: tp });
  assert.equal(c.type, "compact_snapshot");
  assert.deepEqual(c.data, { turns: 2, files_touched: 1 });
  assert.equal(norm(r, "session-end", { transcript_path: join(r.dir, "nope.jsonl") }).data.turns, 0);
  assert.equal(norm(r, "session-end", {}).type, "session_end");
});

const readSettings = () => JSON.parse(readFileSync(claudeSettingsPath(), "utf8"));
const ours = (s) => JSON.stringify(s).split("--adapter claude-code").length - 1;

test("install preserves unrelated settings, is idempotent, uninstalls cleanly", () => {
  makeTempHome();
  mkdirSync(join(claudeSettingsPath(), ".."), { recursive: true });
  const original = { theme: "dark", hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] }], Stop: [{ hooks: [{ type: "command", command: "echo stop" }] }] } };
  writeFileSync(claudeSettingsPath(), "﻿" + JSON.stringify(original));
  const a = claude.install({ lang: "en" });
  assert.equal(a.changed, true);
  let s = readSettings();
  assert.equal(s.theme, "dark");
  assert.equal(ours(s), 4);
  const post = s.hooks.PostToolUse.find((h) => h.matcher === "AskUserQuestion|ExitPlanMode|Write|Edit|MultiEdit");
  assert.ok(post);
  assert.ok(s.hooks.PostToolUse.some((h) => h.matcher === "Bash"));
  assert.ok(s.hooks.Stop);
  for (const ev of ["SessionStart", "PreCompact", "SessionEnd"]) assert.ok(s.hooks[ev]);
  assert.ok(existsSync(join(claudeSettingsPath(), "..", "skills", "staffcheck", "SKILL.md")));
  assert.equal(claude.install({ lang: "en" }).changed, false);
  assert.equal(ours(readSettings()), 4);
  assert.equal(claude.uninstall().changed, true);
  s = readSettings();
  assert.deepEqual(s, original);
  assert.ok(!existsSync(join(claudeSettingsPath(), "..", "skills", "staffcheck")));
});
test("install into missing settings creates it; lang change rewrites the skill", () => {
  makeTempHome();
  claude.install({ lang: "en" });
  assert.equal(ours(readSettings()), 4);
  const skill = join(claudeSettingsPath(), "..", "skills", "staffcheck", "SKILL.md");
  const en = readFileSync(skill, "utf8");
  assert.equal(claude.install({ lang: "tr" }).changed, true);
  assert.notEqual(readFileSync(skill, "utf8"), en);
});
test("unparseable settings are never overwritten", () => {
  makeTempHome();
  mkdirSync(join(claudeSettingsPath(), ".."), { recursive: true });
  writeFileSync(claudeSettingsPath(), "{ not json");
  assert.throws(() => claude.install({ lang: "en" }), (e) => e.name === "SettingsUnparseable");
  assert.equal(readFileSync(claudeSettingsPath(), "utf8"), "{ not json");
});

test("generic-git hook installs, appends, is idempotent and removes only its block", () => {
  makeTempHome();
  const r = makeTempRepo();
  const hook = join(r.dir, ".git", "hooks", "post-commit");
  mkdirSync(join(r.dir, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\necho existing\n");
  assert.equal(gitAdapter.install({ cwd: r.dir }).changed, true);
  let text = readFileSync(hook, "utf8");
  assert.match(text, /echo existing/);
  assert.match(text, /--adapter generic-git --event commit/);
  assert.equal(gitAdapter.install({ cwd: r.dir }).changed, false);
  assert.equal(readFileSync(hook, "utf8"), text);
  assert.equal(gitAdapter.uninstall({ cwd: r.dir }).changed, true);
  assert.equal(readFileSync(hook, "utf8"), "#!/bin/sh\necho existing\n");
});
test("generic-git creates and fully removes its own hook file", () => {
  makeTempHome();
  const r = makeTempRepo();
  const hook = join(r.dir, ".git", "hooks", "post-commit");
  gitAdapter.install({ cwd: r.dir });
  assert.ok(existsSync(hook));
  gitAdapter.uninstall({ cwd: r.dir });
  assert.ok(!existsSync(hook));
});
test("generic-git normalizes a commit event", () => {
  const r = makeTempRepo({ "a.txt": "1\n" });
  r.commit("feat: add thing\n\nbody text", { "b.txt": "2\n" });
  const e = gitAdapter.normalizeEvent("commit", {}, r.dir);
  assert.equal(e.type, "commit");
  assert.equal(e.adapter, "generic-git");
  assert.equal(e.data.message_first_line, "feat: add thing");
});

test("generic-git never writes into a user-managed hooks dir (review #5)", () => {
  makeTempHome();
  const r = makeTempRepo();
  r.git("config", "core.hooksPath", ".husky");
  const res = gitAdapter.install({ cwd: r.dir });
  assert.equal(res.changed, false);
  assert.equal(res.skipped, "hooksPath");
  assert.ok(!existsSync(join(r.dir, ".husky")));
  assert.deepEqual(gitAdapter.uninstall({ cwd: r.dir }), { changed: false });
});

test("claude settings merge is non-destructive (review #13)", () => {
  makeTempHome();
  mkdirSync(join(claudeSettingsPath(), ".."), { recursive: true });
  // non-array hooks[Event] is refused, not replaced
  const weird = JSON.stringify({ hooks: { PostToolUse: "mine" } });
  writeFileSync(claudeSettingsPath(), weird);
  assert.throws(() => claude.install({ lang: "en" }), (e) => e.name === "SettingsUnparseable");
  assert.equal(readFileSync(claudeSettingsPath(), "utf8"), weird);
  // a user-edited matcher on our group is preserved
  writeFileSync(claudeSettingsPath(), "");
  claude.install({ lang: "en" });
  const s = readSettings();
  const g = s.hooks.PostToolUse.find((x) => x.hooks.some((h) => h.command.includes("--adapter claude-code")));
  g.matcher = "Write";
  writeFileSync(claudeSettingsPath(), JSON.stringify(s));
  claude.install({ lang: "en" });
  const g2 = readSettings().hooks.PostToolUse.find((x) => x.hooks.some((h) => h.command.includes("--adapter claude-code")));
  assert.equal(g2.matcher, "Write");
  // an empty (0-byte) settings file is treated as {}
  writeFileSync(claudeSettingsPath(), "");
  assert.doesNotThrow(() => claude.install({ lang: "en" }));
  assert.ok(ours(readSettings()) > 0);
});

test("transcript counting is exact across chunk boundaries and huge lines (review #16)", () => {
  const r = makeTempRepo();
  const tp = join(r.dir, "big.jsonl");
  const lines = [];
  for (let i = 0; i < 3000; i++) {
    lines.push(JSON.stringify({ type: "user", message: { content: "turn " + i + " ".repeat(100) } }));
    lines.push(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Write", input: { file_path: "f" + (i % 7) + ".js" } }] } }));
    if (i === 1500) lines.push(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "x".repeat(300000) }] } }));
  }
  writeFileSync(tp, lines.join("\n"));
  assert.deepEqual(norm(r, "session-end", { transcript_path: tp }).data, { turns: 3000, files_touched: 7 });
});
