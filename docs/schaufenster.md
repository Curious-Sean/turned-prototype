# Schaufenster

Das Schaufenster zeigt Turned im Browser, ohne Konto, ohne Server und ohne KI-Modell. Es besteht aus der echten Oberfläche der App und einer Aufnahme von Turnys Antworten. Davor steht die Landingpage.

Das Schaufenster ist kein Massstab für den Bau der App. Es übernimmt, was in `src/web` steht.

## Bauen

```bash
npm run schaufenster:bauen
```

Der Befehl schreibt den Ordner `dist/schaufenster/`, rund 23 MB. Zum Ansehen `index.html` darin doppelklicken. Der Befehl ruft kein Modell auf und kostet nichts.

Bau das Schaufenster neu, wenn sich die Oberfläche, die Landingpage oder die Aufnahme geändert hat.

| Teil | Ort |
|---|---|
| Landingpage, Texte deutsch und englisch | `src/schaufenster/landingpage/` |
| Neuste Version der Programmdateien | GitHub, gefragt von `src/schaufenster/landingpage/neuste-version.php` |
| Version, falls das Skript nicht antwortet | `DOWNLOAD` oben in `src/schaufenster/landingpage/texte.js` |
| Ersatz für den Server | `src/schaufenster/nachbau.ts` |
| Vorbereitete Antworten der Person | `src/schaufenster/antworten.de.json`, `antworten.en.json` |
| Aufnahme von Turnys Antworten | `src/schaufenster/aufnahme.de.json`, `aufnahme.en.json` |

## Auf ein Webhosting laden

Das Webhosting muss nur Dateien ausliefern. Node.js, Docker und eine Datenbank braucht es nicht. Mit PHP ab 7.4 zeigt die Landingpage von selbst die neuste Version.

1. Lade den heutigen Inhalt des Webordners auf deinen Computer herunter. Das ist die Sicherung.
2. Lade die Dateien der fertigen ZIP-Datei in den Webordner hoch. Beim Gründer baut `python3 work/landingpage.py` sie nach `landingpage-hochladen/turned-landingpage.zip`, sonst nimm den Inhalt von `dist/schaufenster/`, mit allen Unterordnern.
3. Öffne die Website, drücke auf das Paket vor der Tür, öffne eine Box und am Ende der Akte die Demo. Beantworte dort eine Frage.

Damit Google die Seite findet:

1. Öffne die [Google Search Console](https://search.google.com/search-console) und füge `turned.ch` als Domain hinzu.
2. Trag den TXT-Eintrag, den Google zeigt, bei den DNS-Einstellungen der Domain ein und bestätige.
3. Gib oben `https://turned.ch/` ein und wähle "Indexierung beantragen".

Der Bau schreibt die Texte aus `texte.js` in den Quelltext von `index.html`, unsichtbar für Besucher, lesbar für Google und Vorleseprogramme.

Zurück geht es, indem du die Sicherung wieder hochlädst.

## Programme zum Herunterladen

Im Archiv der Landingpage liegen die Programme für Windows und Mac, ab 0.9.0 auch für Linux. Vorher steht auf der Linux-Box "Folgt bald".

1. Veröffentliche die Dateien, siehe [windows.md](windows.md) und [mac.md](mac.md).
2. Warte 15 Minuten. Danach zeigt die Landingpage die neue Version und verlinkt ihre Dateien. Neu hochladen musst du sie nicht.
3. Prüfe es unter `https://turned.ch/neuste-version.php`. Dort steht die Version, die der Server kennt.

Der Server fragt GitHub höchstens alle 15 Minuten. Er nimmt eine Version erst, wenn alle drei Programmdateien hochgeladen sind, und behält sonst die vorherige. Steht dort nur `""`, erreicht der Server GitHub nicht: Dann gilt die Version, die in `DOWNLOAD` steht. Trag dort bei Gelegenheit die neuste ein.

Hinweise, die für alle gelten, stehen in den Schubladen (`faecher`), was nur ein Gerät betrifft, in seiner Box (`boxen`). Ändert sich etwas daran in `README.md`, `language-model.md`, `windows.md` oder `mac.md`, passe beide Sprachen in `texte.js` an.

## Aufnahme erneuern

Nötig ist das, wenn sich Turnys Verhalten, der Ablauf der Session oder die Antworten des Servers geändert haben.

```bash
npm run schaufenster:aufnehmen -- de
npm run schaufenster:aufnehmen -- en
```

- Turny antwortet über die Claude Code CLI dieses Rechners. Sie muss angemeldet sein. Die Aufnahme zählt zum Nutzungslimit des Abonnements.
- Das Skript startet eine eigene Datenbank und ein erfundenes Konto in `~/.turned-schaufenster/`. Deine Lerndaten berührt es nicht.
- Bricht der Lauf ab, macht derselbe Befehl dort weiter.
- Änderst du eine vorbereitete Antwort, nimmt der nächste Lauf nur auf, was auf sie folgt.
- `--neu` hinten am Befehl verwirft alles und nimmt von vorne auf.

Danach prüfen:

1. **Turnys Berichtigung lesen.** Die vorbereitete Antwort in `antworten.*.json` ist halb richtig. Turnys zweite Nachricht muss den Fehler berichtigen und einen Beleg tragen.
2. **Belege vergleichen.** Jede Aussage hinter einem Beleg muss in den genannten Zeilen von "Brot lagern" stehen. Steht in einer neuen Aufnahme "nicht gestützt" an einem Beleg, hat der Entscheider ihn verworfen: Dann stimmt der Beleg nicht, oder der Entscheider irrt. In der deutschen Aufnahme vom Dezember 2026 stehen die Urteile seit Ticket 507 von Hand auf "gestützt", weil die App damals deutsche Sätze mit englischen Seiten verglich. Zuletzt geprüft am 26.12.2026: alle Belege in Turnys Erklärungen, deutsch und englisch, alle richtig. Geprüft hat Claude Code, kein Mensch.
3. **Ablauf testen.** `npm run browser -- browser/schaufenster.spec`

## Was das Schaufenster nicht kann

- Die Person schickt genau zwei Antworten ab (Ticket 527): zuerst "Weiss nicht", danach die vorbereitete, halb richtige Antwort. Ihr Text steht fest im Eingabefeld, den Regler stellt die Person. Statt der zweiten Antwort geht auch noch einmal "Weiss nicht". Danach ist die Aufnahme zu Ende. Nach "Abschliessen" geht es gleich zur Übersicht.
- Während der Demo reagiert nur, was die Karte nennt. Danach bewegt sich die Person frei.
- Ordner, Themen und Termine legt die Person selbst an (Ticket 688). Sie bleiben im Browser-Tab, gelöscht ist gelöscht: Der Papierkorb bleibt leer. Lernziele schlägt Turny nur zu den Beispiel-PDFs vor. Jede neue Session ist die aufgezeichnete zu "Brot lagern" und beginnt von vorne.
- Das Thema liegt in einem Beispielordner, den nicht der Server, sondern `nachbau.ts` liefert.
- Hochladen, Mikrofon und Skizzen sind abgeschaltet. Was der Ersatz für den Server nicht kennt, meldet "In der Demo nicht verfügbar". Besucher sehen das Wort "Schaufenster" nie, für sie heisst es "Demo".
- Die letzte Frage beim Abschliessen und die Nacherzählung lassen sich nur überspringen.

## Quellen

- PDF "Brot lagern": Auszug aus "The Sourdough Framework" von Hendrik Kleinwächter, CC BY-SA 4.0. Der Nachweis steht am Ende der offenen Schachteln Windows, Mac und Linux.
- Musik der Landingpage: "Meditation Impromptu 02" von Kevin MacLeod, CC BY 4.0. Der Nachweis steht im Keller.

## Fahrt durch die Tür

- Tür, Turny und Kamera hängen an einer Uhr (`zeit` in `landingpage/index.html`). Stockt ein Gerät, geht es danach im gewohnten Tempo weiter.
- Weiche Schatten rechnet der Browser einmal nach dem Start als kleines Bild (`schattenBacken`). Bei jedem Einzelbild neu gerechnet, kosteten sie ohne Grafikkarte bis 300 ms statt 17 ms. Das gilt für alle Stockwerke. Was sich bewegt, etwa ein Buch, hat einen eigenen Schatten (`BEWEGT`).
- Sobald eine Box offen ist, lädt die Demo im Hintergrund voraus, im Datensparmodus nicht.
