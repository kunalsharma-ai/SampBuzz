#!/usr/bin/env bash
# Shared helpers for the deployment scripts. Source it: . "$(dirname "$0")/lib.sh"
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

c_ok=$'\e[32m'; c_warn=$'\e[33m'; c_err=$'\e[31m'; c_dim=$'\e[2m'; c_off=$'\e[0m'
[ -t 1 ] || { c_ok=; c_warn=; c_err=; c_dim=; c_off=; }
ok()   { echo "${c_ok}✓${c_off} $*"; }
info() { echo "→ $*"; }
warn() { echo "${c_warn}!${c_off} $*" >&2; }
die()  { echo "${c_err}✗${c_off} $*" >&2; exit 1; }

SUDO=""; [ "$(id -u)" -eq 0 ] || SUDO="sudo"

# Compose wrappers: the buzz stack reads .env (app settings + frontend build args) and buzz/.env (deployment).
# BUZZ_COMPOSE_OVERRIDE / AI_COMPOSE_OVERRIDE may name an extra compose file for server-specific tweaks.
buzz_dc() { docker compose --env-file "$ROOT/.env" --env-file "$ROOT/buzz/.env" -f "$ROOT/buzz/compose.yml" ${BUZZ_COMPOSE_OVERRIDE:+-f "$BUZZ_COMPOSE_OVERRIDE"} "$@"; }
ai_dc()   { docker compose --env-file "$ROOT/ai/.env" -f "$ROOT/ai/compose.yml" ${AI_COMPOSE_OVERRIDE:+-f "$AI_COMPOSE_OVERRIDE"} "$@"; }

# Reads KEY from an env file the way docker compose does (no shell execution). The shell environment wins.
env_get() {
  local file="$1" key="$2" line v
  if [ -n "${!key:-}" ]; then printf '%s' "${!key}"; return; fi
  [ -f "$file" ] || return 0
  while IFS= read -r line || [ -n "$line" ]; do
    [[ "$line" =~ ^[[:space:]]*${key}=(.*)$ ]] || continue
    v="${BASH_REMATCH[1]}"; v="${v%%[[:space:]]#*}"; v="${v%"${v##*[![:space:]]}"}"
    v="${v#\"}"; v="${v%\"}"; v="${v#\'}"; v="${v%\'}"
    printf '%s' "$v"
  done < "$file"
}

need_file() { [ -f "$1" ] || die "$1 is missing — copy $1.example to $1 and fill it in"; }
need_network() {
  docker network inspect "$1" >/dev/null 2>&1 || die "External Docker network '$1' does not exist. It is managed outside these projects — create it first: docker network create $1"
  ok "network $1 exists"
}
need_abs_dir_var() { case "$2" in /*) ;; *) die "$1 must be an absolute path (got '${2:-empty}')";; esac; }

# Refuse to take over a Compose project name that belongs to a different compose file (shared servers).
check_project_owner() {
  local project="$1" file="$2" other
  other=$(docker ps -a --filter "label=com.docker.compose.project=$project" --format '{{.Label "com.docker.compose.project.config_files"}}' | sort -u | grep -v -F "$file" || true)
  [ -z "$other" ] || die "Compose project '$project' already exists on this server from another file: $other — refusing to touch it."
}

# uid[:gid] a user has inside an image (verified from the image when it is present locally), else the default.
ids_of() { # image user default
  local out
  if docker image inspect "$1" >/dev/null 2>&1 && out=$(docker run --rm --entrypoint id "$1" -u "$2" 2>/dev/null) && [ -n "$out" ]; then
    printf '%s:%s' "$out" "$(docker run --rm --entrypoint id "$1" -g "$2" 2>/dev/null)"
  else printf '%s' "$3"; fi
}

# Creates a data directory with owner/mode, or checks an existing one. Never deletes or empties anything.
# FIX_PERMS=1 re-owns an existing directory recursively (only when you know it should belong to that user).
ensure_dir() { # path uid:gid mode
  local p="$1" owner="$2" mode="$3" cur
  if [ ! -e "$p" ]; then
    $SUDO install -d -m "$mode" -o "${owner%%:*}" -g "${owner##*:}" "$p"
    ok "created $p (owner $owner, mode $mode)"
    return
  fi
  [ -d "$p" ] || die "$p exists but is not a directory"
  cur=$($SUDO stat -c '%u:%g' "$p")
  if [ "$cur" = "$owner" ]; then ok "$p (owner $owner)"; return; fi
  if [ "${FIX_PERMS:-0}" = 1 ]; then
    $SUDO chown -R "$owner" "$p" && $SUDO chmod "$mode" "$p" && ok "re-owned $p to $owner"
  else
    warn "$p is owned by $cur, expected $owner. If this is the right folder, run again with FIX_PERMS=1 to re-own it."
  fi
}

dir_is_empty() { [ -z "$($SUDO find "$1" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]; }

# A named volume is pre-filled with the image's files on first use; a bind mount is not. To keep that behaviour,
# copy the image's content at <path> into an EMPTY host dir (e.g. rembg ships its models in /root/.u2net).
seed_from_image() { # image path-in-image host-dir
  dir_is_empty "$3" || return 0
  docker image inspect "$1" >/dev/null 2>&1 || { warn "image $1 not present — cannot seed $3"; return 0; }
  docker run --rm --user 0 --entrypoint sh -v "$3:/seed" "$1" -c "[ -d '$2' ] && cp -a '$2/.' /seed/ || true" \
    && ok "seeded $3 from $1:$2"
}
