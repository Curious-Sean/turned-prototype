import { afterEach, describe, expect, test } from "vitest";
import { dokumentSchema, lernzielListeSchema, sessionSchema, startregler, themaSchema, type Session, type SessionAnpassen, type SessionStarten } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 87: Weglassen, Tiefenfilter und Materialtreue stellt die Person nur in "Neue Session" und "Anpassen" ein, mit
// Häkchen "Für alle Sessions dieses Themas". Regeln in 02-datenmodell.md, "Regeln", und 03-lernablauf.md, "Session starten".

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const SKRIPT = { name: "skript.txt", daten: "Herzinsuffizienz hat viele Ursachen. ACE-Hemmer senken die Nachlast." };

/** Ein Thema mit zwei Lernzielen und einem Dokument, passend zur Aufnahme plan.sse. */
async function themaMitMaterial(umgebung: Umgebung, cookie: string) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const antwort = await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: {
      lernziele: [
        { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
        { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
      ],
    },
  });
  const lernziele = lernzielListeSchema.parse(await antwort.json());
  const dokument = dokumentSchema.parse(await (await hochladen(umgebung, cookie, themaId, SKRIPT)).json());
  return { themaId, lernzielIds: lernziele.map((l) => l.id), dokumentIds: [dokument.id] };
}

async function starten(umgebung: Umgebung, cookie: string, eingabe: SessionStarten): Promise<Session> {
  const antwort = await umgebung.anfrage("/api/sessions", { cookie, body: eingabe });
  expect(antwort.status).toBe(201);
  return sessionSchema.parse(await antwort.json());
}

async function sessionLesen(umgebung: Umgebung, cookie: string, id: string): Promise<Session> {
  return sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
}

async function startwerte(umgebung: Umgebung, cookie: string, themaId: string) {
  const { rahmen } = themaSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId}`, { cookie })).json());
  return { weglassen: rahmen.weglassen, tiefenfilter: rahmen.tiefenfilter, materialtreue: rahmen.materialtreue };
}

describe("Häkchen beim Start einer Session", () => {
  test("mit Häkchen wird der Wert zum Startwert neuer Sessions des Themas, laufende Sessions behalten ihren", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const thema = await themaMitMaterial(u, cookie);

    const erste = await starten(u, cookie, {
      ...thema,
      weglassen: "Kinderkardiologie",
      tiefenfilter: "wenn es die Behandlung ändert",
      materialtreue: "normal",
      fuerThema: { weglassen: true, tiefenfilter: false, materialtreue: true },
    });

    expect(await startwerte(u, cookie, thema.themaId)).toEqual({ weglassen: "Kinderkardiologie", tiefenfilter: "", materialtreue: "normal" });
    const zweite = await starten(u, cookie, thema);
    expect(zweite).toMatchObject({ weglassen: "Kinderkardiologie", tiefenfilter: "", materialtreue: "normal" });

    await starten(u, cookie, { ...thema, weglassen: "Rhythmusstörungen", materialtreue: "flexibel" });
    expect(await startwerte(u, cookie, thema.themaId)).toMatchObject({ weglassen: "Rhythmusstörungen", materialtreue: "flexibel" });
    expect(await sessionLesen(u, cookie, erste.id)).toMatchObject({ weglassen: "Kinderkardiologie", materialtreue: "normal" });
  });
});

/** "Anpassen" mit den Steuerwerten, die die Session schon hat, und den genannten Feldern. */
async function anpassen(umgebung: Umgebung, cookie: string, s: Session, felder: Partial<SessionAnpassen>): Promise<Session> {
  const body = { fokus: s.fokus, tiefe: s.tiefe, abfrageAbstand: s.abfrageAbstand, regler: s.regler, ...felder };
  const antwort = await umgebung.anfrage(`/api/sessions/${s.id}/einstellungen`, { cookie, methode: "PATCH", body });
  expect(antwort.status).toBe(200);
  return sessionSchema.parse(await antwort.json());
}

describe("Häkchen in Anpassen", () => {
  test("Weglassen und Tiefenfilter lassen sich in der Session ändern, mit Häkchen auch als Startwert des Themas", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const thema = await themaMitMaterial(u, cookie);
    const s = await starten(u, cookie, { ...thema, regler: startregler("verstehen") });

    const geaendert = await anpassen(u, cookie, s, {
      weglassen: "Kinderkardiologie",
      tiefenfilter: "wenn es die Behandlung ändert",
      fuerThema: { weglassen: true, tiefenfilter: false, materialtreue: true },
    });

    expect(geaendert).toMatchObject({ weglassen: "Kinderkardiologie", tiefenfilter: "wenn es die Behandlung ändert" });
    expect(await startwerte(u, cookie, thema.themaId)).toEqual({ weglassen: "Kinderkardiologie", tiefenfilter: "", materialtreue: "strikt" });
  });

  test("ein Feld, das die Person nicht ändert, überschreibt den Startwert nicht, den eine andere Session gesetzt hat", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const thema = await themaMitMaterial(u, cookie);
    const alt = await starten(u, cookie, { ...thema, weglassen: "Kinderkardiologie" });
    await starten(u, cookie, { ...thema, weglassen: "Rhythmusstörungen" });

    await anpassen(u, cookie, alt, { tiefe: "detail", weglassen: "Kinderkardiologie", fuerThema: { weglassen: true, tiefenfilter: true, materialtreue: true } });

    expect((await startwerte(u, cookie, thema.themaId)).weglassen).toBe("Rhythmusstörungen");
  });
});

describe("Session ohne Thema einem Thema zuordnen", () => {
  /** Eine Session ohne Thema mit einem Dokument unter "Nicht zugeordnet". */
  async function ohneThema(umgebung: Umgebung, cookie: string, eingabe: Partial<SessionStarten>): Promise<Session> {
    const dokument = dokumentSchema.parse(await (await hochladen(umgebung, cookie, null, SKRIPT)).json());
    return starten(umgebung, cookie, { themaId: null, schwerpunkt: "ACE-Hemmer", dokumentIds: [dokument.id], ...eingabe });
  }

  async function zuordnen(umgebung: Umgebung, cookie: string, sessionId: string, themaId: string): Promise<void> {
    const antwort = await umgebung.anfrage(`/api/sessions/${sessionId}`, { cookie, methode: "PATCH", body: { themaId } });
    expect(antwort.status).toBe(200);
  }

  test("die Werte mit Häkchen gehen an ein Thema, das für das Feld noch keinen Wert hat", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const s = await ohneThema(u, cookie, {
      weglassen: "Kinderkardiologie",
      tiefenfilter: "wenn es die Behandlung ändert",
      materialtreue: "normal",
      fuerThema: { weglassen: true, tiefenfilter: false, materialtreue: true },
    });

    await zuordnen(u, cookie, s.id, themaId);

    expect(await startwerte(u, cookie, themaId)).toEqual({ weglassen: "Kinderkardiologie", tiefenfilter: "", materialtreue: "normal" });
  });

  test("hat das Thema für ein Feld schon einen Wert, behält es ihn", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const thema = await themaMitMaterial(u, cookie);
    await starten(u, cookie, { ...thema, weglassen: "Rhythmusstörungen", materialtreue: "flexibel", fuerThema: { weglassen: true, tiefenfilter: false, materialtreue: true } });
    const s = await ohneThema(u, cookie, { weglassen: "Kinderkardiologie", tiefenfilter: "wenn es die Behandlung ändert", materialtreue: "normal" });

    await zuordnen(u, cookie, s.id, thema.themaId);

    expect(await startwerte(u, cookie, thema.themaId)).toEqual({ weglassen: "Rhythmusstörungen", tiefenfilter: "wenn es die Behandlung ändert", materialtreue: "flexibel" });
  });

  test("das Häkchen aus Anpassen gilt beim Zuordnen", async () => {
    u = await umgebungErstellen();
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const s = await ohneThema(u, cookie, { weglassen: "Kinderkardiologie" });
    await anpassen(u, cookie, s, { weglassen: "Kinderkardiologie", fuerThema: { weglassen: false, tiefenfilter: true, materialtreue: true } });

    await zuordnen(u, cookie, s.id, themaId);

    expect((await startwerte(u, cookie, themaId)).weglassen).toBe("");
  });
});

describe("Turny liest die Werte der Session", () => {
  test("Weglassen und Tiefenfilter aus Anpassen stehen im nächsten Turn, die Startwerte des Themas nicht", async () => {
    u = await umgebungErstellen(["plan.sse", "schritt-probe-1.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const thema = await themaMitMaterial(u, cookie);
    const s = await starten(u, cookie, { ...thema, weglassen: "Rhythmusstörungen", tiefenfilter: "wenn es die Prognose ändert" });
    await u.anfrage(`/api/sessions/${s.id}/plan`, { cookie, methode: "POST" });
    const aus = { weglassen: false, tiefenfilter: false, materialtreue: false };
    await anpassen(u, cookie, s, { weglassen: "Kinderkardiologie", tiefenfilter: "wenn es die Behandlung ändert", fuerThema: aus });

    const antwort = await u.anfrage(`/api/sessions/${s.id}/turny`, { cookie, body: { text: "Den Kreislauf grob.", sicherheit: 50 } });
    expect(antwort.status).toBe(200);
    await alleEreignisse(antwort);

    const turn = JSON.stringify(u.api.anfragen[1]);
    expect(turn).toContain("Weglassen: Kinderkardiologie");
    expect(turn).toContain("Tiefenfilter: wenn es die Behandlung ändert");
    expect(turn).not.toContain("Rhythmusstörungen");
    expect(turn).not.toContain("wenn es die Prognose ändert");
  });
});
