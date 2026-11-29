# Hokm

Persisches Stichspiel für vier Spieler (zwei Teams) im Browser – mit Bots, auf Deutsch und Englisch. Gleiche Konten wie Baccarat und Poker.

```
npm install
STORE=memory npm start      # Test ohne Datenbank, http://localhost:3000
npm test
```

Betrieb hinter nginx unter `/hokm/` (Port 3002, `TRUST_PROXY=1`): siehe CLAUDE.md und die Hinweise im Gespräch.
