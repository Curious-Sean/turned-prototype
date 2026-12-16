import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, markierungSchema } from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Markierungen und Notizen im PDF, Ticket 10. Siehe 02-datenmodell.md, Tabelle markierung, und 01-architektur.md,
// "Markieren und Notizen": Seite, Rechtecke und Text liegen in der Datenbank, das PDF bleibt unverändert.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }]) };

/** Person mit einem Thema und einem hochgeladenen PDF. Gibt Cookie und Dokument zurück. */
async function personMitPdf(name: string): Promise<{ cookie: string; dokumentId: string }> {
  const cookie = await personAnmelden(u, name);
  const themaId = await themaAnlegen(u, cookie);
  const antwort = await hochladen(u, cookie, themaId, SKRIPT);
  if (antwort.status !== 201) throw new Error(`Upload gab ${String(antwort.status)}`);
  return { cookie, dokumentId: dokumentSchema.parse(await antwort.json()).id };
}

const EINE = {
  seite: 2,
  rechtecke: [{ left: 72, top: 90.5, width: 48.25, height: 12 }],
  text: "Therapie",
  notiz: "Prüfungsrelevant",
  farbe: "gruen",
};

async function markierungenLesen(cookie: string, dokumentId: string) {
  const antwort = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie });
  expect(antwort.status).toBe(200);
  return markierungSchema.array().parse(await antwort.json());
}

describe("Markierung anlegen", () => {
  test("eine Markierung mit Notiz kommt beim nächsten Lesen mit derselben Seite, denselben Rechtecken und Text zurück", async () => {
    const { cookie, dokumentId } = await personMitPdf("mara");

    const angelegt = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie, body: EINE });

    expect(angelegt.status).toBe(201);
    expect(await markierungenLesen(cookie, dokumentId)).toEqual([
      { id: markierungSchema.parse(await angelegt.json()).id, ...EINE },
    ]);
  });
});

describe("Markierungen einer anderen Person", () => {
  test("eine andere Person bekommt die Markierungen nicht und kann im fremden Dokument nicht markieren", async () => {
    const { cookie, dokumentId } = await personMitPdf("nele");
    await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie, body: EINE });
    const fremd = await personAnmelden(u, "otto");

    const lesen = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie: fremd });
    const anlegen = await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie: fremd, body: EINE });

    expect(lesen.status).toBe(404);
    expect(anlegen.status).toBe(404);
    expect(await markierungenLesen(cookie, dokumentId)).toHaveLength(1);
  });
});

describe("Markierung ändern und löschen", () => {
  test("eine gelöschte Markierung ist beim nächsten Lesen weg", async () => {
    const { cookie, dokumentId } = await personMitPdf("pia");
    const angelegt = markierungSchema.parse(
      await (await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie, body: EINE })).json(),
    );

    const geloescht = await u.anfrage(`/api/markierungen/${angelegt.id}`, { cookie, methode: "DELETE" });

    expect(geloescht.status).toBe(204);
    expect(await markierungenLesen(cookie, dokumentId)).toEqual([]);
  });

  test("die geänderte Notiz kommt beim nächsten Lesen zurück, Stelle und Farbe bleiben", async () => {
    const { cookie, dokumentId } = await personMitPdf("quirin");
    const angelegt = markierungSchema.parse(
      await (await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie, body: EINE })).json(),
    );

    const geaendert = await u.anfrage(`/api/markierungen/${angelegt.id}`, {
      cookie,
      methode: "PATCH",
      body: { notiz: "Doch nicht prüfungsrelevant" },
    });

    expect(geaendert.status).toBe(200);
    expect(await markierungenLesen(cookie, dokumentId)).toEqual([{ ...angelegt, notiz: "Doch nicht prüfungsrelevant" }]);
  });

  test("eine andere Person kann die Markierung weder ändern noch löschen", async () => {
    const { cookie, dokumentId } = await personMitPdf("rosa");
    const angelegt = markierungSchema.parse(
      await (await u.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie, body: EINE })).json(),
    );
    const fremd = await personAnmelden(u, "sven");

    const aendern = await u.anfrage(`/api/markierungen/${angelegt.id}`, {
      cookie: fremd,
      methode: "PATCH",
      body: { notiz: "fremd" },
    });
    const loeschen = await u.anfrage(`/api/markierungen/${angelegt.id}`, { cookie: fremd, methode: "DELETE" });

    expect(aendern.status).toBe(404);
    expect(loeschen.status).toBe(404);
    expect(await markierungenLesen(cookie, dokumentId)).toEqual([angelegt]);
  });
});
