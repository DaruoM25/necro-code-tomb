import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listSourceFiles, readSource } from "../../src/engine/sourceFiles.js";

let root: string;

async function touch(relative: string, content = "export {};\n"): Promise<void> {
  await mkdir(dirname(join(root, relative)), { recursive: true });
  await writeFile(join(root, relative), content);
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "necro-sources-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("listSourceFiles", () => {
  it("lists JS/TS sources as sorted POSIX paths, skipping declarations and other files", async () => {
    for (const file of ["src/b.ts", "src/a.tsx", "lib/c.mjs", "src/types.d.ts", "README.md"]) await touch(file);
    expect(await listSourceFiles(root)).toEqual(["lib/c.mjs", "src/a.tsx", "src/b.ts"]);
  });

  it("ignores tooling folders and repositories cloned by the audit scripts", async () => {
    await touch("src/own.ts");
    for (const dir of ["node_modules", "dist", ".git", ".kiro", "coverage", "audited-repos"]) await touch(`${dir}/x/foreign.ts`);
    await touch("src/audited-repos-notes/kept.ts");
    expect(await listSourceFiles(root)).toEqual(["src/audited-repos-notes/kept.ts", "src/own.ts"]);
  });

  it("reads a source file relative to the root", async () => {
    await touch("src/a.ts", "const a = 1;\n");
    expect(await readSource(root, "src/a.ts")).toBe("const a = 1;\n");
  });
});
