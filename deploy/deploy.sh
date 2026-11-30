#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Использование: $0 root@<IP-СЕРВЕРА> [base-path]"
  echo "Пример: $0 root@89.108.70.242 /java/"
  exit 1
fi

TARGET="$1"
BASE_PATH="${2:-/java/}"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

echo ">>> Сборка фронтенда (VITE_BASE_PATH=${BASE_PATH}) ..."
PATH="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin" VITE_BASE_PATH="${BASE_PATH}" npm --prefix "${PROJECT_DIR}" run build

echo ">>> Загрузка на ${TARGET}:/opt/j2me-web-emulator ..."
ssh "${TARGET}" "mkdir -p /opt/j2me-web-emulator/apps/web/dist /opt/j2me-web-emulator/apps/signaling /opt/j2me-web-emulator/deploy"

rsync -avz --delete "${PROJECT_DIR}/apps/web/dist/" "${TARGET}:/opt/j2me-web-emulator/apps/web/dist/"
rsync -avz --delete --exclude 'node_modules' "${PROJECT_DIR}/apps/signaling/" "${TARGET}:/opt/j2me-web-emulator/apps/signaling/"
rsync -avz "${PROJECT_DIR}/deploy/" "${TARGET}:/opt/j2me-web-emulator/deploy/"

echo ">>> Настройка сервисов и Caddy на сервере ..."
ssh "${TARGET}" "chmod +x /opt/j2me-web-emulator/deploy/setup-vps.sh && /opt/j2me-web-emulator/deploy/setup-vps.sh"
