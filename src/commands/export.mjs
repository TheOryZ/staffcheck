import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { projectDir } from "../core/paths.mjs";
import { renderAdr, renderMarkdown, writeAdr } from "../core/adr.mjs";
import { exportPdf, renderHtml, validateCheckin } from "../core/reporter.mjs";
import { t } from "../i18n/index.mjs";
import { langOf, readJsonFile } from "./util.mjs";

export default async function exportCmd(args, io) {
  const f = args.flags;
  const preLang = langOf(args);
  if (typeof f.input !== "string") {
    io.err(t("export.missing_input", {}, preLang) + "\n");
    return 1;
  }
  let result;
  try {
    result = readJsonFile(f.input);
  } catch {
    io.err(t("export.read_error", { path: f.input }, preLang) + "\n");
    return 1;
  }
  const check = validateCheckin(result);
  if (!check.ok) {
    io.err(t("export.invalid", { fields: check.errors.join(", ") }, preLang) + "\n");
    return 1;
  }
  const lang = langOf(args, result.meta.lang === "tr" ? "tr" : result.meta.lang === "en" ? "en" : undefined);
  const format = typeof f.format === "string" ? f.format : "md";
  const out = typeof f.out === "string" ? f.out : null;
  const target = typeof f.repo === "string" ? resolve(f.repo) : process.cwd();
  // Generated artefacts default to the project state dir, never the work tree.
  const defaultOut = (name) => {
    const base = projectDir(target);
    if (!base) return name;
    const dir = join(base, "reports");
    mkdirSync(dir, { recursive: true });
    return join(dir, name);
  };
  const wrote = (p) => {
    io.out(t("export.written", { path: p }, lang) + "\n");
    if (!out && (format === "html" || format === "pdf")) io.out(t("export.out_hint", {}, lang) + "\n");
  };

  switch (format) {
    case "md": {
      const md = renderMarkdown(result, lang);
      if (out) { writeFileSync(out, md); wrote(out); } else io.out(md);
      return 0;
    }
    case "html": {
      const p = out ?? defaultOut("staffcheck-brief.html");
      writeFileSync(p, renderHtml(result, lang));
      wrote(p);
      return 0;
    }
    case "pdf": {
      const r = exportPdf(result, lang, out ?? defaultOut("staffcheck-brief.pdf"));
      if (r.pdf) wrote(r.pdfPath);
      else { wrote(r.html); io.out(r.hint + "\n"); }
      return 0;
    }
    case "adr": {
      const p = writeAdr(target, result, lang, typeof f.slug === "string" ? f.slug : undefined);
      wrote(p);
      return 0;
    }
    default:
      io.err(t("export.bad_format", { format }, lang) + "\n");
      return 1;
  }
}
