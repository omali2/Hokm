#!/bin/bash
# Richtet Hokm auf einem Ubuntu-Server ein: Abhängigkeiten, systemd-Dienst (Autostart) und nginx-Proxy.
# Aufruf im Projektordner:  sudo ./deploy/install.sh <domain> [port]
# Beispiel:                 sudo ./deploy/install.sh hokm.example.de 3000
# Ohne eigenen nginx-Eintrag (Proxy gibt es schon, z. B. location /hokm/ → Port):
#                           sudo ./deploy/install.sh --ohne-nginx 3002
# Mehrfach ausführbar: vorhandene Dateien werden überschrieben, der Dienst neu gestartet.
set -euo pipefail

DOMAIN="${1:-}"
PORT="${2:-3000}"
if [ -z "$DOMAIN" ]; then
  echo "Aufruf: sudo $0 <domain>|--ohne-nginx [port]" >&2
  exit 1
fi
NGINX=1
[ "$DOMAIN" = "--ohne-nginx" ] && NGINX=0
if [ "$(id -u)" -ne 0 ]; then
  echo "Bitte mit sudo ausführen." >&2
  exit 1
fi

DIR="$(cd "$(dirname "$0")/.." && pwd)"
RUN_USER="${SUDO_USER:-$(stat -c %U "$DIR")}"
NODE_BIN="$(command -v node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "Node.js fehlt. Zum Beispiel: curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash - && sudo apt-get install -y nodejs" >&2
  exit 1
fi
if [ "$NGINX" = 1 ] && ! command -v nginx >/dev/null; then
  echo "nginx fehlt: sudo apt-get install -y nginx" >&2
  exit 1
fi

echo "== Hokm in $DIR, Benutzer $RUN_USER, Port $PORT, Domain $DOMAIN"

# Mit sudo geklont gehört der Ordner root: dem Benutzer übergeben, der den Dienst ausführt
if [ "$(stat -c %U "$DIR")" != "$RUN_USER" ]; then
  echo "== Ordner gehört jetzt $RUN_USER"
  chown -R "$RUN_USER": "$DIR"
fi

echo "== Abhängigkeiten installieren"
sudo -u "$RUN_USER" npm --prefix "$DIR" install --omit=dev --no-audit --no-fund

echo "== Autostart (systemd: hokm.service)"
sed -e "s|HOKM_USER|$RUN_USER|g" -e "s|HOKM_DIR|$DIR|g" -e "s|HOKM_PORT|$PORT|g" -e "s|NODE_BIN|$NODE_BIN|g" \
  "$DIR/deploy/hokm.service" > /etc/systemd/system/hokm.service
systemctl daemon-reload
systemctl enable hokm >/dev/null 2>&1
systemctl restart hokm

if [ "$NGINX" = 1 ]; then
  echo "== nginx-Proxy (/etc/nginx/sites-available/hokm)"
  sed -e "s|HOKM_DOMAIN|$DOMAIN|g" -e "s|HOKM_PORT|$PORT|g" \
    "$DIR/deploy/nginx-hokm.conf" > /etc/nginx/sites-available/hokm
  ln -sf /etc/nginx/sites-available/hokm /etc/nginx/sites-enabled/hokm
  nginx -t
  systemctl reload nginx
else
  echo "== nginx bleibt unverändert (--ohne-nginx)"
fi

sleep 1
if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/"; then
  echo "== Hokm läuft auf Port $PORT."
else
  echo "== Hokm antwortet nicht. Log: journalctl -u hokm -n 50" >&2
  exit 1
fi

echo
echo "Fertig."
[ "$NGINX" = 1 ] && echo "HTTPS einrichten (einmalig):         sudo certbot --nginx -d $DOMAIN"
echo "Neu starten nach Änderungen:         sudo systemctl restart hokm"
echo "Log ansehen:                         journalctl -u hokm -f"
