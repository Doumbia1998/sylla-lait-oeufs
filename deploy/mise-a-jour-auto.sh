#!/usr/bin/env bash
# Vérifie s'il y a une nouvelle version sur GitHub et, seulement dans ce cas,
# la met en ligne avec mettre-a-jour.sh. Lancé toutes les 10 minutes par cron
# (voir activer-maj-auto.sh). Le journal est dans /var/log/sylla-maj.log.
set -euo pipefail
cd "$(dirname "$0")"
exec 9>/tmp/sylla-maj.lock
flock -n 9 || exit 0   # une mise à jour est déjà en cours

git -C .. fetch --quiet origin
local_=$(git -C .. rev-parse HEAD)
distant=$(git -C .. rev-parse '@{u}')
[ "$local_" = "$distant" ] && exit 0

echo "=== $(date '+%d/%m/%Y %H:%M') : nouvelle version trouvée, mise à jour ==="
bash ./mettre-a-jour.sh
