import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync, utimesSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { makeTempHome, runCli } from "./helpers.mjs";
import { projectDir } from "../src/core/paths.mjs";
import { SAMPLE } from "./sample-checkin.mjs";

// A parent directory (not a repo) holding several repos, like source/repos.
function makeParent(names) {
  const parent = mkdtempSync(join(tmpdir(), "sc-parent-"));
  const repos = {};
  for (const n of names) {
    const dir = join(parent, n);
    mkdirSync(dir);
    const git = (...a) => execFileSync("git", a, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
    git("init", "-q", "-b", "main");
    git("config", "user.email", "t@example.com");
    git("config", "user.name", "T");
    git("config", "commit.gpgsign", "false");
    writeFileSync(join(dir, "README.md"), "x\n");
    git("add", "-A");
    git("commit", "-q", "-m", "init");
    repos[n] = dir;
  }
  return { parent, repos };
}
const logEv = (parent, event, payload) =>
  runCli(["log", "--adapter", "claude-code", "--event", event], { cwd: parent, stdin: JSON.stringify({ session_id: "S1", cwd: parent, ...payload }) });
const touch = (parent, file) => logEv(parent, "tool-use", { tool_name: "Write", tool_input: { file_path: file, content: "SECRET" } });
const eventsOf = (dir) => {
  const d = projectDir(dir);
  if (!d || !existsSync(d)) return [];
  return readdirSync(d).filter((f) => f.startsWith("events-")).flatMap((f) => readFileSync(join(d, f), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));
};
const ask = (parent) => logEv(parent, "tool-use", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Cache?", options: [{ label: "Redis" }] }] }, tool_response: { answers: { "Cache?": "Redis" } } });

test("file_touch is attributed to the repo of the edited file, not the session cwd", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB"]);
  runCli(["init"], { cwd: repos.repoA });
  assert.equal(touch(parent, join(repos.repoA, "src", "x.js")).code, 0);
  const a = eventsOf(repos.repoA).filter((e) => e.type === "file_touch");
  assert.equal(a.length, 1);
  assert.equal(a[0].data.path, "src/x.js");
  assert.deepEqual(eventsOf(repos.repoB), []); // untracked repo records nothing
});

test("each tracked repo gets one synthesized session_start with its own HEAD", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB"]);
  runCli(["init"], { cwd: repos.repoA });
  runCli(["init"], { cwd: repos.repoB });
  touch(parent, join(repos.repoA, "a.js"));
  touch(parent, join(repos.repoB, "b.js"));
  touch(parent, join(repos.repoA, "a2.js"));
  for (const r of [repos.repoA, repos.repoB]) {
    const evs = eventsOf(r);
    const starts = evs.filter((e) => e.type === "session_start");
    assert.equal(starts.length, 1, r);
    assert.equal(starts[0].data.base_sha, execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: r, encoding: "utf8" }).trim());
  }
  assert.equal(eventsOf(repos.repoA).filter((e) => e.type === "file_touch").length, 2);
});

test("repo directories with spaces and new sub-directories resolve", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["my repo"]);
  runCli(["init"], { cwd: repos["my repo"] });
  touch(parent, join(repos["my repo"], "brand", "new", "dir", "f.js"));
  assert.equal(eventsOf(repos["my repo"]).filter((e) => e.type === "file_touch")[0].data.path, "brand/new/dir/f.js");
});

test("hitl events are session-level: they reach every repo the session touched", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB", "repoC"]);
  for (const n of ["repoA", "repoB", "repoC"]) runCli(["init"], { cwd: repos[n] });
  touch(parent, join(repos.repoB, "b.js"));
  touch(parent, join(repos.repoA, "a.js"));
  ask(parent);
  const collectOf = (r) => JSON.parse(runCli(["collect", "--since", "1d"], { cwd: r }).stdout);
  assert.equal(collectOf(repos.repoA).hitl_events.length, 1);
  assert.equal(collectOf(repos.repoB).hitl_events.length, 1);
  assert.equal(collectOf(repos.repoC).hitl_events.length, 0); // not touched in this session
});

test("when the cwd repo is tracked its own hitl events are not duplicated", () => {
  makeTempHome();
  const { repos } = makeParent(["repoA", "repoB"]);
  runCli(["init"], { cwd: repos.repoA });
  runCli(["init"], { cwd: repos.repoB });
  const inA = (event, payload) => runCli(["log", "--adapter", "claude-code", "--event", event], { cwd: repos.repoA, stdin: JSON.stringify({ session_id: "S2", cwd: repos.repoA, ...payload }) });
  inA("session-start", {});
  inA("tool-use", { tool_name: "Write", tool_input: { file_path: join(repos.repoB, "b.js") } });
  inA("tool-use", { tool_name: "AskUserQuestion", tool_input: { questions: [{ question: "Q?", options: [] }] }, tool_response: { answers: { "Q?": "yes" } } });
  const c = (r) => JSON.parse(runCli(["collect", "--since", "1d"], { cwd: r }).stdout).hitl_events.length;
  assert.equal(c(repos.repoA), 1);
  assert.equal(c(repos.repoB), 1);
});

test("a session that never touched a tracked repo stores nothing", () => {
  const home = makeTempHome();
  const { parent } = makeParent(["repoA"]);
  ask(parent);
  assert.ok(!existsSync(join(home, "sessions")));
});

test("collect --repo works from a parent; without it the parent prints a hint", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB"]);
  runCli(["init"], { cwd: repos.repoA });
  const viaFlag = runCli(["collect", "--since", "1d", "--repo", repos.repoA], { cwd: parent });
  assert.equal(viaFlag.code, 0);
  assert.equal(JSON.parse(viaFlag.stdout).meta.repo, "repoA");
  const bare = runCli(["collect"], { cwd: parent });
  assert.equal(bare.code, 0);
  assert.doesNotThrow(() => JSON.parse(bare.stdout));
  assert.match(bare.stderr, /repoA/);
  assert.ok(!/repoB/.test(bare.stderr)); // only tracked repos are listed
  assert.match(bare.stderr, /--repo/);
});

test("install --recursive adds the git hook to every repo below the cwd", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB"]);
  const r = runCli(["install", "--agent", "git", "--recursive"], { cwd: parent });
  assert.equal(r.code, 0, r.stderr);
  for (const n of ["repoA", "repoB"]) assert.match(readFileSync(join(repos[n], ".git", "hooks", "post-commit"), "utf8"), /generic-git/);
});

test("init --recursive enables tracking for every repo below the cwd", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA", "repoB"]);
  const r = runCli(["init", "--recursive"], { cwd: parent });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /repoA/);
  assert.match(r.stdout, /repoB/);
  // tracking is now on for both: a touch is recorded
  touch(parent, join(repos.repoB, "b.js"));
  assert.equal(eventsOf(repos.repoB).filter((e) => e.type === "file_touch").length, 1);
  // a folder with no repos below is an error, not silence
  assert.equal(runCli(["init", "--recursive"], { cwd: mkdtempSync(join(tmpdir(), "sc-empty-")) }).code, 1);
  // without the flag a non-repo cwd is still refused
  assert.equal(runCli(["init"], { cwd: parent }).code, 1);
});

test("collect prunes session files older than 30 days and nothing else", () => {
  const home = makeTempHome();
  const { repos } = makeParent(["repoA"]);
  runCli(["init"], { cwd: repos.repoA });
  const dir = join(home, "sessions");
  mkdirSync(dir, { recursive: true });
  const old = new Date(Date.now() - 40 * 86400e3);
  for (const f of ["OLD.json", "OLD.jsonl", "NEW.json", "NEW.jsonl", "notes.txt"]) writeFileSync(join(dir, f), "{}");
  for (const f of ["OLD.json", "OLD.jsonl", "notes.txt"]) utimesSync(join(dir, f), old, old);
  assert.equal(runCli(["collect"], { cwd: repos.repoA }).code, 0);
  assert.deepEqual(readdirSync(dir).sort(), ["NEW.json", "NEW.jsonl", "notes.txt"]);
});

test("a file reached through a symlinked path is still stored repo-relative (macOS /var -> /private/var)", () => {
  makeTempHome();
  const { repos } = makeParent(["repoA"]);
  runCli(["init"], { cwd: repos.repoA });
  const holder = mkdtempSync(join(tmpdir(), "sc-link-"));
  const link = join(holder, "alias");
  symlinkSync(repos.repoA, link, "junction");
  runCli(["log", "--adapter", "claude-code", "--event", "tool-use"], { cwd: link, stdin: JSON.stringify({ session_id: "L", cwd: link, tool_name: "Write", tool_input: { file_path: join(link, "src", "a.js") } }) });
  assert.equal(eventsOf(repos.repoA).filter((e) => e.type === "file_touch")[0]?.data.path, "src/a.js");
});

test("mark-done and export support --repo from a parent folder, and collect hints nested repos", () => {
  makeTempHome();
  const { parent, repos } = makeParent(["repoA"]);
  const nested = join(parent, "group", "deep", "repoNested");
  mkdirSync(nested, { recursive: true });
  execFileSync("git", ["init", "-q", "-b", "main", nested]);
  execFileSync("git", ["-C", nested, "config", "user.email", "t@example.com"]);
  execFileSync("git", ["-C", nested, "config", "user.name", "T"]);
  execFileSync("git", ["-C", nested, "config", "commit.gpgsign", "false"]);
  writeFileSync(join(nested, "a.js"), "export const x = 1;\n");
  execFileSync("git", ["-C", nested, "add", "-A"]);
  execFileSync("git", ["-C", nested, "commit", "-q", "-m", "init"]);

  assert.equal(runCli(["init", "--root", parent], { cwd: parent }).code, 0);
  const hint = runCli(["collect"], { cwd: parent });
  assert.match(hint.stderr, /repoNested/);

  assert.equal(runCli(["mark-done", "--repo", repos.repoA], { cwd: parent }).code, 0);
  const st = JSON.parse(readFileSync(join(projectDir(repos.repoA), "state.json"), "utf8"));
  assert.ok(st.branches.main.last_checkin_sha);

  const input = join(parent, "checkin.json");
  writeFileSync(input, JSON.stringify(SAMPLE));
  assert.equal(runCli(["export", "--format", "adr", "--input", input, "--repo", repos.repoA], { cwd: parent }).code, 0);
  assert.ok(existsSync(join(repos.repoA, "docs", "adr", "0001-feat-webhook-order-sync.md")));
  assert.equal(runCli(["export", "--format", "html", "--input", input, "--repo", repos.repoA], { cwd: parent }).code, 0);
  assert.ok(existsSync(join(projectDir(repos.repoA), "reports", "staffcheck-brief.html")));
});
