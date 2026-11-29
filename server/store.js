'use strict';
/**
 * Speicher für Konten und Sitzungen.
 *
 *  - MongoDB (Standard): Sammlungen "users" und "sessions" in der Datenbank
 *    MONGODB_DB (Standard "chemin_de_fer"). Verbindung über MONGODB_URI
 *    (Standard mongodb://127.0.0.1:27017).
 *  - Arbeitsspeicher (STORE=memory): nur für Tests und lokales Ausprobieren,
 *    alles ist nach einem Neustart weg.
 *
 * Beide Varianten haben dieselbe Schnittstelle:
 *   createUser(user)            wirft Error mit code 'EXISTS', wenn der Name vergeben ist
 *   findUserByName(lower)       Benutzer anhand des kleingeschriebenen Namens
 *   findUserById(id)
 *   setStack(id, chips)         Wallet-Chips fest setzen (users.stack), gibt den neuen Stand zurück
 *   takeChips(id, amount)       genau amount aus der Wallet an den Tisch nehmen, nur wenn so viel darin ist; gibt true/false zurück
 *   adjustStack(id, delta)      Wallet ändern, nie unter 0, gibt den neuen Stand zurück
 *   listUsers() / addAdminLog(e) / adminLog(n)   Verwaltung durch den Admin
 *   touchLogin(id)
 *   createSession(s)            { _id: Hash des Tokens, userId, createdAt, expiresAt }
 *   findSession(id)             gibt abgelaufene Sitzungen nicht zurück
 *   deleteSession(id)
 *   deleteSessionsOfUser(id)
 *   addWallet(userId, amount, day)  Wallet ändern (atomar), gibt das neue Guthaben zurück; mit Tag (YYYY-MM-DD) beginnt sie an jedem neuen Tag bei 0
 *   topWallets(n)               die n Konten mit dem größten Guthaben (_id, username, wallet)
 *   close()
 */

const exists = () => Object.assign(new Error('Benutzername ist schon vergeben'), { code: 'EXISTS' });

function createMemoryStore() {
  const users = new Map(); // id -> user
  const byName = new Map(); // usernameLower -> id
  const sessions = new Map(); // id -> session
  const adminLog = [];
  return {
    kind: 'memory',
    async init() {},
    async createUser(u) {
      if (byName.has(u.usernameLower)) throw exists();
      users.set(u._id, { ...u });
      byName.set(u.usernameLower, u._id);
      return u;
    },
    async findUserByName(lower) {
      const id = byName.get(lower);
      return id ? { ...users.get(id) } : null;
    },
    async findUserById(id) {
      const u = users.get(id);
      return u ? { ...u } : null;
    },
    async setPassHash(id, passHash) {
      const u = users.get(id);
      if (u) u.passHash = passHash;
    },
    /** Sperre setzen oder aufheben (im Betrieb macht das der Admin von Baccarat aus, gleiche Datenbank). */
    async setBlocked(id, blocked) {
      const u = users.get(id);
      if (!u) return;
      if (blocked) u.blocked = true;
      else delete u.blocked;
    },
    async touchLogin(id) {
      const u = users.get(id);
      if (u) u.lastLoginAt = new Date();
    },
    async setStack(id, chips) {
      const u = users.get(id);
      if (!u) return null;
      u.stack = Math.max(0, chips);
      return u.stack;
    },
    /** Nimmt genau amount aus der Wallet an den Tisch (nur wenn so viel darin ist). */
    async takeChips(id, amount) {
      const u = users.get(id);
      if (!u || !(amount > 0) || (u.stack || 0) < amount) return false;
      u.stack -= amount;
      return true;
    },
    /** Wallet ändern (auch negativ, aber nie unter 0), gibt den neuen Stand zurück. */
    async adjustStack(id, delta) {
      const u = users.get(id);
      if (!u) return null;
      u.stack = Math.max(0, (u.stack || 0) + delta);
      return u.stack;
    },
    async listUsers() {
      return [...users.values()].map((u) => ({ _id: u._id, username: u.username, stack: u.stack || 0, wallet: u.wallet || 0, walletDay: u.walletDay, createdAt: u.createdAt, lastLoginAt: u.lastLoginAt }));
    },
    async addAdminLog(entry) {
      adminLog.push({ ...entry });
    },
    async adminLog(n = 50) {
      return adminLog.slice(-n).reverse();
    },
    async createSession(s) {
      sessions.set(s._id, { ...s });
    },
    async findSession(id) {
      const s = sessions.get(id);
      if (!s) return null;
      if (s.expiresAt.getTime() <= Date.now()) {
        sessions.delete(id);
        return null;
      }
      return { ...s };
    },
    async deleteSession(id) {
      sessions.delete(id);
    },
    async deleteSessionsOfUser(userId) {
      for (const [id, s] of sessions) if (s.userId === userId) sessions.delete(id);
    },
    async addWallet(userId, amount, day) {
      const u = users.get(userId);
      if (!u) return null;
      if (day !== undefined && u.walletDay !== day) u.wallet = 0; // neuer Tag: die Wallet beginnt bei 0
      if (day !== undefined) u.walletDay = day;
      u.wallet = (u.wallet || 0) + amount;
      if (day !== undefined && u.wallet < 0) u.wallet = 0; // der Tagesbericht sinkt nie unter 0
      return u.wallet;
    },
    async topWallets(n = 10, day) {
      return [...users.values()]
        .filter((u) => (u.wallet || 0) > 0 && (day === undefined || u.walletDay === day))
        .sort((a, b) => b.wallet - a.wallet)
        .slice(0, n)
        .map((u) => ({ _id: u._id, username: u.username, wallet: u.wallet }));
    },
    async close() {},
  };
}

function createMongoStore({ uri, dbName }) {
  let client = null;
  let users = null;
  let sessions = null;
  let adminLogCol = null;
  return {
    kind: 'mongodb',
    async init() {
      const { MongoClient } = require('mongodb'); // erst hier, damit Tests ohne Treiber laufen
      client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
      await client.connect();
      const db = client.db(dbName);
      users = db.collection('users');
      sessions = db.collection('sessions');
      await users.createIndex({ usernameLower: 1 }, { unique: true });
      // MongoDB löscht abgelaufene Sitzungen selbst (TTL-Index, Prüfung etwa jede Minute)
      await sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
      await sessions.createIndex({ userId: 1 });
      adminLogCol = db.collection('admin_log');
    },
    async createUser(u) {
      try {
        await users.insertOne({ ...u });
      } catch (e) {
        if (e && e.code === 11000) throw exists();
        throw e;
      }
      return u;
    },
    findUserByName: (lower) => users.findOne({ usernameLower: lower }),
    findUserById: (id) => users.findOne({ _id: id }),
    async setPassHash(id, passHash) {
      await users.updateOne({ _id: id }, { $set: { passHash } });
    },
    async setBlocked(id, blocked) {
      await users.updateOne({ _id: id }, blocked ? { $set: { blocked: true } } : { $unset: { blocked: '' } });
    },
    async touchLogin(id) {
      await users.updateOne({ _id: id }, { $set: { lastLoginAt: new Date() } });
    },
    async setStack(id, chips) {
      await users.updateOne({ _id: id }, { $set: { stack: Math.max(0, chips) } });
      return Math.max(0, chips);
    },
    async takeChips(id, amount) {
      if (!(amount > 0)) return false;
      const r = await users.findOneAndUpdate({ _id: id, stack: { $gte: amount } }, { $inc: { stack: -amount } }, { returnDocument: 'after' });
      const doc = r && Object.prototype.hasOwnProperty.call(r, 'value') ? r.value : r;
      return !!doc;
    },
    async adjustStack(id, delta) {
      const r = await users.findOneAndUpdate(
        { _id: id },
        [{ $set: { stack: { $max: [0, { $add: [{ $ifNull: ['$stack', 0] }, delta] }] } } }],
        { returnDocument: 'after' }
      );
      const doc = r && Object.prototype.hasOwnProperty.call(r, 'value') ? r.value : r;
      return doc ? doc.stack : null;
    },
    listUsers: () =>
      users.find({}).project({ username: 1, stack: 1, wallet: 1, walletDay: 1, createdAt: 1, lastLoginAt: 1 }).limit(2000).toArray().then((a) => a.map((u) => ({ ...u, stack: u.stack || 0 }))),
    async addAdminLog(entry) {
      await adminLogCol.insertOne({ ...entry });
    },
    adminLog: (n = 50) => adminLogCol.find({}).sort({ at: -1 }).limit(n).toArray(),
    async createSession(s) {
      await sessions.insertOne({ ...s });
    },
    async findSession(id) {
      const s = await sessions.findOne({ _id: id });
      return s && s.expiresAt.getTime() > Date.now() ? s : null;
    },
    async deleteSession(id) {
      await sessions.deleteOne({ _id: id });
    },
    async deleteSessionsOfUser(userId) {
      await sessions.deleteMany({ userId });
    },
    async addWallet(userId, amount, day) {
      // Mit Tag (YYYY-MM-DD): an einem neuen Tag beginnt die Wallet bei 0 (Pipeline-Update, atomar)
      const update =
        day === undefined
          ? { $inc: { wallet: amount } }
          : [{ $set: { wallet: { $max: [0, { $add: [{ $cond: [{ $eq: ['$walletDay', day] }, { $ifNull: ['$wallet', 0] }, 0] }, amount] }] }, walletDay: day } }];
      const r = await users.findOneAndUpdate({ _id: userId }, update, { returnDocument: 'after' });
      // je nach Treiberversion kommt das Dokument direkt oder in { value }
      const doc = r && Object.prototype.hasOwnProperty.call(r, 'value') ? r.value : r;
      return doc ? doc.wallet : null;
    },
    topWallets: (n = 10, day) =>
      users.find(day === undefined ? { wallet: { $gt: 0 } } : { wallet: { $gt: 0 }, walletDay: day }).sort({ wallet: -1 }).limit(n).project({ username: 1, wallet: 1 }).toArray(),
    async close() {
      if (client) await client.close();
    },
  };
}

function createStoreFromEnv(env = process.env) {
  if (env.STORE === 'memory') return createMemoryStore();
  return createMongoStore({
    // 127.0.0.1 statt "localhost": neuere Node-Versionen lösen localhost oft zu ::1 (IPv6) auf,
    // MongoDB lauscht standardmäßig aber nur auf IPv4
    uri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
    dbName: env.MONGODB_DB || 'chemin_de_fer',
  });
}

module.exports = { createMemoryStore, createMongoStore, createStoreFromEnv };
