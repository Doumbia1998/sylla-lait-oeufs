#!/usr/bin/env bash
# À lancer UNE SEULE FOIS sur un VPS Ubuntu 24.04 neuf, en root :
#   bash installer-serveur.sh
# Installe Docker, ajoute 2 Go de swap, ouvre le pare-feu, crée l'utilisateur
# « deploy » pour GitHub Actions et prépare /opt/sylla.
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "Lancez ce script en root (sudo)."; exit 1; }

read -rp "Nom de domaine (ex. nonokene.com) : " DOMAINE
read -rsp "Mot de passe de l'espace gestion (12 caractères ou plus) : " ADMIN_PASSWORD; echo
[[ ${#ADMIN_PASSWORD} -ge 12 ]] || { echo "Mot de passe trop court."; exit 1; }
read -rp "Clé SSH publique de GitHub Actions (ligne ssh-ed25519 …) : " CLE_PUBLIQUE

echo "→ Mises à jour du système"
apt-get update -qq && apt-get upgrade -y -qq
apt-get install -y -qq ca-certificates curl ufw unattended-upgrades

echo "→ Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh
fi
cat > /etc/docker/daemon.json <<'JSON'
{ "log-driver": "json-file", "log-opts": { "max-size": "10m", "max-file": "3" } }
JSON
systemctl restart docker

echo "→ Swap de 2 Go (évite les plantages quand la mémoire est pleine)"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -w vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf
fi

echo "→ Pare-feu : SSH, HTTP, HTTPS"
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp
ufw --force enable

echo "→ Utilisateur deploy"
id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
echo "$CLE_PUBLIQUE" > /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys

echo "→ Dossier /opt/sylla et secrets"
install -d -o deploy -g deploy /opt/sylla
if [[ ! -f /opt/sylla/.env ]]; then
  umask 077
  cat > /opt/sylla/.env <<ENV
DOMAINE=$DOMAINE
ADMIN_PASSWORD=$ADMIN_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
ENV
  chown deploy:deploy /opt/sylla/.env
fi

echo "→ Sauvegarde automatique chaque nuit à 2 h"
echo '0 2 * * * deploy /opt/sylla/sauvegarder.sh >> /opt/sylla/sauvegardes.log 2>&1' > /etc/cron.d/sylla-sauvegarde

echo
echo "✓ Serveur prêt. Pointez le domaine $DOMAINE vers l'adresse IP de ce serveur,"
echo "  puis lancez le déploiement depuis GitHub (onglet Actions)."
