#!/usr/bin/env bash
# NecroSpec Code Tomb - all-in-one audit: clone a public Git repository (or pick a local
# folder), compute its Haunt Score offline and write its necro-state.json report.
#   ./audit.sh                                            # interactive menu
#   ./audit.sh https://github.com/sindresorhus/chalk.git  # clone + audit
#   ./audit.sh ~/code/my-project                          # audit a local folder
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPOS_DIR="$ROOT/audited-repos"
REPORTS_DIR="$REPOS_DIR/reports"

# Outcomes of an audit besides 0 (done) and 1 (failure, already reported).
EXIT_REQUESTED=10
CONTINUE_REQUESTED=11

fail() { printf 'Dark magic failed: %s. The cemetery remains intact.\n' "${1%.}" >&2; return 1; }

# Strips surrounding blanks, CR (input piped from Windows) and quotes of a pasted path.
trim() {
  local value="${1//$'\r'/}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  value="${value#\"}"
  printf '%s' "${value%\"}"
}

# Curse classification, same bands as the engine and the Crypt (0-34 / 35-75 / 76-100).
curse_of() {
  if (($1 >= 76)); then echo "Cursed"; elif (($1 >= 35)); then echo "Senescent"; else echo "Restful"; fi
}

# https / ssh transports only: other transports (ext::, file::) can run commands.
is_git_url() { [[ "$1" =~ ^(https://|ssh://|git@)[^[:space:]]+$ ]]; }

repo_name() {
  local url="${1%/}"
  url="${url%.git}"
  local name="${url##*/}"
  name="${name##*:}"
  if [[ ! "$name" =~ ^[A-Za-z0-9._-]+$ || "$name" == "." || "$name" == ".." ]]; then
    fail "invalid repository name in URL: $1"
    return 1
  fi
  printf '%s' "$name"
}

clone_repo() {
  local url="$1" name dir
  is_git_url "$url" || { fail "URL rejected: use https://, ssh:// or git@ (e.g. https://github.com/sindresorhus/chalk.git)."; return 1; }
  name="$(repo_name "$url")" || return 1
  dir="$REPOS_DIR/$name"
  mkdir -p "$REPOS_DIR"
  if [[ -d "$dir/.git" ]]; then
    echo "Repository already cloned: updating $dir" >&2
    git -C "$dir" pull --ff-only >&2 || { fail "git pull failed."; return 1; }
  elif [[ -e "$dir" ]]; then
    fail "$dir already exists and is not a Git repository."
    return 1
  else
    # Full history: the Haunt Score needs every commit date.
    echo "Exhuming repository from the digital grave... ($url -> $dir)" >&2
    git clone -- "$url" "$dir" >&2 || { fail "git clone failed."; return 1; }
  fi
  printf '%s' "$dir"
}

audit_dir() {
  local dir name report
  dir="$(cd "$1" && pwd)" || { fail "folder not found: $1"; return 1; }
  name="$(basename "$dir")"
  mkdir -p "$REPORTS_DIR"
  report="$REPORTS_DIR/$name.necro-state.json"
  (
    cd "$ROOT"
    [[ -d node_modules ]] || npm ci --silent
    npm run build --silent
    echo
    echo "Casting AST inspection spells & measuring Git decay... (100% local, no data sent anywhere)"
  ) || { fail "the build failed."; return 1; }
  local scan summary score files untested
  scan="$(cd "$ROOT" && node dist/cli/index.js scan "$dir" --out "$report")" || { fail "the inspection failed."; return 1; }
  summary="$(node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log(`${s.totalScore} ${s.summary.fileCount} ${s.summary.untestedCount}`);' "$report")"
  read -r score files untested <<<"$summary"
  echo
  echo "Haunt Score computed: $score/100 - $(curse_of "$score") ($files files, $untested without mirror test)"
  echo "Most haunted graves:"
  printf '%s\n' "$scan" | grep -E '^[[:space:]]+[0-9]+[[:space:]]' || true
  echo "Report: $report"
  local answer="" next=""
  read -r -p "Inter this project in the 3D Crypt? (Y/N) " answer || true
  case "$(upper "$answer")" in
    Y | YES | O | OUI) ;;
    *)
      echo "To explore it later in the Crypt, with exorcisms on this repository (port 3030 free):"
      echo "  node dist/server/index.js --repo \"$dir\" --state \"$report\""
      return 0
      ;;
  esac
  # Writes public/data/projects/<name>.necro-state.json, public/data/necro-state.json and public/data/projects.json.
  (cd "$ROOT" && node dist/cli/index.js inter "$report" --name "$2" --path "$dir" >/dev/null) || { fail "the interment failed"; return 1; }
  echo
  echo "The project has been successfully interred in the Crypt!"
  echo "Inspect the tombstones on http://127.0.0.1:5173 (pick it in the project selector)"
  read -r -p "[C] Continue with another repository | [Q] Exit to the Crypt: " next || next="Q"
  [[ "$(upper "$next")" == "C" ]] && return "$CONTINUE_REQUESTED"
  return "$EXIT_REQUESTED"
}

upper() { trim "$1" | tr '[:lower:]' '[:upper:]'; }

# 0 = done, CONTINUE_REQUESTED = another repository, EXIT_REQUESTED = leave cleanly, 1 = failure (reported).
audit_url() {
  local dir name
  dir="$(clone_repo "$1")" || return 1
  name="$(repo_name "$1")" || return 1
  audit_dir "$dir" "$name"
}

audit_target() {
  if is_git_url "$1"; then
    audit_url "$1"
  elif [[ -d "$1" ]]; then
    audit_dir "$1" "$(basename "$(cd "$1" && pwd)")"
  else
    fail "neither a valid Git URL nor an existing folder: $1"
  fi
}

menu() {
  local choice url path status
  while true; do
    echo
    echo "=== ⚰️ NECRO CODE TOMB - CRYPT EXHUMATION PROTOCOL 🎃 ==="
    echo "[A] Clone and audit a remote Git repository"
    echo "[B] Audit a local repository"
    echo "[Q] Quit"
    read -r -p "Your choice: " choice || return 0
    status=0
    # tr instead of ${choice^^}: macOS still ships bash 3.2.
    case "$(upper "$choice")" in
      A)
        read -r -p "Enter Git repository URL: " url || return 0
        audit_url "$(trim "$url")" || status=$?
        ;;
      B)
        read -r -p "Enter local path: " path || return 0
        path="$(trim "$path")"
        if [[ -d "$path" ]]; then audit_target "$path" || status=$?; else fail "folder not found: $path" || true; fi
        ;;
      Q) return 0 ;;
      *) echo "Unknown choice: type A, B or Q." ;;
    esac
    [[ "$status" -eq "$EXIT_REQUESTED" ]] && return 0
  done
}

if [[ $# -gt 0 ]]; then
  status=0
  audit_target "$(trim "$1")" || status=$?
  if [[ "$status" -eq "$CONTINUE_REQUESTED" ]]; then
    menu
  elif [[ "$status" -ne 0 && "$status" -ne "$EXIT_REQUESTED" ]]; then
    exit 1
  fi
else
  menu
fi
exit 0
