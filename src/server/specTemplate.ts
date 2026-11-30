import type { FileHaunt } from "../engine/types.js";

/** Name of the EARS specification written next to `target.json`. */
export const REQUIREMENTS_FILE = "requirements.md";

const fileNameOf = (filePath: string): string => filePath.slice(filePath.lastIndexOf("/") + 1);

/**
 * Deterministic EARS bootstrap skeleton for an exorcised file. It only uses the
 * offline metrics of necro-state.json; the Kiro agent refines the functional
 * requirements afterwards following the protocol of `.kiro/steering/rules.md`.
 * The file path is written verbatim so the Gatekeeper's MISSING_SPEC rule
 * recognises this spec as covering the file.
 */
export function renderRequirementsSkeleton(file: FileHaunt, slug: string): string {
  const fileName = fileNameOf(file.path);
  return [
    `# Requirements Specification: ${slug}`,
    "",
    "## 1. Target Metadata",
    `- File: \`${file.path}\``,
    `- Initial Haunt Score: \`${file.score}\`/100`,
    `- Max Cyclomatic Complexity (maxCC): \`${file.maxCC}\``,
    "- Status: Pending Exorcism (Spec-Driven Reconstruction)",
    "",
    "## 2. Formal Requirements (EARS Syntax)",
    "",
    "### 2.1 Ubiquitous Invariant",
    `- The system SHALL isolate all business logic of \`${fileName}\` within strict TypeScript types with zero \`any\`.`,
    "",
    "### 2.2 Functional Behavior (To be refined via Kiro causal analogy)",
    `- WHEN an operation is invoked on \`${fileName}\` THEN the system SHALL preserve transactional atomicity.`,
    "- WHILE processing data THEN the system SHALL validate all inputs against strict schema boundaries.",
    "- IF an unhandled edge case occurs THEN the system SHALL fail safely and log deterministic context.",
    "",
    "### 2.3 Verification & Quality Gate",
    "- The system SHALL provide a 100% mirror test suite reducing the Haunt Score below 35.",
    "",
  ].join("\n");
}
