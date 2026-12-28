import { expect, test } from "vitest";
import { ausMarkdown } from "../src/server/mitschrift-inhalt";
import { fundstellen, neuGeschrieben, stuecke } from "../src/server/mitschrift-ordnen";
import { markdownAusBloecken } from "../src/server/notiz-markdown";
import { satzbereiche } from "../src/shared/mitschrift-auswahl";
import type { NotizBlock } from "../src/shared/schemas";

// Ticket 201: was beim Anstreichen als Satz zählt, und wo der neu geschriebene Text landet.

test.each([
  ["Nitrate, z. B. Nitroglycerin, wirken rasch (vgl. skript.pdf S. 3). Ab dem 3. Tag nicht mehr.", ["Nitrate, z. B. Nitroglycerin, wirken rasch (vgl. skript.pdf S. 3).", "Ab dem 3. Tag nicht mehr."]],
  ["Er senkt die Nachlast. (skript.pdf S. 3) Danach steigt sie.", ["Er senkt die Nachlast. (skript.pdf S. 3)", "Danach steigt sie."]],
  ["Wirkt es? Ja! Siehe Abb. 2 und Dr. Meier.", ["Wirkt es?", "Ja!", "Siehe Abb. 2 und Dr. Meier."]],
  ["Erste Zeile\nzweite Zeile. Ein Wert von 3.5 mg.", ["Erste Zeile", "zweite Zeile.", "Ein Wert von 3.5 mg."]],
  ["Das Kalium beträgt 5. Danach sinkt es. Vitamin K. Ende.", ["Das Kalium beträgt 5. Danach sinkt es.", "Vitamin K. Ende."]],
])("satzbereiche: %s", (text, saetze) => {
  expect(satzbereiche(text).map((b) => text.slice(b.von, b.bis))).toEqual(saetze);
});

test("fundstellen liest jede Seite einzeln und nimmt den Namen in der Klammer mit", () => {
  expect([...fundstellen("Eins (a.pdf S. 3, 5) zwei [b (1).pdf S. 7-8] drei (film.mp4 12:30) vier (nur Text)")]).toEqual([
    "a.pdf S. 3",
    "a.pdf S. 5",
    "b (1).pdf S. 7",
    "b (1).pdf S. 8",
    "film.mp4 12:30",
  ]);
});

const abschnitt = (a: string): NotizBlock => ({ id: a, type: "mitschriftAbschnitt", props: { abschnitt: a }, children: [] });

test("aus einem Satz werden zwei Blöcke: Der Rest des Absatzes bleibt davor und dahinter, ein ausgelassenes Bild bleibt", () => {
  const [absatz] = ausMarkdown("Eins. Zwei. Drei.");
  if (!absatz) throw new Error("kein Absatz");
  const bild: NotizBlock = { id: "bild", type: "image", props: { url: "/x.png" }, children: [] };
  const inhalt = [abschnitt("faehigkeiten"), abschnitt("konzepte"), absatz, bild, abschnitt("fakten")];
  const liste = stuecke(inhalt, new Set(), [{ blockId: absatz.id, teile: [1] }, { blockId: "bild" }]);
  expect(liste.map((s) => s.art)).toEqual(["saetze", "bloecke"]);

  const neu = neuGeschrieben(inhalt, new Set(), liste, { bloecke: [{ stelle: "[A1]", inhalt: "- Zwei a\n- Zwei b" }, { stelle: "A2", inhalt: "" }] });

  expect(neu.inhalt.map((b) => b.type)).toEqual(["mitschriftAbschnitt", "mitschriftAbschnitt", "paragraph", "bulletListItem", "bulletListItem", "paragraph", "image", "mitschriftAbschnitt"]);
  expect(neu.inhalt[2]?.id).toBe(absatz.id);
  expect(neu.inhalt[6]).toBe(bild);
  expect(markdownAusBloecken(neu.inhalt.slice(2, 6)).replace(/\s+/g, " ").trim()).toBe("Eins. - Zwei a - Zwei b Drei.");
});
