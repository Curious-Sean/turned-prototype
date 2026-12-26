import { Hono } from "hono";
import { and, asc, eq } from "drizzle-orm";
import { EIGENE_VORLAGEN_MAX, vorlageAendernSchema, vorlageAnlegenSchema, type Fehler, type GespeicherteVorlage } from "../shared/schemas";
import { istLernphase, LERNPHASEN, nameVergeben, weichtAb } from "../shared/wiederhol-filter";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { person, uebersichtVorlage } from "./db/schema";
import { eingabeLesen, type Angemeldet } from "./http";

// Ticket 484: Vorlagen für Filter und Reihenfolge der Übersicht (03-lernablauf.md, "Ein Filter für Karten und Sessions").

/** Die eigenen und die geänderten Vorlagen der Person, deren Zeilen `tx` sieht, älteste zuerst. */
export async function vorlagenLesen(tx: AppDb): Promise<GespeicherteVorlage[]> {
  const zeilen = await tx.select().from(uebersichtVorlage).orderBy(asc(uebersichtVorlage.angelegtAm), asc(uebersichtVorlage.id));
  return zeilen.map(({ id, name, fokus, tiefe, zeit, eintraege, folge }) => ({ id, name, werte: { fokus, tiefe, zeit, eintraege, folge } }));
}

const STATUS = { nicht_gefunden: 404, ungueltige_eingabe: 400, name_vergeben: 409, zu_viele_vorlagen: 409 } as const;

/** Jede Änderung antwortet mit allen gespeicherten Vorlagen der Person. */
export function vorlagenRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  /**
   * Führt `arbeit` aus. Zwei Anfragen derselben Person laufen nacheinander, so gelten Höchstzahl und eindeutige Namen
   * auch bei zwei Geräten.
   */
  function aendern(personId: string, arbeit: (tx: AppDb, vorher: GespeicherteVorlage[]) => Promise<keyof typeof STATUS | null>) {
    return alsPerson(db, personId, async (tx) => {
      await tx.select({ id: person.id }).from(person).where(eq(person.id, personId)).for("update");
      return (await arbeit(tx, await vorlagenLesen(tx))) ?? vorlagenLesen(tx);
    });
  }

  routen.post("/vorlagen", async (c) => {
    const { personId } = c.var;
    const { name, werte } = await eingabeLesen(c, vorlageAnlegenSchema);
    const ergebnis = await aendern(personId, async (tx, vorher) => {
      if (vorher.filter((v) => !istLernphase(v.id)).length >= EIGENE_VORLAGEN_MAX) return "zu_viele_vorlagen";
      if (nameVergeben(vorher, null, name)) return "name_vergeben";
      await tx.insert(uebersichtVorlage).values({ personId, name, ...werte });
      return null;
    });
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, STATUS[ergebnis]);
    return c.json<GespeicherteVorlage[]>(ergebnis, 201);
  });

  routen.put("/vorlagen/:id", async (c) => {
    const { personId } = c.var;
    const id = c.req.param("id");
    const { name, werte } = await eingabeLesen(c, vorlageAendernSchema);
    const ergebnis = await aendern(personId, async (tx, vorher) => {
      const standard = LERNPHASEN.find((l) => l.id === id);
      if (!standard && !vorher.some((v) => v.id === id)) return "nicht_gefunden";
      // Nur eine Lernphase von Turned hat einen Namen, der gilt, wenn die Person keinen setzt.
      if (!standard && name === null) return "ungueltige_eingabe";
      if (nameVergeben(vorher, id, name)) return "name_vergeben";
      if (standard && name === null && !weichtAb(werte, standard.werte)) {
        await tx.delete(uebersichtVorlage).where(eigene(personId, id));
        return null;
      }
      await tx
        .insert(uebersichtVorlage)
        .values({ personId, id, name, ...werte })
        .onConflictDoUpdate({ target: [uebersichtVorlage.personId, uebersichtVorlage.id], set: { name, ...werte } });
      return null;
    });
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, STATUS[ergebnis]);
    return c.json<GespeicherteVorlage[]>(ergebnis);
  });

  // Löscht eine eigene Vorlage. Eine Lernphase von Turned geht nur zurück auf den Standard, mit PUT.
  routen.delete("/vorlagen/:id", async (c) => {
    const { personId } = c.var;
    const id = c.req.param("id");
    const ergebnis = await aendern(personId, async (tx, vorher) => {
      if (istLernphase(id) || !vorher.some((v) => v.id === id)) return "nicht_gefunden";
      await tx.delete(uebersichtVorlage).where(eigene(personId, id));
      return null;
    });
    if (typeof ergebnis === "string") return c.json<Fehler>({ code: ergebnis }, STATUS[ergebnis]);
    return c.json<GespeicherteVorlage[]>(ergebnis);
  });

  return routen;
}

const eigene = (personId: string, id: string) => and(eq(uebersichtVorlage.personId, personId), eq(uebersichtVorlage.id, id));
