# NecroSpec · Code Tomb

> **Kiroween 2026 — Costume Contest**  
> Turn legacy technical debt into an interactive 3D haunted graveyard and exorcise cursed TypeScript files into Kiro EARS specifications.

- **Demo Video**: https://www.youtube.com/watch?v=5NpFqcTwBPA
- **Static Browser Demo (GitHub Pages)**: https://daruom25.github.io/necro-code-tomb/

---

## 1. Overview

**NecroSpec Code Tomb** is an offline-first Haunt Score engine and 2D/3D visual crypt for TypeScript repositories. It scores source files using Git inactivity, cyclomatic complexity (AST), and missing mirror tests, exposes the state through a loopback-only local RPC daemon (`127.0.0.1:3030`), and turns remediation into a Spec-Driven Development ritual:

- **2D Dashboard & 3D Haunted Crypt** (vanilla ES modules + Three.js, zero bundler required).
- **Trilingual UI (`FR` / `EN` / `AR` with RTL support)**.
- **Exorcism Ritual**: creates a dedicated local `exorcism/<slug>` Git branch and generates a deterministic Kiro EARS spec skeleton under `.kiro/specs/<slug>/`.
- **External Project Exhumation**: audit and inspect external Git repositories or local folders right from the UI or one-shot audit scripts (`audit.ps1` / `audit.sh`).
- **Pre-Commit Gatekeeper**: blocks staging complex functions without mirror tests.

---

## 2. Prerequisites & Installation

- **Node.js** `>= 20.0.0` (uses `--experimental-strip-types` for TypeScript scripts)
- **Git** (available in `PATH`)

```bash
git clone https://github.com/DaruoM25/necro-code-tomb.git
cd necro-code-tomb
npm install
```

---

## 3. Running Locally (RPC Server + Dashboard UI)

Start the local RPC daemon and the read-only dashboard server in two terminals:

**Terminal 1 — Local RPC daemon (`http://127.0.0.1:3030`, loopback only):**
```bash
npm run server
```

**Terminal 2 — Dashboard UI (`http://127.0.0.1:5173`, loopback only):**
```bash
npm run ui
```

Then open **http://127.0.0.1:5173** in your browser.  
*(If the RPC daemon is offline, the dashboard automatically falls back to the static snapshot `public/necro-state.json` in read-only mode.)*

---

## 4. Exploring in the Browser

1. **2D View / 3D Crypt**: Toggle between the 2D autopsy grid and the interactive Three.js 3D graveyard (`Vue 3D` / `3D View`). Filter tombstones by directory zone and Haunt Score band (Healthy `0–34`, Aging `35–75`, Cursed `76–100`).
2. **Language Switch (`FR` / `EN` / `AR`)**: Switch languages live from the header; selecting `AR` activates full RTL layout.
3. **Exorcise a Tombstone**: Select a cursed file and trigger the exorcism ritual. The daemon creates a local `exorcism/<slug>` branch and writes `requirements.md` (EARS skeleton) + `target.json` inside `.kiro/specs/<slug>/`.
   - **Important**: The target repository's Git working tree must be **clean** (`nothing to commit, working tree clean`) before running an exorcism; otherwise the daemon safely refuses with `DIRTY_WORKING_TREE`.
   - To clean up local exorcism branches after testing:
     ```bash
     npm run clean:exorcisms
     ```
4. **Exhume an External Project**: Click **Exhume a project** in the header (requires `npm run server`) to audit a Git URL or local repository path and switch between audited projects from the header selector.

---

## 5. CLI, Gatekeeper & Tests

All scripts are defined in `package.json`:

| Command | Description |
| :--- | :--- |
| `npm run build` | Compile CLI and RPC server to `dist/` (`tsc -p tsconfig.build.json`) |
| `npm run necro -- scan <dir> [--as-of YYYY-MM-DD]` | Build and run the CLI Haunt Score scanner |
| `npm run necro:gate` | Run the Kiro `PreToolUse` Gatekeeper hook adapter (`scripts/gateHook.ts`) |
| `npm run check` | Full verification suite: `typecheck` + `typecheck:ui` + `lint` (`--max-warnings 0`) + `rules` + `test` |
| `npm run typecheck` | Type-check Node/CLI/server sources (`tsc --noEmit`) |
| `npm run typecheck:ui` | Type-check browser dashboard sources (`tsc -p tsconfig.ui.json`) |
| `npm run lint` | Run ESLint with zero warnings allowed |
| `npm run rules` | Enforce repository rules (`<= 200` lines/file, no `any`) |
| `npm test` | Run the full Vitest suite (unit, property-based, contract, UI, E2E) |
| `npm run test:coverage` | Engine coverage check (`src/engine/**`) |
| `npm run test:coverage:server` | RPC server coverage check (`src/server/**`) |
| `npm run clean:exorcisms` | Safely reset local `exorcism/*` branches (`reset-exorcisms.sh`) |

---

## 6. `.kiro/` Structure & License

### `.kiro/` Directory
- **`.kiro/steering/`**: Project steering documents (`product.md`, `rules.md`, `structure.md`, `tech.md`).
- **`.kiro/hooks/`**: Kiro hook configuration (`pre-commit.json` wired to the NecroSpec Gatekeeper).
- **`.kiro/specs/`**: Kiro EARS specifications (`gatekeeper/` and generated exorcism specs with `requirements.md` + `target.json`).

### License
This project is licensed under the **GNU Affero General Public License v3.0 (`AGPL-3.0-or-later`)** — see [LICENSE](./LICENSE) for the full text.
