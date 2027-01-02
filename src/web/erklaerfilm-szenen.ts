import type { Sprache } from "../shared/schemas";
import { filmwerkzeug, mit, turny, type Film, type Rechteck } from "./filmwerkzeug";

// Tickets 563 und 579: der Inhalt des Erklärfilms. Jede Szene steht hier mit Untertitel und Bild, deutsch und englisch
// nebeneinander. Die Bilder zeigen die echte Oberfläche mit dem Beispiel Brotbacken. `npm run film:bilder` macht sie neu
// und misst die Stellen, auf die der Film zeigt. Gezeichnet ist nur, wofür die App keinen Ort hat, etwa das Mischen.
//
// Ticket 646, entschieden am 29.12.2026 vom Gründer: kürzer, weniger Text, ruhiger, nichts doppelt ausser der
// Zusammenfassung am Schluss. Darum trägt jeder Satz einen Gedanken und meist ein einziges Bild. Einzelheiten zeigen die
// Abläufe (ablauf-szenen.ts).

/** So lange steht ein Satz: zuerst schauen, dann lesen. Deutlich länger als in den Abläufen, hier ist alles neu. */
const ruhig = (zeichen: number) => Math.max(4.8, 2.4 + zeichen / 13);

/** Der ganze Film in einer Sprache. `schmal`: für das Handy, siehe buehnenmasse. */
export function erklaerfilmBauen(sprache: Sprache, schmal: boolean): Film {
  const { w, kapitel, sag, el, stelle, anteil, zeig, fertig } = filmwerkzeug(sprache, schmal, ruhig);

  // Einstieg
  {
    const merken = sag("Bekannt heisst nicht gekonnt. Das merkst du erst, wenn dich jemand fragt.", "Familiar does not mean known. You only notice when someone asks you.");
    for (let i = 0; i < 7; i++) el(0.1 + i * 0.1, merken.bis, [40 + i * 14, 80 + i * 11, 300, 400], "seite");
    el(1, merken.bis, [110, 330, 270, 76], "gut gross", w("Kenne ich!", "I know this!"));
    el(3, merken.bis, [420, 120, 290, 150], "blase gross", w("Und wozu braucht es Dampf im Ofen?", "So why do you need steam in the oven?"));
    el(4.6, merken.bis, [480, 295, 230, 100], "blase ich gross", `<div><span class="du">${w("Du", "You")}</span><br>Hm …</div>`);
    const wer = sag("In Turned fragt dich Turny, eine KI.", "In Turned, Turny asks you. Turny is an AI.");
    el(wer.von + 0.1, wer.bis, [220, 140, 280, 170], "", turny(280));
    el(wer.von + 0.6, wer.bis, [60, 340, 600, 90], "titel mitte", "Turny");
  }

  // 1 Vorbereiten
  kapitel("Vorbereiten", "Prepare");
  {
    const anlegen = sag("Zuerst legst du ein Thema an, etwa Brotbacken.", "First you create a topic, such as baking bread.");
    zeig("neu", anlegen.von, anlegen.bis, [{ ab: anlegen.von + 1.2, ort: [0, 0, 440, 250], rahmen: stelle("neu", "thema") }]);
    const drin = sag("Darin liegen deine Unterlagen, Termine und Lernziele.", "It holds your documents, events and learning goals.");
    // Schmal wäre die ganze Seite unlesbar klein, dort stehen nur die Kästen rechts.
    const [termine, dokumente] = [stelle("thema", "termine"), stelle("thema", "dokumente")];
    zeig("thema", drin.von, drin.bis, [{ ab: drin.von, eng: [termine[0], termine[1], termine[2], dokumente[1] + dokumente[3] - termine[1]] }]);
    const runde = sag("Eine Session ist eine Lernrunde mit einigen dieser Lernziele.", "A session is one round of studying with some of these learning goals.");
    const wahl = stelle("neue-session", "lernziele");
    zeig("neue-session", runde.von, runde.bis, [{ ab: runde.von + 1, ort: wahl, eng: anteil(wahl, 0, 0, 0.6, 1), rahmen: wahl }]);
    const plan = sag("Turny ordnet sie zu einem Plan. Du kannst ihn ändern.", "Turny arranges them into a plan. You can change it.");
    zeig("plan-gross", plan.von, plan.bis, [{ ab: plan.von + 1, ort: stelle("plan-gross", "ziele") }]);
  }

  // 2 In der Session
  kapitel("In der Session", "In the session");
  {
    const zuerst = sag("Turny fragt zuerst. Du versuchst es selbst.", "Turny asks first. You try it yourself.");
    const frage = stelle("session-zuerst", "frage");
    zeig("session-zuerst", zuerst.von, zuerst.bis, [{ ab: zuerst.von + 1, ort: anteil(frage, 0, 0, 1, 0.75), eng: frage }]);
    // Ticket 719, vom Gründer gewünscht am 30.12.2026: warum Turny auch nach Unbekanntem fragt. "Oft", weil die Grösse des
    // Effekts schwankt (Richland, Kornell und Kao 2009; Pan und Carpenter 2023).
    const raten = sag("Turny fragt auch, was du noch nicht oder nicht mehr weisst. Rate einfach.", "Turny also asks what you do not know yet or have forgotten. Just guess.");
    const effekt = sag("Wer zuerst rät und dann die Antwort liest, merkt sie sich oft besser: der Pretesting-Effekt.", "If you guess first and then read the answer, you often remember it better: the pretesting effect.");
    el(raten.von + 0.4, effekt.bis, [40, 50, 520, 110], "blase gross", w("Wozu braucht es Dampf im Ofen?", "Why do you need steam in the oven?"));
    el(raten.von + 2, effekt.bis, [160, 190, 520, 130], "blase ich gross", `<div><span class="du">${w("Du rätst", "You guess")}</span><br>${w("Damit das Brot weich bleibt?", "To keep the bread soft?")}</div>`);
    el(effekt.von + 0.4, effekt.bis, [40, 350, 520, 130], "blase gross", `<div><span class="du">${w("Die Antwort", "The answer")}</span><br>${w("Die Kruste bleibt länger dehnbar.", "The crust stays stretchy for longer.")}</div>`);
    el(effekt.von + 3, effekt.bis, [160, 510, 520, 76], "gut gross", w("Bleibt oft besser hängen", "Often sticks better"));
    const tipp = sag("Kommst du nicht weiter, bekommst du einen Hinweis.", "If you get stuck, you get a hint.");
    const dialog = stelle("session", "gespraech");
    const hinweis = stelle("session", "hinweis");
    zeig("session", tipp.von, tipp.bis, [{ ab: tipp.von, ort: [dialog[0], hinweis[1] - 60, 560, 200], eng: [dialog[0], hinweis[1] - 60, 430, hinweis[3] + 120], rahmen: hinweis }]);
  }
  {
    // Gemischt üben: dafür hat die App keinen Ort, darum gezeichnet.
    const mischen = sag("Turny mischt: Nach B fragt er nochmals nach A, diesmal ohne Hilfe.", "Turny mixes: After B, you are asked about A again, this time without help.");
    const a = mischen.von;
    ([["A", 0.4], ["B", 1.8], ["A?", 3.6]] as const).forEach(([z, t], i) => {
      el(a + t, mischen.bis, [90 + i * 190, 210, 160, 150], `lz ${z.slice(0, 1).toLowerCase()}${i === 2 ? " frage" : ""}`, `<b>${z}</b>`);
    });
    const ende = sag("Am Ende erzählst du nach, was du noch weisst.", "At the end you retell what you remember.");
    const feld = stelle("nacherzaehlen", "frage");
    zeig("nacherzaehlen", ende.von, ende.bis, [{ ab: ende.von, ort: anteil(feld, 0, 0.08, 1, 0.9), eng: feld }]);
  }

  // 3 Nach der Session
  kapitel("Nach der Session", "After the session");
  {
    const abstand = sag("Danach fragt dich Turny in immer grösseren Abständen.", "Afterwards Turny asks you at ever longer intervals.");
    el(abstand.von + 0.3, abstand.bis, [50, 232, 620, 6], "linie");
    ([[w("Heute", "Today"), 20], [w("Morgen", "Tomorrow"), 170], [w("In 4 Tagen", "In 4 days"), 340], [w("In 2 Wochen", "In 2 weeks"), 550]] as const).forEach(([tag, x], i) => {
      el(abstand.von + 0.6 + i * 0.8, abstand.bis, [x + 20, 180, 100, 104], `lz a${i ? " frage" : ""}`, `<b>A${i ? "?" : ""}</b>`);
      el(abstand.von + 0.6 + i * 0.8, abstand.bis, [x - 20, 300, 180, 44], "text mitte", tag);
    });
    const wann = sag("Was heute dran ist, steht auf der Übersicht: Sessions und Karten.", "What is due today is on the overview: sessions and cards.");
    const liste = stelle("uebersicht", "liste");
    zeig("uebersicht", wann.von, wann.bis, [{ ab: wann.von + 1.2, ort: liste, eng: anteil(liste, 0, 0.3, 0.55, 1), rahmen: liste }]);
  }

  // 4 Suchen
  kapitel("Suchen", "Search");
  {
    const lernen = sag("Oben auf der Übersicht suchst du, was du lernen willst.", "At the top of the overview you search for what to study.");
    const treffer = stelle("suche-uebersicht", "treffer");
    const obere: Rechteck = [treffer[0], 0, treffer[2], treffer[1] + treffer[3]];
    zeig("suche-uebersicht", lernen.von, lernen.bis, [{ ab: lernen.von, ort: obere, eng: anteil(obere, 0, 0, 0.55, 1), rahmen: stelle("suche-uebersicht", "feld") }]);
    const nachschlagen = sag("In der Seitenleiste suchst du, wo etwas steht.", "In the sidebar you search for where something is written.");
    zeig("suche-leiste", nachschlagen.von, nachschlagen.bis, [{ ab: nachschlagen.von, ort: anteil(stelle("suche-leiste", "leiste"), 0, 0, 1, 0.4), rahmen: stelle("suche-leiste", "feld") }]);
  }

  // Zusammenfassung
  kapitel("Kurz gesagt", "In short");
  {
    const kurz = sag("Kurz: Thema anlegen, in Sessions selbst antworten, mit Abstand wiederholen.", "In short: create a topic, answer for yourself in sessions, review at intervals.");
    ([["book_2", w("Thema anlegen", "Create a topic")], ["forum", w("Selbst antworten", "Answer for yourself")], ["replay", w("Mit Abstand wiederholen", "Review at intervals")]] as const).forEach(([zeichen, n], i) => {
      el(kurz.von + 0.4 + i * 1.6, kurz.bis, [100, 110 + i * 130, 520, 100], "kasten gross", mit(zeichen, n, 34));
    });
    const demo = sag("Die kurze Demo zeigt dir den Rest.", "The short demo shows you the rest.");
    el(demo.von + 0.2, Infinity, [220, 100, 280, 170], "", turny(280));
    el(demo.von + 0.6, Infinity, [60, 300, 600, 90], "titel mitte", "Turned");
    el(demo.von + 1, Infinity, [60, 390, 600, 60], "text mitte", w("Weiter zur Demo", "On to the demo"));
  }
  return fertig();
}
