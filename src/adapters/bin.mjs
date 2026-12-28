import { fileURLToPath } from "node:url";

const DEFAULT_BIN = fileURLToPath(new URL("../../bin/staffcheck.mjs", import.meta.url)).replace(/\\/g, "/");
const EPHEMERAL_RE = /(?:^|\/)(?:_npx|dlx|dlx-[^/]+|bunx-[^/]+)(?:\/|$)|\.bun\/install\/cache\//i;

export function resolvedBin(env = process.env) {
  return String(env.STAFFCHECK_BIN || DEFAULT_BIN).replace(/\\/g, "/");
}

export function isEphemeralBin(bin = resolvedBin()) {
  return EPHEMERAL_RE.test(String(bin).replace(/\\/g, "/"));
}

// Bare `node` first: works across cmd.exe, PowerShell (even Restricted) and sh without shim overhead.
export function hookCommand(adapter, event, env = process.env) {
  return `node "${resolvedBin(env)}" log --adapter ${adapter} --event ${event}`;
}
