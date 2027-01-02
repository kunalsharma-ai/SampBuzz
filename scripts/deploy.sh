#!/usr/bin/env bash
# One-command deploy / update on the VPS:  ./scripts/deploy.sh [git-ref]   (default: the current branch, pulled)
# Steps: check .env → back up → pull → build → start → wait for /healthz. If the health check fails it rolls
# back to the previous commit automatically. Add AI=1 to also start the optional self-hosted AI models.
set -euo pipefail
cd "$(dirname "$0")/.."
ref="${1:-}"
./scripts/check-env.sh
docker network inspect publicweb >/dev/null 2>&1 || docker network create publicweb
prev=$(git rev-parse HEAD)
if docker compose ps --status running mongo 2>/dev/null | grep -q mongo; then ./scripts/backup.sh; fi
git fetch --all --tags --quiet
if [ -n "$ref" ]; then git checkout --quiet "$ref"; else git pull --ff-only --quiet; fi
now=$(git rev-parse HEAD); echo "→ deploying $(git log -1 --format='%h %s')"
profiles=(); [ "${AI:-0}" = 1 ] && profiles=(--profile ai)
docker compose "${profiles[@]}" build --pull
docker compose "${profiles[@]}" up -d --remove-orphans
healthy=0
for i in $(seq 1 30); do
  if docker compose exec -T sampbuzz wget -qO- http://127.0.0.1/healthz 2>/dev/null | grep -q '"ok":true'; then healthy=1; break; fi
  sleep 3
done
if [ $healthy = 1 ]; then
  echo "$now" > .last-good-deploy; echo "✓ SampBuzz is up ($(git log -1 --format=%h))"; docker compose ps
else
  echo "✗ health check failed — rolling back to ${prev:0:7}"; docker compose logs --tail=60 api
  git checkout --quiet "$prev"; docker compose "${profiles[@]}" up -d --build; exit 1
fi
