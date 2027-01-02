#!/usr/bin/env bash
# Checks .env before a deploy: required values present, secrets long enough, no placeholders left, nothing secret in VITE_*.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "✗ .env is missing — run: cp .env.example .env  and fill it in"; exit 1; }
# Read .env the way docker compose does (KEY=value, inline " # comments" and quotes stripped) without running it.
while IFS= read -r line || [ -n "$line" ]; do
  [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || continue
  k="${BASH_REMATCH[1]}"; v="${BASH_REMATCH[2]}"
  v="${v%%[[:space:]]#*}"; v="${v%"${v##*[![:space:]]}"}"; v="${v#\"}"; v="${v%\"}"; v="${v#\'}"; v="${v%\'}"
  printf -v "$k" '%s' "$v"
done < .env
fail=0
need() { for k in "$@"; do if [ -z "${!k:-}" ]; then echo "✗ $k is empty"; fail=1; fi; done; }
need NODE_ENV MONGO_URI REDIS_URL VAULT_KEY TRACKING_SECRET PUBLIC_BASE_URL APP_BASE_URL
# SampGuard is optional (built-in sign-in works without it) — but if one half is set, both must be.
if [ -n "${OIDC_ISSUER:-}" ] || [ -n "${VITE_OIDC_AUTHORITY:-}" ]; then need OIDC_ISSUER OIDC_JWKS_URI VITE_OIDC_AUTHORITY VITE_OIDC_CLIENT_ID; else echo "• SampGuard not set — people sign in with built-in accounts (Sign-up & login page)"; fi
[ "${NODE_ENV:-}" = production ] || { echo "✗ NODE_ENV must be production"; fail=1; }
if [ -n "${VAULT_KEY:-}" ] && [ "$(printf %s "$VAULT_KEY" | base64 -d 2>/dev/null | wc -c)" -ne 32 ]; then echo "✗ VAULT_KEY must be 32 bytes, base64 (openssl rand -base64 32)"; fail=1; fi
[ "${#TRACKING_SECRET}" -ge 32 ] || { echo "✗ TRACKING_SECRET must be at least 32 characters (openssl rand -hex 32)"; fail=1; }
if grep -nE '^[A-Z_]+=(change-me|changeme|<[^>]+>|xxx+|your-)' .env; then echo "✗ placeholder values are still in .env (lines above)"; fail=1; fi
if grep -nE '^VITE_[A-Z_]*(SECRET|TOKEN|KEY)=' .env; then echo "✗ a VITE_ value looks like a secret — VITE_ values are public"; fail=1; fi
case "${PUBLIC_BASE_URL:-}" in https://*) ;; *) echo "✗ PUBLIC_BASE_URL should start with https://"; fail=1;; esac
[ "$(stat -c %a .env)" -le 640 ] || echo "! tip: chmod 600 .env (it holds secrets)"
# Deployment settings of the buzz stack
if [ -f buzz/.env ]; then
  bd=$( (grep -E '^BUZZ_DATA_DIR=' buzz/.env || true) | tail -1 | cut -d= -f2- | sed 's/[[:space:]]*#.*//; s/^"//; s/"$//')
  case "$bd" in /*) ;; *) echo "✗ BUZZ_DATA_DIR in buzz/.env must be an absolute path"; fail=1;; esac
else echo "✗ buzz/.env is missing — run: cp buzz/.env.example buzz/.env"; fail=1; fi
[ $fail -eq 0 ] && echo "✓ .env looks ready" || { echo "Fix the items above, then run again."; exit 1; }
