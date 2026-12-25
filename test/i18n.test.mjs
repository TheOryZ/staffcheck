import { test } from "node:test";
import assert from "node:assert/strict";
import en from "../src/i18n/en.mjs";
import tr from "../src/i18n/tr.mjs";
import { t, availableLangs } from "../src/i18n/index.mjs";

test("en and tr have identical keys", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
});
test("no empty strings", () => {
  for (const d of [en, tr]) for (const [k, v] of Object.entries(d)) assert.ok(v.trim().length, k);
});
test("interpolation and fallback", () => {
  assert.equal(t("cli.version", { v: "1" }, "tr").includes("1"), true);
  assert.equal(t("no.such.key"), "no.such.key");
  assert.deepEqual(availableLangs, ["en", "tr"]);
});
test("placeholders match between locales", () => {
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(en)) assert.equal(ph(en[k]), ph(tr[k]), k);
});
