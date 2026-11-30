#!/usr/bin/env bash
set -euo pipefail

APP_DIR="/opt/j2me-web-emulator"

echo "=== 1. Права и системный пользователь pocketjava ==="
if ! id -u pocketjava >/dev/null 2>&1; then
  useradd --system --no-create-home --shell /usr/sbin/nologin pocketjava
fi
chown -R pocketjava:pocketjava "${APP_DIR}"
chmod -R a+rX "${APP_DIR}/apps/web/dist"

echo "=== 2. Настройка systemd-сервиса pocketjava-signaling ==="
NODE_BIN="$(command -v node)"
cat >/etc/systemd/system/pocketjava-signaling.service <<EOF
[Unit]
Description=PocketJava WebRTC Signaling Server
After=network.target

[Service]
Type=simple
User=pocketjava
WorkingDirectory=${APP_DIR}/apps/signaling
Environment=HOST=127.0.0.1
Environment=PORT=8787
Environment=NODE_ENV=production
ExecStart=${NODE_BIN} ${APP_DIR}/apps/signaling/server.mjs
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable pocketjava-signaling.service
systemctl restart pocketjava-signaling.service

echo "=== 3. Настройка Caddyfile (сохраняем Бомбер на / + добавляем PocketJava на /java/) ==="
cat >/etc/caddy/Caddyfile <<'EOF'
:80 {
    redir /java /java/ 308

    handle_path /java/ws* {
        reverse_proxy 127.0.0.1:8787
    }

    handle_path /java/* {
        root * /opt/j2me-web-emulator/apps/web/dist
        try_files {path} /index.html
        file_server
    }

    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
EOF

caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

echo "=== 4. Проверка здоровья обоих приложений ==="
sleep 1
echo -n "Bomber /health: "
curl -fsS http://127.0.0.1/health && echo ""
echo -n "PocketJava signaling /health: "
curl -fsS http://127.0.0.1:8787/health && echo ""
echo -n "PocketJava /java/: "
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" http://127.0.0.1/java/
systemctl is-active pocketjava-signaling.service bomber.service caddy.service
echo "=== ГОТОВО! ==="
