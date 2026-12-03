import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bashFor } from "../../scripts/runBash.js";

const GIT_CORE = "C:/Program Files/Git/mingw64/libexec/git-core\n";
const GIT_BASH = join("C:/Program Files/Git/mingw64/libexec/git-core", "..", "..", "..", "bin", "bash.exe");

describe("bashFor", () => {
  it("uses the Git for Windows Bash next to git on Windows", () => {
    expect(bashFor("win32", GIT_CORE, (p) => p === GIT_BASH)).toBe(GIT_BASH);
    expect(GIT_BASH.replaceAll("\\", "/")).toBe("C:/Program Files/Git/bin/bash.exe");
  });

  it("falls back to bash when Git Bash is missing or git is unknown", () => {
    expect(bashFor("win32", GIT_CORE, () => false)).toBe("bash");
    expect(bashFor("win32", null, () => true)).toBe("bash");
  });

  it("uses the system bash on other platforms", () => {
    expect(bashFor("linux", "/usr/lib/git-core", () => true)).toBe("bash");
    expect(bashFor("darwin", null, () => true)).toBe("bash");
  });
});
