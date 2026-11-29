# Erzeugt public/i18n.js aus den Paaren (Schlüssel, Deutsch, Englisch). Aufruf: python3 scripts/gen-i18n.py
import json, os
P = [
("err.badLogin","Benutzername oder Passwort stimmt nicht.","Wrong username or password."),
("err.blocked","Dein Konto ist gesperrt. Bitte wende dich an den Admin.","Your account is blocked. Please contact the admin."),
("err.badRequest","Ungültige Anfrage.","Invalid request."),
("err.forbidden","Kein Zugriff.","No access."),
("err.generic","Das hat nicht geklappt. Bitte nochmal versuchen.","That did not work. Please try again."),
("err.internal","Interner Fehler.","Internal error."),
("err.method","Methode nicht erlaubt.","Method not allowed."),
("err.noConnection","Keine Verbindung zum Server.","No connection to the server."),
("err.noTable","Diesen Tisch gibt es nicht.","This table does not exist."),
("err.notAuth","Nicht angemeldet.","Not signed in."),
("err.notFound","Nicht gefunden.","Not found."),
("err.passwordMax","Das Passwort darf höchstens {n} Zeichen haben.","The password may have at most {n} characters."),
("err.passwordMin","Das Passwort braucht mindestens {n} Zeichen.","The password needs at least {n} characters."),
("err.passwordType","Bitte ein Passwort eingeben.","Please enter a password."),
("err.pwMismatch","Die beiden Passwörter sind nicht gleich.","The two passwords do not match."),
("err.reconnecting","Keine Verbindung zum Server. Es wird neu verbunden …","No connection to the server. Reconnecting …"),
("err.relogin","Bitte melde dich neu an.","Please sign in again."),
("err.replaced","Du spielst jetzt in einem anderen Fenster.","You are now playing in another window."),
("err.taken","Dieser Benutzername ist schon vergeben.","This username is already taken."),
("err.tooMany","Zu viele Versuche. Bitte warte einige Minuten.","Too many attempts. Please wait a few minutes."),
("err.unavailable","Der Dienst ist gerade nicht verfügbar. Bitte später nochmal versuchen.","The service is not available right now. Please try again later."),
("err.username","Der Benutzername braucht 3 bis 16 Zeichen: Buchstaben, Ziffern, _ . -","The username needs 3 to 16 characters: letters, digits, _ . -"),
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
("ui.login","Anmelden","Sign in"),
("ui.logout","Abmelden","Sign out"),
("ui.register","Registrieren","Register"),
("ui.username","Benutzername","Username"),
("ui.usernameHelp","3 bis 16 Zeichen: Buchstaben, Ziffern, _ . -","3 to 16 characters: letters, digits, _ . -"),
("ui.password","Passwort","Password"),
("ui.password2","Passwort wiederholen","Repeat password"),
("ui.passwordHelp","Mindestens 8 Zeichen","At least 8 characters"),
("ui.createAccount","Konto anlegen und spielen","Create account and play"),
("ui.wait","Einen Moment …","One moment …"),
("ui.legal","Reines Kartenspiel zum Spaß. Es geht um Punkte, nicht um Geld.","A card game just for fun. It is about points, not money."),
("ui.netLost","Verbindung unterbrochen – verbinde neu …","Connection lost – reconnecting …"),
("ui.replaced","Dein Konto spielt gerade in einem anderen Fenster.","Your account is playing in another window."),
("ui.takeover","Hier weiterspielen","Continue here"),
("ui.loggedIn","Angemeldet als {name}","Signed in as {name}"),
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
("ui.trump","Trumpf","Trump"),
("ui.noTrump","noch kein Trumpf","no trump yet"),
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
]
de = {k: d for k, d, e in P}
en = {k: e for k, d, e in P}
assert len(de) == len(P)
def js(o):
    return '{\n' + ',\n'.join('  %s: %s' % (json.dumps(k, ensure_ascii=False), json.dumps(v, ensure_ascii=False)) for k, v in sorted(o.items())) + '\n}'
out = """'use strict';
/**
 * Übersetzungen (Deutsch und Englisch), erzeugt mit scripts/gen-i18n.py (dort ändern, nicht hier).
 * Der Server schickt nur Schlüssel plus Werte (Protokollzeilen, Fehler), der Client übersetzt sie.
 * Platzhalter: {name}. T() gibt Text zurück, TH() maskiert die Werte für HTML.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.I18N = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const de = %s;

  const en = %s;

  const DICT = { de, en };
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
  return { t, th, langs: ['de', 'en'], DICT };
});
""" % (js(de), js(en))
open(os.path.join(os.path.dirname(__file__), '..', 'public', 'i18n.js'), 'w').write(out)
