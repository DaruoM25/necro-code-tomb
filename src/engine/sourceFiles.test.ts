import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { removeDir } from "../../tests/helpers/gitRepo.js";
import { listSourceFiles, readSource } from "./sourceFiles.js";

describe("listSourceFiles / readSource", () => {
  let root = "";
  const files: Readonly<Record<string, string>> = {
    "z.ts": "export const z = 1;\n",
    "a.js": "module.exports = 1;\n",
    "types.d.ts": "export type T = 1;\n",
    "README.md": "# r\n",
    "src/view.tsx": "export const V = () => null;\n",
    "src/deep/legacy.cjs": "exports.x = 1;\n",
    "src/deep/mod.mjs": "export const m = 1;\n",
    "src/deep/old.jsx": "export const J = 1;\n",
    "src/dossier é/fichier ok.ts": "export const e = 1;\n",
    "node_modules/pkg/index.js": "",
    "dist/out.js": "",
    "build/out.js": "",
    "coverage/x.js": "",
    ".next/page.js": "",
    ".kiro/hook.ts": "",
    ".git/hooks/pre-commit.js": "",
  };

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "necro-src-"));
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), content);
    }
    await mkdir(join(root, "empty"));
  });
  afterAll(async () => {
    await removeDir(root);
  });

  it("returns sorted POSIX paths of analyzable sources only", async () => {
    expect(await listSourceFiles(root)).toEqual([
      "a.js",
      "src/deep/legacy.cjs",
      "src/deep/mod.mjs",
      "src/deep/old.jsx",
      "src/dossier é/fichier ok.ts",
      "src/view.tsx",
      "z.ts",
    ]);
  });

  it("can start from a sub-directory and keeps paths relative to the root", async () => {
    expect(await listSourceFiles(root, "src/deep")).toEqual(["src/deep/legacy.cjs", "src/deep/mod.mjs", "src/deep/old.jsx"]);
    expect(await listSourceFiles(root, "empty")).toEqual([]);
  });

  it("rejects a missing directory", async () => {
    await expect(listSourceFiles(join(root, "missing"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("readSource returns the UTF-8 content of a listed file", async () => {
    expect(await readSource(root, "src/dossier é/fichier ok.ts")).toBe("export const e = 1;\n");
  });
});
