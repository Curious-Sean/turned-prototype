import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { schachpartie } from "./db/schema";
import { type Angemeldet, eingabeLesen } from "./http";
import { wiederholungFesthalten } from "./karteikarten";
import { botZug } from "./schach-bot";
import { kartenFuerSchach } from "./wiederholen";
import {
  amZug,
  aufgeben,
  brauchtKarte,
  freierZug,
  karteBewerten,
  karteStellen,
  partieBeginnen,
  pauseMs,
  restMs,
  zeitAbrechnen,
  zugWaehlen,
} from "../shared/schach";
import { partieSchema, partiewahlSchema, schachzugSchema, type Partie } from "../shared/schach-formen";
import { schachkarteSchema, type Fehler, type SchachAntwort, type Schachstand, type WiederholKarte } from "../shared/schemas";

// Schach gegen den Bot, Ticket 626 (03-lernablauf.md, "Schach"). Der Server führt die Partie, die Regeln stehen in
// shared/schach.ts. Hier kommen nur die Karten, der Bot und das Speichern dazu.

/** Die Person spielt gegen den Bot immer mit Weiss. */
const PERSON = "w";

/** So lange scheint der Bot zu überlegen, 1 bis 3 Sekunden (Ticket 651). */
const bedenkzeitMs = () => 1000 + Math.random() * 2000;

/** Führt die Partie weiter, bis die Person wieder etwas tun muss oder die Partie zu Ende ist: Karte stellen, Bot ziehen. */
function weiterfuehren(p: Partie, karten: WiederholKarte[], jetzt: number): Partie {
  // Liegt die offene Karte inzwischen im Papierkorb, kommt eine andere.
  const offen = p.karte;
  let partie = offen && !karten.some((k) => k.id === offen.id) ? { ...p, karte: null } : p;
  if (brauchtKarte(partie)) partie = karteStellen(partie, karten.map((k) => k.id), jetzt);
  while (!partie.ende && amZug(partie) !== PERSON) partie = freierZug(partie, botZug(partie.fen, partie.wahl.staerke), jetzt + bedenkzeitMs());
  return partie;
}

function alsStand(p: Partie, karten: WiederholKarte[], jetzt: number): Schachstand {
  const seite = p.seiten[PERSON];
  const inhalt = karten.find((k) => k.id === p.karte?.id);
  const rest = restMs(p, PERSON, jetzt);
  return {
    wahl: p.wahl,
    fen: p.fen,
    stellungen: p.stellungen,
    letzterZug: p.letzterZug,
    vorgemerkt: p.vorgemerkt,
    karte: p.karte && inhalt ? { nr: seite.gestellt.length, wiederholt: p.karte.wiederholt, inhalt } : null,
    frei: seite.frei,
    falsche: p.falsche,
    ausgesetzt: p.ausgesetzt === PERSON,
    botDenktMs: p.karte || p.ende?.art === "aufgabe" ? 0 : pauseMs(p, jetzt),
    uhr: rest === null ? null : { restMs: rest, pauseMs: pauseMs(p, jetzt) },
    ende: p.ende,
  };
}

export function schachRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  /**
   * Lädt die Partie der Person und sperrt sie, wendet `aendern` an, führt sie weiter und speichert. Gibt `aendern` null
   * zurück, bleibt sie unverändert und die Antwort ist null.
   */
  async function schritt(
    personId: string,
    aendern: (p: Partie, tx: AppDb, jetzt: number) => Partie | null | Promise<Partie | null>,
  ): Promise<SchachAntwort | null> {
    return alsPerson(db, personId, async (tx) => {
      const [zeile] = await tx.select().from(schachpartie).where(eq(schachpartie.personId, personId)).for("update");
      if (!zeile) return { stand: null };
      const jetzt = Date.now();
      const geaendert = await aendern(partieSchema.parse(zeile.partie), tx, jetzt);
      if (!geaendert) return null;
      const karten = await kartenFuerSchach(tx, geaendert.wahl.themaId, jetzt);
      const partie = weiterfuehren(geaendert, karten, jetzt);
      await tx.update(schachpartie).set({ partie }).where(eq(schachpartie.id, zeile.id));
      return { stand: alsStand(partie, karten, jetzt) };
    });
  }

  routen.get("/schach", async (c) => c.json<SchachAntwort>((await schritt(c.var.personId, (p, _tx, jetzt) => zeitAbrechnen(p, jetzt))) ?? { stand: null }));

  // Eine neue Partie ersetzt die bisherige.
  routen.post("/schach", async (c) => {
    const { personId } = c.var;
    const wahl = await eingabeLesen(c, partiewahlSchema);
    const jetzt = Date.now();
    const stand = await alsPerson(db, personId, async (tx) => {
      const karten = await kartenFuerSchach(tx, wahl.themaId, jetzt);
      if (karten.length === 0) return null;
      const partie = partieBeginnen(wahl, jetzt);
      await tx
        .insert(schachpartie)
        .values({ personId, partie })
        .onConflictDoUpdate({ target: schachpartie.personId, set: { partie, begonnenAm: new Date(jetzt) } });
      return alsStand(partie, karten, jetzt);
    });
    if (!stand) return c.json<Fehler>({ code: "keine_karten" }, 409);
    return c.json<SchachAntwort>({ stand });
  });

  routen.post("/schach/zug", async (c) => {
    const zug = await eingabeLesen(c, schachzugSchema);
    const antwort = await schritt(c.var.personId, (p, _tx, jetzt) => zugWaehlen(p, zug, jetzt));
    return antwort ? c.json<SchachAntwort>(antwort) : c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
  });

  // Die Selbstbewertung der offenen Karte. Nur die erste Antwort zu einer Karte zählt für das Lernen, auch wenn die
  // Schachuhr inzwischen abgelaufen ist.
  routen.post("/schach/karte", async (c) => {
    const { personId } = c.var;
    const { nr, ...wiederholung } = await eingabeLesen(c, schachkarteSchema);
    const antwort = await schritt(personId, async (p, tx, jetzt) => {
      if (!p.karte || p.seiten[PERSON].gestellt.length !== nr) return p;
      if (!p.karte.wiederholt) await wiederholungFesthalten(tx, personId, p.karte.id, wiederholung);
      return karteBewerten(p, wiederholung.ergebnis, jetzt);
    });
    return c.json<SchachAntwort>(antwort ?? { stand: null });
  });

  routen.post("/schach/aufgeben", async (c) => c.json<SchachAntwort>((await schritt(c.var.personId, (p) => aufgeben(p, PERSON))) ?? { stand: null }));

  return routen;
}
