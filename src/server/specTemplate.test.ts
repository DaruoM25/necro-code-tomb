import { describe, expect, it } from "vitest";
import { mentionsPath } from "../engine/gatekeeper.js";
import { computeFileHaunt } from "../engine/hauntScore.js";
import { REQUIREMENTS_FILE, renderRequirementsSkeleton } from "./specTemplate.js";

const AS_OF = 1_800_000_000;
const haunt = (path: string, maxCC: number) =>
  computeFileHaunt(
    { path, lines: 61, functionCount: 1, maxCC, avgCC: maxCC },
    { path, lastCommitEpoch: AS_OF - 547 * 86_400, commitCount: 1, authorCount: 1 },
    false,
    AS_OF,
  );

describe("renderRequirementsSkeleton", () => {
  const file = haunt("fixtures/cursedLegacySpaghetti.ts", 34);
  const text = renderRequirementsSkeleton(file, "fixtures-cursedlegacyspaghetti-ts");

  it("renders the exact approved skeleton", () => {
    expect(text).toBe(
      [
        "# Requirements Specification: fixtures-cursedlegacyspaghetti-ts",
        "",
        "## 1. Target Metadata",
        "- File: `fixtures/cursedLegacySpaghetti.ts`",
        "- Initial Haunt Score: `90`/100",
        "- Max Cyclomatic Complexity (maxCC): `34`",
        "- Status: Pending Exorcism (Spec-Driven Reconstruction)",
        "",
        "## 2. Formal Requirements (EARS Syntax)",
        "",
        "### 2.1 Ubiquitous Invariant",
        "- The system SHALL isolate all business logic of `cursedLegacySpaghetti.ts` within strict TypeScript types with zero `any`.",
        "",
        "### 2.2 Functional Behavior (To be refined via Kiro causal analogy)",
        "- WHEN an operation is invoked on `cursedLegacySpaghetti.ts` THEN the system SHALL preserve transactional atomicity.",
        "- WHILE processing data THEN the system SHALL validate all inputs against strict schema boundaries.",
        "- IF an unhandled edge case occurs THEN the system SHALL fail safely and log deterministic context.",
        "",
        "### 2.3 Verification & Quality Gate",
        "- The system SHALL provide a 100% mirror test suite reducing the Haunt Score below 35.",
        "",
      ].join("\n"),
    );
  });

  it("is deterministic and every requirement carries a SHALL clause", () => {
    expect(renderRequirementsSkeleton(file, "s")).toBe(renderRequirementsSkeleton(file, "s"));
    const requirements = text.split("\n").filter((line) => line.startsWith("- ") && !/^- (File|Initial|Max|Status)/.test(line));
    expect(requirements).toHaveLength(5);
    expect(requirements.every((line) => line.includes(" SHALL "))).toBe(true);
  });

  it("mentions the source path so the Gatekeeper MISSING_SPEC rule is satisfied", () => {
    expect(mentionsPath(text, "fixtures/cursedLegacySpaghetti.ts")).toBe(true);
  });

  it("uses the bare file name for root-level files", () => {
    const root = renderRequirementsSkeleton(haunt("legacy.ts", 3), "legacy-ts");
    expect(root).toContain("- File: `legacy.ts`");
    expect(root).toContain("logic of `legacy.ts` within");
    expect(REQUIREMENTS_FILE).toBe("requirements.md");
  });
});
