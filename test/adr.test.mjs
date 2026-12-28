import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { makeTempRepo } from "./helpers.mjs";
import { renderAdr, writeAdr, renderMarkdown } from "../src/core/adr.mjs";
import { SAMPLE } from "./sample-checkin.mjs";

test("writeAdr numbers sequentially inside docs/adr", () => {
  const r = makeTempRepo();
  const a = writeAdr(r.dir, SAMPLE, "en", "webhook-sync");
  const b = writeAdr(r.dir, SAMPLE, "en", "webhook-sync");
  const dir = realpathSync(r.dir); // macOS tmp is a symlink
  assert.equal(a, join(dir, "docs", "adr", "0001-webhook-sync.md"));
  assert.equal(b, join(dir, "docs", "adr", "0002-webhook-sync.md"));
  assert.ok(existsSync(a));
  assert.match(readFileSync(a, "utf8"), /^# ADR-0001/);
});
test("renderAdr is localized", () => {
  const en = renderAdr(SAMPLE, "en", { number: 3, slug: "x" });
  const tr = renderAdr(SAMPLE, "tr", { number: 3, slug: "x" });
  assert.match(en, /Context/);
  assert.match(tr, /Bağlam/);
  assert.match(en, /In-memory cache/);
});
test("renderMarkdown lists decisions, reviews and blockers", () => {
  const md = renderMarkdown(SAMPLE, "en");
  assert.match(md, /Cache strategy/);
  assert.match(md, /src\/orders\.js:42/);
  assert.match(md, /1\/4 \(25%\).*3\/4 \(75%\)/);
});
