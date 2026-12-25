import { readFileSync } from "node:fs";
import { readConfig } from "../core/state.mjs";
import { availableLangs } from "../i18n/index.mjs";

export function langOf(args, fallback) {
  const f = args.flags.lang;
  if (typeof f === "string" && availableLangs.includes(f)) return f;
  return fallback ?? readConfig().lang;
}

export function readStdinText(stdin) {
  if (typeof stdin === "string") return stdin;
  try {
    if (process.stdin.isTTY) return "";
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

export function readJsonFile(path) {
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, ""));
}
