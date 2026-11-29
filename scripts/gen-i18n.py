# Erzeugt public/i18n.js aus den Paaren (Schlüssel, Deutsch, Englisch) und dem Wörterbuch FA (Persisch).
# Aufruf: python3 scripts/gen-i18n.py
import json, os
P = [
("err.badRequest","Ungültige Anfrage.","Invalid request."),
("err.generic","Das hat nicht geklappt. Bitte nochmal versuchen.","That did not work. Please try again."),
("err.internal","Interner Fehler.","Internal error."),
("err.noTable","Diesen Tisch gibt es nicht.","This table does not exist."),
("err.reconnecting","Keine Verbindung zum Server. Es wird neu verbunden …","No connection to the server. Reconnecting …"),
("err.replaced","Du spielst jetzt in einem anderen Fenster.","You are now playing in another window."),
("err.name","Der Name braucht 2 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, _ . -","Your name needs 2 to 16 characters: letters, digits, spaces, _ . -"),
("err.feedbackEmpty","Bitte schreib ein paar Worte.","Please write a few words."),
("err.feedbackTooMany","Du hast gerade schon Feedback geschickt. Bitte später nochmal.","You just sent feedback. Please try again later."),
("err.full","Dieser Tisch ist gerade voll. Such dir einen anderen aus.","This table is full. Pick another one."),
("err.notNow","Das geht gerade nicht.","You cannot do that right now."),
("err.notHakem","Nur der Hakem wählt den Trumpf.","Only the Hakem picks the trump suit."),
("err.badSuit","Ungültige Farbe.","Invalid suit."),
("err.notYourTurn","Du bist gerade nicht dran.","It is not your turn."),
("err.noCard","Diese Karte hast du nicht.","You do not have that card."),
("err.followSuit","Du musst die Farbe bedienen.","You must follow suit."),
("err.botsOthers","Andere Spieler sitzen am Tisch, die Einstellung lässt sich jetzt nicht ändern.","Other players are at the table, so this cannot be changed now."),

("log.join","{name} setzt sich an den Tisch.","{name} sits down."),
("log.firstAce","Das erste Ass bekommt {name}: {name} ist Hakem.","{name} gets the first ace and is Hakem."),
("log.hakem","Neue Hand. Hakem ist {name}.","New hand. {name} is Hakem."),
("log.trump","{name} wählt {s} als Trumpf.","{name} chooses {s} as trump."),
("log.trick","{name} gewinnt den Stich.","{name} wins the trick."),
("log.hand","Hand für {team}: {points} {pt}{kind}","Hand to {team}: {points} {pt}{kind}"),
("log.match","Spiel gewonnen: {team}!","Match won: {team}!"),

("ui.sub","Hokm – das persische Stichspiel, 2 gegen 2","Hokm – the Persian trick-taking game, 2 vs 2"),
("ui.yourName","Dein Name am Tisch","Your name at the table"),
("ui.nameHelp","2 bis 16 Zeichen. Kein Konto, kein Passwort.","2 to 16 characters. No account, no password."),
("ui.play","Spielen","Play"),
("ui.playingAs","Du spielst als","Playing as"),
("ui.changeName","Name ändern","Change name"),
("ui.hokm","Hokm","Hokm"),
("ui.legal","Reines Kartenspiel zum Spaß. Es geht um Punkte, nicht um Geld.","A card game just for fun. It is about points, not money."),
("ui.feedback","Feedback","Feedback"),
("ui.feedbackTitle","Feedback an die Entwickler","Feedback to the developers"),
("ui.feedbackHint","Was gefällt dir, was stört, was funktioniert nicht? Beschreib es kurz – gern mit Gerät und Tisch.","What do you like, what bothers you, what does not work? Describe it briefly – device and table help."),
("ui.feedbackContact","Kontakt für Rückfragen (freiwillig)","Contact for follow-up questions (optional)"),
("ui.feedbackSend","Senden","Send"),
("ui.feedbackThanks","Danke für dein Feedback!","Thanks for your feedback!"),
("ui.cancel","Abbrechen","Cancel"),
("ui.privacy","Datenschutz","Privacy"),
("ui.netLost","Verbindung unterbrochen – verbinde neu …","Connection lost – reconnecting …"),
("ui.replaced","Du spielst gerade in einem anderen Fenster.","You are playing in another window."),
("ui.takeover","Hier weiterspielen","Continue here"),
("ui.tables","Tische","Tables"),
("ui.tablesHint","Normale Tische: vier Spieler, zwei Teams (du und der Platz gegenüber gegen die anderen beiden). Duell-Tische: zwei Spieler, jeder für sich. Bots füllen leere Plätze.","Normal tables: four players, two teams (you and the seat opposite against the other two). Duel tables: two players, one against one. Bots fill empty seats."),
("ui.table","Tisch {n}","Table {n}"),
("ui.beginnerTable","Anfängertisch","Beginner table"),
("ui.humans","{n} Mensch(en)","{n} human(s)"),
("ui.botsN","{n} Bots","{n} bots"),
("ui.botsWith","Spielt mit Bots","Playing with bots"),
("ui.botsWithout","Nur Menschen, ohne Bots (alle Plätze besetzt)","Humans only, no bots (all seats taken)"),
("ui.botsTurnOff","Ohne Bots","Without bots"),
("ui.botsTurnOn","Mit Bots","With bots"),
("ui.turnSec","{n} s Bedenkzeit","{n} s per move"),
("ui.join","Setzen","Sit down"),
("ui.leave","Aufstehen","Stand up"),
("ui.we","Wir","We"),
("ui.they","Die anderen","They"),
("ui.score","Punkte","Points"),
("ui.tricksLabel","Stiche","Tricks"),
("ui.hakem","Hakem","Hakem"),
("ui.you","Du","You"),
("ui.partner","Partner","Partner"),
("ui.tagBot","Bot","Bot"),
("ui.tagAway","Abwesend","Away"),
("ui.tagLeaving","geht","leaving"),
("ui.empty","frei","empty"),
("ui.waitPlayers","Warte auf weitere Spieler … ({n} von {max})","Waiting for more players … ({n} of {max})"),
("ui.starting","Gleich geht es los …","Starting soon …"),
("ui.yourTurn","Du bist dran","It's your turn"),
("ui.turnOf","{name} ist dran","{name}'s turn"),
("ui.pickTrump","Wähle den Trumpf (du siehst deine ersten 5 Karten)","Pick the trump suit (you see your first 5 cards)"),
("ui.waitTrump","{name} wählt den Trumpf …","{name} is choosing trump …"),
("ui.handN","Hand {n}","Hand {n}"),
("ui.handWon","Hand gewonnen: {team} (+{n})","Hand won: {team} (+{n})"),
("ui.matchWon","Spiel gewonnen: {team}!","Match won: {team}!"),
("ui.newMatch","Gleich beginnt ein neues Spiel.","A new match starts soon."),
("ui.nextHand","Nächste Hand gleich …","Next hand soon …"),
("ui.kot","Kot! (alle 7 Stiche)","Kot! (all 7 tricks)"),
("ui.hakemKot","Hakem-Kot! (Hakem-Team ohne Stich)","Hakem-Kot! (Hakem team took no trick)"),
("ui.pt","Punkt(e)","point(s)"),
("ui.yourCards","Deine Karten","Your cards"),
("ui.logTitle","Verlauf","Log"),
("ui.rules","Kurzregeln","Quick rules"),
("ui.rule1","Vier Spieler, zwei Teams (gegenüber = Partner). Gespielt wird mit 52 Karten, jeder bekommt 13.","Four players, two teams (opposite = partner). 52 cards, 13 each."),
("ui.rule2","Der Hakem (Herrscher) sieht die ersten 5 Karten und wählt die Trumpffarbe. Danach werden die restlichen Karten verteilt.","The Hakem (ruler) sees the first 5 cards and picks the trump suit. Then the rest are dealt."),
("ui.rule3","Der Hakem spielt zuerst aus. Wer kann, muss die ausgespielte Farbe bedienen; sonst darf man jede Karte spielen, auch Trumpf.","The Hakem leads. You must follow suit if you can; otherwise you may play any card, including trump."),
("ui.rule4","Den Stich gewinnt der höchste Trumpf, sonst die höchste Karte der ausgespielten Farbe (Ass hoch). Der Gewinner spielt aus.","The highest trump wins the trick, otherwise the highest card of the led suit (ace high). The winner leads."),
("ui.rule5","Wer zuerst 7 Stiche hat, gewinnt die Hand: 1 Punkt. Alle 7 Stiche (Kot): 2 Punkte. Gewinnt das Gegner-Team ohne dass der Hakem einen Stich hat (Hakem-Kot): 3 Punkte.","First team to 7 tricks wins the hand: 1 point. Taking all 7 (Kot): 2 points. If the other team wins without the Hakem team taking a trick (Hakem-Kot): 3 points."),
("ui.rule6","Verliert das Hakem-Team, wird der nächste Spieler Hakem, sonst bleibt der Hakem. Wer zuerst 7 Punkte hat, gewinnt das Spiel.","If the Hakem team loses, the next player becomes Hakem, otherwise the Hakem stays. First to 7 points wins the match."),
("ui.duel","Duell {n} (1 gegen 1)","Duel {n} (1 vs 1)"),
("ui.opponent","Gegner","Opponent"),
("ui.rule7","Duell: Am Duell-Tisch spielen nur zwei Spieler gegeneinander, jeder ist sein eigenes Team. Sonst gelten dieselben Regeln.","Duel: at a duel table only two players face each other, each is their own team. All other rules are the same."),
("ui.idleKick","Du hast zweimal nicht gespielt und wurdest vom Tisch genommen.","You missed two turns and were removed from the table."),
("ui.suit0","Kreuz","Clubs"),
("ui.suit1","Karo","Diamonds"),
("ui.suit2","Herz","Hearts"),
("ui.suit3","Pik","Spades"),
("log.kot","Kot","Kot"),
("log.hakemKot","Hakem-Kot","Hakem-Kot"),
]
# Persisch (Farsi), wird von rechts nach links angezeigt. Fachwörter wie am iranischen Spieltisch:
# Hakem = حاکم, Trumpf = حکم, Stich = دست, Hand = دور, Spiel = بازی, Kot = کُت.
FA = {
"err.badRequest": "درخواست نامعتبر است.",
"err.generic": "انجام نشد. لطفاً دوباره امتحان کن.",
"err.internal": "خطای داخلی.",
"err.noTable": "این میز وجود ندارد.",
"err.reconnecting": "اتصال به سرور برقرار نیست. در حال اتصال دوباره …",
"err.replaced": "الان در پنجرهٔ دیگری بازی می‌کنی.",
"err.name": "نام باید ۲ تا ۱۶ نویسه باشد: حرف، عدد، فاصله، _ . -",
"err.feedbackEmpty": "لطفاً چند کلمه بنویس.",
"err.feedbackTooMany": "همین الان نظرت را فرستادی. لطفاً بعداً دوباره امتحان کن.",
"err.full": "این میز الان پر است. میز دیگری انتخاب کن.",
"err.notNow": "الان این کار ممکن نیست.",
"err.notHakem": "فقط حاکم حکم را انتخاب می‌کند.",
"err.badSuit": "خال نامعتبر است.",
"err.notYourTurn": "الان نوبت تو نیست.",
"err.noCard": "این کارت را نداری.",
"err.followSuit": "باید از همان خال بازی کنی.",
"err.botsOthers": "بازیکنان دیگری سر میز نشسته‌اند، الان نمی‌شود این تنظیم را عوض کرد.",

"log.join": "{name} سر میز نشست.",
"log.firstAce": "اولین آس به {name} رسید: {name} حاکم است.",
"log.hakem": "دور تازه. حاکم: {name}",
"log.trump": "{name} حکم را {s} انتخاب کرد.",
"log.trick": "{name} دست را برد.",
"log.hand": "دور به {team} رسید: {points} {pt}{kind}",
"log.match": "بازی را {team} برد!",
"log.kot": "کُت",
"log.hakemKot": "کُت حاکم",

"ui.sub": "حکم – بازی ورق ایرانی، دو به دو",
"ui.yourName": "نام تو سر میز",
"ui.nameHelp": "۲ تا ۱۶ نویسه. بدون حساب کاربری، بدون رمز.",
"ui.play": "بازی کن",
"ui.playingAs": "بازی با نام",
"ui.changeName": "تغییر نام",
"ui.hokm": "حکم",
"ui.legal": "فقط یک بازی ورق برای سرگرمی. امتیاز مهم است، نه پول.",
"ui.privacy": "حریم خصوصی",
"ui.feedback": "نظرها",
"ui.feedbackTitle": "نظرت را برای سازندگان بفرست",
"ui.feedbackHint": "چه چیزی را دوست داری، چه چیزی اذیتت می‌کند، چه چیزی کار نمی‌کند؟ کوتاه بنویس – اگر بشود با نام دستگاه و میز.",
"ui.feedbackContact": "راه تماس برای پرسش‌های بعدی (اختیاری)",
"ui.feedbackSend": "بفرست",
"ui.feedbackThanks": "ممنون از نظرت!",
"ui.cancel": "لغو",
"ui.netLost": "اتصال قطع شد – در حال اتصال دوباره …",
"ui.replaced": "الان در پنجرهٔ دیگری بازی می‌کنی.",
"ui.takeover": "اینجا ادامه بده",
"ui.tables": "میزها",
"ui.tablesHint": "میزهای معمولی: چهار بازیکن در دو تیم (تو و بازیکن روبه‌رو در برابر دو نفر دیگر). میزهای دونفره: دو بازیکن، هر کس برای خودش. جاهای خالی را بات‌ها پر می‌کنند.",
"ui.table": "میز {n}",
"ui.beginnerTable": "میز تازه‌کارها",
"ui.humans": "{n} بازیکن",
"ui.botsN": "{n} بات",
"ui.botsWith": "با بات",
"ui.botsWithout": "فقط آدم‌ها، بدون بات (همهٔ جاها باید پر شود)",
"ui.botsTurnOff": "بدون بات",
"ui.botsTurnOn": "با بات",
"ui.turnSec": "{n} ثانیه برای هر حرکت",
"ui.join": "بنشین",
"ui.leave": "بلند شو",
"ui.we": "ما",
"ui.they": "آن‌ها",
"ui.score": "امتیاز",
"ui.tricksLabel": "دست‌ها",
"ui.hakem": "حاکم",
"ui.you": "تو",
"ui.partner": "یار",
"ui.tagBot": "بات",
"ui.tagAway": "غایب",
"ui.tagLeaving": "در حال رفتن",
"ui.empty": "خالی",
"ui.waitPlayers": "منتظر بازیکنان دیگر … ({n} از {max})",
"ui.starting": "الان شروع می‌شود …",
"ui.yourTurn": "نوبت توست",
"ui.turnOf": "نوبت {name}",
"ui.pickTrump": "حکم را انتخاب کن (۵ کارت اولت را می‌بینی)",
"ui.waitTrump": "{name} دارد حکم را انتخاب می‌کند …",
"ui.handN": "دور {n}",
"ui.handWon": "دور را {team} برد (+{n})",
"ui.matchWon": "بازی را {team} برد!",
"ui.newMatch": "بازی تازه به‌زودی شروع می‌شود.",
"ui.nextHand": "دور بعد به‌زودی …",
"ui.kot": "کُت! (هر ۷ دست)",
"ui.hakemKot": "کُت حاکم! (تیم حاکم هیچ دستی نبرد)",
"ui.pt": "امتیاز",
"ui.yourCards": "کارت‌های تو",
"ui.logTitle": "گزارش",
"ui.rules": "قوانین کوتاه",
"ui.rule1": "چهار بازیکن در دو تیم (روبه‌رو = یار). با ۵۲ کارت بازی می‌شود و به هر نفر ۱۳ کارت می‌رسد.",
"ui.rule2": "حاکم ۵ کارت اول را می‌بیند و حکم را انتخاب می‌کند. بعد بقیهٔ کارت‌ها پخش می‌شود.",
"ui.rule3": "حاکم اول بازی می‌کند. اگر بتوانی باید از همان خال بازی کنی؛ وگرنه هر کارتی، حتی حکم، آزاد است.",
"ui.rule4": "بالاترین حکم دست را می‌برد، وگرنه بالاترین کارت از خالِ بازی‌شده (آس بالاترین است). برنده دست بعد را شروع می‌کند.",
"ui.rule5": "تیمی که زودتر ۷ دست ببرد، دور را می‌برد: ۱ امتیاز. بردن هر ۷ دست (کُت): ۲ امتیاز. اگر تیم مقابل ببرد و تیم حاکم هیچ دستی نبرده باشد (کُت حاکم): ۳ امتیاز.",
"ui.rule6": "اگر تیم حاکم ببازد، بازیکن بعدی حاکم می‌شود، وگرنه حاکم می‌ماند. هر تیم زودتر به ۷ امتیاز برسد، بازی را می‌برد.",
"ui.duel": "دونفره {n} (یک به یک)",
"ui.opponent": "حریف",
"ui.rule7": "دونفره: سر میز دونفره فقط دو بازیکن با هم بازی می‌کنند و هر کس تیم خودش است. بقیهٔ قوانین همان است.",
"ui.idleKick": "دو بار بازی نکردی و از سر میز برداشته شدی.",
"ui.suit0": "گشنیز",
"ui.suit1": "خشت",
"ui.suit2": "دل",
"ui.suit3": "پیک",
}

de = {k: d for k, d, e in P}
en = {k: e for k, d, e in P}
assert len(de) == len(P)
fa = FA
assert set(fa) == set(de), ("FA passt nicht", sorted(set(de) ^ set(fa)))
def js(o):
    return '{\n' + ',\n'.join('  %s: %s' % (json.dumps(k, ensure_ascii=False), json.dumps(v, ensure_ascii=False)) for k, v in sorted(o.items())) + '\n}'
out = """'use strict';
/**
 * Übersetzungen (Deutsch, Englisch, Persisch), erzeugt mit scripts/gen-i18n.py (dort ändern, nicht hier).
 * Der Server schickt nur Schlüssel plus Werte (Protokollzeilen, Fehler), der Client übersetzt sie.
 * Platzhalter: {name}. T() gibt Text zurück, TH() maskiert die Werte für HTML.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.I18N = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const de = %s;

  const en = %s;

  const fa = %s;

  const DICT = { de, en, fa };
  const fill = (s, p, enc) =>
    s.replace(/\\{(\\w+)\\}/g, (m, k) => (p && p[k] != null ? (enc ? enc(p[k]) : String(p[k])) : m));
  const escHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Text (Platzhalter unmaskiert). Unbekannter Schlüssel: Deutsch, dann der Schlüssel selbst. */
  function t(lang, k, p) {
    const s = (DICT[lang] && DICT[lang][k]) ?? de[k] ?? k;
    return fill(s, p);
  }
  /** HTML: Werte werden maskiert, die Vorlage darf Markup enthalten. */
  function th(lang, k, p) {
    const s = (DICT[lang] && DICT[lang][k]) ?? de[k] ?? k;
    return fill(s, p, escHtml);
  }
  return { t, th, langs: ['de', 'en', 'fa'], rtl: ['fa'], DICT };
});
""" % (js(de), js(en), js(fa))
open(os.path.join(os.path.dirname(__file__), '..', 'public', 'i18n.js'), 'w', encoding='utf-8').write(out)
