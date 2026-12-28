import { t } from "../i18n/index.mjs";

const KEYS = ["collect", "cap", "priming", "pool1", "pool2", "end", "export"];

const EXPORT_SCHEMA = `\`\`\`json
{
  "schema_version": 1,
  "meta": { "repo": "<name>", "branch": "<branch>", "from_sha": "<sha>", "to_sha": "HEAD", "date": "YYYY-MM-DD", "lang": "en|tr" },
  "decisions": [{ "id": "h1", "title": "...", "verdict": "understood|clarified", "rationale": "..." }],
  "silent_reviews": [{ "id": "s1", "title": "...", "file": "path/to/file", "line": 42, "risk": "high|medium|low", "verdict": "approve|revise|explain", "note": "..." }],
  "coverage": { "total_candidates": 4 },
  "blockers": [{ "id": "s1", "file": "path/to/file", "line": 42, "summary": "..." }],
  "excluded": [{ "reason": "lockfile|documentation|generated|minified|binary|whitespace_only|env_file", "count": 1, "paths": ["..."] }]
}
\`\`\``;

export function buildStaffPrompt(lang = "en", { format = "skill" } = {}) {
  const body =
    [`# ${t("prompt.title", {}, lang)}`, "", t("prompt.persona", {}, lang), "", ...KEYS.map((k) => t(`prompt.${k}`, {}, lang)), "", EXPORT_SCHEMA].join("\n") + "\n";
  const description = t("prompt.description", {}, lang);
  if (format === "rule") return `---\ndescription: ${description}\nalwaysApply: false\n---\n\n${body}`;
  return `---\nname: staffcheck\ndescription: ${description}\n---\n\n${body}`;
}
