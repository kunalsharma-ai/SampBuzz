#!/usr/bin/env bash
# Restores a backup made by backup.sh. Replaces the current database — asks before doing it.
#   ./scripts/restore.sh backups/2027-01-01_0230
set -euo pipefail
cd "$(dirname "$0")/.."
dir="${1:?Usage: ./scripts/restore.sh backups/<date>}"
[ -s "$dir/mongo.archive.gz" ] || { echo "✗ $dir/mongo.archive.gz not found"; exit 1; }
read -r -p "This REPLACES the current database and media with $dir. Type RESTORE to continue: " ok
[ "$ok" = RESTORE ] || { echo "Cancelled."; exit 1; }
docker compose exec -T mongo mongorestore --archive --gzip --drop < "$dir/mongo.archive.gz"
[ -s "$dir/media.tgz" ] && docker compose exec -T api tar -C /data -xzf - < "$dir/media.tgz"
docker compose restart api worker
echo "✓ restored from $dir"
