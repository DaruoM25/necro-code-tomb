// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import {
  DICTIONARIES,
  LANGUAGES,
  STORAGE_KEY,
  applyStaticTranslations,
  direction,
  getLanguage,
  initialLanguage,
  isLanguage,
  onLanguageChange,
  setLanguage,
  t,
  translate,
} from "../../public/js/i18n.js";
import { wireLanguageSwitch } from "../../public/js/language.js";
import { mountDashboard } from "./domHarness.js";

afterEach(() => {
  setLanguage("fr");
  localStorage.clear();
});

const base = (key: string) => key.split("#")[0] ?? key;

describe("dictionaries", () => {
  it("cover exactly the same keys in French, English and Arabic (plural forms aside)", () => {
    const reference = new Set(Object.keys(DICTIONARIES.fr).map(base));
    for (const language of LANGUAGES) {
      const keys = Object.keys(DICTIONARIES[language]);
      expect(new Set(keys.map(base)), language).toEqual(reference);
      for (const key of keys.filter((k) => k.includes("#"))) expect(keys, `${language} ${key}`).toContain(`${base(key)}#other`);
    }
  });

  it("use the same {placeholders} in every language", () => {
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((p) => p !== "n").sort();
    for (const [key, text] of Object.entries(DICTIONARIES.fr)) {
      if (key.includes("#")) continue;
      for (const language of LANGUAGES) expect(placeholders(DICTIONARIES[language][key] ?? ""), `${language} ${key}`).toEqual(placeholders(text));
    }
  });

  it("never leave an empty translation", () => {
    for (const language of LANGUAGES) expect(Object.values(DICTIONARIES[language]).every((v) => v.trim() !== "")).toBe(true);
  });
});

describe("t / translate", () => {
  it("translates and interpolates in the current language", () => {
    expect(t("view.to3d")).toBe("Vue 3D");
    setLanguage("en");
    expect(t("weather.real", { score: 42 })).toContain("42");
    expect(t("view.to3d")).toBe("3D view");
    expect(t("no.such.key")).toBe("no.such.key");
  });

  it("selects CLDR plural forms (French 0 and 1 are singular, Arabic has dual and few)", () => {
    expect(t("weather.cursedLeft", { n: 0 })).toBe("0 tombe maudite à exorciser");
    expect(t("weather.cursedLeft", { n: 2 })).toBe("2 tombes maudites à exorciser");
    setLanguage("en");
    expect([t("weather.cursedLeft", { n: 1 }), t("weather.cursedLeft", { n: 0 })]).toEqual(["1 cursed tomb left to exorcise", "0 cursed tombs left to exorcise"]);
    setLanguage("ar");
    expect(t("weather.cursedLeft", { n: 2 })).toBe(DICTIONARIES.ar["weather.cursedLeft#two"]);
    expect(t("weather.cursedLeft", { n: 5 })).toBe("5 قبور ملعونة تنتظر الطرد");
  });

  it("translates nested messages, live", () => {
    const message = { key: "reason.unreachable", params: { detail: { key: "reason.timeout" } } };
    expect(translate(message)).toBe("démon injoignable (délai dépassé)");
    setLanguage("en");
    expect(translate(message)).toBe("daemon unreachable (timed out)");
  });

  it("notifies listeners once per real change and lets them unsubscribe", () => {
    const seen: string[] = [];
    const stop = onLanguageChange((language) => seen.push(language));
    setLanguage("en");
    setLanguage("en");
    setLanguage("ar");
    stop();
    setLanguage("fr");
    expect(seen).toEqual(["en", "ar"]);
  });
});

describe("language helpers", () => {
  it("recognises languages, their direction and the saved choice", () => {
    expect([isLanguage("ar"), isLanguage("de"), isLanguage(null)]).toEqual([true, false, false]);
    expect([direction("ar"), direction("en"), direction("fr")]).toEqual(["rtl", "ltr", "ltr"]);
    expect(initialLanguage({ getItem: () => "en" })).toBe("en");
    expect(initialLanguage({ getItem: () => "klingon" })).toBe("fr");
    expect(initialLanguage(null)).toBe("fr");
    expect(
      initialLanguage({
        getItem: () => {
          throw new Error("denied");
        },
      }),
    ).toBe("fr");
  });

  it("applies static texts, lang and dir=rtl to the page", () => {
    const doc = mountDashboard();
    setLanguage("ar");
    applyStaticTranslations(doc);
    expect([doc.documentElement.lang, doc.documentElement.dir]).toEqual(["ar", "rtl"]);
    const node = doc.querySelector("[data-i18n]");
    const key = node?.getAttribute("data-i18n") ?? "";
    expect(node?.textContent).toBe(DICTIONARIES.ar[key]);
  });
});

describe("wireLanguageSwitch (FR | EN | AR buttons)", () => {
  const buttons = (doc: Document) => [...doc.querySelectorAll<HTMLButtonElement>("button[data-lang]")];

  it("offers the three languages, restores the saved one and remembers clicks", () => {
    localStorage.setItem(STORAGE_KEY, "en");
    const doc = mountDashboard();
    wireLanguageSwitch(doc);
    expect(buttons(doc).map((b) => b.dataset["lang"])).toEqual(["fr", "en", "ar"]);
    expect(getLanguage()).toBe("en");
    expect(buttons(doc).map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    buttons(doc)[2]?.click();
    expect([getLanguage(), doc.documentElement.dir, localStorage.getItem(STORAGE_KEY)]).toEqual(["ar", "rtl", "ar"]);
    expect(buttons(doc).map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
    buttons(doc)[0]?.click();
    expect([getLanguage(), doc.documentElement.dir]).toEqual(["fr", "ltr"]);
  });
});
