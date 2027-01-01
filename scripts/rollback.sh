#!/usr/bin/env bash
# Rolls the app back to an earlier version (the code only — data stays; schema changes are additive).
#   ./scripts/rollback.sh            → the commit before the current one
#   ./scripts/rollback.sh <tag|sha>  → that version
set -euo pipefail
cd "$(dirname "$0")/.."
to="${1:-HEAD~1}"
echo "→ rolling back from $(git log -1 --format='%h %s') to $(git log -1 --format='%h %s' "$to")"
git checkout --quiet "$to"
docker compose up -d --build
echo "✓ rolled back. To return to the latest: git checkout <branch> && ./scripts/deploy.sh"
