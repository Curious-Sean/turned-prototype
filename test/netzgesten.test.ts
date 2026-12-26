import { describe, expect, test } from "vitest";
import { nachGrundlagenOrdnen, pfadSetzen, zuFrueh } from "../src/web/netzgesten";
import type { Lernzielplan } from "../src/shared/schemas";

// Ticket 301: Gesten im Netz des Plans. Der Pfad als Liste ordnet die Schritte, "Nach Grundlagen ordnen" stellt jede
// Grundlage vor das Lernziel, das auf ihr aufbaut, und hält Lernzielgruppen möglichst beisammen.

const pfeile = [
  { von: "a", nach: "c" },
  { von: "b", nach: "d" },
];
const gruppen = [
  { id: "g1", name: "Eins", lernziele: ["a", "c"] },
  { id: "g2", name: "Zwei", lernziele: ["b", "d"] },
];

describe("Pfad als Liste (Ticket 301)", () => {
  test("pfadSetzen nummeriert die Schritte nach der Liste, Lernziele in der Zwischenablage bleiben dort", () => {
    const stand: Lernzielplan = { schritte: { a: 1, b: 2, c: 3, x: null }, pfeile: [], gruppen: [] };
    expect(pfadSetzen(stand, ["c", "a", "b"]).schritte).toEqual({ c: 1, a: 2, b: 3, x: null });
  });

  test("zuFrueh nennt die Grundlagen, die im Pfad erst später kommen", () => {
    expect(zuFrueh(["c", "b", "a", "d"], pfeile, "c")).toEqual(["a"]);
    expect(zuFrueh(["c", "b", "a", "d"], pfeile, "d")).toEqual([]);
  });

  test("Nach Grundlagen ordnen: keine Grundlage nach ihrem Lernziel, Gruppe vor Gruppe, sonst die alte Reihenfolge", () => {
    expect(nachGrundlagenOrdnen(["d", "c", "b", "a"], pfeile, gruppen)).toEqual(["b", "d", "a", "c"]);
  });
});
