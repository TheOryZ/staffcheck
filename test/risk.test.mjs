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

test("expanded lockfiles and infra/dependency files are recognised", () => {
  for (const f of ["Cargo.lock", "poetry.lock", "uv.lock", "go.sum", "Gemfile.lock", "composer.lock", "bun.lock", "bun.lockb", "packages.lock.json", "flake.lock"]) {
    assert.equal(isExcluded(f, "+x", false, null), "lockfile", f);
  }
  for (const f of ["requirements.txt", "docker-compose.yml", ".github/workflows/ci.yml", "infra/main.tf", "pom.xml", "build.gradle.kts", "Dockerfile.prod"]) {
    assert.equal(scoreHunk(f, p("foo = bar")).category, "dependency", f);
  }
});

test("common non-risk uses of index and rate do not false-positive", () => {
  assert.equal(scoreHunk("src/app.js", p('import x from "./index.js";', "for (let index = 0; index < arr.length; index++) {}")).category, "business");
  assert.equal(scoreHunk("src/ui.css", p("z-index: 10;")).category, "business");
  assert.equal(scoreHunk("src/billing.js", p("const tax_rate = 0.2;", "const frameRate = 60;")).category, "business");
  assert.equal(scoreHunk("db/m.sql", p("CREATE UNIQUE INDEX idx_email ON users(email);")).category, "data");
  assert.equal(scoreHunk("prisma/schema.prisma", p("@@index([userId])")).category, "data");
  assert.equal(scoreHunk("src/http.js", p("const limiter = rateLimit({ max: 100 });")).category, "resilience");
  assert.equal(scoreHunk("src/oauth.js", p("const client = new OAuthClient();")).category, "security");
});
