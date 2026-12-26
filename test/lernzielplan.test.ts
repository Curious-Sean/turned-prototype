import { describe, expect, test } from "vitest";
import { lernzielPlan, planStand, pfeilUmschalten, schrittSetzen } from "../src/web/lernzielplan";
import type { Lernziel, Stand } from "../src/shared/schemas";

// Plan der Lernziele auf der Themenseite, Ticket 35. Wie im Mockup: ein Kasten pro Lernziel mit Schrittnummer,
// ein Pfeil von der Grundlage zum Lernziel, das darauf aufbaut. Ein Lernziel steht eine Spalte rechts von seiner
// am weitesten rechts stehenden Grundlage. Kästen 150 × 54 px, 40 px zwischen Spalten, 26 px zwischen Zeilen.

function ziel(nr: number, grundlagen: string[] = [], stand: Stand = "open", wortlaut = `Wortlaut von Lernziel ${String(nr)}`): Lernziel {
  return {
    id: `00000000-0000-4000-8000-${String(nr).padStart(12, "0")}`,
    kurznummer: `L${String(nr)}`,
    wortlaut,
    denkstufe: "understand",
    erkennbarAn: "",
    prioritaet: "normal",
    stand,
    ausKontextEntfernt: false,
    aufgabe: false,
    grundlagen,
  };
}

describe("Plan der Lernziele", () => {
  test("ohne Grundlagen stehen alle Lernziele untereinander in einer Spalte, nummeriert nach Kurznummer", () => {
    const plan = lernzielPlan([ziel(1), ziel(2)]);

    expect(plan.kaesten.map((k) => [k.kurznummer, k.nr, k.x, k.y])).toEqual([
      ["L1", 1, 0, 0],
      ["L2", 2, 0, 80],
    ]);
    expect(plan.pfeile).toEqual([]);
    expect([plan.breite, plan.hoehe]).toEqual([150, 134]);
  });

  test("ein Lernziel steht rechts von seinen Grundlagen, der Pfeil zeigt von der Grundlage zum Lernziel", () => {
    const l1 = ziel(1);
    const l2 = ziel(2, [l1.id]);
    const l3 = ziel(3, [l2.id]);
    const l4 = ziel(4, [l1.id]);

    const plan = lernzielPlan([l1, l2, l3, l4]);

    expect(plan.kaesten.map((k) => [k.kurznummer, k.x, k.y])).toEqual([
      ["L1", 0, 0],
      ["L2", 190, 0],
      ["L3", 380, 0],
      ["L4", 190, 80],
    ]);
    expect(plan.pfeile).toEqual([
      { von: l1.id, nach: l2.id, rueckwaerts: false },
      { von: l2.id, nach: l3.id, rueckwaerts: false },
      { von: l1.id, nach: l4.id, rueckwaerts: false },
    ]);
    expect([plan.breite, plan.hoehe]).toEqual([530, 134]);
  });

  test("eine später angelegte Grundlage kommt im Plan vor das Lernziel, das auf ihr aufbaut", () => {
    // Turny legt beim Planen neue Grundlagen als Lernziele mit höherer Kurznummer an (Ticket 12).
    const l3 = ziel(3);
    const l1 = ziel(1, [l3.id]);
    const l2 = ziel(2);

    const plan = lernzielPlan([l1, l2, l3]);

    expect(plan.kaesten.map((k) => [k.kurznummer, k.nr, k.x])).toEqual([
      ["L2", 1, 0],
      ["L3", 2, 0],
      ["L1", 3, 190],
    ]);
  });

  test("ein sicheres Lernziel ist erledigt, jedes andere offen; der Name sind die ersten vier Wörter", () => {
    const plan = lernzielPlan([
      ziel(1, [], "unaided", "die Ursachen der Herzinsuffizienz nennen"),
      ziel(2, [], "selbst"),
      ziel(3, [], "hinted"),
      ziel(4, [], "wrong"),
    ]);

    expect(plan.kaesten.map((k) => [k.name, k.status])).toEqual([
      ["die Ursachen der Herzinsuffizienz", "erledigt"],
      ["Wortlaut von Lernziel 2", "erledigt"],
      ["Wortlaut von Lernziel 3", "offen"],
      ["Wortlaut von Lernziel 4", "offen"],
    ]);
  });

  test("ohne Lernziele ist der Plan leer", () => {
    expect(lernzielPlan([])).toEqual({ kaesten: [], zwischenablage: [], pfeile: [], breite: 150, hoehe: 54, bearbeitet: false });
  });
});

// Ticket 168: Die Person setzt Pfeile und Schritte selbst, wie im Mockup. Ihr Plan ersetzt den aus den Grundlagen.
describe("Plan der Lernziele bearbeiten", () => {
  const [l1, l2, l3] = [ziel(1), ziel(2), ziel(3)];

  test("die Schritte der Person bestimmen Reihenfolge und Spalte, ein Lernziel ohne Schritt liegt in der Zwischenablage", () => {
    const plan = lernzielPlan([l1, l2, l3], {
      schritte: { [l1.id]: 2, [l2.id]: null, [l3.id]: 1 },
      pfeile: [
        { von: l3.id, nach: l1.id },
        { von: l2.id, nach: l1.id },
      ],
      gruppen: [],
    }, true);

    expect(plan.bearbeitet).toBe(true);
    expect(plan.kaesten.map((k) => [k.kurznummer, k.nr, k.x, k.y])).toEqual([
      ["L3", 1, 0, 0],
      ["L1", 2, 190, 0],
    ]);
    expect(plan.zwischenablage.map((k) => [k.kurznummer, k.nr])).toEqual([["L2", null]]);
    // Ein Pfeil aus der Zwischenablage steht nicht im Plan.
    expect(plan.pfeile).toEqual([{ von: l3.id, nach: l1.id, rueckwaerts: false }]);
  });

  test("ein Pfeil zu einem früheren Schritt zeigt rückwärts und schiebt das Lernziel nicht nach rechts", () => {
    const plan = lernzielPlan([l1, l2], { schritte: { [l1.id]: 1, [l2.id]: 2 }, pfeile: [{ von: l2.id, nach: l1.id }], gruppen: [] });

    expect(plan.pfeile).toEqual([{ von: l2.id, nach: l1.id, rueckwaerts: true }]);
    expect(plan.kaesten.map((k) => [k.kurznummer, k.x, k.y])).toEqual([
      ["L1", 0, 0],
      ["L2", 0, 80],
    ]);
  });

  test("ein später angelegtes Lernziel hat im bearbeiteten Plan noch keinen Schritt", () => {
    const plan = lernzielPlan([l1, l2], { schritte: { [l1.id]: 1 }, pfeile: [], gruppen: [] });

    expect(plan.kaesten.map((k) => k.kurznummer)).toEqual(["L1"]);
    expect(plan.zwischenablage.map((k) => k.kurznummer)).toEqual(["L2"]);
  });

  test("ohne Bearbeitung beginnt die Person beim Plan aus den Grundlagen", () => {
    const l4 = ziel(4);
    const l5 = ziel(5, [l4.id]);

    expect(planStand([l5, l4], null)).toEqual({ schritte: { [l4.id]: 1, [l5.id]: 2 }, pfeile: [{ von: l4.id, nach: l5.id }], gruppen: [] });
  });

  test("ein Schritt, den ein anderes Lernziel hat, schickt dieses in die Zwischenablage", () => {
    const stand = { schritte: { [l1.id]: 1, [l2.id]: 2, [l3.id]: 3 }, pfeile: [], gruppen: [] };

    expect(schrittSetzen(stand, l3.id, 1).schritte).toEqual({ [l1.id]: null, [l2.id]: 2, [l3.id]: 1 });
    expect(schrittSetzen(stand, l2.id, null).schritte).toEqual({ [l1.id]: 1, [l2.id]: null, [l3.id]: 3 });
  });

  test("ein Lernziel auf ein anderes ziehen setzt den Pfeil, ein zweites Mal entfernt ihn; auf sich selbst nichts", () => {
    const leer = { schritte: { [l1.id]: 1, [l2.id]: 2 }, pfeile: [], gruppen: [] };

    const gesetzt = pfeilUmschalten(leer, l1.id, l2.id);
    expect(gesetzt.pfeile).toEqual([{ von: l1.id, nach: l2.id }]);
    expect(pfeilUmschalten(gesetzt, l1.id, l2.id).pfeile).toEqual([]);
    expect(pfeilUmschalten(leer, l1.id, l1.id)).toEqual(leer);
  });
});
