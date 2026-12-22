#!/usr/bin/env bash
# Encrypted database backup.  Restore: see README, "Backups".
#   BACKUP_PASSPHRASE=... DATABASE_URL=... scripts/backup.sh [folder]
set -euo pipefail
umask 077
: "${BACKUP_PASSPHRASE:?Set BACKUP_PASSPHRASE to a long random value and keep it outside the server}"
url="${DIRECT_URL:-${DATABASE_URL:?Set DATABASE_URL}}"
dir="${1:-backups}"; keep="${BACKUP_KEEP_DAYS:-30}"
export BACKUP_PASSPHRASE
mkdir -p "$dir"
out="$dir/abm-$(date -u +%Y%m%dT%H%M%SZ).dump.enc"
trap 'rm -f "$out.part"' EXIT
pg_dump --format=custom --no-owner "$url" | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$out.part"
# Prove the file can be decrypted and read before trusting it.
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$out.part" | pg_restore --list > /dev/null
mv "$out.part" "$out"
if [ -n "${BACKUP_S3_URI:-}" ]; then aws s3 cp "$out" "${BACKUP_S3_URI%/}/$(basename "$out")"; fi
find "$dir" -name 'abm-*.dump.enc' -mtime "+$keep" -delete
echo "Saved $out"
