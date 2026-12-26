import { describe, expect, test } from "vitest";
import { gruppenRahmen, netzLage, pfadStrecken, NETZ } from "../src/web/netzlage";
import type { Lernziel, Lernzielplan, Stand } from "../src/shared/schemas";

// Ticket 300: der Plan der Lernziele als Netz wie im Prototyp work/prototyp-plan/netz.html. Jede Grundlage liegt eine
// Ebene vor dem Lernziel, das auf ihr aufbaut. Der Pfad kommt aus den Schritten des Plans.

function ziel(nr: number, stand: Stand = "open"): Lernziel {
  return {
    id: `00000000-0000-4000-8000-${String(nr).padStart(12, "0")}`,
    kurznummer: `L${String(nr)}`,
    wortlaut: `Lernziel ${String(nr)}`,
    denkstufe: "understand",
    erkennbarAn: "",
    prioritaet: "normal",
    stand,
    ausKontextEntfernt: false,
    aufgabe: false,
    grundlagen: [],
  };
}

const [l1, l2, l3, l4] = [ziel(1, "retained"), ziel(2), ziel(3), ziel(4)];
const plan: Lernzielplan = {
  schritte: { [l1.id]: 1, [l3.id]: 2, [l2.id]: 3, [l4.id]: null },
  pfeile: [
    { von: l1.id, nach: l2.id },
    { von: l2.id, nach: l3.id },
  ],
  gruppen: [
    { id: "00000000-0000-4000-8000-000000000101", name: "Grundlagen", lernziele: [l1.id, l2.id] },
    { id: "00000000-0000-4000-8000-000000000102", name: "Anwenden", lernziele: [l3.id] },
  ],
};

describe("Plan der Lernziele als Netz", () => {
  test("eine Grundlage liegt eine Ebene über dem Lernziel, das auf ihr aufbaut, nach rechts eine Ebene links davon", () => {
    const unten = netzLage([l1, l2, l3, l4], plan, "unten");
    const y = new Map(unten.kaesten.map((k) => [k.kurznummer, k.y]));
    const ebene = NETZ.hoehe + NETZ.ebene;
    expect([y.get("L1"), y.get("L2"), y.get("L3"), y.get("L4")]).toEqual([NETZ.rand, NETZ.rand + ebene, NETZ.rand + 2 * ebene, NETZ.rand]);

    const rechts = netzLage([l1, l2, l3, l4], plan, "rechts");
    const x = new Map(rechts.kaesten.map((k) => [k.kurznummer, k.x]));
    expect([x.get("L1"), x.get("L2"), x.get("L3")]).toEqual([NETZ.rand, NETZ.rand + NETZ.breite + NETZ.ebene, NETZ.rand + 2 * (NETZ.breite + NETZ.ebene)]);
  });

  test("der Pfad folgt den Schritten, der aktuelle Schritt ist das erste nicht gefestigte Lernziel", () => {
    const lage = netzLage([l1, l2, l3, l4], plan);

    expect(lage.folge).toEqual([l1.id, l3.id, l2.id]);
    expect(lage.aktuell).toBe(1);
    expect(lage.kaesten.map((k) => [k.kurznummer, k.schritt, k.gruppe, k.gefestigt])).toEqual([
      ["L1", 1, 0, true],
      ["L2", 3, 0, false],
      ["L3", 2, 1, false],
      ["L4", null, null, false],
    ]);
  });

  test("benachbarte Lernziele einer Gruppe haben einen gemeinsamen Rahmen, die einzige der anderen Gruppe einen eigenen", () => {
    const lage = netzLage([l1, l2, l3, l4], plan);

    expect(gruppenRahmen(lage, 0)).toHaveLength(1);
    expect(gruppenRahmen(lage, 1)).toHaveLength(1);
  });

  // Ticket 424: Zeigen zwei Lernziele gegenseitig aufeinander, liegen die Pfeile nebeneinander statt übereinander.
  test("Pfeile hin und zurück sind getrennte, nicht deckungsgleiche Linien mit Abstand", () => {
    const hinUndZurueck: Lernzielplan = {
      ...plan,
      pfeile: [
        { von: l2.id, nach: l3.id },
        { von: l3.id, nach: l2.id },
      ],
    };
    const lage = netzLage([l2, l3], hinUndZurueck);
    const [hin, zurueck] = lage.pfeile;
    const punkte = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const [a, b] = [punkte(hin?.d ?? ""), punkte(zurueck?.d ?? "")];
    expect(hin?.d).not.toBe(zurueck?.d);
    // Anfang und Ende liegen quer mindestens 8 Pixel auseinander, sonst überdecken sich die Spitzen.
    expect(Math.abs((a[0] ?? 0) - (b[0] ?? 0))).toBeGreaterThanOrEqual(8);
    expect(Math.abs((a.at(-2) ?? 0) - (b.at(-2) ?? 0))).toBeGreaterThanOrEqual(8);
  });

  test("der Pfad hat je Abschnitt zwischen zwei Lernzielen eine eigene Strecke für eine Spitze", () => {
    // L1 und L4 stehen in derselben Ebene, L2 darunter: Der Pfad L1, L2, L4 knickt.
    const knick: Lernzielplan = {
      schritte: { [l1.id]: 1, [l2.id]: 2, [l4.id]: 3 },
      pfeile: [{ von: l1.id, nach: l2.id }],
      gruppen: [],
    };
    const lage = netzLage([l1, l2, l4], knick);
    expect(lage.folge).toEqual([l1.id, l2.id, l4.id]);
    const strecken = pfadStrecken(lage);
    expect(strecken).toHaveLength(2);
    for (const s of strecken) expect(s.match(/M/g)).toHaveLength(1);
  });

  // Ticket 434: ein Abschnitt des Pfads läuft um Kästen herum, die nicht sein Anfang oder Ziel sind.
  test("kein Abschnitt des Pfads schneidet einen fremden Kasten", () => {
    // L2 liegt über L1, L3 und L4 darunter: Die Gerade von L2 zu L3 ginge durch L1.
    const umweg: Lernzielplan = {
      schritte: { [l2.id]: 1, [l3.id]: 2, [l4.id]: 3 },
      pfeile: [
        { von: l2.id, nach: l1.id },
        { von: l1.id, nach: l3.id },
        { von: l1.id, nach: l4.id },
      ],
      gruppen: [],
    };
    const lage = netzLage([l1, l2, l3, l4], umweg);
    const strecken = pfadStrecken(lage);
    expect(strecken).toHaveLength(2);
    const nr = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    const folge = [l2, l3, l4];
    strecken.forEach((d, i) => {
      const z = nr(d);
      const fremd = lage.kaesten.filter((k) => k.id !== folge[i]?.id && k.id !== folge[i + 1]?.id);
      expect(fremd.length).toBeGreaterThan(0);
      for (let j = 0; j + 3 < z.length; j += 2) {
        const [x1, y1, x2, y2] = [z[j] ?? 0, z[j + 1] ?? 0, z[j + 2] ?? 0, z[j + 3] ?? 0];
        for (let t = 0; t <= 200; t++) {
          const [x, y] = [x1 + ((x2 - x1) * t) / 200, y1 + ((y2 - y1) * t) / 200];
          for (const k of fremd) {
            const innen = x > k.x && x < k.x + NETZ.breite && y > k.y && y < k.y + NETZ.hoehe;
            expect(innen, `Abschnitt ${String(i)} bei ${String(x)}/${String(y)} in ${k.kurznummer}`).toBe(false);
          }
        }
      }
    });
  });
});
