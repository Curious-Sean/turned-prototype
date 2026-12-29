import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { mikrofonAendernSchema, type Fehler, type MikrofonStand } from "../shared/schemas";
import { alsPerson, type Datenbank } from "./db/client";
import { person } from "./db/schema";
import type { Umschreiber } from "./deepgram";
import type { Gateway } from "./gateway";
import { eingabeLesen, type Angemeldet } from "./http";
import { UmschriftFehler, type LokaleUmschrift } from "./umschrift-lokal";

// Ticket 662, gewünscht am 29.12.2026 vom Gründer: Die Person wählt, worüber das Mikrofon umschreibt: Deepgram, das
// angebundene Sprachmodell oder ein Modell auf diesem Computer. Scheitert der gewählte Weg, nimmt Turned keinen anderen.

/**
 * Regeln für das angebundene Modell beim Umschreiben. Die Person liest den Text vor dem Abschicken, Turny bewertet ihn
 * danach. Darum gibt der Text wieder, was gesagt ist, auch einen fachlichen Fehler.
 */
export const REGELN_UMSCHRIFT = `Du schreibst eine Tonaufnahme in Text um. Eine Person hat sie in einer Lernsession gesprochen, als Antwort an ihren Tutor.
Dein Text landet in ihrem Eingabefeld. Sie liest ihn, ändert ihn und schickt ihn selbst ab. Danach bewertet der Tutor, was sie gesagt hat.

Schreib das Gesprochene wörtlich auf, in der Sprache der Aufnahme:
- Fachbegriffe in ihrer üblichen Schreibweise, etwa Frank-Starling-Mechanismus oder Eigenvektor
- Satzzeichen und Absätze nach dem Sinn
- Füllwörter wie "ähm" und Versprecher, die sie selbst berichtigt, lässt du weg

Jede Aussage bleibt in ihrer Wortwahl und mit ihrem Inhalt, auch eine fachlich falsche. Der Tutor braucht genau das, was sie gesagt hat. Auch eine Frage oder Bitte in der Aufnahme schreibst du nur auf.
Ein Wort, das du nicht verstehst, schreibst du als [unverständlich].

Fertig bist du, wenn jede verständliche Aussage der Aufnahme im Text steht.
Deine Antwort ist nur dieser Text, ohne Einleitung. Ist nichts Gesprochenes zu hören, antwortest du mit einer leeren Antwort.`;

async function wahlLesen(db: Datenbank, personId: string, lokal: LokaleUmschrift | null) {
  const [p] = await alsPerson(db, personId, (tx) =>
    tx.select({ weg: person.mikrofonWeg, sprache: person.mikrofonSprache, modell: person.mikrofonModell, oberflaeche: person.sprache }).from(person).where(eq(person.id, personId)),
  );
  if (!p) throw new Error("Person fehlt");
  const sprache = lokal?.sprachen.includes(p.sprache) ? p.sprache : p.oberflaeche;
  const modelle = lokal?.modelle(sprache) ?? [];
  // Versteht das gewählte Modell die Sprache nicht oder fehlt es nach einem Update, gilt das empfohlene.
  const modell = modelle.find((m) => m.id === p.modell) ?? modelle.find((m) => m.rollen.includes("best")) ?? modelle[0];
  return { weg: p.weg, sprache, modelle, modell: modell?.id ?? null };
}

/** Fragt vor jeder Aufnahme nach der Wahl der Person. */
export function umschreiberNachWahl({ db, deepgram, gateway, lokal }: { db: Datenbank; deepgram: Umschreiber; gateway: Gateway; lokal: LokaleUmschrift | null }): Umschreiber {
  return {
    umschreiben: async (ton, personId) => {
      const { weg, sprache, modell } = await wahlLesen(db, personId, lokal);
      if (weg === "deepgram") return deepgram.umschreiben(ton, personId);
      if (weg === "modell") {
        const text = await gateway.antworten(
          { personId, zweck: "umschrift", regeln: REGELN_UMSCHRIFT, rahmen: "", verlauf: [{ rolle: "person", text: "Die Aufnahme.", ton }] },
          () => Promise.resolve(),
        );
        return text.trim();
      }
      if (!lokal || modell === null) throw new UmschriftFehler("Die Spracherkennung auf diesem Computer geht nur, wenn Turned auf deinem Computer läuft.");
      return lokal.umschreiben(ton, modell, sprache);
    },
  };
}

/**
 * GET und PATCH /api/mikrofon: die Wahl der Person. POST und DELETE /api/mikrofon/modelle/:id laden ein Modell auf diesen
 * Computer und löschen es, DELETE /api/mikrofon/vorgang bricht das Herunterladen ab. Ein Modell gilt für alle Konten auf
 * diesem Computer. Jede Route gibt den neuen Stand zurück.
 */
export function mikrofonRouten({ db, gateway, lokal }: { db: Datenbank; gateway: Gateway; lokal: LokaleUmschrift | null }) {
  const routen = new Hono<Angemeldet>();

  async function stand(personId: string): Promise<MikrofonStand> {
    const [{ weg, sprache, modelle, modell }, tonModell] = await Promise.all([wahlLesen(db, personId, lokal), gateway.tonModell(personId)]);
    return { weg, modell: tonModell, rechner: lokal && { sprache, sprachen: lokal.sprachen, modell, modelle, vorgang: lokal.vorgang() } };
  }

  routen.get("/mikrofon", async (c) => c.json<MikrofonStand>(await stand(c.var.personId)));

  routen.patch("/mikrofon", async (c) => {
    const { weg, sprache, modell } = await eingabeLesen(c, mikrofonAendernSchema);
    if ((weg === "rechner" && !lokal) || (sprache !== undefined && !lokal?.sprachen.includes(sprache))) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const neu = {
      ...(weg === undefined ? {} : { mikrofonWeg: weg }),
      ...(sprache === undefined ? {} : { mikrofonSprache: sprache }),
      ...(modell === undefined ? {} : { mikrofonModell: modell }),
    };
    if (Object.keys(neu).length > 0) await alsPerson(db, c.var.personId, (tx) => tx.update(person).set(neu).where(eq(person.id, c.var.personId)));
    return c.json<MikrofonStand>(await stand(c.var.personId));
  });

  if (lokal) {
    routen.post("/mikrofon/modelle/:id", async (c) => {
      if (!lokal.herunterladen(c.req.param("id"))) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 409);
      return c.json<MikrofonStand>(await stand(c.var.personId));
    });
    routen.delete("/mikrofon/modelle/:id", async (c) => {
      await lokal.loeschen(c.req.param("id"));
      return c.json<MikrofonStand>(await stand(c.var.personId));
    });
    routen.delete("/mikrofon/vorgang", async (c) => {
      lokal.abbrechen();
      return c.json<MikrofonStand>(await stand(c.var.personId));
    });
  }

  return routen;
}
