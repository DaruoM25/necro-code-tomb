import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { decide } from "../../scripts/gateHook.js";

const CWD = resolve("/work/repo");
const payload = (command: unknown, extra: Record<string, unknown> = {}, toolName: unknown = "execute_pwsh"): string =>
  JSON.stringify({ hook_event_name: "PreToolUse", cwd: CWD, tool_name: toolName, tool_input: { command, ...extra } });

describe("gateHook.decide", () => {
  it.each([
    ["non-JSON payload", "not json"],
    ["JSON array", "[]"],
    ["non-shell tool", payload("git commit -m x", {}, "read_file")],
    ["missing command", JSON.stringify({ tool_name: "execute_pwsh", tool_input: {} })],
    ["non-string command", payload(42)],
    ["no git commit", payload("git status; npm test")],
    ["commit inside a quoted string", payload('echo "git commit -m x"')],
    ["other git verb", payload("git commit-tree HEAD^{tree}")],
    ["git log mentioning commit", payload("git log --format=commit")],
  ])("allows: %s", (_name, text) => {
    expect(decide(text, CWD)).toEqual({ kind: "allow" });
  });

  it.each([
    "git commit --no-verify -m x",
    "git commit -n -m x",
    "git commit -anm x",
    "git add . ; git commit -nm 'quick'",
  ])("blocks bypass attempts: %s", (command) => {
    expect(decide(payload(command), CWD)).toMatchObject({ kind: "block" });
  });

  it.each([
    ["plain commit", "git commit -m x", CWD],
    ["chained with pwsh", "git add -A; git commit -m 'feat: x'", CWD],
    ["message containing -n", 'git commit -m "fix -n handling"', CWD],
    ["git.exe and config flags", "git.exe -c user.name=me commit -m x", CWD],
    ["git -C relative path", "git -C sub/dir commit -m x", resolve(CWD, "sub/dir")],
    ["git -C quoted path", 'git -C "my repo" commit -m x', resolve(CWD, "my repo")],
    ["amend", "git commit --amend --no-edit", CWD],
  ])("gates: %s", (_name, command, cwd) => {
    expect(decide(payload(command), CWD)).toEqual({ kind: "gate", cwd });
  });

  it("prefers tool_input.cwd, then payload cwd, then the fallback", () => {
    expect(decide(payload("git commit -m x", { cwd: "/other" }), CWD)).toEqual({ kind: "gate", cwd: resolve("/other") });
    const noCwd = JSON.stringify({ tool_name: "execute_pwsh", tool_input: { command: "git commit -m x" } });
    expect(decide(noCwd, CWD)).toEqual({ kind: "gate", cwd: CWD });
  });

  it("inspects the command when the tool name is absent", () => {
    expect(decide(JSON.stringify({ tool_input: { cmd: "git commit -m x" } }), CWD)).toMatchObject({ kind: "gate" });
  });
});

describe(".kiro/hooks/pre-commit.json contract", () => {
  it("is a v1 PreToolUse command hook on shell tools that runs the gate", async () => {
    const hook: unknown = JSON.parse(await readFile(".kiro/hooks/pre-commit.json", "utf8"));
    expect(hook).toMatchObject({ version: "v1", hooks: [{ trigger: "PreToolUse", action: { type: "command", command: "npm run --silent necro:gate" } }] });
    const [definition] = (hook as { hooks: Array<{ matcher: string; timeout: number; name: string }> }).hooks;
    expect(definition?.name).toBeTruthy();
    expect(definition?.timeout).toBeGreaterThanOrEqual(60);
    const matcher = new RegExp(definition?.matcher ?? "$^");
    expect(["execute_pwsh", "execute_bash", "shell"].every((tool) => matcher.test(tool))).toBe(true);
    expect(["read_file", "fs_write", "execute_pwsh_extra"].some((tool) => matcher.test(tool))).toBe(false);
  });

  it("points to an existing npm script that runs the adapter", async () => {
    const pkg: unknown = JSON.parse(await readFile("package.json", "utf8"));
    expect(pkg).toMatchObject({ scripts: { "necro:gate": "node --experimental-strip-types scripts/gateHook.ts" } });
  });
});
