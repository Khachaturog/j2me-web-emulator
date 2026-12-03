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

echo "=== 3. Настройка маршрутов /etc/caddy/pocketjava.caddy ==="
cat >/etc/caddy/pocketjava.caddy <<'EOF'
redir /java /java/ 308

handle_path /java/ws* {
	reverse_proxy 127.0.0.1:8787
}

handle_path /cheerpj/* {
	rewrite * /4.2{uri}
	reverse_proxy https://cjrtnc.leaningtech.com {
		header_up Host cjrtnc.leaningtech.com
		header_up -X-Forwarded-For
		header_up -X-Forwarded-Host
		header_down Location ^https://cjrtnc\.leaningtech\.com/4\.2/ /cheerpj/
		transport http {
			tls_server_name cjrtnc.leaningtech.com
			versions 1.1
			keepalive off
		}
	}
}

handle_path /java/* {
	root * /opt/j2me-web-emulator/apps/web/dist
	try_files {path} /index.html
	file_server
}
EOF

echo "=== 4. Безопасное подключение /java в khachatur.ru (без перезаписи других сайтов) ==="
python3 - <<'PY'
from pathlib import Path

main_cfg = Path('/etc/caddy/Caddyfile')
main_text = main_cfg.read_text(encoding='utf-8')
cleaned_main = main_text.replace('\nimport /etc/caddy/pocketjava.caddy\n', '\n').replace('import /etc/caddy/pocketjava.caddy\n', '')
if cleaned_main != main_text:
    main_cfg.write_text(cleaned_main, encoding='utf-8')

dg = Path('/etc/caddy/digital-garden.caddy')
if dg.exists():
    text = dg.read_text(encoding='utf-8')
    text = text.replace('\timport pocketjava_routes\n', '')
    if 'import /etc/caddy/pocketjava.caddy' not in text:
        target = 'khachatur.ru {\n'
        replacement = 'khachatur.ru {\n\timport /etc/caddy/pocketjava.caddy\n'
        if target not in text:
            raise SystemExit('Could not find khachatur.ru block in /etc/caddy/digital-garden.caddy')
        text = text.replace(target, replacement, 1)
    dg.write_text(text, encoding='utf-8')
PY

caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy || systemctl restart caddy

echo "=== 5. Проверка здоровья всех сервисов ==="
sleep 1
echo -n "PocketJava signaling /health: "
curl -fsS http://127.0.0.1:8787/health && echo ""
echo -n "khachatur.ru/: "
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" https://khachatur.ru/
echo -n "khachatur.ru/java (redirect): "
curl -sS -o /dev/null -w "HTTP %{http_code}\n" https://khachatur.ru/java
echo -n "khachatur.ru/java/: "
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" https://khachatur.ru/java/
echo -n "khachatur.ru/java/manifest.webmanifest: "
curl -fsS -o /dev/null -w "HTTP %{http_code}\n" https://khachatur.ru/java/manifest.webmanifest
echo -n "Bomber /health: "
curl -fsS http://127.0.0.1/health && echo ""
systemctl is-active pocketjava-signaling.service bomber.service caddy.service
echo "=== ГОТОВО! PocketJava доступен на https://khachatur.ru/java/ ==="
