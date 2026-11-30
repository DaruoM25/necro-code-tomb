/**
 * Enforces the steering rules independently of ESLint:
 *  - no TypeScript file longer than 200 lines (raw line count)
 *  - no `any` type (AST AnyKeyword: annotations, `as any`, `<any>`, generics)
 *  - browser JavaScript (public/): same line limit, and no `{any}` / `{*}` JSDoc type
 * Usage: npm run rules   (exit code 1 on any violation)
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

export const MAX_LINES = 200;
const ROOTS = ["src", "tests", "scripts", "fixtures", "public"];
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|mjs|cjs)$/;
const JS_FILE = /\.(?:js|mjs|cjs)$/;

async function listTypeScript(dir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules") found.push(...(await listTypeScript(path)));
    } else if (SOURCE_FILE.test(entry.name)) {
      found.push(path);
    }
  }
  return found.sort();
}

export function countLines(text: string): number {
  if (text === "") return 0;
  const parts = text.split(/\r\n|\r|\n/);
  return text.endsWith("\n") ? parts.length - 1 : parts.length;
}

/** Returns the 1-based line of every `any` keyword in the source text. */
export function findAnyUsages(fileName: string, text: string): number[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      lines.push(source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return lines;
}

/** 1-based lines of JSDoc type expressions that are `any` or the `*` wildcard. */
export function findJsDocAny(text: string): number[] {
  const lines: number[] = [];
  for (const block of text.matchAll(/\/\*\*[\s\S]*?\*\//g)) {
    for (const type of block[0].matchAll(/\{([^{}]*)\}/g)) {
      const expression = type[1] ?? "";
      if (/(?<![\w$.])any(?![\w$])/.test(expression) || /^\s*\*\s*$/.test(expression)) {
        const offset = (block.index ?? 0) + (type.index ?? 0);
        lines.push(text.slice(0, offset).split("\n").length);
      }
    }
  }
  return lines;
}

export function checkSource(path: string, text: string): string[] {
  const violations: string[] = [];
  const lineCount = countLines(text);
  if (lineCount > MAX_LINES) {
    violations.push(`${path}: ${lineCount} lines (max ${MAX_LINES})`);
  }
  const anyLines = JS_FILE.test(path) ? findJsDocAny(text) : findAnyUsages(path, text);
  for (const line of anyLines) {
    violations.push(`${path}:${line}: forbidden "any" type`);
  }
  return violations;
}

export async function checkRules(root: string): Promise<string[]> {
  const violations: string[] = [];
  for (const dir of ROOTS) {
    for (const path of await listTypeScript(join(root, dir))) {
      violations.push(...checkSource(path, await readFile(path, "utf8")));
    }
  }
  return violations;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  const violations = await checkRules(process.cwd());
  if (violations.length > 0) {
    process.stderr.write(`${violations.join("\n")}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write("rules: OK (<= 200 lines per file, no any)\n");
  }
}
