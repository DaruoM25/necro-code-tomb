/**
 * Kiro PreToolUse adapter for the NecroSpec Gatekeeper (.kiro/hooks/pre-commit.json).
 *
 * stdin: {"hook_event_name","cwd","tool_name","tool_input":{"command","cwd"?}}
 *  - not a shell `git commit`, or unreadable payload -> exit 0 (fast, no build needed)
 *  - `git commit --no-verify` / `-n`                 -> exit 1 (bypass refused)
 *  - otherwise: fresh build, then `necro check-staged <dir>`; its exit code is forwarded.
 * A non-zero exit makes Kiro block the tool call and show stderr to the agent.
 * Only Node built-ins are imported so this file runs with --experimental-strip-types.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type HookDecision =
  | { readonly kind: "allow" }
  | { readonly kind: "block"; readonly reason: string }
  | { readonly kind: "gate"; readonly cwd: string };

const SHELL_TOOLS = /^(?:execute_pwsh|executePwsh|execute_bash|executeBash|shell|bash|powershell)$/i;
const QUOTED = /"[^"]*"|'[^']*'/g;
const GIT_COMMIT = /(?:^|[\s;&|(])git(?:\.exe)?((?:\s+(?:-C\s+\S+|-c\s+\S+|--[\w-]+(?:=\S+)?))*)\s+commit(?![\w-])([^;&|\n]*)/i;
const BYPASS = /(?:^|\s)(?:--no-verify\b|-(?!-)[A-Za-z]*n[A-Za-z]*(?=\s|$))/;
const ALLOW: HookDecision = { kind: "allow" };

type Dict = Readonly<Record<string, unknown>>;
const isDict = (value: unknown): value is Dict => typeof value === "object" && value !== null && !Array.isArray(value);
const firstString = (obj: Dict, keys: readonly string[]): string | undefined =>
  keys.map((key) => obj[key]).find((value): value is string => typeof value === "string");

/** Pure classification of a PreToolUse payload. */
export function decide(payloadText: string, fallbackCwd: string): HookDecision {
  let payload: unknown;
  try {
    payload = JSON.parse(payloadText);
  } catch {
    return ALLOW;
  }
  if (!isDict(payload)) return ALLOW;
  const toolName = payload["tool_name"];
  if (typeof toolName === "string" && !SHELL_TOOLS.test(toolName)) return ALLOW;
  const input = isDict(payload["tool_input"]) ? payload["tool_input"] : {};
  const command = firstString(input, ["command", "cmd", "script"]);
  if (command === undefined) return ALLOW;

  // Quoted strings are masked so `echo "git commit"` or `-m "-n"` cannot fool the parser.
  const quotes: string[] = [];
  const masked = command.replace(QUOTED, (quoted) => `\u0000${quotes.push(quoted.slice(1, -1)) - 1}\u0000`);
  const match = GIT_COMMIT.exec(masked);
  if (match === null) return ALLOW;
  if (BYPASS.test(match[2] ?? "")) {
    return { kind: "block", reason: "git commit --no-verify / -n is not allowed: the NecroSpec Gatekeeper must run." };
  }
  const unmask = (text: string): string => text.replace(/\u0000(\d+)\u0000/g, (_, index: string) => quotes[Number(index)] ?? "");
  const base = resolve(fallbackCwd, firstString(input, ["cwd"]) ?? firstString(payload, ["cwd"]) ?? ".");
  const repoFlag = /-C\s+(\S+)/.exec(match[1] ?? "");
  return { kind: "gate", cwd: repoFlag?.[1] === undefined ? base : resolve(base, unmask(repoFlag[1])) };
}

function readStdin(timeoutMs: number): Promise<string> {
  return new Promise((done) => {
    if (process.stdin.isTTY) {
      done("");
      return;
    }
    let text = "";
    const timer = setTimeout(() => done(text), timeoutMs);
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk: string) => (text += chunk));
    process.stdin.on("end", () => {
      clearTimeout(timer);
      done(text);
    });
  });
}

/** Builds the CLI, then runs the gate; returns the exit code to forward (fail-closed). */
export function runGate(projectRoot: string, cwd: string): number {
  try {
    execFileSync(process.execPath, [join(projectRoot, "node_modules/typescript/bin/tsc"), "-p", join(projectRoot, "tsconfig.build.json")], {
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch {
    process.stderr.write("necro-gate: GATE_ERROR: build failed (run `npm run build` for details); commit blocked.\n");
    return 1;
  }
  const result = spawnSync(process.execPath, [join(projectRoot, "dist/cli/index.js"), "check-staged", cwd], { stdio: ["ignore", "inherit", "inherit"] });
  return result.status ?? 1;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const decision = decide(await readStdin(2000), process.cwd());
  if (decision.kind === "block") {
    process.stderr.write(`necro-gate: BLOCKED: ${decision.reason}\n`);
    process.exitCode = 1;
  } else if (decision.kind === "gate") {
    process.exitCode = runGate(resolve(dirname(fileURLToPath(import.meta.url)), ".."), decision.cwd);
  }
}
