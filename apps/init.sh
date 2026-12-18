#!/bin/bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

docker compose up --build --wait --wait-timeout 120

echo "Smart Home API: http://localhost:8080"
echo "Temperature API: http://localhost:8081"
echo "Logs: docker compose logs -f"
echo "Stop: docker compose down"
