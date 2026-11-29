# Hokm im Google Play Store

Die Android-App **Hokmkon** ist eine **Trusted Web Activity (TWA)**: eine kleine App-Hülle, die `https://hokmkon.com/` im Vollbild öffnet (ohne Adressleiste). Das Spiel selbst bleibt die Web-App auf dem Server. Änderungen am Spiel sind deshalb sofort auch in der App, ohne neues Hochladen. Ein neues App-Paket braucht es nur, wenn sich Name, Icon, Farben oder die Adresse ändern.

Schon vorbereitet im Repo:

- `public/manifest.webmanifest` – Name, Icons (auch „maskable“), Farben, Start-Adresse
- `public/sw.js` – Service Worker (macht die Web-App installierbar)
- `public/.well-known/assetlinks.json` – Nachweis, dass App und Domain zusammengehören (Fingerabdruck fehlt noch, siehe Schritt 4)
- `public/datenschutz.html` – Datenschutzerklärung (DE/EN/FA), verlinkt im Spiel. Adresse für den Play Store: `https://hokmkon.com/datenschutz.html`

Paketname der App: **`com.hokmkon.app`** (steht in `assetlinks.json`; nach der ersten Veröffentlichung nicht mehr änderbar).

## 1. Datenschutzerklärung ausfüllen

In `public/datenschutz.html` die Platzhalter `[Name, Anschrift]` und `[E-Mail-Adresse]` (in allen drei Sprachen) ersetzen, committen, pushen und auf dem Server `cd ~/Hokm && git pull`.

## 2. Google-Play-Entwicklerkonto

<https://play.google.com/console> – einmalig 25 US-Dollar, Identitätsprüfung.
Hinweis: Neue **private** Entwicklerkonten müssen die App zuerst in einem **geschlossenen Test mit mindestens 12 Testern über 14 Tage** laufen lassen, bevor sie öffentlich veröffentlicht werden darf. Organisationskonten (mit D-U-N-S-Nummer) sind davon ausgenommen.

## 3. App-Paket erzeugen (PWABuilder)

1. <https://www.pwabuilder.com> öffnen, `https://hokmkon.com/` eingeben, **Start**.
2. **Package for stores → Android → Generate Package**, unter *Options*:
   - Package ID: `com.hokmkon.app`
   - App name: `Hokmkon`, Launcher name: `Hokmkon`
   - Version: `1.0.0`, Version code: `1`
   - Signing key: **Create new** (Name/Passwörter ausdenken)
3. Die ZIP-Datei herunterladen. Darin:
   - `*.aab` – das lädst du in der Play Console hoch
   - `signing.keystore` und `signing-key-info.txt` – **sicher aufbewahren, nicht ins Repo!** Ohne sie kannst du keine Updates des App-Pakets mehr hochladen.
   - `assetlinks.json` – enthält den Fingerabdruck deines Upload-Schlüssels

(Alternative für Fortgeschrittene: `npx @bubblewrap/cli init --manifest https://hokmkon.com/manifest.webmanifest`, braucht Node.js, JDK und Android SDK.)

## 4. Domain und App verbinden (Asset Links)

1. In der Play Console die App anlegen, das `.aab` unter **Testen → Interner Test** hochladen. Google übernimmt dabei die App-Signatur (Play App Signing).
2. **Einrichten → App-Integrität → App-Signatur**: den **SHA-256-Fingerabdruck des App-Signaturschlüssels** kopieren.
3. In `public/.well-known/assetlinks.json` den Platzhalter durch diesen Fingerabdruck ersetzen. Den Fingerabdruck aus der `assetlinks.json` von PWABuilder (Upload-Schlüssel) als zweiten Eintrag in die Liste aufnehmen, dann funktionieren beide Varianten:
   ```json
   "sha256_cert_fingerprints": ["AA:BB:…(App-Signatur)", "CC:DD:…(Upload-Schlüssel)"]
   ```
4. Committen, pushen, auf dem Server `cd ~/Hokm && git pull`. Prüfen: <https://hokmkon.com/.well-known/assetlinks.json>

Stimmt der Fingerabdruck nicht, zeigt die App oben eine Browser-Adressleiste.

## 5. Store-Eintrag

- **Name:** Hokmkon (bis 30 Zeichen, z. B. „Hokmkon – Hokm Kartenspiel“; jederzeit änderbar) · **Kurzbeschreibung** (max. 80 Zeichen), z. B.: „Persisches Kartenspiel Hokm – 2 gegen 2 oder Duell, mit Bots, ohne Konto.“
- **App-Icon:** `public/icons/icon-512.png` (512 × 512)
- **Vorstellungsgrafik:** 1024 × 500 PNG/JPG (muss noch erstellt werden)
- **Screenshots:** mindestens 2 vom Handy (Lobby, Tisch)
- **Datenschutzerklärung:** `https://hokmkon.com/datenschutz.html`
- **Kategorie:** Spiele → Karten

## 6. Formulare in der Play Console

- **Datensicherheit:** Keine Daten werden an Dritte weitergegeben. Erhoben werden der selbst eingegebene Spielname und eine zufällige Kennung (nur für die Spielfunktion, nicht dauerhaft gespeichert) sowie freiwilliges **Feedback**: Nachrichtentext („Andere vom Nutzer erstellte Inhalte“) und optional eine Kontaktangabe (z. B. „E-Mail-Adresse“), Zweck „App-Funktionen/Entwicklung“, gespeichert bis höchstens 12 Monate. Übertragung verschlüsselt (HTTPS). Keine Konten, also keine Kontolöschung nötig.
- **Altersfreigabe (IARC):** Kartenspiel, keine Gewalt, kein Echtgeld-Glücksspiel, keine Käufe, Spieler sehen gegenseitig ihre Namen (Nutzerinteraktion).
- **Zielgruppe:** nicht für Kinder ausgerichtet (z. B. ab 13), sonst gelten die strengeren Familien-Richtlinien.
- **Werbung:** Nein.

Diese Angaben sind ein Vorschlag; die Verantwortung für die Richtigkeit gegenüber Google liegt beim Herausgeber.

## Feedback der Tester

Im Spiel gibt es eine **Feedback**-Taste (Startseite, Lobby, Tisch). Die Nachrichten landen auf dem Server in `~/Hokm/data/feedback.jsonl` (nicht im Repo). Lesen:

```
ssh hokm@hokmkon.com "cd ~/Hokm && npm run feedback"
```

Tester im geschlossenen Test können zusätzlich über den Play Store privates Feedback geben; das siehst du in der Play Console.
