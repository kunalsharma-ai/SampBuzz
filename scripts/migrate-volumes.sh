#!/usr/bin/env bash
# Copies the data of the OLD single-file deployment (Compose project "sampbuzz", Docker named volumes) into the
# host directories used by the new buzz and ai stacks. Read-only towards the old volumes: it never deletes,
# prunes or changes them, and never removes the old containers, so you can always go back.
#
#   ./scripts/migrate-volumes.sh                 inspect only (default): shows every old volume, where it is
#                                                mounted, its size, and where it would be copied
#   ./scripts/migrate-volumes.sh --apply         stops the old containers (docker stop, not rm), copies each
#                                                volume with ownership and permissions (cp -a), verifies file
#                                                count and size, and leaves the old containers stopped
#   OLD_PROJECT=name ./scripts/migrate-volumes.sh   if the old project had another name
#
# It refuses to copy into a target directory that is not empty.
. "$(dirname "$0")/lib.sh"
APPLY=0; [ "${1:-}" = "--apply" ] && APPLY=1
OLD="${OLD_PROJECT:-sampbuzz}"
need_file buzz/.env
BUZZ_DATA_DIR="$(env_get buzz/.env BUZZ_DATA_DIR)"; need_abs_dir_var BUZZ_DATA_DIR "$BUZZ_DATA_DIR"
AI_DATA_DIR="$(env_get ai/.env AI_DATA_DIR)"; AI_DATA_DIR="${AI_DATA_DIR:-/opt/sampbuzz/data/ai}"

# service : path inside the container : new host directory (api and worker share the media volume)
MAP=(
  "mongo:/data/db:$BUZZ_DATA_DIR/mongo"
  "mongo:/data/configdb:$BUZZ_DATA_DIR/mongo-config"
  "redis:/data:$BUZZ_DATA_DIR/redis"
  "api:/data:$BUZZ_DATA_DIR/media"
  "worker:/data:$BUZZ_DATA_DIR/media"
  "ai-rembg:/root/.u2net:$AI_DATA_DIR/rembg"
  "ai-llm:/root/.ollama:$AI_DATA_DIR/ollama"
  "ai-translate:/home/libretranslate/.local:$AI_DATA_DIR/translate"
)

containers=$(docker ps -a --filter "label=com.docker.compose.project=$OLD" --format '{{.ID}}')
[ -n "$containers" ] || die "No containers of Compose project '$OLD' found. Nothing to migrate (or set OLD_PROJECT)."

echo "Old project '$OLD' — containers:"
docker ps -a --filter "label=com.docker.compose.project=$OLD" --format '  {{.Label "com.docker.compose.service"}}\t{{.Names}}\t{{.Status}}'
echo; echo "Volumes found in the old project:"
docker volume ls --filter "label=com.docker.compose.project=$OLD" --format '  {{.Name}}' || true

# Build the plan from the containers' actual mounts (named AND anonymous volumes).
declare -A SRC=() IMG=() SEEN=()
plan=()
for m in "${MAP[@]}"; do
  svc="${m%%:*}"; rest="${m#*:}"; path="${rest%%:*}"; target="${rest#*:}"
  cid=$(docker ps -a --filter "label=com.docker.compose.project=$OLD" --filter "label=com.docker.compose.service=$svc" --format '{{.ID}}' | head -1)
  [ -n "$cid" ] || continue
  vol=$(docker inspect -f "{{range .Mounts}}{{if and (eq .Type \"volume\") (eq .Destination \"$path\")}}{{.Name}}{{end}}{{end}}" "$cid")
  [ -n "$vol" ] || continue
  [ -z "${SEEN[$vol]:-}" ] || continue; SEEN[$vol]=1
  [ -z "${SRC[$target]:-}" ] || { warn "$svc has a different volume ($vol) for $target than ${SRC[$target]} — copy it by hand"; continue; }
  SRC[$target]="$vol"; IMG[$target]=$(docker inspect -f '{{.Config.Image}}' "$cid")
  plan+=("$target")
done
[ ${#plan[@]} -gt 0 ] || die "The old containers have no volumes at the expected paths — inspect them manually."

measure() { # volume → "files bytes" (runs a short-lived container from the old service's image, read-only)
  docker run --rm --user 0 --entrypoint sh -v "$1:/v:ro" "$2" -c 'echo "$(find /v | wc -l) $(du -sk /v | cut -f1)"'
}
echo; printf '%-34s %-46s %s\n' "OLD VOLUME" "NEW HOST DIRECTORY" "FILES / SIZE (KB)"
for t in "${plan[@]}"; do
  mp=$(docker volume inspect -f '{{.Mountpoint}}' "${SRC[$t]}")
  printf '%-34s %-46s %s\n' "${SRC[$t]}" "$t" "$(measure "${SRC[$t]}" "${IMG[$t]}")"
  echo "${c_dim}    mountpoint: $mp · image used for copying: ${IMG[$t]}${c_off}"
done

if [ $APPLY = 0 ]; then
  echo; ok "Inspection only — nothing was changed. Review the plan above, take a backup, then run: $0 --apply"
  exit 0
fi

for t in "${plan[@]}"; do [ ! -e "$t" ] || dir_is_empty "$t" || die "$t is not empty — refusing to copy over existing data. Move it aside or pick another BUZZ_DATA_DIR/AI_DATA_DIR."; done

echo; warn "This stops the old SampBuzz containers (downtime starts now). They are NOT removed."
read -r -p "Type MIGRATE to continue: " answer; [ "$answer" = MIGRATE ] || die "Cancelled."

# App first, then data stores (clean shutdown: mongo and redis flush to disk on SIGTERM; allow time).
for s in sampbuzz api worker web ai-rembg ai-llm ai-translate; do
  ids=$(docker ps -q --filter "label=com.docker.compose.project=$OLD" --filter "label=com.docker.compose.service=$s")
  [ -z "$ids" ] || { docker stop -t 30 $ids >/dev/null && ok "stopped $s"; }
done
for s in mongo redis; do
  ids=$(docker ps -q --filter "label=com.docker.compose.project=$OLD" --filter "label=com.docker.compose.service=$s")
  [ -z "$ids" ] || { docker stop -t 120 $ids >/dev/null && ok "stopped $s"; }
done

for t in "${plan[@]}"; do
  v="${SRC[$t]}"; img="${IMG[$t]}"
  [ -e "$t" ] || $SUDO install -d -m 0755 "$t"
  info "copying $v → $t"
  docker run --rm --user 0 --entrypoint sh -v "$v:/from:ro" -v "$t:/to" "$img" -c 'cp -a /from/. /to/ && chown "$(stat -c %u:%g /from)" /to && chmod "$(stat -c %a /from)" /to'
  a=$(measure "$v" "$img"); b=$(docker run --rm --user 0 --entrypoint sh -v "$t:/v:ro" "$img" -c 'echo "$(find /v | wc -l) $(du -sk /v | cut -f1)"')
  [ "${a%% *}" = "${b%% *}" ] || die "file count differs for $t (old ${a%% *}, new ${b%% *}) — stop here; the old volume is untouched"
  ok "$t: ${b%% *} files, ${b##* } KB (old: ${a##* } KB) — owner $($SUDO stat -c %u:%g "$t")"
done

echo
ok "Copy finished. Old containers are stopped and old volumes are untouched."
echo "Next: ./scripts/deploy-ai.sh (if you use AI), then ./scripts/deploy-buzz.sh — see README.md › Migrating an existing deployment."
echo "To go back instead: docker start \$(docker ps -aq --filter label=com.docker.compose.project=$OLD)"
