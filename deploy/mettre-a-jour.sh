#!/usr/bin/env bash
# Met en ligne la dernière version du dépôt GitHub (installation directe).
#   bash /opt/sylla/deploy/mettre-a-jour.sh
# Le site reste en ligne pendant la construction. Si la nouvelle version ne
# répond pas, l'ancienne est remise automatiquement.
set -euo pipefail
cd "$(dirname "$0")"

attendre_sante() {
  for _ in $(seq 1 30); do
    etat=$(docker compose ps --format '{{.Service}} {{.Health}}')
    grep -q '^api healthy' <<<"$etat" && grep -q '^web healthy' <<<"$etat" && return 0
    sleep 4
  done
  return 1
}

echo "→ Téléchargement des modifications"
git -C .. pull --ff-only

for s in api web; do
  docker image inspect "sylla/$s:local" >/dev/null 2>&1 && docker tag "sylla/$s:local" "sylla/$s:precedent"
done

echo "→ Construction (le site reste en ligne)"
docker compose build api
docker compose build web
# Une voix qui ne se construit pas ne bloque pas la mise à jour si l'ancienne existe.
docker compose build voix || docker image inspect sylla/voix:local >/dev/null
docker compose up -d --remove-orphans

if attendre_sante; then
  echo "✓ Nouvelle version en ligne"
  docker image prune -f > /dev/null || true
else
  echo "✗ La nouvelle version ne répond pas, retour à l'ancienne."
  docker compose logs --tail=60 api web || true
  for s in api web; do docker tag "sylla/$s:precedent" "sylla/$s:local"; done
  docker compose up -d
  exit 1
fi
