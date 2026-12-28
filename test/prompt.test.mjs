import { test } from "node:test";
import assert from "node:assert/strict";
import { t } from "../src/i18n/index.mjs";
import { buildStaffPrompt } from "../src/prompts/staff-engineer.mjs";

for (const lang of ["en", "tr"]) {
  test(`staff prompt (${lang}) carries the required rules`, () => {
    const p = buildStaffPrompt(lang, { format: "skill" });
    for (const needle of ["staffcheck collect", "mark-done", "[Approve]", "[Revise]", "[Explain]", "D)", "needs_priming", "export", "4", "total_candidates", "understood|clarified", "approve|revise|explain", "high|medium|low"]) assert.ok(p.includes(needle), needle);
    assert.ok(p.startsWith("---\nname: staffcheck"));
    // The persona line may *quote* exam phrases as forbidden; nothing else may use them.
    const rest = p.split("\n").filter((l) => !l.startsWith(t("prompt.persona", {}, lang))).join("\n");
    assert.ok(!/Wrong answer|Yanlış cevap|You lost points/i.test(rest));
  });
}
test("languages differ and rule format differs from skill", () => {
  assert.notEqual(buildStaffPrompt("en", { format: "skill" }), buildStaffPrompt("tr", { format: "skill" }));
  assert.ok(!buildStaffPrompt("en", { format: "rule" }).startsWith("---\nname: staffcheck"));
});
