import { existsSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { t } from "../i18n/index.mjs";

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const DECISION_VERDICTS = ["understood", "clarified"];
export const SILENT_VERDICTS = ["approve", "revise", "explain"];
export const RISK_LEVELS = ["high", "medium", "low"];
export const EXCLUDED_REASONS = ["env_file", "lockfile", "documentation", "generated", "minified", "binary", "whitespace_only"];

const nonEmpty = (v) => typeof v === "string" && v.trim().length > 0;
const validLine = (v) => (typeof v === "number" && Number.isFinite(v)) || nonEmpty(v);

export function computeCoverage(result) {
  const decisions = Array.isArray(result?.decisions) ? result.decisions : [];
  const silent = Array.isArray(result?.silent_reviews) ? result.silent_reviews : [];
  const reviewed = decisions.length + silent.length;
  const total = Math.max(reviewed, Number.isInteger(result?.coverage?.total_candidates) ? result.coverage.total_candidates : 0);
  const beforeCount = decisions.filter((d) => d.verdict === "understood").length;
  const afterCount = decisions.length + silent.filter((s) => s.verdict !== "revise").length;
  const pct = (n) => (total === 0 ? 100 : Math.round((n / total) * 100));
  return { beforeCount, afterCount, reviewed, total, before: pct(beforeCount), after: pct(afterCount) };
}

export function validateCheckin(obj) {
  const errors = [];
  const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
  if (!isObj(obj)) return { ok: false, errors: ["root"] };
  if (!isObj(obj.meta) || !nonEmpty(obj.meta.repo) || !nonEmpty(obj.meta.branch)) errors.push("meta");
  if (!Array.isArray(obj.decisions)) errors.push("decisions");
  if (!Array.isArray(obj.silent_reviews)) errors.push("silent_reviews");
  if (obj.coverage !== undefined) {
    const c = obj.coverage;
    const okTotal = c?.total_candidates === undefined || (Number.isInteger(c.total_candidates) && c.total_candidates >= 0);
    const okBefore = c?.before === undefined || (typeof c.before === "number" && Number.isFinite(c.before) && c.before >= 0 && c.before <= 100);
    const okAfter = c?.after === undefined || (typeof c.after === "number" && Number.isFinite(c.after) && c.after >= 0 && c.after <= 100);
    if (!isObj(c) || !okTotal || !okBefore || !okAfter) errors.push("coverage");
  }
  if (obj.blockers !== undefined && !Array.isArray(obj.blockers)) errors.push("blockers");
  if (obj.excluded !== undefined && !Array.isArray(obj.excluded)) errors.push("excluded");

  if (Array.isArray(obj.decisions)) {
    obj.decisions.forEach((d, i) => {
      if (!isObj(d)) { errors.push(`decisions[${i}]`); return; }
      if (!nonEmpty(d.title)) errors.push(`decisions[${i}].title`);
      if (!DECISION_VERDICTS.includes(d.verdict)) errors.push(`decisions[${i}].verdict`);
    });
  }
  if (Array.isArray(obj.silent_reviews)) {
    obj.silent_reviews.forEach((s, i) => {
      if (!isObj(s)) { errors.push(`silent_reviews[${i}]`); return; }
      if (!nonEmpty(s.title)) errors.push(`silent_reviews[${i}].title`);
      if (!nonEmpty(s.file)) errors.push(`silent_reviews[${i}].file`);
      if (!validLine(s.line)) errors.push(`silent_reviews[${i}].line`);
      if (!RISK_LEVELS.includes(s.risk)) errors.push(`silent_reviews[${i}].risk`);
      if (!SILENT_VERDICTS.includes(s.verdict)) errors.push(`silent_reviews[${i}].verdict`);
    });
  }
  if (Array.isArray(obj.blockers)) {
    obj.blockers.forEach((b, i) => {
      if (!isObj(b)) { errors.push(`blockers[${i}]`); return; }
      if (!nonEmpty(b.summary)) errors.push(`blockers[${i}].summary`);
    });
  }
  if (Array.isArray(obj.excluded)) {
    obj.excluded.forEach((e, i) => {
      if (!isObj(e)) { errors.push(`excluded[${i}]`); return; }
      if (!EXCLUDED_REASONS.includes(e.reason)) errors.push(`excluded[${i}].reason`);
      if (typeof e.count !== "number" || !Number.isFinite(e.count) || e.count < 0) errors.push(`excluded[${i}].count`);
    });
  }
  return { ok: errors.length === 0, errors };
}

const CSS = `
:root{--ink:#1d2433;--mute:#667085;--line:#e4e7ec;--bg:#f7f8fa;--hi:#b42318;--mid:#b54708;--lo:#067647;--acc:#1849a9}
*{box-sizing:border-box}body{margin:0;font:10.5pt/1.45 -apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink);background:#fff}
.page{width:210mm;min-height:297mm;padding:14mm;margin:0 auto}
h1{font-size:19pt;margin:0 0 4mm}h2{font-size:12pt;margin:6mm 0 2mm;color:var(--acc)}
.strip{display:flex;flex-wrap:wrap;gap:4mm 8mm;color:var(--mute);font-size:9pt;border-bottom:1px solid var(--line);padding-bottom:3mm}
.strip b{color:var(--ink)}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:3mm;margin:5mm 0}
.kpi{border:1px solid var(--line);border-radius:3mm;padding:3mm;background:var(--bg)}.kpi .n{font-size:20pt;font-weight:700}.kpi .l{font-size:8.5pt;color:var(--mute)}
.bar{height:4mm;background:var(--line);border-radius:2mm;position:relative;overflow:hidden}.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:2mm}
.bar .b{background:#98a2b3}.bar .a{background:var(--acc);opacity:.85}.barlabels{display:flex;justify-content:space-between;font-size:8.5pt;color:var(--mute);margin-top:1mm}
table{width:100%;border-collapse:collapse;font-size:9pt}th,td{text-align:left;padding:1.6mm 2mm;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--mute);font-weight:600}
.badge{display:inline-block;padding:.3mm 2mm;border-radius:2mm;font-size:8pt;font-weight:600;color:#fff}.high{background:var(--hi)}.medium{background:var(--mid)}.low{background:var(--lo)}
.card{border:1px solid var(--line);border-left:1.2mm solid var(--hi);border-radius:2mm;padding:3mm;margin:0 0 3mm;break-inside:avoid}.card .t{font-weight:600}.card code{color:var(--mute)}
.audit li{font-size:9pt;margin:0 0 1mm}
@page{size:A4;margin:0}
@media print{.page{padding:12mm 14mm;min-height:auto;margin:0;break-after:page}.page:last-child{break-after:auto}body{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
@media screen{body{background:#eef0f4}.page{background:#fff;margin:6mm auto;box-shadow:0 1px 6px #0002}}
`;

export function renderHtml(result, lang = "en") {
  const L = (k, v) => t(k, v, lang);
  const badge = (r) => `<span class="badge ${esc(r)}">${esc(L(`report.risk.${r}`))}</span>`;
  const loc = (x) => (x.file ? `<code>${esc(x.file)}${x.line !== undefined && x.line !== "" ? ":" + esc(x.line) : ""}</code>` : "");
  const none = `<p>${esc(L("report.none"))}</p>`;
  const cov = computeCoverage(result);
  const flagged = result.silent_reviews.filter((s) => s.verdict === "revise" || (result.blockers ?? []).some((b) => b.id === s.id));
  const rowsA = result.decisions.map((d) => `<tr><td>${esc(d.title)}</td><td>${esc(L(`report.verdict.${d.verdict}`))}</td><td>${esc(d.rationale)}</td></tr>`).join("");
  const rowsB = result.silent_reviews.map((s) => `<tr><td>${esc(s.title)}</td><td>${loc(s)}</td><td>${badge(s.risk)}</td><td>${esc(L(`report.verdict.${s.verdict}`))}</td></tr>`).join("");
  const cards = flagged.map((s) => `<div class="card"><div class="t">${esc(s.title)} ${badge(s.risk)}</div>${loc(s)}<p>${esc(s.note)}</p></div>`).join("");
  const audit = (result.excluded ?? []).map((e) => `<li><b>${esc(L(`report.reason.${e.reason}`))}</b> · ${esc(L("report.files_count", { n: e.count }))}${e.paths?.length ? ` — ${esc(e.paths.join(", "))}` : ""}</li>`).join("");
  const m = result.meta;
  return `<!doctype html>
<html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(L("report.title"))} · ${esc(m.repo)}</title><style>${CSS}</style></head><body>
<section class="page">
<h1>${esc(L("report.title"))}</h1>
<div class="strip"><span>${esc(L("report.repo"))}: <b>${esc(m.repo)}</b></span><span>${esc(L("report.branch"))}: <b>${esc(m.branch)}</b></span><span>${esc(L("report.range"))}: <b>${esc(m.from_sha)}..${esc(m.to_sha)}</b></span><span>${esc(L("report.date"))}: <b>${esc(m.date)}</b></span></div>
<div class="kpis">
<div class="kpi"><div class="n">${result.decisions.length}</div><div class="l">${esc(L("report.kpi.decisions"))}</div></div>
<div class="kpi"><div class="n">${result.silent_reviews.length}</div><div class="l">${esc(L("report.kpi.silent"))}</div></div>
<div class="kpi"><div class="n">${(result.blockers ?? []).length}</div><div class="l">${esc(L("report.kpi.blockers"))}</div></div>
<div class="kpi"><div class="n">${cov.after}%</div><div class="l">${esc(L("report.kpi.coverage"))} (${cov.afterCount}/${cov.total})</div></div>
</div>
<div class="bar"><i class="a" style="width:${Math.max(0, Math.min(100, cov.after))}%"></i><i class="b" style="width:${Math.max(0, Math.min(100, cov.before))}%"></i></div>
<div class="barlabels"><span>${esc(L("report.coverage_before"))} ${cov.beforeCount}/${cov.total} (${cov.before}%)</span><span>${esc(L("report.coverage_after"))} ${cov.afterCount}/${cov.total} (${cov.after}%)</span></div>
<h2>${esc(L("report.table_a"))}</h2>
${rowsA ? `<table><tr><th>${esc(L("report.col.decision"))}</th><th>${esc(L("report.col.verdict"))}</th><th>${esc(L("report.col.rationale"))}</th></tr>${rowsA}</table>` : none}
<h2>${esc(L("report.table_b"))}</h2>
${rowsB ? `<table><tr><th>${esc(L("report.col.item"))}</th><th>${esc(L("report.col.file"))}</th><th>${esc(L("report.col.risk"))}</th><th>${esc(L("report.col.verdict"))}</th></tr>${rowsB}</table>` : none}
</section>
<section class="page">
<h2>${esc(L("report.section_c"))}</h2>
${cards || none}
<h2>${esc(L("report.section_d"))}</h2>
${audit ? `<ul class="audit">${audit}</ul>` : none}
</section></body></html>
`;
}

export function findBrowser(env = process.env) {
  const exists = (p) => p && existsSync(p);
  if (exists(env.STAFFCHECK_BROWSER)) return env.STAFFCHECK_BROWSER;
  const c = [];
  if (process.platform === "win32") {
    for (const base of [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]) {
      if (!base) continue;
      c.push(join(base, "Google", "Chrome", "Application", "chrome.exe"), join(base, "Microsoft", "Edge", "Application", "msedge.exe"), join(base, "Chromium", "Application", "chrome.exe"));
    }
  } else if (process.platform === "darwin") {
    const apps = env.STAFFCHECK_MAC_APPS ?? "/Applications";
    c.push(join(apps, "Google Chrome.app/Contents/MacOS/Google Chrome"), join(apps, "Microsoft Edge.app/Contents/MacOS/Microsoft Edge"), join(apps, "Chromium.app/Contents/MacOS/Chromium"));
  }
  for (const dir of String(env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const n of ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "msedge", "chrome"]) c.push(join(dir, n), join(dir, n + ".exe"));
  }
  return c.find(exists) ?? null;
}

export function exportPdf(result, lang, outPath, env = process.env) {
  const htmlPath = outPath.replace(/\.pdf$/i, "") + ".html";
  // A leftover PDF from an earlier run must never be mistaken for this run's output.
  try { rmSync(outPath, { force: true }); } catch {}
  writeFileSync(htmlPath, renderHtml(result, lang));
  const browser = findBrowser(env);
  if (!browser) return { pdf: false, html: htmlPath, hint: t("report.no_browser", { html: htmlPath }, lang) };
  const profile = mkdtempSync(join(tmpdir(), "staffcheck-chrome-"));
  const args = ["--headless=new", "--disable-gpu", "--no-pdf-header-footer", `--user-data-dir=${profile}`, `--print-to-pdf=${outPath}`, pathToFileURL(htmlPath).href];
  const script = /\.(mjs|js)$/i.test(browser);
  try {
    spawnSync(script ? process.execPath : browser, script ? [browser, ...args] : args, { timeout: 60000, windowsHide: true, stdio: "ignore" });
  } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  if (existsSync(outPath)) {
    try { rmSync(htmlPath, { force: true }); } catch {}
    return { pdf: true, pdfPath: outPath };
  }
  return { pdf: false, html: htmlPath, hint: t("report.pdf_failed", { html: htmlPath }, lang) };
}
