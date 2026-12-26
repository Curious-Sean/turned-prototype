import { describe, expect, test } from "vitest";
import { todosOrdnen } from "../src/shared/todos";
import type { InhaltEintrag, TodoPrioritaet, TodoZustand } from "../src/shared/schemas";

// Reihenfolge der Todo-Liste (Ticket 108, GLOSSARY "Todo-Priorität": ordnet nur die Liste der Todos).

function todo(titel: string, todoPrioritaet: TodoPrioritaet, faellig: string | null = null, zustand: TodoZustand = "offen"): InhaltEintrag {
  return {
    id: crypto.randomUUID(),
    titel,
    text: "",
    ort: "",
    themaId: null,
    sessionId: null,
    todo: { zustand, todoPrioritaet, faellig, uhrzeit: null, anfang: null, anfangUhrzeit: null, ende: null, endeUhrzeit: null, ordnerId: null },
  };
}

describe("Reihenfolge der Todos", () => {
  test("Offenes vor Erledigtem, darin hohe Todo-Priorität zuerst, dann das früheste Datum, ohne Datum zuletzt", () => {
    const liste = [
      todo("erledigt hoch", "hoch", "2027-01-01", "erledigt"),
      todo("keine", "keine"),
      todo("normal ohne Datum", "normal"),
      todo("normal spät", "normal", "2027-03-01"),
      todo("normal früh", "normal", "2027-02-01"),
      todo("niedrig in Bearbeitung", "niedrig", null, "in_bearbeitung"),
      todo("hoch", "hoch"),
    ];

    expect(todosOrdnen(liste).map((t) => t.titel)).toEqual([
      "hoch",
      "normal früh",
      "normal spät",
      "normal ohne Datum",
      "niedrig in Bearbeitung",
      "keine",
      "erledigt hoch",
    ]);
  });
});
