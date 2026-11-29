'use strict';
// Zeigt das gesammelte Feedback lesbar an. Aufruf: npm run feedback  (oder: node scripts/feedback.js [Datei])
const fs = require('fs');
const path = require('path');

const file = process.argv[2] || process.env.FEEDBACK_FILE || path.join(__dirname, '..', 'data', 'feedback.jsonl');
if (!fs.existsSync(file)) {
  console.log(`Noch kein Feedback (${file} gibt es nicht).`);
  process.exit(0);
}
const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
for (const line of lines) {
  let e;
  try { e = JSON.parse(line); } catch { continue; }
  const when = new Date(e.at).toLocaleString('de-DE');
  const who = [e.name, e.contact].filter(Boolean).join(' · ') || 'anonym';
  console.log(`— ${when}  ${who}${e.lang ? `  [${e.lang}]` : ''}\n${e.text}\n`);
}
console.log(`${lines.length} Nachricht(en) in ${file}`);
