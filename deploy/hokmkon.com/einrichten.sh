#!/bin/bash
# Einmalige Einrichtung von hokmkon.com: Pakete, Firewall, Hokm-Dienst, nginx, HTTPS.
# Voraussetzung: Benutzer hokm, Repo in /home/hokm/Hokm, DNS von hokmkon.com und www zeigt auf den Server.
# Aufruf: sudo bash ~/Hokm/deploy/hokmkon.com/einrichten.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Bitte mit sudo ausführen." >&2; exit 1; }

echo "== Pakete installieren"
apt-get update -q
DEBIAN_FRONTEND=noninteractive apt-get install -y -q nodejs npm nginx certbot python3-certbot-nginx ufw
node -v

echo "== Firewall: SSH, HTTP, HTTPS"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "== Standard-Seite von nginx entfernen"
rm -f /etc/nginx/sites-enabled/default

echo "== Hokm installieren (Dienst + nginx)"
cd /home/hokm/Hokm
SUDO_USER=hokm ./deploy/install.sh "hokmkon.com www.hokmkon.com" 3000

echo "== HTTPS-Zertifikat (Let's Encrypt)"
certbot --nginx -n --agree-tos --register-unsafely-without-email --redirect -d hokmkon.com -d www.hokmkon.com

systemctl reload nginx
echo
echo "== Fertig: https://hokmkon.com/"
