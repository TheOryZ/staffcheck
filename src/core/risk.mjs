import { isEnvPath } from "./sanitize.mjs";

// Words that are prefixes of unrelated common words get a negative lookahead.
const NOT_FOLLOWED_BY = { auth: "or", lock: "ale|file" };

const wordRe = (w) =>
  new RegExp(
    `(?<![A-Za-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${NOT_FOLLOWED_BY[w] ? `(?!${NOT_FOLLOWED_BY[w]})` : ""}`,
    "i",
  );

const CATEGORIES = [
  {
    name: "security",
    base: 50,
    matchers: ["auth", "oauth", "token", "jwt", "hmac", "cors", "secret", "permission", "sql", "FixedTimeEquals", "sanitize", "password", "csrf", "crypto"],
  },
  {
    name: "data",
    base: 40,
    matchers: [
      "migration",
      "schema",
      ["index", /(?:@@?index\b|\b(?:create\s+(?:unique\s+)?index|drop\s+index|add\s+index|add_index|createIndex|ensureIndex|db_index|HasIndex)\b)/i],
      "transaction",
      "cache",
      "redis",
      "lock",
    ],
  },
  {
    name: "resilience",
    base: 30,
    matchers: [
      "catch",
      "except",
      "retry",
      "polly",
      "timeout",
      "fallback",
      "ConcurrentDictionary",
      ["rate-limit", /\b(?:rate[_-]?limit|throttle|backoff|circuit[_-]?breaker)/i],
      "semaphore",
      "dead-letter",
      "mutex",
    ],
  },
];

export const DEPENDENCY_FILE =
  /(^|\/)(package\.json|pyproject\.toml|requirements[^/]*\.txt|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?|Dockerfile(\.[^/]+)?|(docker-)?compose\.ya?ml|[^/]+\.csproj|[^/]+\.tf)$|(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i;

const LOCKFILES =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|go\.sum|Gemfile\.lock|composer\.lock|packages\.lock\.json|Podfile\.lock|flake\.lock)$/;

const compiled = CATEGORIES.map((c) => ({
  ...c,
  res: c.matchers.map((m) => (Array.isArray(m) ? m : [m, wordRe(m)])),
}));

export function changedLines(patch) {
  return String(patch)
    .split("\n")
    .filter((l) => (l.startsWith("+") && !l.startsWith("+++")) || (l.startsWith("-") && !l.startsWith("---")))
    .map((l) => l.slice(1));
}

export function scoreHunk(path, patch) {
  const text = changedLines(patch).join("\n");
  for (const c of compiled) {
    const signals = c.res.filter(([, re]) => re.test(text)).map(([w]) => w.toLowerCase());
    if (signals.length) return { category: c.name, score: c.base + Math.min(signals.length, 5) * 2, signals };
  }
  if (DEPENDENCY_FILE.test(path)) return { category: "dependency", score: 20, signals: [path.split("/").pop()] };
  return { category: "business", score: 10, signals: [] };
}

export function isExcluded(path, patch, binary, counts) {
  if (isEnvPath(path)) return "env_file";
  if (LOCKFILES.test(path)) return "lockfile";
  if (/\.(md|mdx|rst|adoc)$/i.test(path)) return "documentation";
  if (/(^|\/)__snapshots__\//.test(path) || /\.snap$/.test(path) || /\.generated\./.test(path)) return "generated";
  if (/\.min\.(js|css)$/.test(path) || /\.map$/.test(path)) return "minified";
  if (binary) return "binary";
  if (counts && counts.insertions === 0 && counts.deletions === 0) return "whitespace_only";
  return null;
}
