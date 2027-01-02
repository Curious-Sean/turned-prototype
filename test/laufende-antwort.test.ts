import { describe, expect, test } from "vitest";
import { antwortBeginnt, antwortNach, type LaufendeAntwort } from "../src/web/laufende-antwort";
import type { SessionNachricht, TurnyEreignis } from "../src/shared/schemas";

// Ticket 740: was ein Ereignis aus Turnys Stream an der laufenden Antwort im Gespräch ändert.

const eigene: SessionNachricht = {
  id: "00000000-0000-4000-8000-000000000001",
  rolle: "person",
  text: "Die Nachlast ist ein Widerstand.",
  sicherheit: 70,
  zeitpunkt: "2026-12-31T10:00:00.000Z",
};

const nach = (anfang: LaufendeAntwort, ...ereignisse: TurnyEreignis[]) =>
  ereignisse.reduce<LaufendeAntwort | null>((bisher, e) => antwortNach(bisher, e), anfang);

describe("die laufende Antwort", () => {
  test("Text sammelt sich, ein neuer Anlauf verwirft ihn und behält Eingabe und Arbeitsschritte", () => {
    const schritt = { art: "reasoning", text: "Ich prüfe die Antwort." } as const;
    const text = nach(antwortBeginnt({ eigene }), { art: "arbeitsschritt", schritt }, { art: "stueck", text: "Gut" }, { art: "stueck", text: ", weiter." });
    expect(text).toMatchObject({ eigene, turny: "Gut, weiter.", schritte: [schritt] });
    const neu = nach(text ?? antwortBeginnt(), { art: "neu" }, { art: "stueck", text: "Bes" });
    expect(neu).toMatchObject({ eigene, turny: "Bes", schritte: [schritt] });
    expect(neu?.fertig).toBeUndefined();
    const fertig = nach(neu ?? antwortBeginnt(), { art: "fertig", nachricht: { ...eigene, rolle: "turny" } });
    expect(fertig).toMatchObject({ turny: "Bes", fertig: true });
  });

  test("ein Wunsch zum Plan zieht in den Block und verliert die Sicherheit", () => {
    expect(nach(antwortBeginnt({ eigene }), { art: "planwunsch" })).toMatchObject({ neben: true, eigene: { sicherheit: null, neben: "plan" } });
  });

  test("folgt der Wunsch auf eine Antwort, beginnt Turny im Block neu", () => {
    expect(nach(antwortBeginnt({ eigene }), { art: "stueck", text: "Stimmt." }, { art: "planwunsch_danach" })).toEqual(antwortBeginnt({ neben: true }));
  });

  test("ein Fehler lässt den Text stehen, nach dem Ende kommt nichts mehr dazu", () => {
    expect(nach(antwortBeginnt(), { art: "stueck", text: "Gut" }, { art: "fehler", code: "turny_fehler" })?.turny).toBe("Gut");
    expect(antwortNach(null, { art: "stueck", text: "zu spät" })).toBeNull();
  });
});
