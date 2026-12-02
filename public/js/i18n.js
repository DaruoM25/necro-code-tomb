// Tiny i18n engine: FR / EN / AR dictionaries, {param} interpolation, CLDR plurals
// through Intl.PluralRules, right-to-left support and live language switching.
import { AR } from "./locales/ar.js";
import { EN } from "./locales/en.js";
import { FR } from "./locales/fr.js";

/** @typedef {"fr" | "en" | "ar"} Language */
/** @typedef {Readonly<Record<string, string>>} Dictionary */

/** @type {readonly Language[]} */
export const LANGUAGES = ["fr", "en", "ar"];
export const DEFAULT_LANGUAGE = /** @type {Language} */ ("fr");
export const STORAGE_KEY = "necro.lang";

/** @type {Readonly<Record<Language, Dictionary>>} */
export const DICTIONARIES = { fr: FR, en: EN, ar: AR };

/** @type {Language} */
let current = DEFAULT_LANGUAGE;
/** @type {Set<(language: Language) => void>} */
const listeners = new Set();

/**
 * @param {unknown} value
 * @returns {value is Language}
 */
export const isLanguage = (value) => LANGUAGES.some((language) => language === value);

/** @returns {Language} */
export const getLanguage = () => current;

/**
 * @param {Language} language
 * @returns {"rtl" | "ltr"}
 */
export const direction = (language) => (language === "ar" ? "rtl" : "ltr");

/**
 * Switches the language and notifies every listener (no-op if unchanged).
 * @param {Language} language
 */
export function setLanguage(language) {
  if (language === current) return;
  current = language;
  for (const listener of listeners) listener(language);
}

/**
 * @param {(language: Language) => void} listener
 * @returns {() => void} unsubscribe
 */
export function onLanguageChange(listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/**
 * Translates `key` in the current language, falling back to French, then to the key.
 * A numeric `n` parameter selects the plural form `key#<category>` (CLDR rules).
 * @param {string} key
 * @param {Readonly<Record<string, string | number>>} [params]
 * @returns {string}
 */
export function t(key, params = {}) {
  const dictionary = DICTIONARIES[current];
  let template = dictionary[key];
  const n = params["n"];
  if (typeof n === "number") {
    const category = new Intl.PluralRules(current).select(n);
    template = dictionary[`${key}#${category}`] ?? dictionary[`${key}#other`] ?? template;
  }
  template ??= FR[key] ?? FR[`${key}#other`] ?? key;
  return template.replace(/\{(\w+)\}/g, (/** @type {string} */ match, /** @type {string} */ name) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * A translatable message: a key and parameters, which may themselves be messages.
 * @typedef {{ key: string, params?: Readonly<Record<string, string | number | Message>> }} Message
 */

/**
 * Translates a message in the current language (nested messages first).
 * @param {Message} message
 * @returns {string}
 */
export function translate(message) {
  /** @type {Record<string, string | number>} */
  const params = {};
  for (const [name, value] of Object.entries(message.params ?? {})) params[name] = typeof value === "object" ? translate(value) : value;
  return t(message.key, params);
}

/**
 * Applies the current language to `[data-i18n]` (text) and `[data-i18n-aria]` (aria-label)
 * elements under `root`, and sets `lang` / `dir` on the document element.
 * @param {Document} doc
 */
export function applyStaticTranslations(doc) {
  doc.documentElement.lang = current;
  doc.documentElement.dir = direction(current);
  for (const node of doc.querySelectorAll("[data-i18n]")) {
    const key = node.getAttribute("data-i18n");
    if (key !== null) node.textContent = t(key);
  }
  for (const node of doc.querySelectorAll("[data-i18n-aria]")) {
    const key = node.getAttribute("data-i18n-aria");
    if (key !== null) node.setAttribute("aria-label", t(key));
  }
}

/**
 * Saved choice if valid, otherwise French (the project language).
 * @param {Pick<Storage, "getItem"> | null} storage
 * @returns {Language}
 */
export function initialLanguage(storage) {
  try {
    const saved = storage?.getItem(STORAGE_KEY);
    return isLanguage(saved) ? saved : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}
