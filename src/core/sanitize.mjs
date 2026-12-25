const DROP_KEYS = new Set(["content", "file_text", "new_string", "old_string", "text", "body"]);

const RULES = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED]"],
  [/\bBearer\s+[A-Za-z0-9._~+\/=-]+/gi, "Bearer [REDACTED]"],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[REDACTED]"],
  [/\bsk-[A-Za-z0-9_-]{10,}\b/g, "[REDACTED]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"],
  [/\b([A-Za-z0-9_]*(?:api[_-]?key|token|secret|password|passwd|credential)[A-Za-z0-9_]*)\s*[:=](?![=>])\s*("[^"]*"|'[^']*'|\S+)/gi, "$1=[REDACTED]"],
];

export function redact(s) {
  let out = String(s);
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out;
}

export function truncate(s, max = 200) {
  s = String(s);
  return s.length > max ? s.slice(0, max) + "…" : s;
}

export function clean(s, max = 200) {
  return truncate(redact(s), max);
}

export function cleanDeep(value, max = 200) {
  if (typeof value === "string") return clean(value, max);
  if (Array.isArray(value)) return value.map((v) => cleanDeep(v, max));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (DROP_KEYS.has(k)) continue;
      out[k] = cleanDeep(v, max);
    }
    return out;
  }
  return value;
}

export function isEnvPath(p) {
  const base = String(p).split(/[\\/]/).pop();
  return base === ".env" || base.startsWith(".env.");
}
