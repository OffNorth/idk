#!/usr/bin/env bash
# Installation du bot sur un VPS Ubuntu/Debian neuf. À lancer en root :
#   curl -fsSL https://raw.githubusercontent.com/OffNorth/idk/main/deploy/setup.sh | bash
# ou, depuis un clone : sudo bash deploy/setup.sh
# Idempotent : on peut le relancer sans risque.
set -euo pipefail

REPO="${REPO:-https://github.com/OffNorth/idk.git}"
BRANCH="${BRANCH:-main}"
APP_USER=bot
APP_DIR=/opt/idk

[ "$(id -u)" = 0 ] || { echo "Lance ce script en root (sudo)."; exit 1; }

echo "==> Paquets de base, pare-feu, mises à jour de sécurité"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates ufw fail2ban unattended-upgrades cron
ufw allow OpenSSH >/dev/null
ufw --force enable
systemctl enable --now fail2ban

echo "==> Fuseau horaire UTC"
timedatectl set-timezone UTC || true

echo "==> Node.js 22 (>= 20 requis)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "==> Utilisateur $APP_USER et code dans $APP_DIR"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --shell /usr/sbin/nologin "$APP_USER"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch origin "$BRANCH" && git -C "$APP_DIR" checkout "$BRANCH" && git -C "$APP_DIR" pull --ff-only origin "$BRANCH"
else
  git clone --branch "$BRANCH" "$REPO" "$APP_DIR"
fi
chown -R "$APP_USER:$APP_USER" "$APP_DIR"
sudo -u "$APP_USER" bash -c "cd $APP_DIR && npm ci --omit=dev"

echo "==> Fichier .env"
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  chown "$APP_USER:$APP_USER" "$APP_DIR/.env"; chmod 600 "$APP_DIR/.env"
  echo "   .env créé : remplis TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, ALLOWED_TELEGRAM_USER_IDS"
  echo "   avec :  nano $APP_DIR/.env   puis   systemctl restart idk-bot"
fi

echo "==> Service systemd et sauvegarde locale"
install -m 644 "$APP_DIR/deploy/idk-bot.service" /etc/systemd/system/idk-bot.service
install -m 755 "$APP_DIR/deploy/backup-data.sh" /usr/local/bin/idk-backup
install -m 755 "$APP_DIR/deploy/update.sh" /usr/local/bin/idk-update
echo '17 3 * * * root /usr/local/bin/idk-backup >> /var/log/idk-backup.log 2>&1' > /etc/cron.d/idk-backup
systemctl daemon-reload
systemctl enable idk-bot

if grep -Eq '^TELEGRAM_BOT_TOKEN=.+' "$APP_DIR/.env"; then
  systemctl restart idk-bot
  echo "==> Bot démarré. Logs : journalctl -u idk-bot -f"
else
  echo "==> Bot NON démarré (token Telegram vide). Remplis .env puis : systemctl start idk-bot"
fi
