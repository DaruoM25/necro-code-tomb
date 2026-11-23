import ts from "typescript";
import type { FileComplexity } from "./types.js";

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function isFunctionBoundary(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isFunctionExpression(node) ||
    ts.isArrowFunction(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node)
  );
}

function isLogicalOperator(kind: ts.SyntaxKind): boolean {
  return (
    kind === ts.SyntaxKind.AmpersandAmpersandToken ||
    kind === ts.SyntaxKind.BarBarToken ||
    kind === ts.SyntaxKind.QuestionQuestionToken
  );
}

/** True when the node adds one independent path to its enclosing function. */
function isDecisionPoint(node: ts.Node): boolean {
  if (ts.isBinaryExpression(node)) return isLogicalOperator(node.operatorToken.kind);
  return (
    ts.isIfStatement(node) ||
    ts.isForStatement(node) ||
    ts.isForInStatement(node) ||
    ts.isForOfStatement(node) ||
    ts.isWhileStatement(node) ||
    ts.isDoStatement(node) ||
    ts.isCaseClause(node) ||
    ts.isCatchClause(node) ||
    ts.isConditionalExpression(node)
  );
}

/**
 * Collects one cyclomatic complexity value per function (nested functions are
 * counted on their own) plus one for the module scope when it branches.
 */
function collectComplexities(source: ts.SourceFile): { values: number[]; functions: number } {
  const values: number[] = [];
  let functions = 0;
  const moduleScope = { decisions: 0 };

  const visit = (node: ts.Node, scope: { decisions: number }): void => {
    if (isFunctionBoundary(node)) {
      const own = { decisions: 0 };
      ts.forEachChild(node, (child) => visit(child, own));
      values.push(1 + own.decisions);
      functions += 1;
      return;
    }
    if (isDecisionPoint(node)) scope.decisions += 1;
    ts.forEachChild(node, (child) => visit(child, scope));
  };

  visit(source, moduleScope);
  if (moduleScope.decisions > 0) values.push(1 + moduleScope.decisions);
  return { values, functions };
}

function countLines(text: string): number {
  if (text === "") return 0;
  const parts = text.split(/\r\n|\r|\n/);
  return text.endsWith("\n") ? parts.length - 1 : parts.length;
}

/** Pure, deterministic complexity analysis of one source text. */
export function analyzeSource(path: string, text: string): FileComplexity {
  const source = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    false,
    scriptKind(path),
  );
  const { values, functions } = collectComplexities(source);
  const total = values.reduce((sum, value) => sum + value, 0);
  const average = values.length === 0 ? 0 : total / values.length;
  return {
    path,
    lines: countLines(text),
    functionCount: functions,
    maxCC: values.length === 0 ? 0 : values.reduce((a, b) => Math.max(a, b), 0),
    avgCC: Math.round(average * 100) / 100,
  };
}
