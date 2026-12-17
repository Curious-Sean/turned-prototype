<p align="center"><img src="docs/logo.png" alt="Logo von Turned" width="120"></p>

# Turned
## Friction is the feature

Turned ist eine personalisierte Lernplattform im Browser. Lernende laden ihre Unterlagen hoch und lernen im Gespräch mit Turny, dem KI-Tutor. Turny erklärt wenig und fragt viel, damit die lernende Person den Lernstoff selbst erarbeitet: Friction is the feature.

**Stand:** Prototyp in Entwicklung. Oberfläche, Datenmodell und Abläufe ändern sich noch ohne Ankündigung. Mockup im Browser unter [turned.ch](https://turned.ch/) verfügbar.

![Startseite mit den Bereichen Weitermachen, Wiederholen und Themen](docs/startseite.png)

*Startseite: offene Sessions, fällige Karteikarten und Themen.*

![Session mit Gespräch, Skizze, Fundstellen und Antwortfeld](docs/session.png)

*Session: links das Gespräch mit Fundstellen ("S. 18"), rechts die aktuelle Frage mit dem Antwortfeld.*

Beide Bilder stammen aus dem Mockup mit erfundenen Beispieldaten, das die App unter `/demo/` ausliefert.

## Ziel

Viele Studierende lesen ihre Unterlagen mehrmals durch und merken erst in der Prüfung was fehlt. Turned soll das Lesen durch Abrufen ersetzen: Wer eine Frage ohne Hilfe beantwortet, sieht sofort, was sitzt und was nicht.
Turned orientiert sich an wissenschaftlichen Erkenntnissen zu langfristigem Lernen.
Mit diesem Prototypen soll getestet werden, inwiefern dieses Werkzeug langfristiges Lernen fördern kann.

## Was dieses Repository enthält

Die ganze Web-App: Server, Oberfläche und Datenbankschema. Wer sie startet, hat eine eigene Turned-Instanz für sich oder eine Lerngruppe. Nicht enthalten sind Unterlagen, Konten und API-Schlüssel. Jede Instanz braucht einen eigenen Schlüssel eines Modellanbieters.

## Ablauf

1. **Thema anlegen.** Die Person lädt PDFs hoch. Turny schlägt Lernziele vor, die Person wählt ab und ergänzt.
2. **Session starten.** Sie wählt Material, Lernziele und wie oft Turny abfragen soll.
3. **Schritt für Schritt lernen.** Turny stellt zu jedem Schritt Fragen. Die richtige Antwort legt Turny vor der Frage verborgen fest, mit Fundstelle im Material. Bei einer falschen Antwort gibt Turny einen Hinweis statt der Lösung.
4. **Abfragen.** In festen Abständen fragt Turny Bisheriges ohne Hilfe ab, bevor Neues kommt.
5. **Nacherzählen.** Am Ende schreibt oder skizziert die Person frei, was sie verstanden hat.
6. **Mitschrift und Karteikarten.** Aus der Session entsteht eine Mitschrift mit dem, was die Person verstanden hat, dazu Karteikarten.
7. **Wiederholen.** Turned legt jede Karte wieder vor, kurz bevor sie vergessen wäre. Den Zeitpunkt berechnet der Algorithmus FSRS.

Jede Aussage von Turny zum Stoff trägt eine Fundstelle. Ein Klick öffnet die Seite des Dokuments daneben.

Ebenso sind ein Kalender, ein Editor für eigene Notizen und Skizzen sowie die Möglichkeit sich mit anderen Lernenden zu verbinden enthalten.

Genauer beschrieben ist der Ablauf hier:

| Wo | Was dort steht |
|---|---|
| `http://localhost:5173/demo/` in der laufenden App | Klickbares Mockup mit erfundenen Beispieldaten, ohne Konto und ohne Modell. Es zeigt jeden Schritt des Ablaufs. |
| Ansicht "Hilfe" in der laufenden App | Häufige Fragen von Lernenden mit Antwort |
| [`src/shared/woerterbuch/de.ts`](src/shared/woerterbuch/de.ts) | Jeder Text der Oberfläche, die Hilfe unter den Schlüsseln ab `hilfe.` |
| [`src/server/konfiguration.ts`](src/server/konfiguration.ts) | Alle Einstellungen mit Erklärung |

## Voraussetzungen

Pflicht sind nur die ersten zwei Zeilen. Alles andere schaltet eine einzelne Funktion frei, ohne sie läuft Turned trotzdem.

| Was | Pflicht | Wozu | Ohne |
|---|---|---|---|
| Node.js ab Version 22.18 | Ja | Führt Server und Oberfläche aus. | Turned startet nicht. |
| API-Schlüssel eines Modellanbieters: Anthropic, OpenAI, Google, Mistral oder OpenRouter | Ja | Turny, also Fragen, Hinweise und Bewertung. Die Nutzung kostet beim Anbieter Geld. | Keine Session möglich. |
| API-Schlüssel von Cohere | Nein | Suche nach Bedeutung: findet Stellen im Material, die anders formuliert sind als die Frage. | Die Suche findet nur den Wortlaut. |
| API-Schlüssel von Deepgram | Nein | Antworten per Mikrofon einsprechen. | Das Mikrofon meldet einen Fehler, Tippen geht. |
| API-Schlüssel von TypeSafe | Nein | Jev, ein zweites Modell, das Antworten vor Turny einordnet. | Turny entscheidet allein. |
| Postgres mit der Erweiterung `pg_trgm` | Nur im Betrieb | Datenbank. | In der Entwicklung startet `npm run dev` eine mitgelieferte Datenbank. |

## Starten

```
npm ci
npm run dev
npm run konto:anlegen -- <benutzername> --administrator
```

`npm run dev` startet Datenbank, Server und Oberfläche. Die Oberfläche läuft unter `http://localhost:5173`. `konto:anlegen` zeigt das Startpasswort einmal an.

## Einstellungen

Die Einstellungen stehen in der Datei `.env` im Ordner der App oder in der Umgebung. Die Datei enthält Geheimnisse und gehört nie ins Repository.

| Variable | Wozu |
|---|---|
| `BETTER_AUTH_SECRET` | Geheimnis für Logins und für die Verschlüsselung gespeicherter API-Schlüssel. Fehlt es, erzeugt Turned beim ersten Start eines und schreibt es in `.env`. Sichere es, ohne es sind eingetragene Schlüssel nicht mehr lesbar. |
| `TURNY_ANBIETER`, `TURNY_MODELL` | Anbieter und Modell für Turny. Ohne Angabe gilt Anthropic. |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `MISTRAL_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENROUTER_API_KEY` | Schlüssel des gewählten Anbieters. |
| `COHERE_API_KEY` | Freiwillig. Suche nach Bedeutung. Ohne ihn sucht Turned nur nach Wortlaut. |
| `DEEPGRAM_API_KEY` | Freiwillig. Umschrift des Mikrofons. |
| `TYPESAFE_API_KEY` | Freiwillig. Jev, der Entscheider vor Turny. |
| `DATABASE_URL` | Nur für den Betrieb. In der Entwicklung gilt die mitgelieferte Datenbank. |

## Prüfen

| Befehl | Was er prüft |
|---|---|
| `npm run pruefen` | Migrationen, Typen, Lint, Tests und Zugriffsregeln der Datenbank |
| `npm run browser` | Abläufe im Browser mit Playwright |

## Aufbau

| Ordner | Inhalt |
|---|---|
| `src/server` | Server mit Hono, Datenbankzugriff mit Drizzle, Anbindung der Modelle |
| `src/web` | Oberfläche mit React und Vite |
| `src/shared` | Code für Server und Oberfläche, etwa die Texte in Deutsch und Englisch |
| `drizzle` | Migrationen der Datenbank |
| `test`, `browser` | Tests |
| `scripts` | Werkzeuge für Entwicklung und Betrieb |

## Lizenz

Copyright (C) 2026 die Autorinnen und Autoren von Turned

Turned steht unter der GNU Affero General Public License, Version 3 (AGPL-3.0-only). Der volle Text steht in [LICENSE](LICENSE).

Du darfst Turned nutzen, ändern und weitergeben. Wer eine geänderte Fassung weitergibt oder als Dienst über ein Netzwerk anbietet, muss den Quelltext dieser Fassung unter derselben Lizenz offenlegen. Turned kommt ohne Gewährleistung.
