import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempHome, makeTempRepo, runCli } from "./helpers.mjs";
import { SAMPLE } from "./sample-checkin.mjs";

const send = (repo, event, payload) => runCli(["log", "--adapter", "claude-code", "--event", event], { cwd: repo.dir, stdin: JSON.stringify({ session_id: "s1", cwd: repo.dir, ...payload }) });
const collect = (repo, ...a) => JSON.parse(runCli(["collect", ...a], { cwd: repo.dir }).stdout);

test("full flow: init -> log -> collect -> mark-done -> pr -> weekly -> export", () => {
  makeTempHome();
  const r = makeTempRepo({ "notes.txt": "keep me\n", "src/app.js": "export const app = 1;\n" });
  assert.equal(runCli(["init"], { cwd: r.dir }).code, 0);

  assert.equal(send(r, "session-start", {}).code, 0);
  send(r, "tool-use", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Where do we verify the webhook signature?", options: [{ label: "Middleware" }, { label: "Handler" }] }] }, tool_response: { answers: { q: "Middleware" } } });
  send(r, "tool-use", { tool_name: "Write", tool_input: { file_path: join(r.dir, "src", "auth.js"), content: "SECRET_BODY" } });

  // work: an intermediate edit that is reverted, plus real new code
  r.write({ "notes.txt": "temporary\n" });
  r.write({ "notes.txt": "keep me\n" });
  r.commit("add webhook auth", { "src/auth.js": "import jwt from 'jwt';\ntry { jwt.verify(t) } catch (e) {}\nconst timeout = 30000;\n" });

  const first = collect(r);
  assert.equal(first.meta.scope, "watermark");
  const auth = first.silent_candidates.find((c) => c.file === "src/auth.js");
  assert.ok(auth, "auth.js surfaced");
  assert.equal(auth.category, "security");
  assert.ok(!first.silent_candidates.some((c) => c.file === "notes.txt"), "reverted edit is invisible");
  assert.equal(first.hitl_events.length, 1);
  assert.equal(first.hitl_events[0].chosen, "Middleware");
  assert.ok(first.hitl_events[0].related_files.includes("src/auth.js"));
  assert.ok(!JSON.stringify(first).includes("SECRET_BODY"));

  assert.equal(runCli(["mark-done"], { cwd: r.dir }).code, 0);
  const second = collect(r);
  assert.deepEqual(second.silent_candidates, []);
  assert.deepEqual(second.hitl_events, []);

  r.git("checkout", "-q", "-b", "feat/billing");
  r.commit("add billing migration", { "db/001.sql": "CREATE INDEX idx_orders ON orders(id);\n" });
  const pr = collect(r, "--pr");
  assert.equal(pr.meta.scope, "pr");
  assert.ok(pr.silent_candidates.some((c) => c.file === "db/001.sql" && c.category === "data"));
  assert.ok(!pr.silent_candidates.some((c) => c.file === "src/auth.js"), "work already on main is out of PR scope");

  const weekly = collect(r, "--weekly");
  assert.equal(weekly.meta.scope, "weekly");
  assert.equal(weekly.schema_version, 1);

  const f = join(mkdtempSync(join(tmpdir(), "sc-e2e-")), "result.json");
  writeFileSync(f, JSON.stringify(SAMPLE));
  const out = f.replace("result.json", "brief.html");
  assert.equal(runCli(["export", "--format", "html", "--input", f, "--out", out], { cwd: r.dir }).code, 0);
  assert.ok(readFileSync(out, "utf8").startsWith("<!doctype html>"));
});

test("claude-code install keeps the user's own hooks through install and uninstall", () => {
  makeTempHome();
  const r = makeTempRepo();
  const dir = join(process.env.STAFFCHECK_CLAUDE_HOME, ".claude");
  mkdirSync(dir, { recursive: true });
  const original = { model: "opus", hooks: { PostToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo mine" }] }] } };
  writeFileSync(join(dir, "settings.json"), JSON.stringify(original));
  assert.equal(runCli(["install", "--agent", "claude-code"], { cwd: r.dir }).code, 0);
  assert.equal(runCli(["install", "--agent", "claude-code"], { cwd: r.dir }).code, 0);
  assert.ok(existsSync(join(dir, "skills", "staffcheck", "SKILL.md")));
  assert.equal(runCli(["uninstall", "--agent", "claude-code"], { cwd: r.dir }).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")), original);
});

test("a repo with no commits and a detached HEAD never crash collect", () => {
  makeTempHome();
  const empty = makeTempRepo(null);
  assert.equal(runCli(["collect"], { cwd: empty.dir }).code, 0);
  const r = makeTempRepo();
  r.git("checkout", "-q", "--detach");
  assert.equal(collect(r).meta.branch, "HEAD");
});
