import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { belegAusschnittSchema, dokumentSchema } from "../src/shared/schemas";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 126: Ein geöffneter Beleg zeigt den ersten Satz der belegten Stelle. Er kommt aus dem gespeicherten
// Seitentext: bei einer Seite ab ihrem Anfang, bei einer Zeitmarke ab der Stelle, an der ihr Text beginnt.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

/** Lädt `daten` als Datei `name` für eine neue Person hoch. Gibt Cookie und Dokument-ID zurück. */
async function hochgeladen(person: string, name: string, daten: string, felder: Record<string, string> = {}) {
  const cookie = await personAnmelden(u, person);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, { name, daten }, true, felder);
  expect(antwort.status).toBe(201);
  return { cookie, id: dokumentSchema.parse(await antwort.json()).id };
}

async function ausschnitt(cookie: string, id: string, stelle: string) {
  return u.anfrage(`/api/dokumente/${id}/ausschnitt?${stelle}`, { cookie });
}

describe("Ausschnitt eines Belegs", () => {
  test("bei einer Seite der erste Satz ab dem Anfang der Seite, Zeilenumbrüche als Leerzeichen", async () => {
    const { cookie, id } = await hochgeladen(
      "ausschnitt_seite",
      "skript.txt",
      "ACE-Hemmer senken\ndie Nachlast. Das Herz pumpt dann gegen weniger Druck.",
    );

    const antwort = await ausschnitt(cookie, id, "seite=1");

    expect(antwort.status).toBe(200);
    expect(belegAusschnittSchema.parse(await antwort.json())).toEqual({
      ausschnitt: "ACE-Hemmer senken die Nachlast.",
      bereich: { von: 0, bis: 31 },
    });
  });

  test("ein langer Satz endet an einer Wortgrenze mit …, zusammen höchstens 120 Zeichen", async () => {
    const satz =
      "Die Herzinsuffizienz ist ein klinisches Syndrom, bei dem das Herz nicht mehr genug Blut fördert, um den Bedarf der Organe an Sauerstoff zu decken, auch in Ruhe.";
    const { cookie, id } = await hochgeladen("ausschnitt_lang", "skript.txt", satz);

    const { ausschnitt: text } = belegAusschnittSchema.parse(await (await ausschnitt(cookie, id, "seite=1")).json());

    expect(text).toBe(
      "Die Herzinsuffizienz ist ein klinisches Syndrom, bei dem das Herz nicht mehr genug Blut fördert, um den Bedarf der…",
    );
    expect(text.length).toBeLessThanOrEqual(120);
  });

  test("bei einer Zeitmarke der erste Satz ab der Stelle der Zeitmarke", async () => {
    const { cookie, id } = await hochgeladen(
      "ausschnitt_zeit",
      "vorlesung.txt",
      "[00:00:05] Willkommen zur Vorlesung.\n[00:12:30] Heute geht es um die Nachlast! Sie bestimmt die Arbeit des Herzens.",
      { transkript: "true", zeitstempelformat: "zeilenanfang" },
    );

    const antwort = await ausschnitt(cookie, id, "zeitmarke=00:12:30");

    expect(belegAusschnittSchema.parse(await antwort.json())).toEqual({ ausschnitt: "Heute geht es um die Nachlast!" });
  });

  test("eine Seite, die es nicht gibt, und ein fremdes Dokument geben 404", async () => {
    const { cookie, id } = await hochgeladen("ausschnitt_fehlt", "skript.txt", "Ein Satz.");
    const fremd = await personAnmelden(u, "ausschnitt_fremd");

    expect((await ausschnitt(cookie, id, "seite=7")).status).toBe(404);
    expect((await ausschnitt(cookie, id, "zeitmarke=00:01:00")).status).toBe(404);
    expect((await ausschnitt(fremd, id, "seite=1")).status).toBe(404);
  });
});

// Ticket 130: Die Marke einer Seite trägt ein kurzes Zitat. Der Server sucht es auf der Seite und gibt den Satz der
// Stelle mit ihrem Zeichenbereich zurück. Ohne gefundenes Zitat wählt er den Satz mit den meisten Kernwörtern der Aussage.
describe("Ausschnitt an der Stelle des Zitats", () => {
  const SEITE = "Die Vorlast hängt am Volumen. ACE-Hemmer senken\ndie Nachlast deutlich. Das Herz pumpt dann gegen weniger Druck.";

  async function stelle(person: string, abfrage: Record<string, string>, text = SEITE) {
    const { cookie, id } = await hochgeladen(person, "skript.txt", text);
    const antwort = await ausschnitt(cookie, id, new URLSearchParams({ seite: "1", ...abfrage }).toString());
    expect(antwort.status).toBe(200);
    return belegAusschnittSchema.parse(await antwort.json());
  }

  test("Zitat gefunden über einen Zeilenumbruch und in anderer Schreibung: der Satz mit dem Zitat, der Bereich ist das Zitat", async () => {
    expect(await stelle("zitat_gefunden", { zitat: "senken die NACHLAST", aussage: "Das Herz pumpt leichter." })).toEqual({
      ausschnitt: "ACE-Hemmer senken die Nachlast deutlich.",
      bereich: { von: 41, bis: 60 },
    });
  });

  test("ein Zitat über eine Silbentrennung am Zeilenende wird gefunden", async () => {
    const text = "Kapitel Herz. Die Herz-\ninsuffizienz ist ein Syndrom.";
    expect(await stelle("zitat_silbe", { zitat: "Herzinsuffizienz", aussage: "" }, text)).toEqual({
      ausschnitt: "Die Herz- insuffizienz ist ein Syndrom.",
      bereich: { von: 18, bis: 36 },
    });
  });

  test("Zitat leicht abweichend: Rückfall auf den Satz mit den meisten Kernwörtern der Aussage, der Satz ist der Bereich", async () => {
    expect(
      await stelle("zitat_abweichend", { zitat: "senkt die Nachlast stark", aussage: "Das Herz pumpt gegen weniger Druck." }),
    ).toEqual({ ausschnitt: "Das Herz pumpt dann gegen weniger Druck.", bereich: { von: 71, bis: 111 } });
  });

  test("Marke ohne Zitat: Rückfall auf die Aussage. Ohne Treffer bleibt der erste Satz der Seite", async () => {
    expect(await stelle("zitat_ohne", { aussage: "ACE-Hemmer senken die Nachlast." })).toEqual({
      ausschnitt: "ACE-Hemmer senken die Nachlast deutlich.",
      bereich: { von: 30, bis: 70 },
    });
    expect(await stelle("zitat_ohne_treffer", { aussage: "Knopfbatterien verätzen." })).toEqual({
      ausschnitt: "Die Vorlast hängt am Volumen.",
      bereich: { von: 0, bis: 29 },
    });
  });
});

// Ticket 132: Die Marke nennt Zeilen der Seite. Der Server zählt sie aus dem gespeicherten Seitentext, wie das Material
// sie Turny nummeriert, und gibt ihren Text mit ihrem Zeichenbereich zurück. Zeilen, die es nicht gibt, geben 404.
describe("Ausschnitt aus den Zeilen der Marke", () => {
  const SEITE = "Nachlast\nDie Vorlast hängt am Volumen.\nACE-Hemmer senken\ndie Nachlast deutlich.\n\nDas Herz pumpt leichter.";

  test("die genannten Zeilen als Text, Zeilenumbrüche als Leerzeichen, der Bereich reicht vom Anfang der ersten bis ans Ende der letzten", async () => {
    const { cookie, id } = await hochgeladen("zeilen_gueltig", "skript.txt", SEITE);

    const antwort = await ausschnitt(cookie, id, "seite=1&zeilen=3-4");

    expect(antwort.status).toBe(200);
    expect(belegAusschnittSchema.parse(await antwort.json())).toEqual({
      ausschnitt: "ACE-Hemmer senken die Nachlast deutlich.",
      bereich: { von: 39, bis: 79 },
    });
    expect(belegAusschnittSchema.parse(await (await ausschnitt(cookie, id, "seite=1&zeilen=6-6")).json()).ausschnitt).toBe(
      "Das Herz pumpt leichter.",
    );
  });

  test("Zeilen ausserhalb der Seite, eine leere Zeile, verkehrte Zeilen und eine fehlende Seite geben 404", async () => {
    const { cookie, id } = await hochgeladen("zeilen_ungueltig", "skript.txt", SEITE);

    for (const stelle of ["seite=1&zeilen=6-7", "seite=1&zeilen=9-9", "seite=1&zeilen=5-5", "seite=1&zeilen=4-3", "seite=1&zeilen=0-1", "seite=2&zeilen=1-1"]) {
      expect((await ausschnitt(cookie, id, stelle)).status, stelle).toBe(404);
    }
  });

  test("ein langer Bereich wird gekürzt wie der Satz einer Seite, auf höchstens 120 Zeichen mit …", async () => {
    const zeilen = Array.from({ length: 8 }, (_, i) => `Zeile ${String(i + 1)} handelt von der Nachlast des Herzens.`);
    const { cookie, id } = await hochgeladen("zeilen_lang", "skript.txt", zeilen.join("\n"));

    const { ausschnitt: text } = belegAusschnittSchema.parse(await (await ausschnitt(cookie, id, "seite=1&zeilen=1-8")).json());

    expect(text.endsWith("…")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(120);
    expect(text.startsWith("Zeile 1 handelt von der Nachlast des Herzens. Zeile 2")).toBe(true);
  });
});
