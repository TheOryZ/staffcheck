import { test } from "node:test";
import assert from "node:assert/strict";
import { runCli } from "./helpers.mjs";

test("--version prints 0.1.0", () => {
  const r = runCli(["--version"]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "0.1.0");
});
test("unknown command exits 1 with stderr", () => {
  const r = runCli(["nope"]);
  assert.equal(r.code, 1);
  assert.ok(r.stderr.length > 0);
});
test("no args prints usage", () => {
  const r = runCli([]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /staffcheck/);
});

import { COMMAND_NAMES } from "../src/cli.mjs";
import { COMMAND_USAGE } from "../src/help.mjs";
import en from "../src/i18n/en.mjs";

test("help lists every command with a one-line description", () => {
  makeTempHome(); // never read the real saved language
  for (const args of [["help"], ["--help"], []]) {
    const r = runCli(args);
    assert.equal(r.code, 0);
    for (const c of COMMAND_NAMES) {
      const line = r.stdout.split("\n").find((l) => l.trim().startsWith(c + " ") || l.trim() === c);
      assert.ok(line, `${c} missing in ${args.join(" ") || "(no args)"}`);
      assert.ok(line.trim().length > c.length + 5, `${c} has no description`);
    }
    assert.match(r.stdout, /help <command>/);
  }
});

test("every command has a description, usage lines and a help entry (guards drift)", () => {
  for (const c of COMMAND_NAMES) {
    assert.ok(en[`help.cmd.${c}`], `help.cmd.${c}`);
    assert.ok(Array.isArray(COMMAND_USAGE[c]) && COMMAND_USAGE[c].length > 0, `usage ${c}`);
  }
});

test("help <command> and <command> --help show that command's usage", () => {
  makeTempHome(); // never read the real saved language
  for (const args of [["help", "init"], ["init", "--help"]]) {
    const r = runCli(args);
    assert.equal(r.code, 0);
    assert.match(r.stdout, /staffcheck init --root \[dir\]/);
    assert.ok(!r.stdout.includes("mark-done"), "only the one command");
  }
  assert.match(runCli(["help", "collect"]).stdout, /--weekly/);
});

test("help for an unknown command fails; Turkish help is translated", () => {
  makeTempHome(); // never read the real saved language
  const bad = runCli(["help", "nope"]);
  assert.equal(bad.code, 1);
  assert.ok(bad.stderr.length > 0);
  const tr = runCli(["help", "--lang", "tr"]);
  assert.equal(tr.code, 0);
  assert.match(tr.stdout, /Komutlar|Kullanım/);
  assert.notEqual(tr.stdout, runCli(["help"]).stdout);
});

test("--version still prints only the version", () => {
  assert.match(runCli(["--version"]).stdout.trim(), /^\d+\.\d+\.\d+/);
});

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTempHome } from "./helpers.mjs";

test("help follows the saved language; an explicit --lang still wins", () => {
  const home = makeTempHome();
  writeFileSync(join(home, "config.json"), JSON.stringify({ mode: "opt-in", lang: "tr" }));
  const saved = runCli(["help"]);
  assert.match(saved.stdout, /Komutlar:/);
  assert.match(runCli(["help", "init"]).stdout, /Kullanım:/);
  assert.match(runCli(["init", "--help"]).stdout, /Kullanım:/);
  assert.match(runCli(["help", "--lang", "en"]).stdout, /Commands:/);
  assert.match(runCli(["help", "nope"]).stderr, /Bilinmeyen komut/);
  assert.match(runCli(["nope"]).stderr, /Bilinmeyen komut/);
});
