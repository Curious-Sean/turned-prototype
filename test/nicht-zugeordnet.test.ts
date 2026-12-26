import { afterEach, describe, expect, test } from "vitest";
import {
  dokumentSchema,
  fehlerSchema,
  lernzielListeSchema,
  markierungSchema,
  sessionKurzSchema,
  sessionSchema,
  type SessionStarten,
} from "../src/shared/schemas";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Material ohne Thema, Ticket 68. Siehe 02-datenmodell.md, "Ordnung": Ein Dokument gehört zu einem Thema oder zu einer
// Session ohne Thema. Ordnet die Person die Session später einem Thema zu, gehen deren Dokumente in dieses Thema über.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const NOTIZEN = { name: "notizen.txt", daten: "Das EKG misst die elektrische Aktivität des Herzens." };

function starten(umgebung: Umgebung, cookie: string, eingabe: SessionStarten): Promise<Response> {
  return umgebung.anfrage("/api/sessions", { cookie, body: eingabe });
}

/** Die Dokumente unter "Nicht zugeordnet", wie Seitenleiste und "Neue Session" bei Thema "Keine" sie zeigen. */
async function nichtZugeordnetLesen(umgebung: Umgebung, cookie: string) {
  const antwort = await umgebung.anfrage("/api/dokumente", { cookie });
  expect(antwort.status).toBe(200);
  return dokumentSchema.array().parse(await antwort.json());
}

describe("Hochladen ohne Thema", () => {
  test("das Dokument steht zur Wahl und gehört nach dem Start der Session ohne Thema", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");

    const upload = await hochladen(u, cookie, null, NOTIZEN);
    expect(upload.status).toBe(201);
    const dokument = dokumentSchema.parse(await upload.json());
    expect(dokument).toMatchObject({ themaId: null, sessionId: null, dateiname: "notizen.txt" });
    expect((await nichtZugeordnetLesen(u, cookie)).map((d) => d.id)).toEqual([dokument.id]);

    const start = await starten(u, cookie, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] });
    expect(start.status).toBe(201);
    const session = sessionSchema.parse(await start.json());

    expect(session.dokumentIds).toEqual([dokument.id]);
    expect(await nichtZugeordnetLesen(u, cookie)).toEqual([]);
    const gelesen = await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie });
    expect(gelesen.status).toBe(200);
    expect(dokumentSchema.parse((await gelesen.json() as { dokument: unknown }).dokument)).toMatchObject({
      themaId: null,
      sessionId: session.id,
    });
  });
});

describe("Zugriff", () => {
  test("eine andere Person sieht das Dokument einer Session ohne Thema nicht, weder Inhalt, Datei noch Markierungen", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const dokument = dokumentSchema.parse(await (await hochladen(u, lena, null, NOTIZEN)).json());
    const session = sessionSchema.parse(
      await (await starten(u, lena, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] })).json(),
    );

    expect((await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie: max })).status).toBe(404);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/datei`, { cookie: max })).status).toBe(404);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/markierungen`, { cookie: max })).status).toBe(404);
    expect((await u.anfrage(`/api/sessions/${session.id}`, { cookie: max })).status).toBe(404);
    expect(await nichtZugeordnetLesen(u, max)).toEqual([]);
    const fremdeWahl = await starten(u, max, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] });
    expect(fremdeWahl.status).toBe(400);
  });

  test("ein nicht zugeordnetes Dokument sieht nur die Person, die es hochgeladen hat", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const dokument = dokumentSchema.parse(await (await hochladen(u, lena, null, NOTIZEN)).json());

    expect(await nichtZugeordnetLesen(u, max)).toEqual([]);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie: max })).status).toBe(404);
    expect((await starten(u, max, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] })).status).toBe(400);
    expect((await nichtZugeordnetLesen(u, lena)).map((d) => d.id)).toEqual([dokument.id]);
  });
});

const SKRIPT = { name: "skript.pdf", daten: pdfBauen([{ zeilen: ["Herzinsuffizienz"] }, { zeilen: ["Therapie"] }]) };

const MARKIERUNG = {
  seite: 2,
  rechtecke: [{ left: 72, top: 90.5, width: 48.25, height: 12 }],
  text: "Therapie",
  notiz: "Prüfungsrelevant",
  farbe: "gruen",
};

/** Lädt `datei` ohne Thema hoch, startet damit eine Session ohne Thema und markiert Seite 2 mit Notiz. */
async function sessionMitMarkierung(umgebung: Umgebung, cookie: string, datei = SKRIPT) {
  const dokument = dokumentSchema.parse(await (await hochladen(umgebung, cookie, null, datei)).json());
  const session = sessionSchema.parse(
    await (await starten(umgebung, cookie, { themaId: null, schwerpunkt: "Herz", dokumentIds: [dokument.id] })).json(),
  );
  const markiert = await umgebung.anfrage(`/api/dokumente/${dokument.id}/markierungen`, { cookie, body: MARKIERUNG });
  expect(markiert.status).toBe(201);
  return { dokument, session };
}

function zuordnen(umgebung: Umgebung, cookie: string, sessionId: string, themaId: string): Promise<Response> {
  return umgebung.anfrage(`/api/sessions/${sessionId}`, { cookie, methode: "PATCH", body: { themaId } });
}

async function themenDokumente(umgebung: Umgebung, cookie: string, themaId: string) {
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/dokumente`, { cookie });
  expect(antwort.status).toBe(200);
  return dokumentSchema.array().parse(await antwort.json());
}

async function markierungenLesen(umgebung: Umgebung, cookie: string, dokumentId: string) {
  const antwort = await umgebung.anfrage(`/api/dokumente/${dokumentId}/markierungen`, { cookie });
  expect(antwort.status).toBe(200);
  return markierungSchema.array().parse(await antwort.json());
}

describe("Session einem Thema zuordnen", () => {
  test("die Dokumente der Session liegen danach im Thema, mit Markierungen und Notizen", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { dokument, session } = await sessionMitMarkierung(u, cookie);
    const themaId = await themaAnlegen(u, cookie, "Herz");

    const antwort = await zuordnen(u, cookie, session.id, themaId);

    expect(antwort.status).toBe(200);
    expect(sessionSchema.parse(await antwort.json())).toMatchObject({ themaId, dokumentIds: [dokument.id] });
    expect(await themenDokumente(u, cookie, themaId)).toEqual([
      expect.objectContaining({ id: dokument.id, themaId, sessionId: null, dateiname: "skript.pdf" }),
    ]);
    expect(await markierungenLesen(u, cookie, dokument.id)).toEqual([
      expect.objectContaining({ seite: 2, text: "Therapie", notiz: "Prüfungsrelevant", farbe: "gruen" }),
    ]);
  });

  test("eine Session mit Thema lässt sich nicht umhängen, eine fremde nicht zuordnen", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const { session } = await sessionMitMarkierung(u, lena);
    const herz = await themaAnlegen(u, lena, "Herz");
    const niere = await themaAnlegen(u, lena, "Niere");
    const fremdes = await themaAnlegen(u, max, "Fremd");

    expect((await zuordnen(u, max, session.id, fremdes)).status).toBe(404);
    expect((await zuordnen(u, lena, session.id, fremdes)).status).toBe(404);
    expect((await zuordnen(u, lena, session.id, herz)).status).toBe(200);
    expect((await zuordnen(u, lena, session.id, niere)).status).toBe(409);
  });

  test("liegt dieselbe Datei schon im Thema, bleiben beide Dokumente, jede Markierung bei ihrem", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const imThema = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, SKRIPT)).json());
    const imThemaMarkiert = await u.anfrage(`/api/dokumente/${imThema.id}/markierungen`, {
      cookie,
      body: { ...MARKIERUNG, seite: 1, text: "Herzinsuffizienz", notiz: "Aus dem Thema", farbe: "blau" },
    });
    expect(imThemaMarkiert.status).toBe(201);
    const { dokument: ausSession, session } = await sessionMitMarkierung(u, cookie, { ...SKRIPT, name: "kopie.pdf" });

    const antwort = await zuordnen(u, cookie, session.id, themaId);

    expect(antwort.status).toBe(200);
    expect(sessionSchema.parse(await antwort.json()).dokumentIds).toEqual([ausSession.id]);
    expect((await themenDokumente(u, cookie, themaId)).map((d) => [d.id, d.dateiname])).toEqual([
      [imThema.id, "skript.pdf"],
      [ausSession.id, "kopie.pdf"],
    ]);
    expect((await markierungenLesen(u, cookie, imThema.id)).map((m) => m.notiz)).toEqual(["Aus dem Thema"]);
    expect((await markierungenLesen(u, cookie, ausSession.id)).map((m) => m.notiz)).toEqual(["Prüfungsrelevant"]);
  });
});


// "Nicht zugeordnet", Ticket 81. Siehe 02-datenmodell.md, "Ordnung": Ein Dokument, das bei Thema "Keine" hochgeladen ist und
// keiner gestarteten Session gehört, liegt unter "Nicht zugeordnet". Die Person kann es löschen, einem Thema oder einer
// offenen Session hinzufügen.

function loeschen(umgebung: Umgebung, cookie: string, dokumentId: string): Promise<Response> {
  return umgebung.anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "DELETE" });
}

describe("Nicht zugeordnetes Dokument löschen", () => {
  test("es verschwindet mit Seiten, Datei und Markierungen in den Papierkorb (Ticket 189)", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json());
    const markiert = await u.anfrage(`/api/dokumente/${dokument.id}/markierungen`, { cookie, body: MARKIERUNG });
    expect(markiert.status).toBe(201);

    const antwort = await loeschen(u, cookie, dokument.id);

    expect(antwort.status).toBe(204);
    expect(await nichtZugeordnetLesen(u, cookie)).toEqual([]);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie })).status).toBe(404);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/datei`, { cookie })).status).toBe(404);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/markierungen`, { cookie })).status).toBe(404);
  });

  test("eine andere Person löscht es nicht, und es bleibt für die eigene Person ganz", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const dokument = dokumentSchema.parse(await (await hochladen(u, lena, null, SKRIPT)).json());
    const lenaId = u.auftraege.at(-1)?.personId ?? "";

    expect((await loeschen(u, max, dokument.id)).status).toBe(404);

    expect((await nichtZugeordnetLesen(u, lena)).map((d) => d.id)).toEqual([dokument.id]);
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/datei`, { cookie: lena })).status).toBe(200);
    expect(await u.ablage.lesen(lenaId, dokument.id)).toEqual(SKRIPT.daten);
  });
});

function einordnen(
  umgebung: Umgebung,
  cookie: string,
  dokumentId: string,
  ziel: { themaId: string } | { sessionId: string },
): Promise<Response> {
  return umgebung.anfrage(`/api/dokumente/${dokumentId}`, { cookie, methode: "PATCH", body: ziel });
}

describe("Nicht zugeordnetes Dokument einem Thema hinzufügen", () => {
  test("das Dokument liegt danach im Thema, mit seinen Markierungen, und nicht mehr unter Nicht zugeordnet", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herz");
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, SKRIPT)).json());
    expect((await u.anfrage(`/api/dokumente/${dokument.id}/markierungen`, { cookie, body: MARKIERUNG })).status).toBe(201);

    const antwort = await einordnen(u, cookie, dokument.id, { themaId });

    expect(antwort.status).toBe(200);
    expect(dokumentSchema.parse(await antwort.json())).toMatchObject({ id: dokument.id, themaId, sessionId: null });
    expect(await nichtZugeordnetLesen(u, cookie)).toEqual([]);
    expect((await themenDokumente(u, cookie, themaId)).map((d) => d.id)).toEqual([dokument.id]);
    expect((await markierungenLesen(u, cookie, dokument.id)).map((m) => m.notiz)).toEqual(["Prüfungsrelevant"]);
  });

  test("nicht in ein fremdes Thema, nicht das Dokument einer anderen Person, nicht zweimal", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const herz = await themaAnlegen(u, lena, "Herz");
    const fremdes = await themaAnlegen(u, max, "Fremd");
    const dokument = dokumentSchema.parse(await (await hochladen(u, lena, null, SKRIPT)).json());

    expect((await einordnen(u, lena, dokument.id, { themaId: fremdes })).status).toBe(404);
    expect((await einordnen(u, max, dokument.id, { themaId: fremdes })).status).toBe(404);
    expect((await nichtZugeordnetLesen(u, lena)).map((d) => d.id)).toEqual([dokument.id]);
    expect((await einordnen(u, lena, dokument.id, { themaId: herz })).status).toBe(200);
    expect((await einordnen(u, lena, dokument.id, { themaId: herz })).status).toBe(404);
  });
});

/** Startet eine Session mit Thema "Herz" und einem Lernziel, mit `dokumentIds` aus dem Thema. */
async function sessionMitThema(umgebung: Umgebung, cookie: string, dokumente: { name: string; daten: string | Uint8Array }[] = []) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herz");
  const ziele = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
  });
  const [ziel] = lernzielListeSchema.parse(await ziele.json());
  const dokumentIds: string[] = [];
  for (const datei of dokumente) {
    dokumentIds.push(dokumentSchema.parse(await (await hochladen(umgebung, cookie, themaId, datei)).json()).id);
  }
  const start = await starten(umgebung, cookie, { themaId, lernzielIds: [ziel?.id ?? ""], dokumentIds });
  expect(start.status).toBe(201);
  return { themaId, session: sessionSchema.parse(await start.json()) };
}

async function sessionLesen(umgebung: Umgebung, cookie: string, sessionId: string) {
  const antwort = await umgebung.anfrage(`/api/sessions/${sessionId}`, { cookie });
  expect(antwort.status).toBe(200);
  return sessionSchema.parse(await antwort.json());
}

const pdfMitSeiten = (name: string, n: number) => ({
  name,
  daten: pdfBauen(Array.from({ length: n }, () => ({ zeilen: ["Herz und Kreislauf, Text der Seite"] }))),
});

describe("Nicht zugeordnetes Dokument einer offenen Session hinzufügen", () => {
  test("bei einer Session ohne Thema gehört das Dokument danach ihr", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { dokument: erstes, session } = await sessionMitMarkierung(u, cookie);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, NOTIZEN)).json());

    const antwort = await einordnen(u, cookie, dokument.id, { sessionId: session.id });

    expect(antwort.status).toBe(200);
    expect(dokumentSchema.parse(await antwort.json())).toMatchObject({ themaId: null, sessionId: session.id });
    expect((await sessionLesen(u, cookie, session.id)).dokumentIds.toSorted()).toEqual([erstes.id, dokument.id].toSorted());
    expect(await nichtZugeordnetLesen(u, cookie)).toEqual([]);
  });

  test("bei einer Session mit Thema liegt das Dokument zugleich im Thema", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { themaId, session } = await sessionMitThema(u, cookie);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, NOTIZEN)).json());

    const antwort = await einordnen(u, cookie, dokument.id, { sessionId: session.id });

    expect(antwort.status).toBe(200);
    expect(dokumentSchema.parse(await antwort.json())).toMatchObject({ themaId, sessionId: null });
    expect((await sessionLesen(u, cookie, session.id)).dokumentIds).toEqual([dokument.id]);
    expect((await themenDokumente(u, cookie, themaId)).map((d) => d.id)).toEqual([dokument.id]);
    expect(await nichtZugeordnetLesen(u, cookie)).toEqual([]);
  });

  test("über 200 Seiten zusammen mit dem Material der Session geht nicht, das Dokument bleibt unter Nicht zugeordnet", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { session } = await sessionMitThema(u, cookie, [pdfMitSeiten("skript.pdf", 150)]);
    const zuViel = dokumentSchema.parse(await (await hochladen(u, cookie, null, pdfMitSeiten("folien.pdf", 51))).json());
    const passt = dokumentSchema.parse(await (await hochladen(u, cookie, null, pdfMitSeiten("anhang.pdf", 50))).json());

    const antwort = await einordnen(u, cookie, zuViel.id, { sessionId: session.id });

    expect(antwort.status).toBe(422);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("zu_viele_seiten");
    expect((await nichtZugeordnetLesen(u, cookie)).map((d) => d.id)).toEqual([zuViel.id, passt.id]);
    expect((await sessionLesen(u, cookie, session.id)).dokumentIds).toHaveLength(1);
    expect((await einordnen(u, cookie, passt.id, { sessionId: session.id })).status).toBe(200);
  });

  test("nicht in eine abgeschlossene Session und nicht, solange das Dokument eingelesen wird", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const { session } = await sessionMitThema(u, cookie);
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, NOTIZEN)).json());

    await u.alsVerwaltung(`UPDATE dokument SET status = 'wird_eingelesen' WHERE id = '${dokument.id}'`);
    const eingelesen = await einordnen(u, cookie, dokument.id, { sessionId: session.id });
    expect(eingelesen.status).toBe(409);
    expect(fehlerSchema.parse(await eingelesen.json()).code).toBe("material_wird_eingelesen");

    await u.alsVerwaltung(`UPDATE dokument SET status = 'bereit' WHERE id = '${dokument.id}'`);
    await u.alsVerwaltung(`UPDATE session SET status = 'abgeschlossen' WHERE id = '${session.id}'`);
    const abgeschlossen = await einordnen(u, cookie, dokument.id, { sessionId: session.id });
    expect(abgeschlossen.status).toBe(409);
    expect(fehlerSchema.parse(await abgeschlossen.json()).code).toBe("bereits_erledigt");
    expect((await nichtZugeordnetLesen(u, cookie)).map((d) => d.id)).toEqual([dokument.id]);
  });

  test("nicht in die Session einer anderen Person, und eine andere Person gibt das Dokument keiner Session", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const { session: fremde } = await sessionMitThema(u, max);
    const { session: eigene } = await sessionMitThema(u, lena);
    const dokument = dokumentSchema.parse(await (await hochladen(u, lena, null, NOTIZEN)).json());

    expect((await einordnen(u, lena, dokument.id, { sessionId: fremde.id })).status).toBe(404);
    expect((await einordnen(u, max, dokument.id, { sessionId: fremde.id })).status).toBe(404);
    expect((await einordnen(u, max, dokument.id, { sessionId: eigene.id })).status).toBe(404);
    expect((await sessionLesen(u, max, fremde.id)).dokumentIds).toEqual([]);
    expect((await nichtZugeordnetLesen(u, lena)).map((d) => d.id)).toEqual([dokument.id]);
  });
});

describe("Offene Sessions zur Wahl", () => {
  test("die Liste nennt die offenen Sessions der Person, neueste zuerst, ohne abgeschlossene und fremde", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    await sessionMitThema(u, max);
    const { themaId, session: mitThema } = await sessionMitThema(u, lena);
    const ohne = sessionSchema.parse(await (await starten(u, lena, { themaId: null, schwerpunkt: "EKG" })).json());
    const fertig = sessionSchema.parse(await (await starten(u, lena, { themaId: null, schwerpunkt: "Niere" })).json());
    await u.alsVerwaltung(`UPDATE session SET status = 'abgeschlossen' WHERE id = '${fertig.id}'`);

    const antwort = await u.anfrage("/api/sessions", { cookie: lena });

    expect(antwort.status).toBe(200);
    expect(sessionKurzSchema.array().parse(await antwort.json())).toEqual([
      { id: ohne.id, themaId: null, name: "EKG", status: "laeuft" },
      { id: mitThema.id, themaId, name: "Den Kreislauf beschreiben", status: "laeuft" },
    ]);
  });
});

describe("Neue Session ohne Thema mit Dokument aus einem Ordner (Ticket 191)", () => {
  async function inOrdnerLegen(umgebung: Umgebung, cookie: string) {
    const ordner = (await (await umgebung.anfrage("/api/ordner", { cookie, body: { name: "3. Jahr" } })).json()) as { id: string };
    const dokument = dokumentSchema.parse(await (await hochladen(umgebung, cookie, null, NOTIZEN)).json());
    const gelegt = await umgebung.anfrage(`/api/dokumente/${dokument.id}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } });
    expect(gelegt.status).toBe(200);
    return dokument;
  }

  test("das Dokument wird Material der Session, gehört ihr und liegt nicht mehr im Ordner", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const dokument = await inOrdnerLegen(u, cookie);

    const start = await starten(u, cookie, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] });

    expect(start.status).toBe(201);
    const session = sessionSchema.parse(await start.json());
    expect(session.dokumentIds).toEqual([dokument.id]);
    const imOrdner = dokumentSchema.array().parse(await (await u.anfrage("/api/ordner/dokumente", { cookie })).json());
    expect(imOrdner).toEqual([]);
    const gelesen = await u.anfrage(`/api/dokumente/${dokument.id}`, { cookie });
    expect(dokumentSchema.parse((await gelesen.json() as { dokument: unknown }).dokument)).toMatchObject({
      themaId: null,
      sessionId: session.id,
      ordnerId: null,
    });
  });

  test("eine andere Person startet keine Session mit dem Dokument aus dem Ordner", async () => {
    u = await umgebungErstellen();
    const lena = await personAnmelden(u, "lena");
    const max = await personAnmelden(u, "max");
    const dokument = await inOrdnerLegen(u, lena);

    const fremd = await starten(u, max, { themaId: null, schwerpunkt: "EKG", dokumentIds: [dokument.id] });

    expect(fremd.status).toBe(400);
  });
});
