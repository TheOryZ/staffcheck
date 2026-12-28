import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTempHome, makeTempRepo, runCli } from "./helpers.mjs";
import { projectDir } from "../src/core/paths.mjs";
import { SAMPLE } from "./sample-checkin.mjs";

const writePayload = (repo) => JSON.stringify({ session_id: "s1", cwd: repo.dir, tool_name: "Write", tool_input: { file_path: join(repo.dir, "src", "a.js"), content: "SECRET" } });
const events = (repo) => {
  const d = projectDir(repo.dir);
  return existsSync(d) ? readdirSync(d).filter((f) => f.startsWith("events-")) : [];
};

test("log is fail-open on garbage stdin and outside git", () => {
  makeTempHome();
  const r = makeTempRepo();
  runCli(["init"], { cwd: r.dir });
  const a = runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: r.dir, stdin: "not json" });
  assert.equal(a.code, 0);
  assert.equal(a.stdout, "");
  const b = runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: mkdtempSync(join(tmpdir(), "sc-nogit-")), stdin: "{}" });
  assert.equal(b.code, 0);
  const c = runCli(["log", "--adapter", "nope", "--event", "x"], { cwd: r.dir, stdin: "{}" });
  assert.equal(c.code, 0);
  const d = runCli(["log"], { cwd: r.dir, stdin: "" });
  assert.equal(d.code, 0);
});
test("log writes nothing before init and one line after", () => {
  makeTempHome();
  const r = makeTempRepo();
  runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: r.dir, stdin: writePayload(r) });
  assert.deepEqual(events(r), []);
  assert.equal(runCli(["init"], { cwd: r.dir }).code, 0);
  runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: r.dir, stdin: writePayload(r) });
  const files = events(r);
  assert.equal(files.length, 1);
  const lines = readFileSync(join(projectDir(r.dir), files[0]), "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  assert.ok(!lines[0].includes("SECRET"));
  assert.equal(JSON.parse(lines[0]).data.path, "src/a.js");
  assert.equal(runCli(["disable"], { cwd: r.dir }).code, 0);
  runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: r.dir, stdin: writePayload(r) });
  assert.equal(readFileSync(join(projectDir(r.dir), files[0]), "utf8").trim().split("\n").length, 1);
});
test("init outside a git repo fails with a message", () => {
  makeTempHome();
  const r = runCli(["init"], { cwd: mkdtempSync(join(tmpdir(), "sc-nogit-")) });
  assert.equal(r.code, 1);
  assert.ok(r.stderr.length > 0);
});
test("collect then mark-done advances the watermark", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n" });
  r.commit("add auth", { "auth.js": "jwt.verify(token);\n" });
  const first = JSON.parse(runCli(["collect", "--since", "2000-01-01"], { cwd: r.dir }).stdout);
  assert.ok(first.silent_candidates.some((c) => c.file === "auth.js"));
  const done = runCli(["mark-done"], { cwd: r.dir });
  assert.equal(done.code, 0);
  const after = JSON.parse(runCli(["collect"], { cwd: r.dir }).stdout);
  assert.deepEqual(after.silent_candidates, []);
});
test("collect --lang tr and --pr set meta", () => {
  makeTempHome();
  const r = makeTempRepo();
  assert.equal(JSON.parse(runCli(["collect", "--lang", "tr"], { cwd: r.dir }).stdout).meta.lang, "tr");
  assert.equal(JSON.parse(runCli(["collect", "--pr"], { cwd: r.dir }).stdout).meta.scope, "pr");
  assert.equal(JSON.parse(runCli(["collect", "--weekly"], { cwd: r.dir }).stdout).meta.scope, "weekly");
});
test("export md, html, adr and validation", () => {
  makeTempHome();
  const r = makeTempRepo();
  const f = join(mkdtempSync(join(tmpdir(), "sc-in-")), "checkin.json");
  writeFileSync(f, JSON.stringify(SAMPLE));
  const md = runCli(["export", "--format", "md", "--input", f], { cwd: r.dir });
  assert.equal(md.code, 0);
  assert.match(md.stdout, /Cache strategy/);
  const htmlOut = join(mkdtempSync(join(tmpdir(), "sc-out-")), "b.html");
  assert.equal(runCli(["export", "--format", "html", "--input", f, "--out", htmlOut, "--lang", "tr"], { cwd: r.dir }).code, 0);
  assert.match(readFileSync(htmlOut, "utf8"), /Mühendislik Sahiplik Özeti/);
  const adr = runCli(["export", "--format", "adr", "--input", f], { cwd: r.dir });
  assert.equal(adr.code, 0);
  assert.ok(existsSync(join(r.dir, "docs", "adr", "0001-feat-webhook-order-sync.md")));
  const bad = join(mkdtempSync(join(tmpdir(), "sc-in-")), "bad.json");
  writeFileSync(bad, JSON.stringify({ nope: true }));
  assert.equal(runCli(["export", "--input", bad], { cwd: r.dir }).code, 1);
  assert.equal(runCli(["export"], { cwd: r.dir }).code, 1);
});
test("install/uninstall: claude-code and git, planned agents are polite no-ops", () => {
  makeTempHome();
  const r = makeTempRepo();
  const cursor = runCli(["install", "--agent", "cursor"], { cwd: r.dir });
  assert.equal(cursor.code, 0);
  assert.match(cursor.stdout, /cursor/);
  const inst = runCli(["install", "--agent", "all", "--lang", "tr"], { cwd: r.dir });
  assert.equal(inst.code, 0);
  assert.ok(existsSync(join(r.dir, ".git", "hooks", "post-commit")));
  assert.ok(existsSync(join(process.env.STAFFCHECK_CLAUDE_HOME, ".claude", "settings.json")));
  assert.match(runCli(["install", "--agent", "all"], { cwd: r.dir }).stdout, /./);
  const un = runCli(["uninstall", "--agent", "all"], { cwd: r.dir });
  assert.equal(un.code, 0);
  assert.ok(!existsSync(join(r.dir, ".git", "hooks", "post-commit")));
  assert.ok(existsSync(process.env.STAFFCHECK_HOME));
  runCli(["uninstall", "--agent", "all", "--purge-data"], { cwd: r.dir });
  assert.ok(!existsSync(process.env.STAFFCHECK_HOME));
});
test("install refuses unparseable claude settings with exit 1", () => {
  makeTempHome();
  const r = makeTempRepo();
  const dir = join(process.env.STAFFCHECK_CLAUDE_HOME, ".claude");
  runCli(["install", "--agent", "claude-code"], { cwd: r.dir });
  writeFileSync(join(dir, "settings.json"), "{ nope");
  const res = runCli(["install", "--agent", "claude-code"], { cwd: r.dir });
  assert.equal(res.code, 1);
  assert.equal(readFileSync(join(dir, "settings.json"), "utf8"), "{ nope");
});

test("mark-done stores the full sha (review #10)", () => {
  makeTempHome();
  const r = makeTempRepo({ "a.js": "const a = 1;\n" });
  runCli(["mark-done"], { cwd: r.dir });
  const sha = r.git("rev-parse", "HEAD");
  const st = JSON.parse(readFileSync(join(projectDir(r.dir), "state.json"), "utf8"));
  assert.equal(st.branches.main.last_checkin_sha, sha);
});

test("export html defaults into the project dir, not cwd (review #12)", () => {
  makeTempHome();
  const r = makeTempRepo();
  runCli(["init"], { cwd: r.dir });
  const f = join(mkdtempSync(join(tmpdir(), "sc-in-")), "c.json");
  writeFileSync(f, JSON.stringify(SAMPLE));
  const res = runCli(["export", "--format", "html", "--input", f], { cwd: r.dir });
  assert.equal(res.code, 0);
  assert.ok(existsSync(join(projectDir(r.dir), "reports", "staffcheck-brief.html")));
  assert.ok(!existsSync(join(r.dir, "staffcheck-brief.html")));
});

test("install refuses ephemeral npx/dlx cache paths so hooks never silently break", () => {
  makeTempHome();
  const r = makeTempRepo();
  for (const badBin of ["/home/u/.npm/_npx/abc123/node_modules/staffcheck/bin/staffcheck.mjs", "C:\\Users\\u\\AppData\\Local\\pnpm\\dlx\\xyz\\bin\\staffcheck.mjs"]) {
    const res = runCli(["install", "--agent", "claude-code"], { cwd: r.dir, env: { STAFFCHECK_BIN: badBin } });
    assert.equal(res.code, 1, badBin);
    assert.match(res.stderr, /npm install -g staffcheck/);
    assert.ok(!existsSync(join(process.env.STAFFCHECK_CLAUDE_HOME, ".claude", "settings.json")));
  }
});

test("export html/pdf without --out hints how to put it in the repo", () => {
  makeTempHome();
  const r = makeTempRepo();
  runCli(["init"], { cwd: r.dir });
  const f = join(mkdtempSync(join(tmpdir(), "sc-in-")), "c.json");
  writeFileSync(f, JSON.stringify(SAMPLE));
  const def = runCli(["export", "--format", "html", "--input", f], { cwd: r.dir });
  assert.match(def.stdout, /--out/);
  const explicit = runCli(["export", "--format", "html", "--input", f, "--out", join(r.dir, "b.html")], { cwd: r.dir });
  assert.ok(!/--out/.test(explicit.stdout));
});
