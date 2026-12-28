import { Hono } from "hono";
import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { alsPerson, type AppDb, type Datenbank } from "./db/client";
import { aenderung, diagramm, mitschrift, nachricht, person, session } from "./db/schema";
import { alleEintraegeLesen } from "./mitschrift";
import { type Angemeldet, eingabeLesen, idPflicht } from "./http";
import { ausPapierkorbHolen, inPapierkorbLegen, loeschenAntwort } from "./papierkorb";
import { antwortZerlegen } from "../shared/antwort";
import { istSvgDiagramm, svgSuchtext, svgTexte } from "../shared/svg-diagramm";
import { uebersetzen } from "../shared/woerterbuch";
import { diagrammAendernSchema, notizAnlegenSchema, type Diagramm, type Fehler, type InhaltEintrag, type Sprache } from "../shared/schemas";

/** Vorlage für "Eigenes Diagramm", wie im Mockup. */
export const DIAGRAMM_VORLAGE = "flowchart LR\n  A[Begriff] --> B[Begriff]";

/**
 * Diagramme unter Inhalte (Ticket 152, Mockup-Seite "Visualisierungen"). "Eigenes Diagramm" legt eines mit Vorlage an,
 * "Speichern" unter einer Antwort von Turny (Ticket 104) legt jedes Diagramm der Antwort ab. Row-Level Security lässt
 * nur Zeilen der Person durch.
 */
export function diagrammeRouten(db: Datenbank) {
  const routen = new Hono<Angemeldet>();

  routen.post("/diagramme", async (c) => {
    const { personId } = c.var;
    const [neu] = await alsPerson(db, personId, (tx) =>
      tx.insert(diagramm).values({ personId, mermaid: DIAGRAMM_VORLAGE }).returning({ id: diagramm.id }),
    );
    const gelesen = neu && (await alsPerson(db, personId, (tx) => diagrammeLesen(tx, [neu.id])));
    if (!gelesen?.[0]) throw new Error("Diagramm nicht gespeichert");
    return c.json<Diagramm>(gelesen[0], 201);
  });

  // "Speichern" unter einer Antwort mit Diagramm: ein Diagramm pro Codeblock, in der Reihenfolge der Antwort.
  routen.post("/diagramme/aus-antwort", async (c) => {
    const { nachrichtId } = await eingabeLesen(c, notizAnlegenSchema.required());
    const { personId } = c.var;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      // Ticket 99: Nahm die Person das Speichern zurück, liegen die Diagramme im Papierkorb. Ein neues Speichern holt sie zurück.
      await ausPapierkorbHolen(tx, "diagramm", eq(diagramm.herkunftNachrichtId, nachrichtId));
      const vorhanden = await tx.select({ id: diagramm.id }).from(diagramm).where(eq(diagramm.herkunftNachrichtId, nachrichtId));
      if (vorhanden.length > 0) return { neu: false, diagramme: await diagrammeLesen(tx, vorhanden.map((d) => d.id)) };
      const antwort = await chatDiagramme(tx, personId, nachrichtId);
      if (!antwort) return "nicht_gefunden" as const;
      if (antwort.length === 0) return "ungueltige_eingabe" as const;
      const neu = await tx
        .insert(diagramm)
        .values(antwort.map((d) => ({ personId, titel: d.titel, mermaid: d.mermaid, herkunftNachrichtId: nachrichtId, herkunftStelle: d.stelle })))
        .returning({ id: diagramm.id });
      return { neu: true, diagramme: await diagrammeLesen(tx, neu.map((d) => d.id)) };
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "ungueltige_eingabe") return c.json<Fehler>({ code: ergebnis }, 400);
    return c.json<Diagramm[]>(ergebnis.diagramme, ergebnis.neu ? 201 : 200);
  });

  // Ticket 157: Der zweite Klick auf "Speichern" unter einer Antwort mit Diagramm nimmt es zurück und legt alle
  // Diagramme, die aus der Antwort stammen, in den Papierkorb (Ticket 99). Hat die Person eines seither geändert, gibt es
  // 409 `geaendert`; mit `?bestaetigt=1` hat sie die Warnung bestätigt.
  routen.delete("/diagramme/aus-antwort/:id", async (c) => {
    const nachrichtId = idPflicht(c);
    const bestaetigt = c.req.query("bestaetigt") === "1";
    const { personId } = c.var;
    const ergebnis = await alsPerson(db, personId, async (tx) => {
      const vorhanden = await tx
        .select({ id: diagramm.id, titel: diagramm.titel, mermaid: diagramm.mermaid, stelle: diagramm.herkunftStelle })
        .from(diagramm)
        .where(eq(diagramm.herkunftNachrichtId, nachrichtId))
        .orderBy(diagramm.herkunftStelle)
        .for("update");
      if (vorhanden.length === 0) return "nicht_gefunden" as const;
      if (!bestaetigt) {
        // Geändert heisst: Titel oder Code weichen von dem ab, was "Speichern" aus der Antwort gemacht hat.
        const frisch = (await chatDiagramme(tx, personId, nachrichtId)) ?? [];
        const gleich =
          frisch.length === vorhanden.length &&
          frisch.every((f, i) => f.stelle === vorhanden[i]?.stelle && f.titel === vorhanden[i].titel && f.mermaid === vorhanden[i].mermaid);
        if (!gleich) return "geaendert" as const;
      }
      for (const d of vorhanden) await inPapierkorbLegen(tx, "diagramm", d.id);
      return "geloescht" as const;
    });
    if (ergebnis === "nicht_gefunden") return c.json<Fehler>({ code: ergebnis }, 404);
    if (ergebnis === "geaendert") return c.json<Fehler>({ code: ergebnis }, 409);
    return c.body(null, 204);
  });

  // Ticket 99: Löschen legt das Diagramm in den Papierkorb.
  routen.delete("/diagramme/:id", (c) => loeschenAntwort(c, db, "diagramm"));

  routen.get("/diagramme/:id", async (c) => {
    const id = idPflicht(c);
    const [gefunden] = await alsPerson(db, c.var.personId, (tx) => diagrammeLesen(tx, [id]));
    if (!gefunden) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Diagramm>(gefunden);
  });

  // Speichert Titel, Code oder beides. Die Oberfläche ruft das ohne eigenen Knopf auf, kurz nach jeder Änderung.
  routen.patch("/diagramme/:id", async (c) => {
    const id = idPflicht(c);
    const { titel, mermaid } = await eingabeLesen(c, diagrammAendernSchema);
    const geaendert = await alsPerson(db, c.var.personId, async (tx) => {
      // Ticket 602: Ein SVG von Turny hat keinen Code-Editor, nur sein Titel ändert sich.
      const [alt] = await tx.select({ mermaid: diagramm.mermaid }).from(diagramm).where(eq(diagramm.id, id));
      if (alt && mermaid !== undefined && istSvgDiagramm(alt.mermaid)) return "svg" as const;
      const zeilen = await tx
        .update(diagramm)
        .set({ titel, mermaid, geaendertAm: sql`now()` })
        .where(eq(diagramm.id, id))
        .returning({ id: diagramm.id });
      return zeilen.length > 0 ? diagrammeLesen(tx, [id]) : [];
    });
    if (geaendert === "svg") return c.json<Fehler>({ code: "ungueltige_eingabe" }, 400);
    if (!geaendert[0]) return c.json<Fehler>({ code: "nicht_gefunden" }, 404);
    return c.json<Diagramm>(geaendert[0]);
  });

  return routen;
}

/** Die Diagramme mit den Ids, mit Herkunft, in der Reihenfolge der Antwort. */
async function diagrammeLesen(tx: AppDb, ids: string[]): Promise<Diagramm[]> {
  if (ids.length === 0) return [];
  const zeilen = await tx
    .select({ d: diagramm, sessionId: session.id, session: session.name })
    .from(diagramm)
    .leftJoin(nachricht, eq(nachricht.id, diagramm.herkunftNachrichtId))
    .leftJoin(session, eq(session.id, nachricht.sessionId))
    .where(inArray(diagramm.id, ids))
    .orderBy(diagramm.herkunftStelle, diagramm.angelegtAm);
  return zeilen.map(({ d, sessionId, session: name }) => ({
    id: d.id,
    titel: d.titel,
    mermaid: d.mermaid,
    herkunft: d.herkunftNachrichtId && sessionId ? { sessionId, session: name ?? "", nachrichtId: d.herkunftNachrichtId } : null,
  }));
}

/**
 * Die Diagramme einer Antwort von Turny mit dem Titel, den "Speichern" ihnen gibt: die Bitte davor ohne "Visualisiere
 * als", wie im Mockup, sonst der Titel im SVG (Ticket 602), sonst "Diagramm aus dem Chat". Ab dem zweiten Diagramm der Antwort mit Nummer. null, wenn es
 * die Antwort für die Person nicht gibt.
 */
async function chatDiagramme(
  tx: AppDb,
  personId: string,
  nachrichtId: string,
): Promise<{ titel: string; mermaid: string; stelle: number }[] | null> {
  const [n] = await tx
    .select({ text: nachricht.text, nr: nachricht.nr, sessionId: nachricht.sessionId })
    .from(nachricht)
    .where(and(eq(nachricht.id, nachrichtId), eq(nachricht.rolle, "turny")));
  if (!n) return null;
  const [bitte] = n.sessionId
    ? await tx
        .select({ text: nachricht.text })
        .from(nachricht)
        .where(and(eq(nachricht.sessionId, n.sessionId), eq(nachricht.rolle, "person"), lt(nachricht.nr, n.nr)))
        .orderBy(desc(nachricht.nr))
        .limit(1)
    : [];
  const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
  return diagrammeDerAntwort(n.text, bitte?.text ?? null, p?.sprache ?? "de");
}

/** Siehe `chatDiagramme`, ohne Datenbank. */
function diagrammeDerAntwort(text: string, bitte: string | null, sprache: Sprache) {
  const gebeten = bitte && /^(Visualisiere als|Visualisiere:|Visualise as|Visualise:)\s+(.+)$/s.exec(bitte.trim())?.[2]?.trim();
  const diagramme = antwortZerlegen(text).diagramme ?? [];
  const [erstes = ""] = diagramme;
  const titel = gebeten || (istSvgDiagramm(erstes) ? svgTexte(erstes).titel : "") || uebersetzen(sprache, "diagramm.aus_chat");
  return diagramme.map((mermaid, stelle) => ({
    titel: stelle === 0 ? titel : `${titel} (${String(stelle + 1)})`,
    mermaid,
    stelle,
  }));
}

/** Die Diagramme in Markdown, Mermaid oder SVG, jeder mit der Überschrift "### " davor als Titel. */
function diagrammeImMarkdown(markdown: string): { titel: string; mermaid: string }[] {
  const gefunden: { titel: string; mermaid: string }[] = [];
  let titel = "";
  let code: string[] | null = null;
  for (const zeile of markdown.split("\n")) {
    if (code) {
      if (zeile.trim() === "```") {
        gefunden.push({ titel, mermaid: code.join("\n").trim() });
        code = null;
      } else code.push(zeile);
    } else if (/^```(?:mermaid|svg)\s*$/.test(zeile.trim())) code = [];
    else {
      const ueberschrift = /^###\s+(.+)$/.exec(zeile)?.[1];
      if (ueberschrift) titel = ueberschrift.trim();
    }
  }
  return gefunden;
}

/**
 * Inhalte, Diagramme (Ticket 152) wie die Mockup-Seite "Visualisierungen": zuerst die gespeicherten, neueste zuerst,
 * dann die Diagramme in Mitschriften, dann die ungespeicherten aus dem Chat. Text ist der Mermaid-Code, bei einem SVG
 * sein lesbarer Text: So sucht die Seite über Titel und Inhalt. Ein Diagramm steht "in der Mitschrift", wenn sein Code in der Mitschrift seiner Session steht.
 */
export async function diagrammeFuerInhalte(tx: AppDb, personId: string): Promise<InhaltEintrag[]> {
  const gespeichert = await tx
    .select({ d: diagramm, sessionId: session.id, session: session.name })
    .from(diagramm)
    .leftJoin(nachricht, eq(nachricht.id, diagramm.herkunftNachrichtId))
    .leftJoin(session, eq(session.id, nachricht.sessionId))
    .orderBy(desc(diagramm.angelegtAm), diagramm.herkunftStelle);
  const mitschriften = await tx
    .select({ sessionId: session.id, session: session.name, mitschriftId: mitschrift.id })
    .from(mitschrift)
    .innerJoin(session, eq(session.id, mitschrift.sessionId))
    .orderBy(desc(session.angelegtAm), desc(session.id));
  // Ticket 204: Die Mitschrift steht in einer Notiz, ein Diagramm darin als Block mit Mermaid-Code.
  const inhalte = await alleEintraegeLesen(tx);
  const bloecke = (mitschriftId: string) => inhalte.get(mitschriftId)?.eintraege ?? [];
  const textDerMitschrift = new Map(mitschriften.map((m) => [m.sessionId, bloecke(m.mitschriftId).map((b) => b.inhalt).join("\n")]));
  const blockIds = new Set([...inhalte.values()].flatMap((m) => [...m.blockIds]));
  // Wie der Knopf im Chat: Eine Antwort steht in der Mitschrift, wenn "In die Mitschrift" sie hineinschrieb und das
  // nicht rückgängig ist. Das günstige Modell schreibt sie dabei um, der Code allein genügt darum nicht.
  const eingetragen = new Set(
    (
      await tx
        .select({ nachrichtId: aenderung.nachrichtId, anker: aenderung.anker })
        .from(aenderung)
        .where(and(eq(aenderung.rueckgaengig, false), isNotNull(aenderung.nachrichtId)))
    ).flatMap((a) => (a.anker !== null && blockIds.has(a.anker) ? [a.nachrichtId] : [])),
  );
  const inMitschrift = (sessionId: string | null, code: string, nachrichtId: string | null = null) =>
    (nachrichtId !== null && eingetragen.has(nachrichtId)) || (sessionId ? (textDerMitschrift.get(sessionId) ?? "").includes(code) : false);

  const eintraege: InhaltEintrag[] = gespeichert.map(({ d, sessionId, session: name }) => ({
    id: d.id,
    titel: d.titel,
    text: svgSuchtext(d.mermaid),
    ort: name ?? "",
    themaId: null,
    sessionId,
    diagramm: { quelltext: d.mermaid, herkunft: d.herkunftNachrichtId ? "chat" : "eigen", gespeichert: true, inMitschrift: inMitschrift(sessionId, d.mermaid, d.herkunftNachrichtId), nachrichtId: d.herkunftNachrichtId },
  }));

  for (const m of mitschriften) {
    for (const b of bloecke(m.mitschriftId)) {
      for (const d of diagrammeImMarkdown(b.inhalt)) {
        eintraege.push({
          id: b.id,
          titel: d.titel,
          text: svgSuchtext(d.mermaid),
          ort: m.session,
          themaId: null,
          sessionId: m.sessionId,
          diagramm: { quelltext: d.mermaid, herkunft: "mitschrift", gespeichert: false, inMitschrift: true, nachrichtId: null },
        });
      }
    }
  }

  const gespeicherteAntworten = new Set(gespeichert.flatMap(({ d }) => (d.herkunftNachrichtId ? [d.herkunftNachrichtId] : [])));
  const antworten = await tx
    .select({ id: nachricht.id, text: nachricht.text, nr: nachricht.nr, sessionId: session.id, session: session.name })
    .from(nachricht)
    .innerJoin(session, eq(session.id, nachricht.sessionId))
    .where(and(eq(nachricht.rolle, "turny"), sql`(${nachricht.text} LIKE '%\`\`\`mermaid%' OR ${nachricht.text} LIKE '%\`\`\`svg%')`))
    .orderBy(desc(nachricht.nr));
  const [p] = await tx.select({ sprache: person.sprache }).from(person).where(eq(person.id, personId));
  for (const a of antworten.filter((x) => !gespeicherteAntworten.has(x.id))) {
    const [bitte] = await tx
      .select({ text: nachricht.text })
      .from(nachricht)
      .where(and(eq(nachricht.sessionId, a.sessionId), eq(nachricht.rolle, "person"), lt(nachricht.nr, a.nr)))
      .orderBy(desc(nachricht.nr))
      .limit(1);
    for (const d of diagrammeDerAntwort(a.text, bitte?.text ?? null, p?.sprache ?? "de")) {
      eintraege.push({
        id: a.id,
        titel: d.titel,
        text: svgSuchtext(d.mermaid),
        ort: a.session,
        themaId: null,
        sessionId: a.sessionId,
        diagramm: { quelltext: d.mermaid, herkunft: "chat", gespeichert: false, inMitschrift: inMitschrift(a.sessionId, d.mermaid, a.id), nachrichtId: a.id },
      });
    }
  }
  return eintraege;
}
