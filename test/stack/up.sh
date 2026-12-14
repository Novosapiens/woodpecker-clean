#!/usr/bin/env bash
# Boot a throwaway Forgejo + Woodpecker stack with the theme mounted as custom CSS.
#   WOODPECKER_IMAGE_TAG=next test/stack/up.sh
set -euo pipefail
cd "$(dirname "$0")"

FORGEJO=http://localhost:3100
USER=wpadmin
PASS=wpadmin-password-1

docker compose up -d --wait forgejo

if ! curl -fsS -u "$USER:$PASS" "$FORGEJO/api/v1/user" >/dev/null 2>&1; then
  docker compose exec -T -u git forgejo forgejo admin user create \
    --admin --username "$USER" --password "$PASS" --email wpadmin@example.test \
    --must-change-password=false >/dev/null
fi

# Fresh OAuth app every boot (the secret is only shown on creation).
for id in $(curl -fsS -u "$USER:$PASS" "$FORGEJO/api/v1/user/applications/oauth2" | grep -o '"id":[0-9]*' | cut -d: -f2); do
  curl -fsS -u "$USER:$PASS" -X DELETE "$FORGEJO/api/v1/user/applications/oauth2/$id" >/dev/null
done
APP=$(curl -fsS -u "$USER:$PASS" -H 'Content-Type: application/json' \
  -d '{"name":"woodpecker","redirect_uris":["http://localhost:8100/authorize"],"confidential_client":true}' \
  "$FORGEJO/api/v1/user/applications/oauth2")
export FORGEJO_CLIENT=$(echo "$APP" | sed -E 's/.*"client_id":"([^"]+)".*/\1/')
export FORGEJO_SECRET=$(echo "$APP" | sed -E 's/.*"client_secret":"([^"]+)".*/\1/')

docker compose --profile woodpecker up -d --force-recreate woodpecker-server woodpecker-agent

for _ in $(seq 1 90); do
  curl -fsS http://localhost:8100/healthz >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS http://localhost:8100/healthz >/dev/null || { echo "Woodpecker did not become healthy" >&2; docker compose --profile woodpecker logs --tail 50 >&2; exit 1; }
echo "Woodpecker $(curl -fsS http://localhost:8100/version) at http://localhost:8100"
