import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, truncate, clean, cleanDeep, isEnvPath } from "../src/core/sanitize.mjs";

test("redacts bearer tokens", () => {
  assert.match(redact("Authorization: Bearer abc.def.ghi"), /Bearer \[REDACTED\]/);
});
test("redacts api key assignments", () => {
  assert.ok(!redact("OPENAI_API_KEY=sk-live123456789012345").includes("sk-live"));
});
test("redacts github tokens", () => {
  assert.equal(redact("ghp_" + "a".repeat(36)), "[REDACTED]");
});
test("redacts password pairs", () => {
  assert.ok(!redact("password: hunter2").includes("hunter2"));
});
test("redacts PEM blocks", () => {
  assert.ok(!redact("-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----").includes("abc"));
});
test("clean truncates to ~200", () => {
  assert.ok(clean("x".repeat(500)).length <= 201);
  assert.equal(truncate("short"), "short");
});
test("cleanDeep drops body keys and cleans strings", () => {
  const out = cleanDeep({ path: "a.js", content: "SECRET", nested: [{ q: "Bearer tok123" }] });
  assert.ok(!("content" in out));
  assert.ok(!JSON.stringify(out).includes("tok123"));
  assert.equal(out.path, "a.js");
});
test("isEnvPath", () => {
  assert.equal(isEnvPath(".env.local"), true);
  assert.equal(isEnvPath("cfg/.env"), true);
  assert.equal(isEnvPath("src/env.ts"), false);
});

test("comparisons and arrows are not redacted (review #9)", () => {
  for (const s of ["token === expected", "if (password == null)", "token !== other", "secret => run(secret)"]) assert.equal(redact(s), s);
  for (const s of ["token=abc123", 'password: "x y"', "API_KEY=sk_live"]) assert.ok(redact(s).includes("[REDACTED]"), s);
});
