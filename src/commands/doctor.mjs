import { existsSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { isEphemeralBin, resolvedBin } from "../adapters/bin.mjs";
import { getAdapter, listAdapters } from "../adapters/index.mjs";
import { currentBranch } from "../core/git.mjs";
import { repoRoot, staffcheckHome } from "../core/paths.mjs";
import { readWatermark, trackingReason } from "../core/state.mjs";
import { readEvents } from "../core/telemetry.mjs";
import { t } from "../i18n/index.mjs";
import { langOf } from "./util.mjs";

function projectCount() {
  try {
    return readdirSync(join(staffcheckHome(), "projects"), { withFileTypes: true }).filter((d) => d.isDirectory()).length;
  } catch {
    return 0;
  }
}

export default async function doctor(args, io) {
  const lang = langOf(args);
  const L = (k, v) => t(k, v, lang);
  const target = typeof args.flags.repo === "string" ? resolve(args.flags.repo) : process.cwd();
  const lines = [];
  let issues = 0;

  lines.push(L("doctor.env_header"));
  lines.push(`  [OK] ${L("doctor.node", { v: process.version })}`);
  const bin = resolvedBin();
  if (isEphemeralBin(bin)) {
    issues++;
    lines.push(`  [FAIL] ${L("doctor.bin_ephemeral", { bin })}`);
  } else if (!existsSync(bin)) {
    issues++;
    lines.push(`  [FAIL] ${L("doctor.bin_missing", { bin })}`);
  } else {
    lines.push(`  [OK] ${L("doctor.bin_ok", { bin })}`);
  }
  lines.push(`  [OK] ${L("doctor.data", { path: staffcheckHome(), n: projectCount() })}`);

  lines.push("", L("doctor.adapters_header"));
  let installedCount = 0;
  for (const name of listAdapters()) {
    const adapter = getAdapter(name);
    const info = adapter.inspect ? adapter.inspect({ cwd: target }) : { detected: adapter.detect(), status: "not_installed" };
    if (info.status === "ok") {
      installedCount++;
      const skillNote = info.skill === false ? ` (${L("doctor.skill_missing")})` : info.skill === true ? ` (${L("doctor.skill_ok")})` : "";
      lines.push(`  [OK] ${name}: ${L("doctor.adapter_ok", { n: info.count ?? 1 })}${skillNote}`);
    } else if (info.status === "broken_bin") {
      issues++;
      lines.push(`  [FAIL] ${name}: ${L("doctor.adapter_broken_bin", { bin: info.bin })}`);
    } else if (info.status === "ephemeral_bin") {
      issues++;
      lines.push(`  [FAIL] ${name}: ${L("doctor.adapter_ephemeral_bin", { bin: info.bin })}`);
    } else if (info.status === "parse_error") {
      issues++;
      lines.push(`  [FAIL] ${name}: ${L("doctor.adapter_parse_error", { path: info.path })}`);
    } else if (info.status === "skipped_hookspath") {
      lines.push(`  [--] ${name}: ${L("doctor.adapter_hookspath")}`);
    } else if (info.status === "no_repo") {
      lines.push(`  [--] ${name}: ${L("doctor.adapter_no_repo")}`);
    } else {
      lines.push(`  [--] ${name}: ${L(info.detected ? "doctor.adapter_detected_uninstalled" : "doctor.adapter_not_detected")}`);
    }
  }
  if (installedCount === 0) lines.push(`  ${L("doctor.none_installed")}`);

  lines.push("", L("doctor.repo_header"));
  const here = trackingReason(target);
  const hereKey = { all: "here_all", repo: "here_repo", root: "here_root", disabled: "here_disabled", none: "here_none", "no-repo": "here_norepo" }[here.reason];
  lines.push(`  ${L(`status.${hereKey}`, { dir: here.root ?? "" })}`);
  if (repoRoot(target)) {
    const evs = readEvents(target);
    if (evs.length) {
      const last = evs[evs.length - 1];
      lines.push(`  ${L("doctor.events_some", { n: evs.length, ts: last.ts, adapter: last.adapter, type: last.type })}`);
    } else {
      lines.push(`  ${L("doctor.events_none")}`);
    }
    const branch = currentBranch(target);
    const wm = readWatermark(target, branch);
    if (wm.last_checkin_sha) {
      lines.push(`  ${L("doctor.watermark_some", { branch, sha: wm.last_checkin_sha.slice(0, 7), ts: wm.last_checkin_ts ?? "", n: wm.total_checkins })}`);
    } else {
      lines.push(`  ${L("doctor.watermark_none", { branch })}`);
    }
  }

  lines.push("", issues > 0 ? L("doctor.summary_fail", { n: issues }) : L("doctor.summary_ok"));
  io.out(lines.join("\n") + "\n");
  return issues > 0 ? 1 : 0;
}
