#!/usr/bin/env bash
# Sauvegarde quotidienne de la base (lancée par cron). Garde 14 jours.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p sauvegardes
fichier="sauvegardes/sylla-$(date +%Y-%m-%d_%H%M).sql.gz"
docker compose exec -T postgres pg_dump -U sylla -d sylla | gzip > "$fichier"
find sauvegardes -name 'sylla-*.sql.gz' -mtime +14 -delete
echo "Sauvegarde : $fichier ($(du -h "$fichier" | cut -f1))"
