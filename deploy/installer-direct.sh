#!/usr/bin/env bash
# Installation complète en UNE commande, sur un VPS Ubuntu neuf, en root :
#   bash <(curl -fsSL https://raw.githubusercontent.com/Doumbia1998/sylla-lait-oeufs/main/deploy/installer-direct.sh)
# Installe Docker, ajoute 2 Go de swap, ouvre le pare-feu, télécharge
# l'application dans /opt/sylla, la construit et la démarre avec HTTPS.
set -euo pipefail

DEPOT="https://github.com/Doumbia1998/sylla-lait-oeufs.git"
DOSSIER=/opt/sylla

[[ $EUID -eq 0 ]] || { echo "Lancez cette commande en root."; exit 1; }

echo "=== Installation de Sylla Ferme ==="
read -rp "Nom de domaine (ex. syllaferme.com) : " DOMAINE
DOMAINE="${DOMAINE#http*://}"; DOMAINE="${DOMAINE#www.}"; DOMAINE="${DOMAINE%%/*}"
while true; do
  read -rsp "Choisissez le mot de passe de l'espace gestion (12 caractères ou plus) : " ADMIN_PASSWORD; echo
  [[ ${#ADMIN_PASSWORD} -ge 12 ]] && break
  echo "Trop court, recommencez."
done

echo "→ Vérification des ports 80 et 443"
if ss -ltnH '( sport = :80 or sport = :443 )' | grep -q . && ! docker ps --format '{{.Names}}' 2>/dev/null | grep -q caddy; then
  echo "✗ Un autre logiciel utilise déjà le port 80 ou 443 (par exemple Coolify, Nginx ou Apache) :"
  ss -ltnpH '( sport = :80 or sport = :443 )'
  echo "  Réinstallez le VPS avec « Ubuntu 24.04 » simple (sans application), puis relancez."
  exit 1
fi

echo "→ Mises à jour du système"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq && apt-get upgrade -y -qq
apt-get install -y -qq ca-certificates curl git ufw unattended-upgrades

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
fi
sysctl -qw vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-swap.conf

echo "→ Pare-feu : SSH, HTTP, HTTPS"
ufw allow OpenSSH >/dev/null && ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null && ufw allow 443/udp >/dev/null
ufw --force enable

echo "→ Téléchargement de l'application dans $DOSSIER"
if [[ -d $DOSSIER/.git ]]; then
  git -C "$DOSSIER" pull --ff-only
else
  [[ -d $DOSSIER ]] && mv "$DOSSIER" "$DOSSIER.ancien-$(date +%s)"
  git clone --depth 1 "$DEPOT" "$DOSSIER"
fi
cd "$DOSSIER/deploy"

if [[ ! -f .env ]]; then
  umask 077
  cat > .env <<ENV
COMPOSE_FILE=docker-compose.yml:docker-compose.construire.yml
DOMAINE=$DOMAINE
ADMIN_PASSWORD=$ADMIN_PASSWORD
POSTGRES_PASSWORD=$(openssl rand -hex 24)
JWT_SECRET=$(openssl rand -hex 32)
# Clé Claude pour l'assistant (facultatif) :
ANTHROPIC_API_KEY=
ENV
  umask 022
else
  echo "  (.env existe déjà : mot de passe et secrets gardés)"
fi

echo "→ Construction de l'application (5 à 10 minutes la première fois)"
docker compose build api
docker compose build web
docker compose build voix

echo "→ Démarrage"
docker compose up -d --remove-orphans

echo "→ Sauvegarde automatique chaque nuit à 2 h"
echo "0 2 * * * root $DOSSIER/deploy/sauvegarder.sh >> $DOSSIER/deploy/sauvegardes.log 2>&1" > /etc/cron.d/sylla-sauvegarde

echo "→ Attente du démarrage"
for _ in $(seq 1 40); do
  docker compose ps --format '{{.Service}} {{.Health}}' | grep -q '^web healthy' && break
  sleep 5
done
docker compose ps --format 'table {{.Service}}\t{{.Status}}'

IP_SERVEUR=$(curl -4 -fsS https://api.ipify.org 2>/dev/null || hostname -I | cut -d' ' -f1)
IP_DOMAINE=$(getent ahostsv4 "$DOMAINE" | awk 'NR==1{print $1}')
echo
if [[ "$IP_DOMAINE" == "$IP_SERVEUR" ]]; then
  echo "✓ Terminé. Le site sera en HTTPS d'ici une minute : https://$DOMAINE"
else
  echo "✓ Application installée."
  echo "⚠ Le domaine $DOMAINE pointe vers « ${IP_DOMAINE:-rien} » au lieu de $IP_SERVEUR."
  echo "  Corrigez l'enregistrement A dans la zone DNS. Le HTTPS se fera tout seul ensuite."
fi
echo "  Espace gestion : https://$DOMAINE/gestion"
echo "  Mettre à jour plus tard : bash $DOSSIER/deploy/mettre-a-jour.sh"
