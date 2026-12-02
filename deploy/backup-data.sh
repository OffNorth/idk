#!/usr/bin/env bash
# Sauvegarde locale quotidienne de data/ (en plus de la sauvegarde Supabase intégrée au bot).
# Garde 14 jours dans /var/backups/idk. Pour une vraie protection, copie ce dossier hors du serveur
# (snapshot Hetzner, rclone, rsync…).
set -euo pipefail
SRC=/opt/idk/data
DST=/var/backups/idk
[ -d "$SRC" ] || exit 0
mkdir -p "$DST"
tar -czf "$DST/data-$(date -u +%F).tar.gz" -C /opt/idk data
find "$DST" -name 'data-*.tar.gz' -mtime +14 -delete
echo "$(date -u +%FT%TZ) sauvegarde ok"
