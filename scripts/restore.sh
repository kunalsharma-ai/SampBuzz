#!/usr/bin/env bash
# Restores a backup made by backup.sh into the running buzz stack. Replaces the current database — asks first.
#   ./scripts/restore.sh backups/2027-01-01_0230
. "$(dirname "$0")/lib.sh"
dir="${1:?Usage: ./scripts/restore.sh backups/<date>}"
[ -s "$dir/mongo.archive.gz" ] || die "$dir/mongo.archive.gz not found"
read -r -p "This REPLACES the current database and media with $dir. Type RESTORE to continue: " answer
[ "$answer" = RESTORE ] || die "Cancelled."
buzz_dc exec -T mongo mongorestore --archive --gzip --drop < "$dir/mongo.archive.gz"
[ -s "$dir/media.tgz" ] && buzz_dc exec -T api tar -C /data -xzf - < "$dir/media.tgz"
buzz_dc restart api worker
ok "restored from $dir"
