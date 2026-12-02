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

fail() { printf 'Erreur : %s\n' "$1" >&2; return 1; }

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
    fail "Nom de depot invalide dans l URL : $1"
    return 1
  fi
  printf '%s' "$name"
}

clone_repo() {
  local url="$1" name dir
  is_git_url "$url" || { fail "URL refusee : utilisez https://, ssh:// ou git@ (ex. https://github.com/sindresorhus/chalk.git)."; return 1; }
  name="$(repo_name "$url")" || return 1
  dir="$REPOS_DIR/$name"
  mkdir -p "$REPOS_DIR"
  if [[ -d "$dir/.git" ]]; then
    echo "Depot deja clone : mise a jour de $dir" >&2
    git -C "$dir" pull --ff-only >&2 || { fail "git pull a echoue."; return 1; }
  elif [[ -e "$dir" ]]; then
    fail "$dir existe deja et n est pas un depot Git."
    return 1
  else
    # Full history: the Haunt Score needs every commit date.
    echo "Clonage de $url dans $dir" >&2
    git clone -- "$url" "$dir" >&2 || { fail "git clone a echoue."; return 1; }
  fi
  printf '%s' "$dir"
}

audit_dir() {
  local dir name report
  dir="$(cd "$1" && pwd)" || { fail "Dossier introuvable : $1"; return 1; }
  name="$(basename "$dir")"
  mkdir -p "$REPORTS_DIR"
  report="$REPORTS_DIR/$name.necro-state.json"
  (
    cd "$ROOT"
    [[ -d node_modules ]] || npm ci --silent
    npm run build --silent
    echo
    echo "Analyse de $dir (100 % locale, aucune donnee envoyee)..."
    node dist/cli/index.js scan "$dir" --out "$report"
  ) || { fail "L analyse a echoue."; return 1; }
  echo
  echo "Rapport : $report"
  local answer=""
  read -r -p "Voulez-vous charger ce resultat dans la Crypte 3D ? (O/N) " answer || true
  case "$(trim "$answer" | tr '[:lower:]' '[:upper:]')" in
    O | OUI | Y | YES) publish_report "$report" ;;
    *)
      echo "Pour l explorer plus tard dans la crypte, avec exorcismes sur ce depot (port 3030 libre) :"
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
  echo "Crypte chargee : rafraichissez http://127.0.0.1:5173/ (serveur lance par npm run ui)."
  echo "Retour au cimetiere de necro-code-tomb : git checkout -- public/necro-state.json"
}

audit_target() {
  if is_git_url "$1"; then
    local dir
    dir="$(clone_repo "$1")" || return 1
    audit_dir "$dir"
  elif [[ -d "$1" ]]; then
    audit_dir "$1"
  else
    fail "Ni une URL Git valide ni un dossier existant : $1"
  fi
}

menu() {
  local choice url path
  while true; do
    echo
    echo "=== NECRO CODE TOMB - AUDIT AUTOMATIQUE ==="
    echo "[A] Cloner et analyser un depot Git public distant"
    echo "[B] Analyser un repertoire de projet local existant"
    echo "[Q] Quitter"
    read -r -p "Votre choix : " choice || return 0
    # tr instead of ${choice^^}: macOS still ships bash 3.2.
    case "$(printf '%s' "$choice" | tr '[:lower:]' '[:upper:]' | tr -d '[:space:]')" in
      A)
        read -r -p "Entrez l URL Git du projet : " url || return 0
        url="$(trim "$url")"
        local dir
        if dir="$(clone_repo "$url")"; then audit_dir "$dir" || true; fi
        ;;
      B)
        read -r -p "Entrez le chemin du projet local : " path || return 0
        path="$(trim "$path")"
        if [[ -d "$path" ]]; then audit_dir "$path" || true; else fail "Dossier introuvable : $path" || true; fi
        ;;
      Q) return 0 ;;
      *) echo "Choix inconnu : tapez A, B ou Q." ;;
    esac
  done
}

if [[ $# -gt 0 ]]; then
  audit_target "$(trim "$1")"
else
  menu
fi
