# Hokm

Persisches Stichspiel im Browser: vier Spieler in zwei Teams (oder zwei im Duell), mit Bots, auf Deutsch, Englisch und Persisch (فارسی).
Keine Datenbank, keine Registrierung – man gibt nur einen Namen ein und setzt sich an einen Tisch.

```
npm install
npm start      # http://localhost:3000
npm test
```

Läuft auch unter einem Unterpfad hinter einem Proxy (z. B. `/hokm/`, mit `TRUST_PROXY=1`); WebSockets müssen durchgereicht werden.

## Auf einem Server einrichten (Ubuntu, nginx)

Voraussetzungen: Node.js ab 18, nginx, eine Domain, die auf den Server zeigt.

```
git clone git@github.com:omali2/Hokm.git && cd Hokm
sudo ./deploy/install.sh hokm.example.de 3000
sudo certbot --nginx -d hokm.example.de
```

Gibt es den Proxy schon (z. B. `location /hokm/` → Port 3002 in einem bestehenden nginx), nur den Dienst einrichten: `sudo ./deploy/install.sh --ohne-nginx 3002`.

`install.sh` installiert die Abhängigkeiten, richtet den Autostart als systemd-Dienst `hokm` ein (`deploy/hokm.service`, startet nach Absturz und Neustart von selbst) und legt den nginx-Proxy an (`deploy/nginx-hokm.conf`, mit WebSocket-Weiterleitung).

- Neu starten nach Änderungen: `sudo systemctl restart hokm`
- Log ansehen: `journalctl -u hokm -f`

Alte Einrichtungen (pm2-Prozess „Hokm“, alte nginx- oder Apache-Einträge für `/hokm/`) vorher abschalten, sonst ist der Port doppelt belegt.

### Aktive Einrichtung auf hokmkon.com

Server `hokm@hokmkon.com` (Benutzer `hokm`, Anmeldung per SSH-Schlüssel), Spiel unter <https://hokmkon.com/>. `deploy/hokmkon.com/` enthält Kopien der Dateien, die dort laufen: nginx-Proxy mit HTTPS (`nginx-hokm.conf`, auf dem Server `/etc/nginx/sites-available/hokm`), Autostart (`hokm.service`) und das Skript der Ersteinrichtung (`einrichten.sh`: Pakete, Firewall, `install.sh`, certbot).

Update einspielen:

```
ssh hokm@hokmkon.com "cd ~/Hokm && git pull"
ssh -t hokm@hokmkon.com "sudo systemctl restart hokm"
```

### Alte Einrichtung auf mybaccarat.cloud

`deploy/mybaccarat.cloud/` enthält Kopien der Dateien, die dort gerade laufen: den nginx-Proxy (`nginx-mybaccarat.cloud.conf`, auf dem Server `/etc/nginx/sites-available/baccarat-app-https`) und den Autostart (`hokm.service`, auf dem Server `/etc/systemd/system/hokm.service`). Ändert sich etwas auf dem Server, die Kopien hier nachziehen.

## Android-App (Google Play)

Anleitung: [deploy/PLAYSTORE.md](deploy/PLAYSTORE.md)
