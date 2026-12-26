import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreHunk, isExcluded } from "../src/core/risk.mjs";

const p = (...l) => l.map((x) => "+" + x).join("\n");

test("categories", () => {
  assert.equal(scoreHunk("a.js", p("jwt.verify(token)")).category, "security");
  assert.equal(scoreHunk("m.sql", p("CREATE INDEX ix ON t(a)")).category, "data");
  assert.equal(scoreHunk("a.js", p("catch (e) {}", "timeout: 30000")).category, "resilience");
  assert.equal(scoreHunk("package.json", p('"left-pad": "^1.0.0"')).category, "dependency");
  assert.equal(scoreHunk("a.js", p("function add(a, b) { return a + b }")).category, "business");
});
test("security outranks resilience", () => {
  const both = scoreHunk("a.js", p("jwt.verify(t)", "catch (e) {}"));
  const res = scoreHunk("a.js", p("catch (e) {}"));
  assert.equal(both.category, "security");
  assert.ok(both.score > res.score);
  assert.ok(both.signals.includes("jwt"));
});
test("only changed lines count, not context", () => {
  assert.equal(scoreHunk("a.js", " jwt.verify(t)\n+const x = 1").category, "business");
});
test("exclusions", () => {
  assert.equal(isExcluded("package-lock.json", "", false), "lockfile");
  assert.equal(isExcluded("sub/yarn.lock", "", false), "lockfile");
  assert.equal(isExcluded("pnpm-lock.yaml", "", false), "lockfile");
  assert.equal(isExcluded("a/__snapshots__/x.snap", "", false), "generated");
  assert.equal(isExcluded("dist/app.min.js", "", false), "minified");
  assert.equal(isExcluded("logo.png", "", true), "binary");
  assert.equal(isExcluded("src/a.js", "diff --git a/src/a.js b/src/a.js\n", false, { insertions: 0, deletions: 0 }), "whitespace_only");
  assert.equal(isExcluded("src/a.js", p("x"), false, { insertions: 1, deletions: 0 }), null);
});

test("env files are excluded as env_file (review #6b)", () => {
  assert.equal(isExcluded(".env", "", false), "env_file");
  assert.equal(isExcluded("cfg/.env.development", "", false), "env_file");
  assert.equal(isExcluded("src/env.ts", p("x"), false, { insertions: 1, deletions: 0 }), null);
});

test("keywords respect a right boundary (review #11)", () => {
  assert.equal(scoreHunk("a.js", p("const author = book.author;")).category, "business");
  assert.equal(scoreHunk("a.js", p("const x = locale.format(d);")).category, "business");
  assert.equal(scoreHunk("a.js", p("await authz.check(user)")).category, "security");
  assert.equal(scoreHunk("a.js", p("lock.acquire()")).category, "data");
  assert.equal(scoreHunk("a.js", p("if (!authenticated) deny()")).category, "security");
});

test("documentation files are excluded from triage", () => {
  for (const p of ["README.md", "docs/adr/0001-jwt.md", "guide.mdx", "docs/index.rst", "notes.adoc"]) assert.equal(isExcluded(p, "+jwt token", false, null), "documentation", p);
  assert.equal(isExcluded("requirements.txt", "+x", false, null), null);
  assert.equal(isExcluded("src/auth.js", "+x", false, null), null);
});
