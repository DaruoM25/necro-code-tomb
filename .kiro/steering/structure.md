# Architecture Map & Component Registry — NecroSpec

## 1. Certified & Frozen Components (DO NOT MODIFY)

> These components are 100% covered by tests, contract-compliant, and validated by the Zero-Warning Gate (320 passing tests at the close of Phase 2):

* `src/engine/types.ts`: Core strict type definitions (`FileHaunt`, `NecroState`, `FileGitStats`, etc.).
* `src/engine/hauntScore.ts`: Pure mathematical scoring engine (0 to 100) formally verified via Property-Based Testing (`fast-check`).
* `src/engine/astAnalyzer.ts`: AST parser calculating cyclomatic complexity (`maxCC`).
* `src/engine/gitScanner.ts`: Deterministic local Git history extractor (`git log`).
* `src/engine/stateGuard.ts` & `stateExporter.ts`: Runtime schema validation and atomic export to `public/necro-state.json`.
* `src/engine/sourceFiles.ts` & `scan.ts`: Recursive directory traversal and CLI scan orchestrator.
* `src/server/`: Lightweight local RPC server on `127.0.0.1:3030` conforming to `docs/openapi.yaml` (routes `/state`, `/scan`, `/exorcise`, loopback-only with 403 DNS rebinding protection).
* Phase 2 Gatekeeper: `src/engine/gatekeeper.ts`, `stagedSnapshot.ts`, `functionRanges.ts`, `gitExec.ts`, `scripts/gateHook.ts`, `.kiro/hooks/pre-commit.json` and the `necro check-staged` command (exit 0 = OK, 1 = blocked).
* Phase 3.1 2D dashboard: `public/index.html`, `public/style.css`, `public/app.js`, `public/js/` (`model.js`, `api.js`, `vie## 2. Active Scope ? Phase 3.2: 3D Immersive Crypt (Three.js)

> During current tasks, focus interventions EXCLUSIVELY on:

* `public/js/3d/layout.js`: Pure, deterministic placement and sizing of tombstones (one aisle per zone).
* `public/js/3d/scene.js`: WebGL renderer, perspective camera, `THREE.FogExp2`, ambient and spectral lights, pausable render loop.
* `public/js/3d/tombs.js`: Procedural tombstones by score band (green 0?34, orange 35?75, red 76?100) and spectral illumination.
* `public/js/3d/interaction.js`: Raycaster hover tooltip and click details panel (reusing `createStele` and `runRitual`).
* `public/js/3d/controls.js`: Home-made orbit camera with inertia, bounded angles and `prefers-reduced-motion` support.
* `public/js/3d/crypt.js`: 3D entry point (`mountCrypt`), lazily imported by `public/app.js` on the first switch to 3D.
* `scripts/dashboardCsp.ts` and the `/vendor/three/` route of `scripts/serveDashboard.ts` (whitelist: `three.module.js`, `three.core.js`), with the import map authorised by its SHA-256 hash in the CSP.

## 3. Future Scope

* To be defined after Phase 3.2.

 browser code and its tests (`tests/ui/`, `tests/pbt/dashboardModel.test.ts`).

## 3. Future Scope — Phase 3.2: 3D Code Tomb

* `public/`: Three.js / WebGL crypt view mounted behind the 3D/2D toggle, consuming `necro-state.json` and triggering `POST /exorcise`.
## 4. Strict Navigation & Context Rules (Token Economy)

1. **Strict Isolation**: When assigned a task, read and modify ONLY the files directly relevant to that module.
2. **No Unprompted Global Scans**: Never traverse or re-analyze the entire codebase unless explicitly instructed.
3. **Preserve Validated Base**: Never rewrite, refactor, or rename modules listed in Section 1.

## 5. Structural Constraints & Modularity

- File length limit: Strictly under 200 lines per file (enforced by AST check).
- Single Responsibility Principle (SRP): One clear purpose per file.
- Directory layout: Use `.kiro/hooks/` for declarative hook JSONs and `tests/pbt/` for property-based test suites.
