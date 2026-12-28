import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { validateCheckin, computeCoverage, renderHtml, findBrowser, exportPdf } from "../src/core/reporter.mjs";
import { SAMPLE } from "./sample-checkin.mjs";

test("validateCheckin accepts the sample and rejects broken input", () => {
  assert.deepEqual(validateCheckin(SAMPLE), { ok: true, errors: [] });
  assert.deepEqual(validateCheckin({ ...SAMPLE, coverage: undefined }), { ok: true, errors: [] });
  assert.equal(validateCheckin(null).ok, false);
  assert.ok(validateCheckin({ ...SAMPLE, meta: undefined }).errors.includes("meta"));
  assert.ok(validateCheckin({ ...SAMPLE, silent_reviews: "x" }).errors.includes("silent_reviews"));
  assert.ok(validateCheckin({ ...SAMPLE, coverage: "bad" }).errors.includes("coverage"));
  assert.ok(validateCheckin({ ...SAMPLE, coverage: { total_candidates: -1 } }).errors.includes("coverage"));
});
test("validateCheckin enforces nested fields and enum values", () => {
  const badDec = { ...SAMPLE, decisions: [{ id: "h1", title: "Cache", verdict: "approved" }] };
  assert.ok(validateCheckin(badDec).errors.includes("decisions[0].verdict"));
  const badSilent = { ...SAMPLE, silent_reviews: [{ id: "s1", title: "Timeout", file: "a.js", line: 7, risk: "critical", verdict: "approved" }] };
  const sErrs = validateCheckin(badSilent).errors;
  assert.ok(sErrs.includes("silent_reviews[0].risk"));
  assert.ok(sErrs.includes("silent_reviews[0].verdict"));
  const badExcl = { ...SAMPLE, excluded: [{ reason: "mystery", count: -2 }] };
  const eErrs = validateCheckin(badExcl).errors;
  assert.ok(eErrs.includes("excluded[0].reason"));
  assert.ok(eErrs.includes("excluded[0].count"));
});
test("computeCoverage derives counts and percentages deterministically from verdicts", () => {
  // SAMPLE: 1 understood + 1 clarified decision, 1 approve + 1 revise silent review -> 1/4 (25%) -> 3/4 (75%).
  assert.deepEqual(computeCoverage(SAMPLE), { beforeCount: 1, afterCount: 3, reviewed: 4, total: 4, before: 25, after: 75 });
  // When more candidates existed in collect than were reviewed in the 3-minute cap, total_candidates is the denominator.
  const partial = computeCoverage({ ...SAMPLE, coverage: { total_candidates: 8 } });
  assert.deepEqual(partial, { beforeCount: 1, afterCount: 3, reviewed: 4, total: 8, before: 13, after: 38 });
  // Empty check-in does not divide by zero.
  assert.deepEqual(computeCoverage({ decisions: [], silent_reviews: [] }), { beforeCount: 0, afterCount: 0, reviewed: 0, total: 0, before: 100, after: 100 });
});
test("renderHtml is standalone, A4, print-ready, escaped and localized", () => {
  const html = renderHtml(SAMPLE, "en");
  assert.ok(html.startsWith("<!doctype html>"));
  assert.match(html, /@page\s*{[^}]*A4/);
  assert.match(html, /@media print/);
  assert.ok(!/<script/i.test(html));
  assert.ok(!/<link[^>]+href=/i.test(html));
  assert.match(html, /Engineering Ownership Brief/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /75%/);
  assert.match(html, /1\/4 \(25%\)/);
  assert.match(html, /3\/4 \(75%\)/);
  assert.match(renderHtml(SAMPLE, "tr"), /Mühendislik Sahiplik Özeti/);
});
test("no browser: findBrowser null and exportPdf falls back to HTML with a hint", () => {
  const none = { PATH: "", STAFFCHECK_MAC_APPS: mkdtempSync(join(tmpdir(), "sc-noapps-")) };
  assert.equal(findBrowser(none), null);
  const out = join(mkdtempSync(join(tmpdir(), "sc-out-")), "brief.pdf");
  const r = exportPdf(SAMPLE, "en", out, none);
  assert.equal(r.pdf, false);
  assert.ok(existsSync(r.html));
  assert.match(r.hint, /print|PDF/i);
  assert.ok(!existsSync(out));
});
test("a browser from STAFFCHECK_BROWSER produces the PDF", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-fake-"));
  const fake = join(dir, "fake-browser.mjs");
  writeFileSync(fake, `import {writeFileSync} from "node:fs";
const a = process.argv.find((x) => x.startsWith("--print-to-pdf="));
writeFileSync(a.slice("--print-to-pdf=".length), "%PDF-fake");`);
  const out = join(dir, "brief.pdf");
  const r = exportPdf(SAMPLE, "en", out, { PATH: "", STAFFCHECK_BROWSER: fake });
  assert.equal(r.pdf, true);
  assert.equal(readFileSync(out, "utf8"), "%PDF-fake");
});

test("a failing browser never counts a stale PDF as success (review #12)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-stale-"));
  const fake = join(dir, "bad-browser.mjs");
  writeFileSync(fake, "process.exit(1);");
  const out = join(dir, "brief.pdf");
  writeFileSync(out, "%PDF-stale");
  const r = exportPdf(SAMPLE, "en", out, { PATH: "", STAFFCHECK_BROWSER: fake });
  assert.equal(r.pdf, false);
  assert.ok(existsSync(r.html));
});
test("successful PDF export removes the intermediate html (review #12)", () => {
  const dir = mkdtempSync(join(tmpdir(), "sc-clean-"));
  const fake = join(dir, "fake-browser.mjs");
  writeFileSync(fake, `import {writeFileSync} from "node:fs";
const a = process.argv.find((x) => x.startsWith("--print-to-pdf="));
writeFileSync(a.slice("--print-to-pdf=".length), "%PDF-fake");`);
  const out = join(dir, "brief.pdf");
  assert.equal(exportPdf(SAMPLE, "en", out, { PATH: "", STAFFCHECK_BROWSER: fake }).pdf, true);
  assert.ok(!existsSync(join(dir, "brief.html")));
});

test("validateCheckin rejects non-object array elements with their index (review #15)", () => {
  assert.ok(validateCheckin({ ...SAMPLE, decisions: [null] }).errors.includes("decisions[0]"));
  assert.ok(validateCheckin({ ...SAMPLE, silent_reviews: [SAMPLE.silent_reviews[0], "x"] }).errors.includes("silent_reviews[1]"));
  assert.ok(validateCheckin({ ...SAMPLE, blockers: [1] }).errors.includes("blockers[0]"));
  assert.ok(validateCheckin({ ...SAMPLE, excluded: [[]] }).errors.includes("excluded[0]"));
  assert.equal(validateCheckin(SAMPLE).ok, true);
});
