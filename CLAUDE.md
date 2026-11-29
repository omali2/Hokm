# CLAUDE.md

Hokm (persisches Stichspiel, 2 gegen 2) als Online-Mehrspieler im Browser. Kein Geld im Spiel, es geht um Punkte. Eigenständig: keine Datenbank, keine Konten.
Kommentare im Code: Deutsch. Das Spiel gibt es auf Deutsch, Englisch und Persisch (Umschalter DE/EN/فا; im Browser gemerkt, Schlüssel `hokm_lang`). Persisch läuft von rechts nach links (`dir=rtl` am `<html>`, `I18N.rtl`); der Spieltisch (`.felt`, `.hand`) bleibt LTR, damit links/rechts-Plätze stimmen. Texte stehen nur in `scripts/gen-i18n.py` (Paare Schlüssel/Deutsch/Englisch, dazu das Wörterbuch `FA` mit genau denselben Schlüsseln und Platzhaltern; Fachwörter: Hakem حاکم, Trumpf حکم, Stich دست, Hand دور, Kot کُت); `python3 scripts/gen-i18n.py` schreibt daraus `public/i18n.js` (nicht von Hand ändern). Der Server schickt Schlüssel plus Werte (`_log('log.x', {…})`, Fehler `E('err.x')`), der Client übersetzt.

Spieler ohne Konto: Der Browser erzeugt einmal eine zufällige Spieler-ID (`hokm_pid`) und merkt sich den Namen (`hokm_name`), beides in localStorage. Der WebSocket verbindet mit `/ws?pid=…&name=…` (ID `[A-Za-z0-9_-]{16,64}`, Name 2–16 Zeichen: Buchstaben, Ziffern, Leerzeichen, `_ . -`; sonst 400). Die ID dient als `uid` am Tisch (Rückkehr an den Platz nach Abbruch) und wird nie an andere Spieler geschickt. Alle Zustände liegen nur im Arbeitsspeicher; ein Neustart leert die Tische.

## Befehle

- `npm install` – installiert `ws` (einzige Abhängigkeit)
- `npm start` – Server auf `http://localhost:3000` (`PORT`)
- `npm test` = `node --test` (ohne Pfad!)
- `TRUST_PROXY=1` hinter einem Proxy (Herkunfts-Check mit `X-Forwarded-Host`). `TIME_SCALE=0.2` verkürzt Pausen (nur Entwicklung/Tests), `TURN_MS` ändert die Bedenkzeit.

## Aufbau

- `server/hokm.js` – `Table`: Zustandsautomat ohne Netzwerkcode. Phasen `idle`, `chooseTrump`, `play` (mit Stichpause, `toAct = -1`), `handEnd`, `matchEnd`. Bots (`botTrump`, `botCard`), Zeitlimits, `view(seat)`, `lobbyInfo()`.
- `server/server.js` – statische Dateien, WebSocket `/ws` (Name und Spieler-ID in der Adresse), feste Tische (`TABLE_DEFS`: `anfaenger` 60 s Bedenkzeit, `tisch-1..3` 30 s, `duell-1..2` mit `players: 2`). Nachrichten: `join{table}`, `trump{suit}`, `play{card}`, `leave`, `bots{table?,on}`.
- `public/` – Client ohne Build (`index.html`, `style.css`, `app.js`, `i18n.js`). Nur relative Adressen (`BASE`), damit es unter `/hokm/` läuft.
- `test/` – `hokm` (Regeln, Punkte, Simulation), `e2e` (echter Server).
- `deploy/` – Server-Einrichtung: `install.sh <domain>|--ohne-nginx [port]` (mit sudo; übergibt den Ordner dem sudo-Benutzer), systemd-Dienst `hokm.service` (Autostart, `TRUST_PROXY=1`), nginx-Proxy `nginx-hokm.conf` (Spiel unter `/`, WebSocket-Upgrade, lange Timeouts). Platzhalter `HOKM_*`/`NODE_BIN` ersetzt `install.sh`. `deploy/hokmkon.com/` = Kopien der aktiven Dateien auf dem Produktionsserver `hokm@hokmkon.com` (179.67.211.68, Ubuntu, Repo `~/Hokm`, Port 3000, nginx-Site `hokm`, certbot, ufw) plus `einrichten.sh` (Ersteinrichtung). `deploy/mybaccarat.cloud/` = alter Server (`developer@mybaccarat.cloud`, Port 3002).
- Play Store: Android-App „Hokmkon“ als Trusted Web Activity auf `https://hokmkon.com/` (Paket `com.hokmkon.app`), Anleitung `deploy/PLAYSTORE.md`. Dafür nötig: `public/manifest.webmanifest`, `public/sw.js`, `public/.well-known/assetlinks.json` (Upload-Schlüssel eingetragen; App-Signaturschlüssel aus der Play Console ergänzen), `public/datenschutz.html` (Betreiberangaben DE/EN/FA). `.json` wird als `application/json` ausgeliefert.
- Feedback: `POST /api/feedback` (`server/feedback.js`), JSON `{text, contact?, name?, lang?}`, nur gleiche Herkunft, 5 pro Stunde/IP, 200 pro Stunde gesamt, Datei `data/feedback.jsonl` (`FEEDBACK_FILE`, nicht im Repo), IP wird nicht gespeichert. Dialog `openFeedback()` in `app.js` liegt außerhalb von `#app` (Tisch wird ständig neu gezeichnet). Lesen: `npm run feedback`.
- Trumpf-Anzeige: neben dem Hakem-Abzeichen als „Hokm: Kreuz ♣“ (`hokmTag()` in `app.js`), nicht oben in der Leiste.

## Regeln, die man nicht versehentlich ändern darf

- Karten 0..51: Farbe `floor(c/13)` (0 Kreuz, 1 Karo, 2 Herz, 3 Pik), Rang `c%13+2` (Ass 14). Team = Platz % 2 (0+2 gegen 1+3), Partner gegenüber, Reihenfolge gegen den Uhrzeiger (Platz +1 sitzt rechts).
- Erster Hakem: wer beim Austeilen das erste Ass bekäme. Hakem sieht 5 Karten und wählt den Trumpf, danach 8 weitere für alle (`rest`). Der Hakem spielt zuerst aus, Farbe bedienen ist Pflicht, Stich: höchster Trumpf sonst höchste Karte der Anspielfarbe, Gewinner spielt aus.
- Duell-Tische (`Table.n === 2`): Plätze 0 und 1, jeder ein Team (Team = Platz % 2 bleibt), je 5 dann 13 Karten, kein Partner (Bot-Logik `partnerWins` nur bei `n === 4`). Alle Schleifen laufen über `this.n`, nie über `SEATS`. Der Client setzt den Gegner nach oben (`pos`).
- Hand endet bei 7 Stichen eines Teams: 1 Punkt; Kot (alle 7, 7:0): 2; Hakem-Kot (Hakem-Team 0 Stiche): 3. Hakem bleibt, wenn sein Team gewinnt, sonst nächster Platz. Spiel bis 7 Punkte, dann neues Spiel mit neuem Hakem (`_resetMatch`).
- Der Server ist maßgeblich: `view(seat)` zeigt nur die eigene Hand und Kartenzahlen der anderen, nie `rest`. Zug-Fehler sind `{k,p}`-Objekte (kein Werfen).
- Plätze: Mensch nimmt einen freien oder einen Bot-Platz (übernimmt dessen Karten). Wer mitten in der Hand geht, ist `leaving` (Autopilot) bis zur nächsten Hand; sitzt kein Mensch mehr am Tisch, wird alles zurückgesetzt (`_shutdown`, `botsOn = true`). Zeit abgelaufen → Bot-Zug, zweimal in Folge → `away` (Autopilot).
- Mit/ohne Bots: `botsOn` je Tisch (Standard an), `setBotsOn` nur ohne anderen Menschen am Tisch (`err.botsOthers`). Ohne Bots startet eine Hand erst mit 4 Menschen; Ausschalten bricht eine laufende Hand ab.
- Pausen in `CFG` (`hokm.js`): Stichpause 1,8 s, nach der Hand 7 s, nach dem Spiel 14 s, Bots denken 0,7–1,7 s. Tests mit `timeScale: 1` brauchen genug Zeit.
