import { Hono } from "hono";
import { asc, eq, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { ordner, thema, todo } from "./db/schema";
import { idAusPfad, istFremdschluesselFehler, type Angemeldet } from "./http";
import { loeschenAntwort } from "./papierkorb";
import { todoAendernSchema, todoAnlegenSchema, type Fehler, type InhaltEintrag } from "../shared/schemas";

/**
 * Die Todos, die `tx` sieht, als Einträge unter Inhalte (Ticket 108), mit `id` nur dieses. Älteste zuerst; die Liste
 * ordnet die Oberfläche nach `todosOrdnen`. `ort` ist der Name des Themas oder Ordners.
 */
export async function todosLesen(tx: AppDb, id?: string): Promise<InhaltEintrag[]> {
  const zeilen = await tx
    .select({
      id: todo.id,
      titel: todo.titel,
      zustand: todo.zustand,
      todoPrioritaet: todo.todoPrioritaet,
      faellig: todo.faellig,
      // Postgres liefert hh:mm:ss, die API zeigt hh:mm.
      uhrzeit: sql<string | null>`to_char(${todo.uhrzeit}, 'HH24:MI')`,
      themaId: todo.themaId,
      ordnerId: todo.ordnerId,
      themaName: thema.name,
      ordnerName: ordner.name,
    })
    .from(todo)
    .leftJoin(thema, eq(thema.id, todo.themaId))
    .leftJoin(ordner, eq(ordner.id, todo.ordnerId))
    .where(id === undefined ? undefined : eq(todo.id, id))
    .orderBy(asc(todo.angelegtAm), asc(todo.id));
  return zeilen.map((z) => ({
    id: z.id,
    titel: z.titel,
    text: "",
    ort: z.themaName ?? z.ordnerName ?? "",
    themaId: z.themaId,
    sessionId: null,
    todo: { zustand: z.zustand, todoPrioritaet: z.todoPrioritaet, faellig: z.faellig, uhrzeit: z.uhrzeit, ordnerId: z.ordnerId },
  }));
}

/**
 * Wege für Todos unter /api (Ticket 108): anlegen, ändern, in den Papierkorb legen. Gelesen wird über
 * GET /api/inhalte/todos. Row-Level Security lässt nur Todos der Person durch; ein Thema oder Ordner einer anderen
 * Person scheitert am Fremdschlüssel mit person_id und gibt 404.
 */
export function todosRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.post("/todos", async (c) => {
    const eingabe = todoAnlegenSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { personId } = c.var;
    const neu = await ohneFremdenOrt(() =>
      alsPerson(db, personId, async (tx) => {
        const [zeile] = await tx
          .insert(todo)
          .values({ personId, ...eingabe.data })
          .returning({ id: todo.id });
        if (!zeile) throw new Error("Todo nicht gespeichert");
        return (await todosLesen(tx, zeile.id))[0];
      }),
    );
    if (!neu) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<InhaltEintrag>(neu, 201);
  });

  routen.patch("/todos/:id", async (c) => {
    const id = idAusPfad(c);
    if (!id) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    const eingabe = todoAendernSchema.safeParse(await c.req.json().catch(() => null));
    if (!eingabe.success) return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    const { ordnerId, themaId, faellig, ...rest } = eingabe.data;
    const ortGenannt = ordnerId !== undefined || themaId !== undefined;
    const geaendert = await ohneFremdenOrt(() =>
      alsPerson(db, c.var.personId, async (tx) => {
        // Drizzle lässt Felder mit undefined weg. So ändert sich nur, was die Anfrage nennt. Eine Uhrzeit ohne Datum
        // weist die Datenbank ab (todo_uhrzeit_nur_mit_datum).
        const zeilen = await tx
          .update(todo)
          .set({
            ...rest,
            faellig,
            ...(faellig === null ? { uhrzeit: null } : {}),
            ...(ortGenannt ? { ordnerId: ordnerId ?? null, themaId: themaId ?? null } : {}),
          })
          .where(eq(todo.id, id))
          .returning({ id: todo.id });
        return zeilen.length === 0 ? undefined : (await todosLesen(tx, id))[0];
      }).catch((fehler: unknown) => {
        if (istPruefFehler(fehler)) return "ungueltig" as const;
        throw fehler;
      }),
    );
    if (geaendert === "ungueltig") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (!geaendert) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<InhaltEintrag>(geaendert);
  });

  // Legt in den Papierkorb (02-datenmodell.md, "Papierkorb"). Die Warnung mit Abbrechen zeigt die Oberfläche vorher.
  routen.delete("/todos/:id", (c) => loeschenAntwort(c, db, "todo"));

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
