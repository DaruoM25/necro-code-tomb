// FR | EN | AR switcher: applies the language to the page (lang, dir="rtl" for Arabic)
// and remembers the choice in localStorage.
import { STORAGE_KEY, applyStaticTranslations, getLanguage, initialLanguage, isLanguage, setLanguage } from "./i18n.js";

/** @typedef {import("./i18n.js").Language} Language */

/**
 * @param {Document} doc
 * @returns {Storage | null}
 */
function storageOf(doc) {
  try {
    return doc.defaultView?.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * @param {Document} doc
 */
function syncButtons(doc) {
  for (const button of doc.querySelectorAll("button[data-lang]")) {
    button.setAttribute("aria-pressed", String(button.getAttribute("data-lang") === getLanguage()));
  }
}

/**
 * Restores the saved language, translates the static page and wires the switcher buttons.
 * @param {Document} doc
 * @returns {(language: Language) => void} programmatic switch (also used by the buttons)
 */
export function wireLanguageSwitch(doc) {
  const storage = storageOf(doc);
  setLanguage(initialLanguage(storage));
  applyStaticTranslations(doc);
  syncButtons(doc);

  /** @param {Language} language */
  const choose = (language) => {
    setLanguage(language);
    applyStaticTranslations(doc);
    syncButtons(doc);
    try {
      storage?.setItem(STORAGE_KEY, language);
    } catch {
      /* private mode: the choice simply is not remembered */
    }
  };
  for (const button of doc.querySelectorAll("button[data-lang]")) {
    button.addEventListener("click", () => {
      const language = button.getAttribute("data-lang");
      if (isLanguage(language)) choose(language);
    });
  }
  return choose;
}
