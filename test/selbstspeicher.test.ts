import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { selbstspeicher, SPEICHERN_NACH_MS } from "../src/web/selbstspeicher";

interface Aenderung {
  titel?: string;
  text?: string;
  schliessen?: true;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Ein Speicher, dessen Anfragen der Test von Hand beantwortet. */
function aufbauen(zumSchluss?: Aenderung) {
  const anfragen: { aenderung: Aenderung; verlassen: boolean; antworten: (ok: boolean) => Promise<void> }[] = [];
  const speicher = selbstspeicher<Aenderung>(
    (aenderung, verlassen) =>
      new Promise((fertig) => {
        anfragen.push({
          aenderung,
          verlassen,
          antworten: async (ok) => {
            fertig(ok);
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
    () => zumSchluss,
  );
  return { speicher, anfragen };
}

test("mehrere Änderungen kurz nacheinander gehen als eine Anfrage weg", async () => {
  const { speicher, anfragen } = aufbauen();
  speicher.vormerken({ titel: "H" });
  await vi.advanceTimersByTimeAsync(SPEICHERN_NACH_MS - 1);
  speicher.vormerken({ titel: "Herz", text: "x" });
  await vi.advanceTimersByTimeAsync(SPEICHERN_NACH_MS - 1);
  expect(anfragen).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(anfragen.map((a) => a.aenderung)).toEqual([{ titel: "Herz", text: "x" }]);
});

test("was während einer Anfrage dazukommt, wartet auf ihre Antwort", async () => {
  const { speicher, anfragen } = aufbauen();
  speicher.vormerken({ text: "alt" });
  void speicher.speichern();
  speicher.vormerken({ text: "neu" });
  await vi.advanceTimersByTimeAsync(SPEICHERN_NACH_MS);
  expect(anfragen).toHaveLength(1);
  expect(speicher.istOffen()).toBe(true);
  await anfragen[0]?.antworten(true);
  expect(anfragen[1]?.aenderung).toEqual({ text: "neu" });
});

test("eine gescheiterte Änderung geht beim nächsten Speichern noch einmal, Neueres geht vor", async () => {
  const { speicher, anfragen } = aufbauen();
  speicher.vormerken({ titel: "Herz", text: "alt" });
  void speicher.speichern();
  speicher.vormerken({ text: "neu" });
  await anfragen[0]?.antworten(false);
  expect(speicher.istOffen()).toBe(true);
  void speicher.speichern();
  expect(anfragen[1]?.aenderung).toEqual({ titel: "Herz", text: "neu" });
});

test("schliesst die Seite, geht das Offene sofort weg, auch während eine Anfrage läuft", () => {
  const { speicher, anfragen } = aufbauen();
  speicher.vormerken({ text: "alt" });
  void speicher.speichern();
  speicher.vormerken({ text: "neu" });
  speicher.seiteSchliesst();
  expect(anfragen.at(-1)).toMatchObject({ aenderung: { text: "neu" }, verlassen: true });
});

test("beim Verlassen der Ansicht geht `zumSchluss` mit, auch ohne offene Änderung, und bleibt nach einem Fehler nicht liegen", async () => {
  const { speicher, anfragen } = aufbauen({ schliessen: true });
  void speicher.ansichtSchliesst();
  expect(anfragen[0]).toMatchObject({ aenderung: { schliessen: true }, verlassen: true });
  await anfragen[0]?.antworten(false);
  expect(speicher.istOffen()).toBe(false);
});
