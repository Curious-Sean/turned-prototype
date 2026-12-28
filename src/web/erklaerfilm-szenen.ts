import type { Sprache } from "../shared/schemas";
import { filmwerkzeug, icon, mit, turny, type Film, type Rechteck } from "./filmwerkzeug";

// Tickets 563 und 579: der Inhalt des Erklärfilms. Jede Szene steht hier mit Untertitel und Bild, deutsch und englisch
// nebeneinander. Die Bilder zeigen die echte Oberfläche mit dem Beispiel Brotbacken. `npm run film:bilder` macht sie neu
// und misst die Stellen, auf die der Film zeigt. Gezeichnet ist nur, wofür die App keinen Ort hat, etwa das Mischen.

/** Der ganze Film in einer Sprache. `schmal`: für das Handy, siehe buehnenmasse. */
export function erklaerfilmBauen(sprache: Sprache, schmal: boolean): Film {
  const { w, kapitel, sag, el, stelle, anteil, zeig, fertig } = filmwerkzeug(sprache, schmal);

  // Einstieg
  {
    sag("Du liest ein Kapitel zweimal, und alles kommt dir bekannt vor.", "You read a chapter twice, and it all looks familiar.");
    const merken = sag("Bekannt heisst aber nicht gekonnt. Das merkst du erst, wenn dich jemand fragt.", "But familiar does not mean known. You only notice when someone asks you.");
    for (let i = 0; i < 7; i++) el(0.2 + i * 0.15, merken.bis, [40 + i * 14, 80 + i * 11, 300, 400], "seite");
    el(1.8, merken.bis, [110, 330, 270, 76], "gut gross", w("Kenne ich!", "I know this!"));
    el(merken.von + 0.5, merken.bis, [420, 120, 290, 150], "blase gross", w("Und wozu braucht es Dampf im Ofen?", "So why do you need steam in the oven?"));
    el(merken.von + 2.5, merken.bis, [480, 295, 230, 100], "blase ich gross", `<div><span class="du">${w("Du", "You")}</span><br>Hm …</div>`);
  }

  // 1 Vorbereiten
  kapitel("Vorbereiten", "Prepare");
  {
    const wer = sag("In Turned fragt dich Turny. Das ist die KI, die mit dir lernt.", "In Turned, Turny asks you. Turny is the AI that studies with you.");
    el(wer.von + 0.1, wer.bis, [220, 140, 280, 170], "", turny(280));
    el(wer.von + 0.6, wer.bis, [60, 340, 600, 90], "titel mitte", "Turny");
    const anlegen = sag("Zuerst legst du ein Thema an, zum Beispiel Brotbacken. Das ist dein ganzes Fach oder Kapitel.", "First you create a topic, for example baking bread. It is your whole subject or chapter.");
    const menue: Rechteck = [0, 0, 440, 250];
    zeig("neu", anlegen.von, anlegen.bis, [{ ab: anlegen.von + 1.2, ort: menue, rahmen: stelle("neu", "thema") }], w(`${icon("add")} oben in der Leiste, dann „Neues Thema“`, `${icon("add")} in the top bar, then “New topic”`));
    const drin = sag(
      "Darin liegen deine Unterlagen, deine Termine, etwa eine Prüfung, und deine Lernziele: alles, was du am Ende können willst.",
      "It holds your documents, your events, such as an exam, and your learning goals: everything you want to be able to do in the end.",
    );
    const ziele = stelle("thema", "lernziele");
    zeig("thema", drin.von, drin.bis, [
      { ab: drin.von },
      { ab: drin.von + 1.3, ort: stelle("thema", "dokumente"), rahmen: stelle("thema", "dokumente") },
      { ab: drin.von + 3.6, ort: stelle("thema", "termine"), rahmen: stelle("thema", "termine") },
      { ab: drin.von + 6, ort: ziele, eng: anteil(ziele, 0, 0, 0.62, 1), rahmen: ziele },
    ]);
    const runde = sag("Eine Session ist eine Lernrunde in diesem Thema. Du nimmst dir einige Lernziele vor, nicht alle.", "A session is one round of studying in this topic. You pick some of the learning goals, not all.");
    const wahl = stelle("neue-session", "lernziele");
    zeig("neu", runde.von, runde.von + 3, [{ ab: runde.von, ort: menue, rahmen: stelle("neu", "session") }], w(`${icon("add")} oben in der Leiste, dann „Neue Session“`, `${icon("add")} in the top bar, then “New session”`));
    zeig("neue-session", runde.von + 3, runde.bis, [{ ab: runde.von + 4, ort: wahl, eng: anteil(wahl, 0, 0, 0.6, 1), rahmen: wahl }]);
    const wochen = sag("Das Thema bleibt über Wochen. Es kommen immer neue Sessions dazu.", "The topic stays for weeks. New sessions keep joining it.");
    const liste = stelle("thema", "sessions");
    zeig("thema", wochen.von, wochen.bis, [{ ab: wochen.von + 0.8, ort: liste, eng: anteil(liste, 0, 0, 0.6, 1), rahmen: liste }]);

    const plan = sag("Für jede Session baut Turny einen Plan. Er ordnet die Lernziele so, dass eines auf dem anderen aufbaut.", "For each session Turny builds a plan. It orders the learning goals so that one builds on the other.");
    const netz = stelle("plan-gross", "ziele");
    zeig("plan-gross", plan.von, plan.bis, [{ ab: plan.von + 0.9, ort: netz }]);
    const gruppen = sag("Lernziele, die zusammengehören, stehen in einer Lernzielgruppe. Du kannst den Plan jederzeit ändern.", "Learning goals that belong together form a goal group. You can change the plan at any time.");
    // Ticket 605: Ohne Stift nennt der Satz unter dem Netz, wie man den Plan ändert.
    const hinweis = stelle("plan-gross", "hinweis");
    const mitte = gruppen.von + 4.6;
    zeig("plan", gruppen.von, mitte, [{ ab: gruppen.von, ort: stelle("plan", "plan"), rahmen: stelle("plan", "gruppen") }], w(`${icon("account_tree")} in der Session, Reiter „Plan“`, `${icon("account_tree")} in the session, “Plan” tab`));
    zeig("plan-gross", mitte, gruppen.bis, [{ ab: mitte, ort: [0, 0, 740, 360], rahmen: anteil(hinweis, 0, 0, 0.56, 1) }]);
  }

  // 2 In der Session
  kapitel("In der Session", "In the session");
  const dialog = stelle("session", "gespraech");
  const hinweis = stelle("session", "hinweis");
  /** Der linke Teil des Gesprächs mit Turnys Hinweis. */
  const turnysHinweis: Rechteck = [dialog[0], hinweis[1] - 60, 430, hinweis[3] + 120];
  {
    const links = sag("Eine Session hat zwei Bereiche. Links steht das Lerngespräch, also dein Gespräch mit Turny.", "A session has two areas. On the left is the study conversation, your talk with Turny.");
    const lesen = sag("Dort erklärt Turny und gibt Rückmeldung. Das Gespräch bleibt zum Nachlesen stehen.", "There Turny explains and gives feedback. The conversation stays so you can read it again.");
    const rechts = sag("Rechts, am Handy darunter, steht unter „Frage“ nur eines: die Frage, die du jetzt beantworten sollst.", "On the right, or below it on a phone, “Question” shows only one thing: the question to answer now.");
    const frage = stelle("session", "frage");
    zeig("session", links.von, rechts.bis, [
      { ab: links.von, rahmen: dialog },
      { ab: links.von + 3.2, ort: dialog, eng: anteil(dialog, 0.5, 0, 1, 0.8), rahmen: dialog },
      { ab: lesen.von, ort: dialog, eng: turnysHinweis, rahmen: hinweis },
      { ab: rechts.von, ort: anteil(frage, 0, 0, 1, 0.8), eng: frage, rahmen: frage },
    ]);
    const zuerst = sag("In der Session fragt Turny zuerst, bevor er erklärt. Du versuchst es selbst.", "In the session Turny asks first, before explaining. You try it yourself.");
    zeig("session-zuerst", zuerst.von, zuerst.bis, [{ ab: zuerst.von, ort: anteil(stelle("session-zuerst", "frage"), 0, 0, 1, 0.75), eng: stelle("session-zuerst", "frage") }]);
    const tipp = sag("Kommst du nicht weiter, bekommst du einen Hinweis und nicht gleich die Lösung.", "If you get stuck, you get a hint, not the solution right away.");
    zeig("session", tipp.von, tipp.bis, [
      { ab: tipp.von, ort: [dialog[0], hinweis[1] - 60, 560, 200], eng: turnysHinweis, rahmen: hinweis },
    ]);
    const beleg = sag("Zu Turnys Aussagen siehst du, wo sie in deinen Unterlagen stehen.", "For what Turny says, you see where it stands in your documents.");
    const seite = stelle("fundstelle", "viewer");
    const wortlaut = stelle("fundstelle", "wortlaut");
    zeig("fundstelle", beleg.von, beleg.bis, [
      { ab: beleg.von, ort: [wortlaut[0], wortlaut[1] - 60, wortlaut[2], 160], eng: [wortlaut[0], wortlaut[1] - 60, 430, 160], rahmen: wortlaut },
      { ab: beleg.von + 2.6, ort: anteil(seite, 0, 0.35, 1, 1), rahmen: anteil(seite, 0.02, 0.55, 0.98, 1) },
    ]);
  }
  {
    // Gemischt üben: dafür hat die App keinen Ort, darum gezeichnet.
    const stueck = sag("Viele üben ein Lernziel, bis es sitzt, und gehen dann zum nächsten.", "Many people practise one learning goal until it sticks, then move on to the next.");
    const mischen = sag("Turned mischt. Du lernst A, dann B, und dann fragt Turny nochmals nach A, diesmal ohne Hilfe.", "Turned mixes. You study A, then B, and then Turny asks about A again, this time without help.");
    const zurueck = sag("Auch nach C kommen A und B zurück. Du musst jedes Mal neu überlegen, worum es geht.", "After C, A and B come back too. Each time you have to work out anew what it is about.");
    const schwer = sag("Das fühlt sich schwerer an. Aber so merkst du, was wirklich sitzt.", "That feels harder. But it shows you what has really stuck.");
    const bis = schwer.bis;
    const buchstabe = (z: string) => `<b>${z}</b>`;
    el(stueck.von + 0.3, bis, [20, 30, 680, 50], "text", w("Am Stück", "One at a time"));
    ["A", "A", "A", "B", "B", "B", "C", "C", "C"].forEach((z, i) => {
      el(stueck.von + 0.6 + i * 0.3, bis, [18 + i * 77, 85, 68, 78], `lz ${z.toLowerCase()}`, buchstabe(z));
    });
    el(mischen.von + 0.2, bis, [20, 205, 680, 50], "text", w("In Turned", "In Turned"));
    const a = mischen.von;
    const c = zurueck.von;
    ([["A", 0, a + 0.8], ["B", 0, a + 2], ["A", 1, a + 4], ["C", 0, c + 0.4], ["A", 1, c + 1.4], ["B", 1, c + 2.2], ["D", 0, c + 3.6], ["C", 1, c + 4.4], ["B", 1, c + 5]] as const).forEach(([z, f, t], i) => {
      el(t, bis, [18 + i * 77, f ? 262 : 277, 68, f ? 108 : 78], `lz ${z.toLowerCase()}${f ? " frage" : ""}`, buchstabe(z + (f ? "?" : "")));
    });
    el(a + 4.6, bis, [20, 385, 680, 84], "text", w("Gestrichelt: Abfrage ohne Hilfe, erst wenn etwas anderes dazwischen war", "Dashed: asked without help, only after something else came in between"));
    el(schwer.von + 0.5, bis, [360, 495, 340, 76], "gut gross", mit("check", w("Ohne Hilfe später", "Unaided later")));
  }
  {
    const ende = sag("Am Ende der Session erzählst du aus dem Gedächtnis nach. Turny sagt dir, was kam und was fehlte.", "At the end of the session you retell from memory. Turny tells you what came up and what was missing.");
    const mitte = (ende.von + ende.bis) / 2;
    const karte = stelle("rueckmeldung", "karte");
    zeig("nacherzaehlen", ende.von, mitte, [{ ab: ende.von, ort: anteil(stelle("nacherzaehlen", "frage"), 0, 0.08, 1, 0.9), eng: stelle("nacherzaehlen", "frage") }], w("kommt nach „Abschliessen“ von selbst", "comes by itself after “Finish”"));
    zeig("rueckmeldung", mitte, ende.bis, [{ ab: mitte, ort: karte, eng: anteil(karte, 0, 0, 0.46, 1), rahmen: karte }]);
  }

  // 3 Nach der Session
  kapitel("Nach der Session", "After the session");
  {
    const abstand = sag("Nach der Session kommt der Stoff wieder, mit wachsenden Abständen. Was du nicht konntest, kommt früher.", "After the session the material comes back, at growing intervals. What you could not do comes back sooner.");
    const fest = sag("Sitzt ein Lernziel auch am nächsten Tag oder später noch, gilt es als gefestigt.", "If a learning goal still sticks the next day or later, it counts as retained.");
    el(abstand.von + 0.3, fest.bis, [50, 232, 620, 6], "linie");
    ([[w("Heute", "Today"), 20], [w("Morgen", "Tomorrow"), 170], [w("In 4 Tagen", "In 4 days"), 340], [w("In 2 Wochen", "In 2 weeks"), 550]] as const).forEach(([tag, x], i) => {
      el(abstand.von + 0.8 + i, fest.bis, [x + 20, 180, 100, 104], `lz a${i ? " frage" : ""}`, `<b>A${i ? "?" : ""}</b>`);
      el(abstand.von + 0.8 + i, fest.bis, [x - 20, 300, 180, 44], "text mitte", tag);
    });
    el(fest.von + 0.8, fest.bis, [200, 400, 320, 80], "gut gross", mit("check", w("Gefestigt", "Retained")));

    const arten = sag("Wiederholen kannst du auf zwei Arten: mit Sessions und mit Karten.", "You can review in two ways: with sessions and with cards.");
    const runde = sag("In der Session verstehst du, wie alles zusammenhängt. Später erzählst du sie nochmals nach.", "In the session you understand how everything fits together. Later you retell it once more.");
    const liste = stelle("uebersicht", "liste");
    const nach = stelle("uebersicht", "nacherzaehlen");
    const stapel = stelle("uebersicht", "karten");
    const beide: Rechteck = [nach[0], nach[1], nach[2], stapel[1] + stapel[3] - nach[1]];
    const ohneMitte = (r: Rechteck, seite: "links" | "rechts") => (seite === "links" ? anteil(r, 0, -1, 0.5, 3) : anteil(r, 0.55, -1, 1, 3));
    zeig("uebersicht", arten.von, runde.bis, [
      { ab: arten.von, ort: liste, eng: anteil(liste, 0, 0.3, 0.55, 1), rahmen: beide },
      { ab: runde.von, ort: anteil(nach, 0, -1.5, 1, 4), eng: ohneMitte(nach, "links"), rahmen: nach },
      { ab: runde.von + 3.6, ort: anteil(nach, 0, -1.5, 1, 4), eng: ohneMitte(nach, "rechts"), rahmen: nach },
    ]);
    const karte = sag("Eine Karte ist eine einzelne Frage zu einem Lernziel. Du antwortest kurz und bewertest dich selbst.", "A card is a single question about one learning goal. You answer briefly and rate yourself.");
    const vorn = stelle("karte-frage", "karte");
    const hinten = stelle("karte-antwort", "karte");
    const wert = stelle("karte-antwort", "bewerten");
    zeig("karte-frage", karte.von, karte.von + 2.8, [{ ab: karte.von, ort: vorn, eng: anteil(vorn, 0, 0.1, 0.52, 0.8) }]);
    zeig("karte-antwort", karte.von + 2.8, karte.bis, [
      { ab: karte.von + 2.8, ort: hinten, eng: anteil(hinten, 0, 0, 0.54, 1) },
      { ab: karte.von + 5, ort: hinten, eng: anteil(hinten, 0.5, 0, 1, 1), rahmen: anteil(wert, 0.62, 0, 1, 1) },
    ]);
    const wann = sag("Beides erscheint auf der Übersicht, deiner Startseite, sobald es fällig ist, also wenn es Zeit zum Wiederholen ist.", "Both appear on the overview, your home page, as soon as they are due, that is when it is time to review.");
    zeig("uebersicht", wann.von, wann.bis, [
      { ab: wann.von, rahmen: liste },
      { ab: wann.von + 3, ort: liste, eng: anteil(liste, 0, 0.3, 0.55, 1), rahmen: beide },
    ], w(`${icon("grid_view")} auf der Übersicht: Sessions und Karten in einer Liste`, `${icon("grid_view")} on the overview: sessions and cards in one list`));
  }

  // 4 Suchen und Tipps
  kapitel("Suchen und Tipps", "Search and tips");
  {
    const feld = stelle("suche-uebersicht", "feld");
    const treffer = stelle("suche-uebersicht", "treffer");
    const obere: Rechteck = [treffer[0], 0, treffer[2], treffer[1] + treffer[3]];
    const erster = stelle("suche-uebersicht", "erster");
    const leiste = stelle("suche-leiste", "leiste");
    const leistenfeld = stelle("suche-leiste", "feld");
    const zwei = sag("Turned hat zwei Suchfelder. Sie beantworten zwei verschiedene Fragen.", "Turned has two search fields. They answer two different questions.");
    const halb = (zwei.von + zwei.bis) / 2;
    const uebersicht = w("Übersicht: Was lerne ich jetzt?", "Overview: What do I study now?");
    const nachschlagen = w("Seitenleiste: Wo steht das?", "Sidebar: Where does it say that?");
    zeig("suche-uebersicht", zwei.von, halb, [{ ab: zwei.von, rahmen: feld }], uebersicht);
    zeig("suche-leiste", halb, zwei.bis, [{ ab: halb, rahmen: leistenfeld }], nachschlagen);

    const jetzt = sag("Das Feld auf der Übersicht, deiner Startseite, fragt: Was lerne ich jetzt?", "The field on the overview, your home page, asks: What do I study now?");
    const worte = sag("Du beschreibst in eigenen Worten, worauf du Lust hast, etwa „etwas Kurzes zum Dampf im Ofen“ oder „wo ich noch Fehler mache“.", "You describe in your own words what you feel like, such as “something short about steam in the oven” or “where I still make mistakes”.");
    const stand = sag("Turned kennt dabei deinen Lernstand, also was schon sitzt. Es schlägt passende Sessions und Kartendecks vor.", "Turned knows your progress, that is what already sticks. It suggests sessions and card decks that fit.");
    const klick = sag("Ein Kartendeck sind die Karten einer Session. Ein Klick, und du lernst.", "A card deck is the cards of one session. One click, and you are studying.");
    zeig("suche-uebersicht", jetzt.von, klick.bis, [
      { ab: jetzt.von, rahmen: feld },
      { ab: jetzt.von + 2.2, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: feld },
      { ab: worte.von, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: feld },
      { ab: stand.von, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: treffer },
      { ab: klick.von, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: erster },
      { ab: klick.von + 2.4, ort: obere, eng: anteil(obere, 0.45, 0, 1, 1), rahmen: erster },
    ], uebersicht);

    const wo = sag("Das Feld in der Seitenleiste fragt: Wo steht das? Die Seitenleiste öffnest du links oben mit ☰.", "The field in the sidebar asks: Where does it say that? You open the sidebar at the top left with ☰.");
    const lupe = sag("Die Lupe oben rechts öffnet dieselbe Suche gross.", "The magnifier at the top right opens the same search in full size.");
    zeig("uebersicht", wo.von, wo.von + 3.4, [{ ab: wo.von + 0.8, ort: [0, 0, 440, 250], rahmen: stelle("uebersicht", "menue") }], nachschlagen);
    zeig("suche-leiste", wo.von + 3.4, wo.bis, [{ ab: wo.von + 3.4, ort: anteil(leiste, 0, 0, 1, 0.4), rahmen: leistenfeld }], nachschlagen);
    zeig("uebersicht", lupe.von, lupe.bis, [{ ab: lupe.von + 0.6, ort: [840, 0, 440, 250], rahmen: stelle("uebersicht", "lupe") }], nachschlagen);

    const alles = sag("Sie findet alles, was du angelegt hast: Dokumente, Notizen, Sessions, Karten und Mitschriften. Eine Mitschrift ist Turnys Zusammenfassung einer Session.", "It finds everything you have created: documents, notes, sessions, cards and handouts. A handout is Turny’s summary of a session.");
    const lesen = sag("Du öffnest den Treffer und liest nach.", "You open the result and read it.");
    const ohne = sag("Auch hier tauchen Sessions und Karten auf, aber nur, weil das Wort darin steht. Deinen Lernstand kennt diese Suche nicht.", "Sessions and cards show up here too, but only because the word is in them. This search does not know your progress.");
    const genau = sag("Anführungszeichen suchen den genauen Wortlaut, etwa „105 °C“.", "Quotation marks search for the exact wording, such as “105 °C”.");
    const gross = stelle("suche-gross", "feld");
    const seite: Rechteck = [190, 60, 900, 285];
    zeig("suche-gross", alles.von, genau.bis, [
      { ab: alles.von, ort: seite, eng: anteil(seite, 0, 0, 0.42, 1) },
      { ab: lesen.von, ort: seite, eng: anteil(seite, 0, 0, 0.42, 1), rahmen: stelle("suche-gross", "notiz") },
      { ab: ohne.von, ort: seite, eng: anteil(seite, 0, 0, 0.42, 1), rahmen: stelle("suche-gross", "karte") },
      { ab: genau.von, ort: seite, eng: anteil(seite, 0, 0, 0.42, 1), rahmen: gross },
    ], nachschlagen);

    const wahl = sag("Lernen willst du? Dann die Übersicht. Etwas nachschlagen? Dann die Seitenleiste.", "Want to study? Use the overview. Want to look something up? Use the sidebar.");
    const wechsel = (wahl.von + wahl.bis) / 2;
    zeig("suche-uebersicht", wahl.von, wechsel, [{ ab: wahl.von, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: feld }], w("Lernen: Übersicht", "Study: overview"));
    zeig("suche-leiste", wechsel, wahl.bis, [{ ab: wechsel, ort: anteil(leiste, 0, 0, 1, 0.4), rahmen: leistenfeld }], w("Nachschlagen: Seitenleiste", "Look up: sidebar"));
  }
  {
    const denken = sag("Drei Tipps. Lass das Mikrofon an und denk laut. So versteht Turny, wo du hängst, und hilft genauer.", "Three tips. Keep the microphone on and think aloud. Turny then sees where you are stuck and helps more precisely.");
    const frage = stelle("session-zuerst", "frage");
    const mikrofon = stelle("session-zuerst", "mikrofon");
    zeig("session-zuerst", denken.von, denken.bis, [{ ab: denken.von + 0.8, ort: frage, rahmen: mikrofon }], mit("mic", w("im Feld für deine Antwort", "in the field for your answer")));
    const neben = sag("Schweift eine Frage ab? Stell sie als Nebenfrage. Dein Lerngespräch bleibt dabei stehen.", "Does a question lead away? Ask it as a side question. Your study conversation stays where it is.");
    const menue = stelle("nebenfrage-menue", "menue");
    const fenster = stelle("nebenfrage", "fenster");
    const wo = w("in der Session: Pfeil neben dem Senden, dann „Turny soll …“", "in the session: arrow next to send, then “Turny should …”");
    zeig("nebenfrage-menue", neben.von, neben.von + 3, [{ ab: neben.von, ort: [menue[0] - 40, menue[1] - 60, menue[2] + 70, menue[3] + 80], rahmen: menue }], wo);
    zeig("nebenfrage", neben.von + 3, neben.bis, [
      { ab: neben.von + 3, ort: fenster, eng: anteil(fenster, 0.48, 0, 1, 1), rahmen: fenster },
      { ab: neben.von + 4.8, ort: fenster, eng: anteil(fenster, 0, 0, 0.58, 1), rahmen: fenster },
    ], wo);
    const raten = sag("Und rate ruhig. Eine falsche Vermutung zeigt mehr als ein „Weiss nicht“.", "And feel free to guess. A wrong guess shows more than a “Don’t know”.");
    zeig("session-zuerst", raten.von, raten.bis, [{ ab: raten.von, ort: anteil(frage, 0, 0, 1, 0.75), eng: frage, rahmen: stelle("session-zuerst", "weissNicht") }]);
  }

  // Wiederholung der Kerne
  {
    const thema = sag("Nochmals kurz: Das Thema ist dein ganzes Kapitel. Eine Session ist eine Lernrunde darin.", "Once more in short: The topic is your whole chapter. A session is one round of studying in it.");
    const danach = sag("In der Session fragt Turny gemischt ab. Danach kommt der Stoff mit Abstand wieder. So bleibt es.", "In the session Turny asks in mixed order. Afterwards the material comes back at intervals. That makes it last.");
    const demo = sag("Alles Weitere zeigt dir die kurze Demo. Darin führt dich Turny einmal durch die App.", "The short demo shows you everything else. In it, Turny takes you through the app once.");
    el(thema.von + 0.2, thema.bis, [60, 40, 600, 530], "thema");
    el(thema.von + 0.4, thema.bis, [90, 55, 540, 70], "marke links", mit("book_2", w("Thema", "Topic"), 40));
    [w("Session heute", "Session today"), w("Session am Freitag", "Session on Friday"), w("Session am Montag", "Session on Monday")].forEach((n, i) => {
      el(thema.von + 2.8 + i * 0.6, thema.bis, [100, 150 + i * 130, 520, 100], "kasten gross", mit("forum", n, 34));
    });
    ([["A?", "a", 60], ["C?", "c", 230], ["B?", "b", 500]] as const).forEach(([z, f, x], i) => {
      el(danach.von + 0.6 + i * 0.7, danach.bis, [x, 180, 140, 130], `lz frage ${f}`, `<b>${z}</b>`);
    });
    el(danach.von + 3, danach.bis, [60, 350, 600, 60], "text mitte", w("morgen, in 4 Tagen, in 2 Wochen", "tomorrow, in 4 days, in 2 weeks"));
    el(demo.von + 0.2, Infinity, [220, 100, 280, 170], "", turny(280));
    el(demo.von + 0.6, Infinity, [60, 300, 600, 90], "titel mitte", "Turned");
    el(demo.von + 1, Infinity, [60, 390, 600, 60], "text mitte", w("Weiter zur Demo", "On to the demo"));
  }
  return fertig();
}
