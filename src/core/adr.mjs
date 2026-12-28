import { join } from "node:path";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { t } from "../i18n/index.mjs";
import { repoRoot } from "./paths.mjs";
import { computeCoverage } from "./reporter.mjs";

const loc = (r) => (r.file ? `${r.file}${r.line !== undefined && r.line !== "" ? `:${r.line}` : ""}` : "");
const ctx = (result) => {
  const cov = computeCoverage(result);
  return {
    repo: result.meta.repo, branch: result.meta.branch, from: result.meta.from_sha, to: result.meta.to_sha,
    before: cov.before, after: cov.after, beforeCount: cov.beforeCount, afterCount: cov.afterCount, total: cov.total,
  };
};

export function renderMarkdown(result, lang) {
  const L = (k, v) => t(k, v, lang);
  const cov = computeCoverage(result);
  const out = [`## ${L("report.title")}`, "", `**${result.meta.repo}** · \`${result.meta.branch}\` · ${result.meta.date ?? ""}`, "", L("md.coverage", cov), ""];
  out.push(`### ${L("report.table_a")}`, "");
  out.push(...(result.decisions.length ? result.decisions.map((d) => `- **${d.title}**: ${L(`report.verdict.${d.verdict}`)}${d.rationale ? ` — ${d.rationale}` : ""}`) : [`- ${L("report.none")}`]), "");
  out.push(`### ${L("report.table_b")}`, "");
  out.push(...(result.silent_reviews.length ? result.silent_reviews.map((s) => `- **${s.title}** (\`${loc(s)}\`, ${L(`report.risk.${s.risk}`)}): ${L(`report.verdict.${s.verdict}`)}${s.note ? ` — ${s.note}` : ""}`) : [`- ${L("report.none")}`]), "");
  out.push(`### ${L("report.kpi.blockers")}`, "");
  out.push(...(result.blockers?.length ? result.blockers.map((b) => `- ${loc(b) ? `\`${loc(b)}\`: ` : ""}${b.summary}`) : [`- ${L("report.none")}`]), "");
  return out.join("\n");
}

export function renderAdr(result, lang, { number, slug }) {
  const L = (k, v) => t(k, v, lang);
  const num = String(number).padStart(4, "0");
  const title = String(slug).replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
  const decided = [
    ...result.decisions.map((d) => `- **${d.title}**${d.rationale ? `: ${d.rationale}` : ""}`),
    ...result.silent_reviews.filter((s) => s.verdict !== "revise").map((s) => `- **${s.title}** (\`${loc(s)}\`)`),
  ];
  const consequences = result.silent_reviews.filter((s) => s.verdict === "revise").map((s) => `- \`${loc(s)}\` (${L(`report.risk.${s.risk}`)}): ${s.title}${s.note ? ` — ${s.note}` : ""}`);
  const follow = (result.blockers ?? []).map((b) => `- [ ] ${loc(b) ? `\`${loc(b)}\`: ` : ""}${b.summary}`);
  const none = [`- ${L("report.none")}`];
  return [
    `# ADR-${num}: ${title}`, "",
    `${L("adr.status")} · ${result.meta.date ?? ""}`, "",
    `## ${L("adr.context")}`, "", L("adr.context_body", ctx(result)), "",
    `## ${L("adr.decision")}`, "", ...(decided.length ? decided : none), "",
    `## ${L("adr.consequences")}`, "", ...(consequences.length ? consequences : none), "",
    `## ${L("adr.follow_ups")}`, "", ...(follow.length ? follow : none), "",
  ].join("\n");
}

const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "decision";

export function writeAdr(cwd, result, lang, slug) {
  const root = repoRoot(cwd) ?? cwd;
  const dir = join(root, "docs", "adr");
  mkdirSync(dir, { recursive: true });
  let max = 0;
  for (const f of readdirSync(dir)) {
    const m = f.match(/^(\d{4})-/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  const s = slugify(slug ?? result.meta.branch);
  const file = join(dir, `${String(max + 1).padStart(4, "0")}-${s}.md`);
  writeFileSync(file, renderAdr(result, lang, { number: max + 1, slug: s }));
  return file;
}
