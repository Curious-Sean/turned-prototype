# Bilder für das README

`aufnehmen.ts` macht die fünf Bilder in `docs/`. Aufruf aus dem Ordner der App:

```
npm run build
npx tsx scripts/readme-bilder/aufnehmen.ts
```

Das Skript startet eine eigene Datenbank und den Server, legt das erfundene Konto `lea` mit englischer Oberfläche an, füllt sechs Themen, führt mit Turny ein kurzes Gespräch und fotografiert. Es liest keine `.env` und berührt deine Lerndaten nicht.

- **Voraussetzung:** Claude Code ist auf dem Rechner installiert und angemeldet. Turny und die Antworten der Beispielperson laufen darüber und verbrauchen das Abo.
- **Ablage:** Datenbank, Sitzungs-Cookie und PDF bleiben in `~/.turned-readme-bilder`. Der Ordner gehört nicht ins Repo. Ein zweiter Lauf setzt nach dem letzten erledigten Schritt fort, meist fotografiert er nur neu.
- **Von vorne:** `--neu` löscht diesen Ordner und beginnt neu, das dauert über 10 Minuten.
- **Fehlt ein Bild:** Dann liegt dort `fehler-<bild>.png` mit dem Stand beim Abbruch.

Was echt ist und was gesetzt: Im Thema "Cardiology" schreibt das Sprachmodell Lernziele, Karten, Plan und Gespräch. Die übrigen fünf Themen stehen in `beispieldaten.ts`. Den Stand der Lernziele, die Fälligkeit der Karten, zwei abgeschlossene Sessions und die gelernten Tage setzt das Skript direkt in seiner Datenbank.

Die Wortlaute fallen bei jedem neuen Konto anders aus. Prüf darum jedes neue Bild von Hand, auch gegen die Bildlegenden im README.

`material/heart-failure.html` ist der erfundene Lehrtext, das Skript macht daraus das PDF. Er stammt aus keinem fremden Skript.
