#!/usr/bin/env bash
# Lancé par GitHub Actions sur le VPS : ./deployer.sh <TAG>
# Met en ligne la nouvelle version. Si elle ne répond pas, remet l'ancienne.
set -euo pipefail
cd "$(dirname "$0")"

NOUVEAU="$1"
ANCIEN="$(cat .tag-actuel 2>/dev/null || echo '')"

attendre_sante() {
  for _ in $(seq 1 30); do
    api=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q api)" 2>/dev/null || echo absent)
    web=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q web)" 2>/dev/null || echo absent)
    [[ "$api" == healthy && "$web" == healthy ]] && return 0
    sleep 4
  done
  return 1
}

echo "→ Téléchargement de la version $NOUVEAU"
TAG="$NOUVEAU" docker compose pull api web voix
TAG="$NOUVEAU" docker compose up -d --remove-orphans

if attendre_sante; then
  echo "$NOUVEAU" > .tag-actuel
  echo "✓ Version $NOUVEAU en ligne"
  docker image prune -af --filter "until=72h" > /dev/null || true
else
  echo "✗ La version $NOUVEAU ne répond pas."
  docker compose logs --tail=60 api web || true
  if [[ -n "$ANCIEN" ]]; then
    echo "→ Retour à la version $ANCIEN"
    TAG="$ANCIEN" docker compose up -d
  fi
  exit 1
fi
