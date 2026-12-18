#!/usr/bin/env bash
# À lancer UNE SEULE FOIS dans le terminal du serveur :
#   bash /opt/sylla/deploy/activer-maj-auto.sh
# Ensuite, le site se met à jour tout seul (vérification toutes les 10 minutes).
# Pour arrêter :  bash /opt/sylla/deploy/activer-maj-auto.sh arreter
set -euo pipefail
DOSSIER="$(cd "$(dirname "$0")" && pwd)"
CRON=/etc/cron.d/sylla-maj

if [ "${1:-}" = "arreter" ]; then
  rm -f "$CRON"
  echo "✓ Mise à jour automatique arrêtée."
  exit 0
fi

command -v flock >/dev/null || apt-get install -y util-linux >/dev/null
command -v cron >/dev/null || { apt-get update -qq && apt-get install -y cron >/dev/null; }
systemctl enable --now cron >/dev/null 2>&1 || true

cat > "$CRON" <<CRONTAB
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/10 * * * * root bash $DOSSIER/mise-a-jour-auto.sh >> /var/log/sylla-maj.log 2>&1
CRONTAB
chmod 644 "$CRON"
echo "✓ Mise à jour automatique activée : le site vérifie GitHub toutes les 10 minutes."
echo "  Journal : tail -n 40 /var/log/sylla-maj.log"
