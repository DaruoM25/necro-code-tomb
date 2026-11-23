import ts from "typescript";

/** One function-like unit with its location and cyclomatic complexity. */
export interface FunctionInfo {
  /** Identifier a test would reference (class name for constructors). */
  readonly name: string;
  /** True for top-level exported functions and public members of exported classes. */
  readonly exported: boolean;
  readonly startLine: number;
  readonly endLine: number;
  readonly cc: number;
}

export interface FileFunctions {
  readonly functions: readonly FunctionInfo[];
  /** Complexity of the code outside any function; 0 when it has no branching. */
  readonly moduleCC: number;
}

type FunctionNode =
  | ts.FunctionDeclaration
  | ts.FunctionExpression
  | ts.ArrowFunction
  | ts.MethodDeclaration
  | ts.ConstructorDeclaration
  | ts.GetAccessorDeclaration
  | ts.SetAccessorDeclaration;

interface Scope {
  decisions: number;
}

interface NameContext {
  readonly exported: ReadonlySet<string>;
  readonly source: ts.SourceFile;
}

function scriptKind(path: string): ts.ScriptKind {
  if (path.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (path.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(path)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

// The three predicates below intentionally mirror astAnalyzer.ts (a frozen module).
// tests/pbt/functionRanges.test.ts proves both implementations stay equivalent.
function isFunctionBoundary(node: ts.Node): node is FunctionNode {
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

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return modifiers?.some((modifier) => modifier.kind === kind) ?? false;
}

/** Names exported through `export { a, b as c }` and `export default a`. */
function exportedNames(source: ts.SourceFile): Set<string> {
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isExportAssignment(statement) && ts.isIdentifier(statement.expression)) {
      names.add(statement.expression.text);
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier === undefined &&
      statement.exportClause !== undefined &&
      ts.isNamedExports(statement.exportClause)
    ) {
      for (const element of statement.exportClause.elements) names.add((element.propertyName ?? element.name).text);
    }
  }
  return names;
}

function isExportedTopLevel(declaration: ts.Node, name: string, ctx: NameContext): boolean {
  return (
    ts.isSourceFile(declaration.parent) &&
    (hasModifier(declaration, ts.SyntaxKind.ExportKeyword) || ctx.exported.has(name))
  );
}

function propertyName(name: ts.PropertyName, source: ts.SourceFile): string {
  const literal = ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name);
  return literal || ts.isPrivateIdentifier(name) ? name.text : name.getText(source);
}

function describeExpression(node: ts.ArrowFunction | ts.FunctionExpression, ctx: NameContext) {
  const parent = node.parent;
  if (ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)) {
    const statement = parent.parent.parent;
    const name = parent.name.text;
    return { name, exported: ts.isVariableStatement(statement) && isExportedTopLevel(statement, name, ctx) };
  }
  if (ts.isExportAssignment(parent)) return { name: "default", exported: ts.isSourceFile(parent.parent) };
  const own = ts.isFunctionExpression(node) ? node.name?.text : undefined;
  return { name: own ?? "(anonymous)", exported: false };
}

function describeMember(
  node: ts.MethodDeclaration | ts.ConstructorDeclaration | ts.GetAccessorDeclaration | ts.SetAccessorDeclaration,
  ctx: NameContext,
) {
  const owner = node.parent;
  if (!ts.isClassLike(owner)) {
    return { name: ts.isConstructorDeclaration(node) ? "constructor" : propertyName(node.name, ctx.source), exported: false };
  }
  const className = owner.name?.text ?? "default";
  const hidden = hasModifier(node, ts.SyntaxKind.PrivateKeyword) || hasModifier(node, ts.SyntaxKind.ProtectedKeyword);
  return {
    name: ts.isConstructorDeclaration(node) ? className : propertyName(node.name, ctx.source),
    exported: isExportedTopLevel(owner, className, ctx) && !hidden,
  };
}

function describeFunction(node: FunctionNode, ctx: NameContext): { name: string; exported: boolean } {
  if (ts.isFunctionDeclaration(node)) {
    const name = node.name?.text ?? "default";
    return { name, exported: isExportedTopLevel(node, name, ctx) };
  }
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return describeExpression(node, ctx);
  return describeMember(node, ctx);
}

const lineOf = (source: ts.SourceFile, position: number): number =>
  source.getLineAndCharacterOfPosition(position).line + 1;

/** Pure, deterministic extraction of every function with its range, export status and CC. */
export function analyzeFunctions(path: string, text: string): FileFunctions {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, scriptKind(path));
  const ctx: NameContext = { exported: exportedNames(source), source };
  const functions: FunctionInfo[] = [];
  const moduleScope: Scope = { decisions: 0 };

  const visit = (node: ts.Node, scope: Scope): void => {
    if (isFunctionBoundary(node)) {
      const own: Scope = { decisions: 0 };
      ts.forEachChild(node, (child) => visit(child, own));
      const { name, exported } = describeFunction(node, ctx);
      const startLine = lineOf(source, node.getStart(source));
      functions.push({ name, exported, startLine, endLine: lineOf(source, node.getEnd()), cc: 1 + own.decisions });
      return;
    }
    if (isDecisionPoint(node)) scope.decisions += 1;
    ts.forEachChild(node, (child) => visit(child, scope));
  };

  visit(source, moduleScope);
  functions.sort((a, b) => a.startLine - b.startLine || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { functions, moduleCC: moduleScope.decisions > 0 ? 1 + moduleScope.decisions : 0 };
}

/** Every identifier used in the code (comments and string contents excluded). */
export function collectIdentifiers(path: string, text: string): ReadonlySet<string> {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, false, scriptKind(path));
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) names.add(node.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return names;
}
