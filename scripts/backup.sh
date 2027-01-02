#!/usr/bin/env bash
# Backs up MongoDB (gzipped archive) and uploaded media into ./backups/<date>/. Keeps the last ${KEEP:-14} backups.
# Cron example (02:30 daily): 30 2 * * * cd /opt/sampbuzz && ./scripts/backup.sh >> backups/backup.log 2>&1
# AI model files are not backed up: they can be downloaded again (./scripts/deploy-ai.sh --model).
. "$(dirname "$0")/lib.sh"
ts=$(date +%Y-%m-%d_%H%M); dir="backups/$ts"; mkdir -p "$dir"
buzz_dc exec -T mongo mongodump --archive --gzip > "$dir/mongo.archive.gz"
buzz_dc exec -T api tar -C /data -czf - . > "$dir/media.tgz"
git rev-parse HEAD > "$dir/commit.txt" 2>/dev/null || true
[ -s "$dir/mongo.archive.gz" ] || die "MongoDB backup is empty"
ok "backup $dir ($(du -sh "$dir" | cut -f1))"
ls -1d backups/20* 2>/dev/null | head -n -"${KEEP:-14}" | xargs -r rm -rf
