#!/usr/bin/env bash
# Tear down the test stack, including its volumes and any leftover pipeline containers.
set -euo pipefail
cd "$(dirname "$0")"
docker compose --profile woodpecker down -v --remove-orphans
docker ps -aq --filter "name=wp_" | xargs -r docker rm -f >/dev/null
