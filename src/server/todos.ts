import { Hono } from "hono";
import { and, asc, eq, gte, isNotNull, isNull, lt, ne, sql, type SQL } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { ordner, thema, todo } from "./db/schema";
import { istFremdschluesselFehler, type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { loeschenAntwort } from "./papierkorb";
import type { Gateway } from "./gateway";
import { modellFehler } from "./modellfehler";
import { aufraeumen, aufteilen, geoeffnet, schritteAuftrag, zurueckholen, type Tagesuhr } from "./tages-todos";
import {
  aufteilenSchema,
  schritteVorschlagSchema,
  todoAendernSchema,
  todoAnlegenSchema,
  todoZeitFehler,
  zurueckholenSchema,
  type Fehler,
  type InhaltEintrag,
  type SchritteVorschlag,
  type TagesTodos,
} from "../shared/schemas";

/** Nach der Änderung passten die Zeiten des Todos nicht zusammen, siehe `todoZeitFehler`. */
class ZeitenUngueltig extends Error {}

/**
 * Die Todos, die `tx` sieht, als Einträge unter Inhalte (Ticket 108), mit `id` nur dieses. Älteste zuerst; die Liste
 * ordnet die Oberfläche nach `todosOrdnen`. `ort` ist der Name des Themas oder Ordners. Ohne `id` ohne Tages-Todos
 * (Ticket 359): Sie stehen weder in der Liste noch im Kalender noch in der ICS-Datei.
 */
export async function todosLesen(tx: AppDb, id?: string): Promise<InhaltEintrag[]> {
  return todosAbfragen(tx, id === undefined ? isNull(todo.tag) : eq(todo.id, id));
}

/** Ticket 359: die Tages-Todos ab `heute` und die grauen davor, nach `aufraeumen`. */
async function tagesTodosLesen(tx: AppDb, heute: string): Promise<TagesTodos> {
  return {
    heute: await todosAbfragen(tx, gte(todo.tag, heute)),
    grau: await todosAbfragen(tx, and(isNotNull(todo.tag), lt(todo.tag, heute), ne(todo.zustand, "erledigt"))),
  };
}

async function todosAbfragen(tx: AppDb, bedingung: SQL | undefined): Promise<InhaltEintrag[]> {
  const zeilen = await tx
    .select({
      id: todo.id,
      titel: todo.titel,
      zustand: todo.zustand,
      todoPrioritaet: todo.todoPrioritaet,
      faellig: todo.faellig,
      // Postgres liefert hh:mm:ss, die API zeigt hh:mm.
      uhrzeit: sql<string | null>`to_char(${todo.uhrzeit}, 'HH24:MI')`,
      anfang: todo.anfang,
      anfangUhrzeit: sql<string | null>`to_char(${todo.anfangUhrzeit}, 'HH24:MI')`,
      ende: todo.ende,
      endeUhrzeit: sql<string | null>`to_char(${todo.endeUhrzeit}, 'HH24:MI')`,
      themaId: todo.themaId,
      ordnerId: todo.ordnerId,
      themaName: thema.name,
      ordnerName: ordner.name,
      tag: todo.tag,
      zurueckholungen: todo.zurueckholungen,
    })
    .from(todo)
    .leftJoin(thema, eq(thema.id, todo.themaId))
    .leftJoin(ordner, eq(ordner.id, todo.ordnerId))
    .where(bedingung)
    .orderBy(asc(todo.angelegtAm), asc(todo.id));
  return zeilen.map((z) => ({
    id: z.id,
    titel: z.titel,
    text: "",
    ort: z.themaName ?? z.ordnerName ?? "",
    themaId: z.themaId,
    sessionId: null,
    todo: {
      zustand: z.zustand,
      todoPrioritaet: z.todoPrioritaet,
      faellig: z.faellig,
      uhrzeit: z.uhrzeit,
      anfang: z.anfang,
      anfangUhrzeit: z.anfangUhrzeit,
      ende: z.ende,
      endeUhrzeit: z.endeUhrzeit,
      ordnerId: z.ordnerId,
      ...(z.tag === null ? {} : { tagesTodo: { zurueckholungen: z.zurueckholungen } }),
    },
  }));
}

/**
 * Wege für Todos unter /api (Ticket 108): anlegen, ändern, in den Papierkorb legen. Gelesen wird über
 * GET /api/inhalte/todos. Row-Level Security lässt nur Todos der Person durch; ein Thema oder Ordner einer anderen
 * Person scheitert am Fremdschlüssel mit person_id und gibt 404.
 */
export function todosRouten(db: Datenbank, uhr: Tagesuhr, guenstig: Gateway) {
  const routen = new Hono<Angemeldet>();

  routen.post("/todos", async (c) => {
    const eingabe = await eingabeLesen(c, todoAnlegenSchema);
    const { personId } = c.var;
    const neu = await ohneFremdenOrt(() =>
      alsPerson(db, personId, async (tx) => {
        const { nurHeute, ...felder } = eingabe;
        const tag = nurHeute ? await aufraeumen(tx, personId, uhr) : null;
        const [zeile] = await tx
          .insert(todo)
          .values({ personId, ...felder, tag })
          .returning({ id: todo.id });
        if (!zeile) throw new Error("Todo nicht gespeichert");
        return (await todosLesen(tx, zeile.id))[0];
      }),
    );
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<InhaltEintrag>(neu, 201);
  });

  routen.patch("/todos/:id", async (c) => {
    const id = idPflicht(c);
    const { ordnerId, themaId, faellig, anfang, ende, ...rest } = await eingabeLesen(c, todoAendernSchema);
    const ortGenannt = ordnerId !== undefined || themaId !== undefined;
    const geaendert = await ohneFremdenOrt(() =>
      alsPerson(db, c.var.personId, async (tx) => {
        // Drizzle lässt Felder mit undefined weg. So ändert sich nur, was die Anfrage nennt. Eine Uhrzeit ohne Datum
        // weist die Datenbank ab (todo_uhrzeit_nur_mit_datum), ebenso ein Ende ohne Anfang.
        // Ohne Fälligkeit fällt ihre Uhrzeit weg, ohne Anfang die ganze eingeplante Zeit (Ticket 461).
        const zeilen = await tx
          .update(todo)
          .set({
            ...rest,
            faellig,
            anfang,
            ende,
            ...(faellig === null ? { uhrzeit: null } : {}),
            ...(ende === null ? { endeUhrzeit: null } : {}),
            ...(anfang === null ? { anfangUhrzeit: null, ende: null, endeUhrzeit: null } : {}),
            ...(ortGenannt ? { ordnerId: ordnerId ?? null, themaId: themaId ?? null } : {}),
          })
          .where(eq(todo.id, id))
          .returning({ id: todo.id });
        const neu = zeilen.length === 0 ? undefined : (await todosLesen(tx, id))[0];
        // Die Uhrzeiten vergleicht der Code, sobald die Anfrage eine Zeit nennt. Der Fehler nimmt die Änderung zurück.
        const zeitGenannt = [faellig, anfang, ende, rest.uhrzeit, rest.anfangUhrzeit, rest.endeUhrzeit].some((w) => w !== undefined);
        if (zeitGenannt && neu?.todo && todoZeitFehler(neu.todo) !== null) throw new ZeitenUngueltig();
        return neu;
      }).catch((fehler: unknown) => {
        if (fehler instanceof ZeitenUngueltig || istPruefFehler(fehler)) return "ungueltig" as const;
        throw fehler;
      }),
    );
    if (geaendert === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<InhaltEintrag>(geaendert);
  });

  // Legt in den Papierkorb (02-datenmodell.md, "Papierkorb"). Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  routen.delete("/todos/:id", (c) => loeschenAntwort(c, db, "todo"));

  // Ticket 359: Tages-Todos, siehe src/server/tages-todos.ts.
  routen.get("/tages-todos", async (c) => {
    const { personId } = c.var;
    return c.json<TagesTodos>(await alsPerson(db, personId, async (tx) => tagesTodosLesen(tx, await aufraeumen(tx, personId, uhr))));
  });

  // Die Oberfläche meldet, dass Turned seit einer Minute offen ist.
  routen.post("/tages-todos/geoeffnet", async (c) => {
    const { personId } = c.var;
    await alsPerson(db, personId, (tx) => geoeffnet(tx, personId, uhr));
    return c.body(null, 204);
  });

  routen.post("/tages-todos/zurueckholen", async (c) => {
    const eingabe = await eingabeLesen(c, zurueckholenSchema);
    const { personId } = c.var;
    const stand = await alsPerson(db, personId, async (tx) => {
      await zurueckholen(tx, personId, uhr, eingabe.ids);
      return tagesTodosLesen(tx, await aufraeumen(tx, personId, uhr));
    });
    return c.json<TagesTodos>(stand);
  });

  // Ticket 360: Aufteilen in mindestens zwei kleinere Tages-Todos, siehe `aufteilen`.
  routen.post("/tages-todos/:id/aufteilen", async (c) => {
    const id = idPflicht(c);
    const eingabe = await eingabeLesen(c, aufteilenSchema);
    const { personId } = c.var;
    const stand = await alsPerson(db, personId, async (tx) => {
      if (!(await aufteilen(tx, personId, uhr, id, eingabe.schritte))) return null;
      return tagesTodosLesen(tx, await aufraeumen(tx, personId, uhr));
    });
    if (!stand) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<TagesTodos>(stand);
  });

  // Ticket 360: "Turny schlägt Schritte vor", mit dem günstigen Modell. Gespeichert wird erst beim Aufteilen.
  routen.post("/tages-todos/:id/schritte-vorschlagen", async (c) => {
    const id = idPflicht(c);
    const { personId } = c.var;
    const [alt] = await alsPerson(db, personId, (tx) => todosAbfragen(tx, and(eq(todo.id, id), isNotNull(todo.tag))));
    if (!alt) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    try {
      return c.json<SchritteVorschlag>(await guenstig.geformt(schritteAuftrag(personId, alt.titel, alt.ort), schritteVorschlagSchema));
    } catch (fehler) {
      const { code, status, grund } = modellFehler(fehler);
      return c.json<Fehler>({ code, grund }, status);
    }
  });

  return routen;
}

/** Nennt `arbeit` einen Ordner oder ein Thema, das es für die Person nicht gibt, kommt undefined statt des Fehlers. */
async function ohneFremdenOrt<T>(arbeit: () => Promise<T>): Promise<T | undefined> {
  try {
    return await arbeit();
  } catch (fehler) {
    if (istFremdschluesselFehler(fehler)) return undefined;
    throw fehler;
  }
}

/** Postgres meldet eine verletzte CHECK-Regel mit Code 23514. Drizzle verpackt den Fehler von pg in `cause`. */
function istPruefFehler(fehler: unknown): boolean {
  const code = (f: unknown) => typeof f === "object" && f !== null && "code" in f && f.code === "23514";
  return code(fehler) || (typeof fehler === "object" && fehler !== null && "cause" in fehler && code(fehler.cause));
}
