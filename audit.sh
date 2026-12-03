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

fail() { printf 'Error: %s\n' "$1" >&2; return 1; }

# Strips surrounding blanks, CR (input piped from Windows) and quotes of a pasted path.
trim() {
  local value="${1//$'\r'/}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  value="${value#\"}"
  printf '%s' "${value%\"}"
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
    echo "Cloning $url into $dir" >&2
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
    echo "Auditing $dir (100% local, no data sent anywhere)..."
    node dist/cli/index.js scan "$dir" --out "$report"
  ) || { fail "the audit failed."; return 1; }
  echo
  echo "Report: $report"
  local answer=""
  read -r -p "Load this result into the 3D Crypt? (Y/N) " answer || true
  case "$(trim "$answer" | tr '[:lower:]' '[:upper:]')" in
    Y | YES | O | OUI) publish_report "$report" ;;
    *)
      echo "To explore it later in the Crypt, with exorcisms on this repository (port 3030 free):"
      echo "  node dist/server/index.js --repo \"$dir\" --state \"$report\""
      ;;
  esac
}

# The daemon re-reads public/necro-state.json on every GET /state, and the dashboard falls
# back to it offline: a browser refresh is enough to show the audited cemetery.
publish_report() {
  mkdir -p "$ROOT/public/data"
  cp -f "$1" "$ROOT/public/necro-state.json"
  cp -f "$1" "$ROOT/public/data/necro-state.json"
  echo "Repository successfully added to the Crypt registry"
  echo "Audit in progress on http://127.0.0.1:5173 (refresh the page; server started by npm run ui)"
  echo "Back to the necro-code-tomb cemetery: git checkout -- public/necro-state.json"
}

audit_target() {
  if is_git_url "$1"; then
    local dir
    dir="$(clone_repo "$1")" || return 1
    audit_dir "$dir"
  elif [[ -d "$1" ]]; then
    audit_dir "$1"
  else
    fail "neither a valid Git URL nor an existing folder: $1"
  fi
}

menu() {
  local choice url path
  while true; do
    echo
    echo "=== NECRO CODE TOMB - AUTOMATED AUDIT ==="
    echo "[A] Clone and audit a remote Git repository"
    echo "[B] Audit a local repository"
    echo "[Q] Quit"
    read -r -p "Your choice: " choice || return 0
    # tr instead of ${choice^^}: macOS still ships bash 3.2.
    case "$(printf '%s' "$choice" | tr '[:lower:]' '[:upper:]' | tr -d '[:space:]')" in
      A)
        read -r -p "Enter Git repository URL: " url || return 0
        url="$(trim "$url")"
        local dir
        if dir="$(clone_repo "$url")"; then audit_dir "$dir" || true; fi
        ;;
      B)
        read -r -p "Enter local path: " path || return 0
        path="$(trim "$path")"
        if [[ -d "$path" ]]; then audit_dir "$path" || true; else fail "folder not found: $path" || true; fi
        ;;
      Q) return 0 ;;
      *) echo "Unknown choice: type A, B or Q." ;;
    esac
  done
}

if [[ $# -gt 0 ]]; then
  audit_target "$(trim "$1")"
else
  menu
fi
