import { describe, expect, test } from "vitest";
import { abschnittAus } from "../src/shared/notiz-links";
import type { NotizBlock } from "../src/shared/schemas";

// Ticket 106: Ein eingebetteter Abschnitt reicht von seiner Überschrift bis vor die nächste Überschrift derselben oder
// einer höheren Ebene, wie ein Abschnitt in Obsidian.

const text = (t: string) => [{ type: "text", text: t, styles: {} }];
const absatz = (id: string, children: NotizBlock[] = []): NotizBlock => ({ id, type: "paragraph", props: {}, content: text(id), children });
const ueberschrift = (id: string, level: number, children: NotizBlock[] = []): NotizBlock => ({
  id,
  type: "heading",
  props: { level },
  content: text(id),
  children,
});
const ids = (bloecke: NotizBlock[] | null) => bloecke?.map((b) => b.id) ?? null;

describe("Abschnitt ab einer Überschrift", () => {
  const notiz = [
    ueberschrift("H1", 1),
    absatz("a"),
    ueberschrift("Diastole", 2),
    absatz("b"),
    ueberschrift("Füllung", 3),
    absatz("c"),
    ueberschrift("Systole", 2),
    absatz("d"),
    ueberschrift("Ende", 1),
    absatz("e"),
  ];

  test("endet vor der nächsten gleich hohen Überschrift und schliesst tiefere ein", () => {
    expect(ids(abschnittAus(notiz, "Diastole"))).toEqual(["Diastole", "b", "Füllung", "c"]);
  });

  test("endet auch vor einer höheren Überschrift", () => {
    expect(ids(abschnittAus(notiz, "Systole"))).toEqual(["Systole", "d"]);
  });

  test("reicht ohne folgende Überschrift bis ans Ende der Notiz", () => {
    expect(ids(abschnittAus(notiz, "Ende"))).toEqual(["Ende", "e"]);
  });

  test("findet eine eingerückte Überschrift und bleibt in ihrer Ebene", () => {
    const eingerueckt = [absatz("x", [ueberschrift("Innen", 2), absatz("i"), ueberschrift("Nachbar", 2)]), absatz("y")];
    expect(ids(abschnittAus(eingerueckt, "Innen"))).toEqual(["Innen", "i"]);
  });

  test("gibt null, wenn es die Überschrift nicht mehr gibt", () => {
    expect(abschnittAus(notiz, "weg")).toBeNull();
    expect(abschnittAus(notiz, "a")).toBeNull();
  });
});
