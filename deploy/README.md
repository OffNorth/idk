# Déploiement sur un VPS (Hetzner, Ubuntu 24.04)

## 1. Créer le serveur
- Hetzner Cloud → nouveau serveur, **Ubuntu 24.04**, **CX33** (4 vCPU / 8 Go) ou CX23, datacenter Europe (Falkenstein, Nuremberg, Helsinki).
- Ajoute ta clé SSH à la création (pas de mot de passe). Active les **sauvegardes Hetzner** (+20 %) si tu veux un snapshot quotidien.

## 2. Installer
```bash
ssh root@IP_DU_SERVEUR
curl -fsSL https://raw.githubusercontent.com/OffNorth/idk/main/deploy/setup.sh | bash
```
(Si le dépôt est privé : `git clone` à la main puis `sudo bash idk/deploy/setup.sh`. Pour tester une autre branche : `BRANCH=ma-branche bash deploy/setup.sh`.)

Le script installe Node 22, un pare-feu (SSH seulement), fail2ban, les mises à jour de sécurité, crée l'utilisateur
`bot`, clone le dépôt dans `/opt/idk`, installe les dépendances et un service systemd `idk-bot` (redémarrage automatique,
démarrage au boot).

## 3. Configurer
```bash
nano /opt/idk/.env        # TELEGRAM_BOT_TOKEN, TELEGRAM_CHANNEL_ID, ALLOWED_TELEGRAM_USER_IDS (+ DISCORD_WEBHOOK_URL pour les calls Discord)
systemctl restart idk-bot
journalctl -u idk-bot -f  # logs en direct
```

**Important** : arrête le bot ailleurs (PC, Bot-Hosting) et désactive le workflow GitHub Actions `scanner.yml`, sinon les
trades sont publiés en double.

## 4. Reprendre les données de l'ancien hébergement
- Le bot restaure tout seul la dernière sauvegarde Supabase au premier démarrage si `data/` est vide, à condition
  d'utiliser **le même token Telegram** (la clé de sauvegarde en est dérivée). Sinon : `cd /opt/idk && sudo -u bot npm run restore`.
- Autre option : copier l'ancien dossier `data/` dans `/opt/idk/data` (`scp -r data root@IP:/opt/idk/`, puis `chown -R bot:bot /opt/idk/data`).

## 5. Au quotidien
| Action | Commande |
|---|---|
| Statut | `systemctl status idk-bot` |
| Logs | `journalctl -u idk-bot -f` |
| Redémarrer | `systemctl restart idk-bot` |
| Mettre à jour | `idk-update` (sauvegarde, pull, npm ci, redémarrage) |
| Sauvegarde manuelle | `idk-backup` (archives dans `/var/backups/idk`, 14 jours) |

Sauvegardes : celle de Supabase intégrée au bot (quotidienne) + une locale à 03:17 UTC. Copie `/var/backups/idk` hors du
serveur si les données comptent.

## 6. Place pour d'autres projets
Le bot utilise ~150 Mo. Crée un utilisateur et un service systemd par projet (copie `idk-bot.service`), ou utilise Docker.
Pour exposer un site : `apt install caddy` (HTTPS automatique) et ouvre `ufw allow 80,443/tcp`.
