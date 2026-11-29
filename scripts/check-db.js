'use strict';
/**
 * Prüft die Verbindung zur MongoDB, so wie der Server sie nutzt:  node scripts/check-db.js
 * Verwendet MONGODB_URI (Standard mongodb://127.0.0.1:27017) und MONGODB_DB (Standard chemin_de_fer).
 */
const { createStoreFromEnv } = require('../server/store');

(async () => {
  const store = createStoreFromEnv();
  try {
    await store.init();
    const probe = `check-${Date.now()}`;
    await store.createUser({ _id: probe, username: probe, usernameLower: probe, passHash: 'x', createdAt: new Date(), lastLoginAt: new Date() });
    const found = await store.findUserByName(probe);
    if (!found) throw new Error('Testkonto wurde geschrieben, aber nicht gefunden');
    await store.deleteSessionsOfUser(probe);
    console.log(`OK: ${store.kind} erreicht, Schreiben und Lesen funktionieren (Testkonto bleibt als "${probe}" liegen und kann gelöscht werden).`);
  } catch (e) {
    console.error('FEHLER:', e.message);
    process.exitCode = 1;
  } finally {
    await store.close();
  }
})();
