import en from "./en.mjs";
import tr from "./tr.mjs";

const dicts = { en, tr };
export const availableLangs = ["en", "tr"];
let current = "en";

export function setLang(lang) {
  if (dicts[lang]) current = lang;
}
export function getLang() {
  return current;
}
export function t(key, vars = {}, lang = current) {
  const s = (dicts[lang] ?? dicts.en)[key] ?? dicts.en[key];
  if (s === undefined) return key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k]) : m));
}
