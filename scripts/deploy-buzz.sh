#!/usr/bin/env bash
# Deploys / updates the SampBuzz application stack (buzz/compose.yml) on its own. Safe to run again.
#   ./scripts/deploy-buzz.sh            check → validate → create data dirs → build → start → health check
#   ./scripts/deploy-buzz.sh --fresh    allow starting with EMPTY data dirs even though old Docker volumes exist
# Never deletes containers, volumes or data.
. "$(dirname "$0")/lib.sh"
FRESH=0; [ "${1:-}" = "--fresh" ] && FRESH=1

need_file .env; need_file buzz/.env
"$ROOT/scripts/check-env.sh"
BUZZ_DATA_DIR="$(env_get buzz/.env BUZZ_DATA_DIR)"; need_abs_dir_var BUZZ_DATA_DIR "$BUZZ_DATA_DIR"
need_network publicweb
need_network ai-stack
check_project_owner buzz "$ROOT/buzz/compose.yml"

# The previous single-file deployment (Compose project "sampbuzz") must be stopped first: its gateway uses the
# same name on publicweb, and its data lives in Docker volumes that have to be copied (scripts/migrate-volumes.sh).
OLD_RUNNING=$(docker ps --filter label=com.docker.compose.project=sampbuzz --format '{{.Names}}' || true)
[ -z "$OLD_RUNNING" ] || die "The old SampBuzz deployment (project 'sampbuzz') is still running: $(echo $OLD_RUNNING). Follow the migration steps in README.md first."

info "validating buzz/compose.yml"
buzz_dc config -q && ok "compose configuration is valid"

info "pulling base images and building api / worker / web"
buzz_dc pull sampbuzz mongo redis
buzz_dc build --pull

info "preparing $BUZZ_DATA_DIR"
ensure_dir "$BUZZ_DATA_DIR" "0:0" 0755
for d in mongo mongo-config; do ensure_dir "$BUZZ_DATA_DIR/$d" "$(ids_of mongo:7 mongodb 999:999)" 0700; done
ensure_dir "$BUZZ_DATA_DIR/redis" "$(ids_of redis:7-alpine redis 999:1000)" 0700
ensure_dir "$BUZZ_DATA_DIR/media" "$(ids_of buzz-api node 1000:1000)" 0750

# Migration safety: an empty data dir while the old volume still holds data means the data was not copied yet.
if [ $FRESH = 0 ] && dir_is_empty "$BUZZ_DATA_DIR/mongo"; then
  for v in $(docker volume ls -q --filter label=com.docker.compose.project=sampbuzz); do
    case "$v" in *mongo-data) die "$BUZZ_DATA_DIR/mongo is empty but the old volume '$v' exists. Copy it first: ./scripts/migrate-volumes.sh --apply  (or run with --fresh for a brand-new install)";; esac
  done
fi

info "starting the buzz stack"
buzz_dc up -d --remove-orphans

healthy=0
for _ in $(seq 1 40); do
  if buzz_dc exec -T sampbuzz wget -qO- http://127.0.0.1/healthz 2>/dev/null | grep -Eq '"ok": ?true'; then healthy=1; break; fi
  sleep 3
done
buzz_dc ps
[ $healthy = 1 ] || { buzz_dc logs --tail=60 api; die "health check failed (/healthz)"; }
ok "buzz stack is up and healthy"
"$ROOT/scripts/stack.sh" buzz ai-check || warn "AI services not reachable from api/worker — fine if the ai stack is not deployed"
