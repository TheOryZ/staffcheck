export const SAMPLE = {
  schema_version: 1,
  meta: { repo: "shop", branch: "feat/webhook-order-sync", from_sha: "a81f3c2", to_sha: "b92d4e1", date: "2026-12-25", lang: "en" },
  decisions: [
    { id: "h1", title: "Cache strategy", verdict: "clarified", rationale: "In-memory cache chosen; lost on restart." },
    { id: "h2", title: "Retry policy", verdict: "understood", rationale: "Exponential backoff, 3 tries." },
  ],
  silent_reviews: [
    { id: "s1", title: "In-memory cache for orders", file: "src/orders.js", line: 42, category: "data", risk: "high", verdict: "revise", note: "Unbounded growth <script>alert(1)</script>" },
    { id: "s2", title: "Hardcoded 30s timeout", file: "src/http.js", line: 7, category: "resilience", risk: "medium", verdict: "approve", note: "" },
  ],
  coverage: { before: 62, after: 91 },
  blockers: [{ id: "s1", summary: "Cache is unbounded", file: "src/orders.js", line: 42 }],
  excluded: [{ reason: "lockfile", count: 1, paths: ["package-lock.json"] }],
};
