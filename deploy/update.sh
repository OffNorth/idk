#!/usr/bin/env bash
# Met le bot à jour : idk-update [branche]   (défaut : la branche déjà en place)
set -euo pipefail
cd /opt/idk
BRANCH="${1:-$(git rev-parse --abbrev-ref HEAD)}"
/usr/local/bin/idk-backup || true
sudo -u bot git fetch origin "$BRANCH"
sudo -u bot git checkout "$BRANCH"
sudo -u bot git pull --ff-only origin "$BRANCH"
sudo -u bot npm ci --omit=dev
systemctl restart idk-bot
sleep 3
systemctl --no-pager --lines=15 status idk-bot || true
