#!/usr/bin/env bash
# One-command update of the whole installation:  ./scripts/deploy.sh [git-ref]   (default: pull the current branch)
# check .env → back up → pull code → (AI=1: deploy the ai stack) → deploy the buzz stack → health check.
# If the buzz stack fails its health check, the code goes back to the previous commit and is redeployed.
# The stacks can also be deployed on their own: ./scripts/deploy-ai.sh, ./scripts/deploy-buzz.sh
. "$(dirname "$0")/lib.sh"
ref="${1:-}"
"$ROOT/scripts/check-env.sh"
prev=$(git rev-parse HEAD)
if buzz_dc ps --status running mongo 2>/dev/null | grep -q mongo; then "$ROOT/scripts/backup.sh"; fi
git fetch --all --tags --quiet
if [ -n "$ref" ]; then git checkout --quiet "$ref"; else git pull --ff-only --quiet; fi
info "deploying $(git log -1 --format='%h %s')"
[ "${AI:-0}" = 1 ] && "$ROOT/scripts/deploy-ai.sh"
if "$ROOT/scripts/deploy-buzz.sh"; then
  git rev-parse HEAD > .last-good-deploy; ok "SampBuzz is up ($(git log -1 --format=%h))"
else
  warn "deploy failed — rolling back to ${prev:0:7}"
  git checkout --quiet "$prev"; buzz_dc up -d --build; exit 1
fi
