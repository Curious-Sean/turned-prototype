import { describe, expect, it } from "vitest";
import { de } from "../src/shared/woerterbuch/de";
import { en } from "../src/shared/woerterbuch/en";

describe("Tooltip des Umschalters Flüchtiges Todo", () => {
  it("lautet auf Deutsch wörtlich wie in der Spezifikation", () => {
    expect(de["todo.nur_heute_tooltip"]).toBe(
      "Verschwindet nach dem heutigen Tag. Eignet sich für flexible Dinge ohne klaren Zeitrahmen, um dich von der Last der letzten Tage zu befreien, damit keine veralteten unwichtigen Todos mehr dein Tagesgeschäft blockieren. Starte jeden Tag von frisch und hole die unerledigten flüchtigen Todos vom Vortag zurück, falls du sie doch noch benötigst.",
    );
  });
  it("lautet auf Englisch wie in der Spezifikation", () => {
    expect(en["todo.nur_heute_tooltip"]).toBe(
      "Disappears after today. Suits flexible tasks without a clear time frame, to free you from the load of past days so outdated, unimportant to-dos no longer block your day. Start fresh every day and bring back yesterday's unfinished fleeting to-dos if you still need them.",
    );
  });
});
