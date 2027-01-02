#!/usr/bin/env bash
# Rolls the buzz stack back to an earlier version (code only — data stays; schema changes are additive).
#   ./scripts/rollback.sh            → the commit before the current one
#   ./scripts/rollback.sh <tag|sha>  → that version
. "$(dirname "$0")/lib.sh"
to="${1:-HEAD~1}"
info "rolling back from $(git log -1 --format='%h %s') to $(git log -1 --format='%h %s' "$to")"
git checkout --quiet "$to"
buzz_dc up -d --build
ok "rolled back. To return to the latest: git checkout <branch> && ./scripts/deploy.sh"
