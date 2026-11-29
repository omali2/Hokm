#!/usr/bin/env node
// Konto anlegen oder Passwort ändern, direkt in der Datenbank.
// Aufruf:  node scripts/user.js <Benutzername> <neues Passwort>
// Gleiche Umgebung wie der Server (MONGODB_URI, MONGODB_DB bzw. STORE=memory).
const crypto = require('node:crypto');
const auth = require('../server/auth');
const { createStoreFromEnv } = require('../server/store');

(async () => {
  const [, , rawName, password] = process.argv;
  if (!rawName || !password) { console.error('Aufruf: node scripts/user.js <Benutzername> <Passwort>'); process.exit(1); }
  const name = auth.validateUsername(rawName);
  if (name.error) { console.error(name.error); process.exit(1); }
  const pwError = auth.validatePassword(password);
  if (pwError) { console.error(pwError); process.exit(1); }
  const store = createStoreFromEnv();
  await store.init();
  const passHash = await auth.hashPassword(password);
  const old = await store.findUserByName(name.lower);
  if (old) {
    await store.setPassHash(old._id, passHash);
    await store.deleteSessionsOfUser(old._id); // alle alten Anmeldungen ungültig
    console.log(`Passwort von "${old.username}" geändert, alte Sitzungen beendet.`);
  } else {
    await store.createUser({ _id: crypto.randomUUID(), username: name.name, usernameLower: name.lower, passHash, wallet: 0, createdAt: new Date(), lastLoginAt: new Date() });
    console.log(`Konto "${name.name}" angelegt (0 Chips).`);
  }
  await store.close();
})().catch((e) => { console.error(e); process.exit(1); });
