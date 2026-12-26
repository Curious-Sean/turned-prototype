import { describe, expect, test } from "vitest";
import { sessionNetz } from "../src/web/sessionnetz";
import type { Lernziel, Lernzielplan, PlanSchritt } from "../src/shared/schemas";

// Ticket 302: Der aufgeklappte Plan der Session ist das Netz der Themenseite. Pfad ist die Reihenfolge der Lernziele über
// die Stücke der Session, Gruppen und Farben kommen aus dem Plan des Themas (Ticket 299), Pfeile ebenso.

const id = () => crypto.randomUUID();

function ziel(kurznummer: string, stand: Lernziel["stand"] = "open"): Lernziel {
  return {
    id: id(),
    kurznummer,
    wortlaut: `Wortlaut ${kurznummer}`,
    denkstufe: "understand",
    erkennbarAn: "",
    prioritaet: "normal",
    stand,
    ausKontextEntfernt: false,
    aufgabe: false,
    grundlagen: [],
  };
}

const imPlan = (z: Lernziel) => ({ id: z.id, kurznummer: z.kurznummer, wortlaut: z.wortlaut, grundlage: false });

describe("Netz der Session", () => {
  const [l1, l2, l3, l4, l5] = [ziel("L1", "retained"), ziel("L2"), ziel("L3"), ziel("L4"), ziel("L5")];
  const [herz, hemmer, fremd] = [id(), id(), id()];
  const themenplan: Lernzielplan = {
    schritte: { [l1.id]: 1, [l2.id]: 2, [l3.id]: 3, [l4.id]: 4, [l5.id]: 5 },
    pfeile: [{ von: l1.id, nach: l3.id }],
    gruppen: [
      { id: fremd, name: "Nicht in der Session", lernziele: [l5.id] },
      { id: herz, name: "Herz", lernziele: [l1.id, l3.id] },
      { id: hemmer, name: "Hemmer", lernziele: [l2.id] },
    ],
  };
  const plan: PlanSchritt[] = [
    { nr: 1, name: "Herz", status: "erledigt", voraussetzungen: [], gruppe: herz, lernziele: [imPlan(l1)] },
    { nr: 2, name: "Hemmer", status: "laeuft", voraussetzungen: [], gruppe: hemmer, lernziele: [imPlan(l2)] },
    { nr: 3, name: "Herz", status: "offen", voraussetzungen: [1], gruppe: herz, lernziele: [imPlan(l3)] },
    { nr: 4, name: "Grundlage von Turny", status: "ausgelassen", voraussetzungen: [], gruppe: null, lernziele: [imPlan(l4)] },
  ];

  test("Pfad über die Stücke, Gruppen und Farben wie im Thema, Lernziele ausserhalb der Session fehlen", () => {
    const netz = sessionNetz(plan, { plan: themenplan, ziele: [l1, l2, l3, l4, l5] });
    if (!netz) throw new Error("kein Netz");
    expect(netz.ziele.map((z) => [z.kurznummer, z.stand])).toEqual([
      ["L1", "retained"],
      ["L2", "open"],
      ["L3", "open"],
      ["L4", "open"],
    ]);
    expect(netz.plan.schritte).toEqual({ [l1.id]: 1, [l2.id]: 2, [l3.id]: 3, [l4.id]: 4 });
    expect(netz.plan.pfeile).toEqual([{ von: l1.id, nach: l3.id }]);
    // Zwei Stücke derselben Gruppe sind eine Gruppe; die Farbe zählt wie auf der Themenseite.
    expect(netz.plan.gruppen.map((g) => [g.name, g.lernziele.length])).toEqual([
      ["Herz", 2],
      ["Hemmer", 1],
      ["Grundlage von Turny", 1],
    ]);
    expect(netz.farbstellen).toEqual([1, 2, 3]);
    expect(netz.aktuell).toBe(l2.id);
    expect(Object.fromEntries(netz.status)).toEqual({ [l1.id]: "erledigt", [l4.id]: "ausgelassen" });
  });

  test("ohne Thema: Lernziele aus dem Plan der Session, ohne Pfeile, jedes Stück eine Gruppe", () => {
    const netz = sessionNetz(
      plan.map((p) => ({ ...p, gruppe: null })),
      null,
    );
    expect(netz?.ziele.map((z) => [z.kurznummer, z.stand])).toEqual([
      ["L1", "open"],
      ["L2", "open"],
      ["L3", "open"],
      ["L4", "open"],
    ]);
    expect(netz?.plan.pfeile).toEqual([]);
    expect(netz?.plan.gruppen.map((g) => g.name)).toEqual(["Herz", "Hemmer", "Herz", "Grundlage von Turny"]);
  });

  test("ohne Thema zeigt das Netz die Pfeile der Session, ohne Pfeile zu Lernzielen ausserhalb", () => {
    const fremd = "00000000-0000-4000-8000-0000000000ff";
    const ids = plan.flatMap((p) => p.lernziele.map((l) => l.id));
    const [a, b] = ids as [string, string];
    const netz = sessionNetz(
      plan.map((p) => ({ ...p, gruppe: null })),
      null,
      [
        { von: a, nach: b },
        { von: a, nach: fremd },
      ],
    );
    expect(netz?.plan.pfeile).toEqual([{ von: a, nach: b }]);
  });

  test("ein Plan ohne Lernziele hat kein Netz", () => {
    expect(sessionNetz([{ nr: 1, name: "Einstieg", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }], null)).toBeNull();
  });
});
