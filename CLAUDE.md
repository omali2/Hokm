# CLAUDE.md

Hokm (persisches Stichspiel, 2 gegen 2) als Online-Mehrspieler im Browser. Kein Geld im Spiel, es geht um Punkte.
Kommentare im Code: Deutsch. Das Spiel gibt es auf Deutsch und Englisch (Umschalter DE/EN; im Browser gemerkt, Schlüssel `hokm_lang`). Texte stehen nur in `scripts/gen-i18n.py` (Paare Schlüssel/Deutsch/Englisch); `python3 scripts/gen-i18n.py` schreibt daraus `public/i18n.js` (nicht von Hand ändern). Der Server schickt Schlüssel plus Werte (`_log('log.x', {…})`, Fehler `E('err.x')`), der Client übersetzt.

Teilt mit Baccarat („Chemin de Fer“) und Poker: Konten, Datenbank (`chemin_de_fer`), Sitzungs-Cookie `cdf_session` und Admin (`/admin` von Baccarat; `/admin` hier leitet dorthin, `ADMIN_URL`). Gesperrt/gelöscht wird dort (`users.blocked`); Hokm prüft es bei Anmeldung, Sitzung und alle 15 s (`sweepBlocked`, `kickUser`). Keine Wallet, keine Chips.

## Befehle

- `npm install` – installiert `ws` und `mongodb`
- `npm start` – Server auf `http://localhost:3000` (`PORT`). Braucht MongoDB (`MONGODB_URI`, `MONGODB_DB`, Standard `chemin_de_fer`)
- `STORE=memory npm start` – Konten nur im Arbeitsspeicher (Entwicklung/Tests)
- `npm test` = `node --test` (ohne Pfad!). Tests laufen mit `STORE=memory`.
- `TRUST_PROXY=1` hinter nginx. `TIME_SCALE=0.2` verkürzt Pausen (nur Entwicklung/Tests), `TURN_MS` ändert die Bedenkzeit.
- `scripts/user.js <Name> <Passwort>` legt ein Spieler-Konto an. `npm run check-db` prüft MongoDB.

## Aufbau

- `server/hokm.js` – `Table`: Zustandsautomat ohne Netzwerkcode. Phasen `idle`, `chooseTrump`, `play` (mit Stichpause, `toAct = -1`), `handEnd`, `matchEnd`. Bots (`botTrump`, `botCard`), Zeitlimits, `view(seat)`, `lobbyInfo()`.
- `server/server.js` – statische Dateien, Anmelde-API, WebSocket `/ws`, feste Tische (`TABLE_DEFS`: `anfaenger` 60 s Bedenkzeit, `tisch-1..3` 30 s, `duell-1..2` mit `players: 2`). Nachrichten: `join{table}`, `trump{suit}`, `play{card}`, `leave`, `bots{table?,on}`.
- `server/auth.js`, `server/store.js` – wie bei Poker (Konten/Sitzungen, MongoDB oder Speicher).
- `public/` – Client ohne Build (`index.html`, `style.css`, `app.js`, `i18n.js`). Nur relative Adressen (`BASE`), damit es unter `/hokm/` läuft.
- `test/` – `hokm` (Regeln, Punkte, Simulation), `e2e` (echter Server).

## Regeln, die man nicht versehentlich ändern darf

- Karten 0..51: Farbe `floor(c/13)` (0 Kreuz, 1 Karo, 2 Herz, 3 Pik), Rang `c%13+2` (Ass 14). Team = Platz % 2 (0+2 gegen 1+3), Partner gegenüber, Reihenfolge gegen den Uhrzeiger (Platz +1 sitzt rechts).
- Erster Hakem: wer beim Austeilen das erste Ass bekäme. Hakem sieht 5 Karten und wählt den Trumpf, danach 8 weitere für alle (`rest`). Der Hakem spielt zuerst aus, Farbe bedienen ist Pflicht, Stich: höchster Trumpf sonst höchste Karte der Anspielfarbe, Gewinner spielt aus.
- Duell-Tische (`Table.n === 2`): Plätze 0 und 1, jeder ein Team (Team = Platz % 2 bleibt), je 5 dann 13 Karten, kein Partner (Bot-Logik `partnerWins` nur bei `n === 4`). Alle Schleifen laufen über `this.n`, nie über `SEATS`. Der Client setzt den Gegner nach oben (`pos`).
- Hand endet bei 7 Stichen eines Teams: 1 Punkt; Kot (alle 7, 7:0): 2; Hakem-Kot (Hakem-Team 0 Stiche): 3. Hakem bleibt, wenn sein Team gewinnt, sonst nächster Platz. Spiel bis 7 Punkte, dann neues Spiel mit neuem Hakem (`_resetMatch`).
- Der Server ist maßgeblich: `view(seat)` zeigt nur die eigene Hand und Kartenzahlen der anderen, nie `rest`. Zug-Fehler sind `{k,p}`-Objekte (kein Werfen).
- Plätze: Mensch nimmt einen freien oder einen Bot-Platz (übernimmt dessen Karten). Wer mitten in der Hand geht, ist `leaving` (Autopilot) bis zur nächsten Hand; sitzt kein Mensch mehr am Tisch, wird alles zurückgesetzt (`_shutdown`, `botsOn = true`). Zeit abgelaufen → Bot-Zug, zweimal in Folge → `away` (Autopilot).
- Mit/ohne Bots: `botsOn` je Tisch (Standard an), `setBotsOn` nur ohne anderen Menschen am Tisch (`err.botsOthers`). Ohne Bots startet eine Hand erst mit 4 Menschen; Ausschalten bricht eine laufende Hand ab.
- Pausen in `CFG` (`hokm.js`): Stichpause 1,8 s, nach der Hand 7 s, nach dem Spiel 14 s, Bots denken 0,7–1,7 s. Tests mit `timeScale: 1` brauchen genug Zeit.
- Spielauswahl: `gamesHTML()` in `app.js` (Baccarat `../`, Poker `../poker/`, Hokm `./`), in den anderen Projekten gespiegelt.

## Umgebungshinweise

- Cloud-Umgebung blockiert `registry.npmjs.org`: `ws` über `NODE_PATH=/opt/npm-tools/node_modules` nutzen.
- Die Mongo-Variante von `store.js` ist dort nicht getestet.
