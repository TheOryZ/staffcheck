import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync, realpathSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { makeTempHome, makeTempRepo, BIN } from "./helpers.mjs";
import { getAdapter, listAdapters, resolveAgents, PLANNED_AGENTS } from "../src/adapters/index.mjs";
import cursor, { cursorHooksPath } from "../src/adapters/cursor.mjs";

const norm = (repo, event, payload) => cursor.normalizeEvent(event, { conversation_id: "c1", ...payload }, repo.dir);
const read = () => JSON.parse(readFileSync(cursorHooksPath(), "utf8"));
const ours = (s) => JSON.stringify(s).split("--adapter cursor").length - 1;

test("cursor is a registered adapter, no longer planned", () => {
  assert.ok(listAdapters().includes("cursor"));
  assert.equal(getAdapter("cursor").name, "cursor");
  assert.deepEqual(resolveAgents("cursor"), ["cursor"]);
  assert.ok(!PLANNED_AGENTS.includes("cursor"));
});

test("sessionStart -> session_start using conversation_id", () => {
  const r = makeTempRepo();
  const e = norm(r, "session-start", { session_id: "ignored-when-conversation-id-present" });
  assert.equal(e.type, "session_start");
  assert.equal(e.adapter, "cursor");
  assert.equal(e.session_id, "c1");
  assert.match(e.data.base_sha, /^[0-9a-f]{7}$/);
});

test("afterFileEdit -> file_touch with repo-relative path and no edit bodies", () => {
  const r = makeTempRepo();
  const e = norm(r, "file-edit", { file_path: join(r.dir, "src", "a.js"), edits: [{ old_string: "SECRET_OLD", new_string: "SECRET_NEW" }] });
  assert.equal(e.type, "file_touch");
  assert.equal(e.data.path, "src/a.js");
  assert.equal(e.data.is_dependency_file, false);
  assert.ok(!JSON.stringify(e).includes("SECRET"));
  assert.equal(norm(r, "file-edit", { file_path: join(r.dir, "package.json") }).data.is_dependency_file, true);
});

test("afterFileEdit on an env file is dropped; unknown events are ignored", () => {
  const r = makeTempRepo();
  assert.equal(norm(r, "file-edit", { file_path: join(r.dir, ".env.local") }), null);
  assert.equal(norm(r, "file-edit", {}), null);
  assert.equal(norm(r, "bogus", {}), null);
});

test("preCompact and sessionEnd map to snapshot/end events", () => {
  const r = makeTempRepo();
  assert.equal(norm(r, "pre-compact", {}).type, "compact_snapshot");
  assert.equal(norm(r, "session-end", {}).type, "session_end");
});

test("repo comes from the edited file, else the first workspace root", () => {
  const a = makeTempRepo();
  const b = makeTempRepo();
  const real = (p) => realpathSync(p);
  assert.equal(real(cursor.resolveRepoDir("file-edit", { file_path: join(b.dir, "x.js") }, a.dir)), real(b.dir));
  assert.equal(cursor.cwdOf({ workspace_roots: [b.dir] }), b.dir);
  assert.equal(cursor.resolveRepoDir("session-start", {}, cursor.cwdOf({ workspace_roots: [b.dir] })), b.dir);
  assert.equal(cursor.cwdOf({}), undefined);
});

test("install merges into hooks.json without touching other hooks; idempotent; clean uninstall", () => {
  makeTempHome();
  mkdirSync(join(cursorHooksPath(), ".."), { recursive: true });
  const original = { version: 1, hooks: { afterFileEdit: [{ command: "echo mine" }], stop: [{ command: "echo stop", loop_limit: 3 }] } };
  writeFileSync(cursorHooksPath(), "﻿" + JSON.stringify(original));
  assert.equal(cursor.install({ lang: "en" }).changed, true);
  const s = read();
  assert.equal(s.version, 1);
  assert.deepEqual(s.hooks.afterFileEdit[0], { command: "echo mine" });
  assert.deepEqual(s.hooks.stop, original.hooks.stop);
  for (const e of ["sessionStart", "afterFileEdit", "preCompact", "sessionEnd"]) assert.ok(s.hooks[e].some((h) => h.command.includes("--adapter cursor")), e);
  assert.ok(s.hooks.sessionStart[0].command.startsWith("node "));
  assert.equal(ours(s), 4);
  assert.ok(existsSync(cursorHooksPath() + ".staffcheck.bak"));
  assert.ok(existsSync(join(cursorHooksPath(), "..", "skills", "staffcheck", "SKILL.md")));
  assert.match(readFileSync(join(cursorHooksPath(), "..", "skills", "staffcheck", "SKILL.md"), "utf8"), /^---\nname: staffcheck\n/);
  assert.equal(cursor.install({ lang: "en" }).changed, false);
  assert.equal(ours(read()), 4);
  assert.equal(cursor.uninstall().changed, true);
  assert.deepEqual(read(), original);
  assert.ok(!existsSync(join(cursorHooksPath(), "..", "skills", "staffcheck")));
});

test("install creates a fresh hooks.json; refuses unparseable or oddly shaped files", () => {
  makeTempHome();
  cursor.install({ lang: "en" });
  assert.equal(read().version, 1);
  makeTempHome();
  mkdirSync(join(cursorHooksPath(), ".."), { recursive: true });
  writeFileSync(cursorHooksPath(), "{ not json");
  assert.throws(() => cursor.install({ lang: "en" }), (e) => e.name === "SettingsUnparseable");
  assert.equal(readFileSync(cursorHooksPath(), "utf8"), "{ not json");
  const weird = JSON.stringify({ version: 1, hooks: { afterFileEdit: { command: "x" } } });
  writeFileSync(cursorHooksPath(), weird);
  assert.throws(() => cursor.install({ lang: "en" }), (e) => e.name === "SettingsUnparseable");
  assert.equal(readFileSync(cursorHooksPath(), "utf8"), weird);
});

test("`install` (all) skips cursor when ~/.cursor is absent; --agent cursor installs it", () => {
  makeTempHome();
  const env = { ...process.env };
  const run = (...a) => spawnSync(process.execPath, [BIN, "install", ...a], { env, encoding: "utf8", cwd: makeTempRepo().dir });
  run();
  assert.ok(!existsSync(cursorHooksPath()));
  const r = run("--agent", "cursor");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(cursorHooksPath()));
});

test("end to end: hooks.json command logs a file_touch for the workspace repo", () => {
  const home = makeTempHome();
  const repo = makeTempRepo();
  const env = { ...process.env };
  const cli = (args, input, cwd = repo.dir) => spawnSync(process.execPath, [BIN, ...args], { env, input, encoding: "utf8", cwd });
  assert.equal(cli(["init"]).status, 0);
  const elsewhere = mkdtempSync(join(tmpdir(), "sc-cursorhome-"));
  const payload = (o) => JSON.stringify({ conversation_id: "c9", workspace_roots: [repo.dir], ...o });
  assert.equal(cli(["log", "--adapter", "cursor", "--event", "session-start"], payload({}), elsewhere).status, 0);
  assert.equal(cli(["log", "--adapter", "cursor", "--event", "file-edit"], payload({ file_path: join(repo.dir, "lib", "z.js") }), elsewhere).status, 0);
  const proj = join(home, "projects");
  const files = readdirSync(proj, { recursive: true }).filter((f) => /events-.*\.jsonl$/.test(f));
  assert.equal(files.length, 1);
  const evs = readFileSync(join(proj, files[0]), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(evs.map((x) => x.type), ["session_start", "file_touch"]);
  assert.equal(evs[1].data.path, "lib/z.js");
  assert.equal(evs[1].session_id, "c9");
  assert.equal(evs[1].adapter, "cursor");
});
