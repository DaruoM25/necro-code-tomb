#!/usr/bin/env bash
# NecroSpec Code Tomb - resets the exorcism demo so the ritual can be replayed on the same
# data without BRANCH_CONFLICT:
#   1. backs up, then cleans the spec folders written by POST /exorcise (.kiro/specs/<slug>/
#      holding a target.json); hand-written specs (no target.json) are never touched;
#   2. switches back to the main branch;
#   3. deletes every local exorcism/* branch (tips printed so each one can be recovered).
# Usage: ./reset-exorcisms.sh        (main branch: master, or NECRO_MAIN_BRANCH)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MAIN="${NECRO_MAIN_BRANCH:-master}"
SPECS=".kiro/specs"
BACKUP=".kiro/exorcism-backups/$(date +%Y%m%d-%H%M%S)"

fail() { printf 'Error: %s\n' "$1" >&2; exit 1; }

cd "$ROOT"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "$ROOT is not an accessible Git repository."
git show-ref --verify --quiet "refs/heads/$MAIN" || fail "branch $MAIN does not exist (set NECRO_MAIN_BRANCH)."

backed_up=0
removed=0
restored=0

# Brings every ritual spec folder back to its committed version (or removes it if never committed).
clean_ritual_specs() {
  local dir
  for dir in "$SPECS"/*/; do
    dir="${dir%/}"
    [[ -f "$dir/target.json" ]] || continue
    if [[ "${1:-}" == "backup" ]]; then
      mkdir -p "$BACKUP"
      cp -R "$dir" "$BACKUP/"
      backed_up=$((backed_up + 1))
    fi
    git restore --source=HEAD --staged --worktree -- "$dir" >/dev/null 2>&1 || true
    git clean -fdq -- "$dir"
    rmdir "$dir" 2>/dev/null || true
  done
}

echo "=== NECRO CODE TOMB - EXORCISM RESET ==="
[[ -d "$SPECS" ]] && clean_ritual_specs backup

current="$(git branch --show-current)"
if [[ "$current" != "$MAIN" ]]; then
  git switch --quiet "$MAIN" || fail "cannot switch back to $MAIN (local changes?). Nothing was deleted outside $SPECS."
fi
# Second pass: ritual folders committed on the main branch get back their committed version.
[[ -d "$SPECS" ]] && clean_ritual_specs

for dir in "$SPECS"/*/; do
  [[ -f "${dir%/}/target.json" ]] && restored=$((restored + 1))
done
removed=$((backed_up > restored ? backed_up - restored : 0))

deleted=0
while read -r name sha; do
  [[ -n "$name" ]] || continue
  ahead="$(git rev-list --count "$MAIN..$name")"
  git branch -D --quiet "$name"
  deleted=$((deleted + 1))
  if [[ "$ahead" -gt 0 ]]; then
    echo "  - deleted $name ($sha, $ahead commit(s) not in $MAIN; recover with: git branch $name $sha)"
  else
    echo "  - deleted $name ($sha)"
  fi
done < <(git for-each-ref --format='%(refname:short) %(objectname:short)' 'refs/heads/exorcism/')

echo
echo "Exorcism branches deleted: $deleted"
echo "Ritual folders cleaned in $SPECS: $removed removed, $restored reverted to $MAIN"
[[ "$backed_up" -gt 0 ]] && echo "Backup before cleanup: $BACKUP"
echo "Current branch: $(git branch --show-current)"
echo "Clean state: ready for a new demonstration."
