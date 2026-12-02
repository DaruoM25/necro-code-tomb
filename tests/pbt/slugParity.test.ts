// The dashboard announces the branch the daemon will create: both slug functions must agree.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { slugify } from "../../src/server/exorcise.ts";

type BrowserSlugify = (filePath: string) => string;

// Imported at runtime: public/ is browser JavaScript, outside this TypeScript project.
const AUTOPSY_URL = new URL("../../public/js/autopsy.js", import.meta.url).href;

const isSlugify = (value: unknown): value is BrowserSlugify => typeof value === "function";

async function browserSlugify(): Promise<BrowserSlugify> {
  const module: unknown = await import(AUTOPSY_URL);
  const candidate = typeof module === "object" && module !== null && "slugify" in module ? module.slugify : undefined;
  if (!isSlugify(candidate)) throw new Error("public/js/autopsy.js does not export slugify");
  return candidate;
}

describe("slug parity (dashboard autopsy vs daemon exorcise)", () => {
  it("gives the same slug for every path", async () => {
    const ui = await browserSlugify();
    expect(ui("src/engine/legacy.ts")).toBe("src-engine-legacy-ts");
    for (const path of ["", "---", "A/B C.ts", "é/ü.ts", "x".repeat(150) + "-y"]) expect(ui(path), path).toBe(slugify(path));
    fc.assert(fc.property(fc.string({ maxLength: 250 }), (path) => ui(path) === slugify(path)));
  });
});
