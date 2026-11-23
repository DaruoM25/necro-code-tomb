# Requirements — NecroSpec Gatekeeper (Milestone 2.2)

## Introduction

The Gatekeeper blocks a commit when the staged changes touch complex code that is
not backed by tests or by a formal specification. It runs offline, reads only the
Git index, and is fully deterministic.

Components covered by this specification:

- `src/engine/gatekeeper.ts` — blocking rules, report and rendering
- `src/engine/stagedSnapshot.ts` — read-only view of the Git index
- `src/engine/functionRanges.ts` — per-function line ranges and cyclomatic complexity
- `src/cli/index.ts` — `necro check-staged` command
- `scripts/gateHook.ts` — Kiro `PreToolUse` adapter used by `.kiro/hooks/pre-commit.json`

Glossary:

- **Staged snapshot**: the content `git commit` would record (the index), never the working tree.
- **Touched function**: a function whose line range overlaps a staged diff hunk; every function of an added or renamed file is touched.
- **Mirror test**: a tracked or staged `<stem>.test.ts` or `<stem>.spec.ts` whose stem equals the source file stem.
- **CC**: cyclomatic complexity, computed exactly as `src/engine/astAnalyzer.ts` does.

## Causal invariants

1. **Monotonic relief**: adding a mirror test or a spec never adds a violation.
2. **Locality**: a function the diff does not touch never produces a violation.
3. **Determinism**: the same staged snapshot always yields the same report, in the same order.
4. **Fail-closed**: an internal failure of the gate never lets a commit through.

## Requirement 1 — Staged snapshot

**User story:** As a developer, I want the gate to judge exactly what I am committing, so that unstaged edits neither hide nor create violations.

1. WHEN `necro check-staged` runs THEN the Gatekeeper SHALL read file contents from the Git index only.
2. WHEN a file is added, modified or renamed in the index THEN the Gatekeeper SHALL treat it as a candidate; WHEN a file is deleted THEN the Gatekeeper SHALL ignore it.
3. WHEN a candidate file is newly added or renamed THEN the Gatekeeper SHALL consider all of its functions touched.
4. WHEN a candidate file is modified THEN the Gatekeeper SHALL consider touched only the functions overlapping a hunk of `git diff --cached -U0`.
5. WHEN a path is a declaration file, a test file, a `*.config.*` file, or lies under `fixtures/`, `tests/`, `scripts/`, `docs/`, `public/`, `dist/`, `coverage/`, `.kiro/` or `node_modules/` THEN the Gatekeeper SHALL not audit it.
6. WHEN the repository has no commit yet THEN the Gatekeeper SHALL still audit the staged files.

## Requirement 2 — Mirror test rule

**User story:** As a reviewer, I want every complex public function to be exercised by its own test file, so that refactoring it is safe.

1. WHEN a touched exported function has CC >= 5 AND no mirror test exists in the index THEN the Gatekeeper SHALL report `NO_MIRROR_TEST`.
2. WHEN a touched exported function has CC >= 5 AND no mirror test references its name as a code identifier THEN the Gatekeeper SHALL report `UNTESTED_FUNCTION`.
3. WHEN a function name appears in a mirror test only inside comments or string literals THEN the Gatekeeper SHALL not count it as referenced.
4. WHEN a function is not exported OR has CC < 5 THEN the Gatekeeper SHALL not apply the mirror test rule to it.

## Requirement 3 — Specification rule

**User story:** As an architect, I want very complex code to carry a formal intent, so that its behaviour can be resurrected and verified.

1. WHEN a touched function has CC >= 20 AND no `.kiro/specs/<name>/requirements.md` in the index mentions the source path as a whole token THEN the Gatekeeper SHALL report `MISSING_SPEC`.
2. WHEN a function reaches both thresholds THEN the Gatekeeper SHALL report the test rule before the spec rule.

## Requirement 4 — CLI contract

**User story:** As a hook author, I want stable output and exit codes, so that automation can rely on them.

1. WHEN no violation is found THEN `necro check-staged` SHALL print `necro check-staged: OK (<n> file(s) checked)` on stdout and exit with code 0.
2. WHEN at least one violation is found THEN `necro check-staged` SHALL print an ASCII report grouped by file on stderr and exit with code 1.
3. IF the gate fails internally (for example outside a Git repository) THEN `necro check-staged` SHALL print a `GATE_ERROR` message on stderr and exit with code 1.
4. IF the command line is invalid THEN the CLI SHALL exit with code 2.

## Requirement 5 — Kiro hook adapter

**User story:** As a team lead, I want the agent to be unable to commit around the gate.

1. WHEN Kiro fires `PreToolUse` for a tool that is not a shell tool THEN the adapter SHALL exit with code 0 without building anything.
2. WHEN the shell command contains no `git commit` outside quoted strings THEN the adapter SHALL exit with code 0.
3. WHEN the shell command runs `git commit` with `--no-verify` or `-n` THEN the adapter SHALL exit with code 1.
4. WHEN the shell command runs `git commit` THEN the adapter SHALL build the CLI, run `necro check-staged` in the commit directory (honouring `git -C <dir>`) and forward its exit code.
5. IF the payload cannot be parsed THEN the adapter SHALL exit with code 0; IF the build fails before a commit THEN the adapter SHALL exit with code 1.
