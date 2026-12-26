import { afterEach, describe, expect, test } from "vitest";
import { abfrageZiel, lernzielfrageDavor, zwischenfrageZiele, type AbfrageVersuch, type Abfragelage } from "../src/server/abfrage";
import type { Aufnahme } from "../scripts/aufnahme";
import { and, eq } from "drizzle-orm";
import { versucheLesen } from "../src/server/versuch";
import { alsPerson } from "../src/server/db/client";
import { versuch } from "../src/server/db/schema";
import {
  gespraechSchema,
  karteikarteListeSchema,
  lernzielListeSchema,
  sessionSchema,
  startregler,
  type AbfrageAbstand,
  type SchrittEingabe,
} from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Abfrage nach dem Abfrage-Abstand, Ticket 86. Siehe 03-lernablauf.md, Tabelle "Abfrage-Abstand", "Ablauf einer
// Session" Punkt 4 und "Zwischenfrage". Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

describe("Abfragen nach: nie", () => {
  test("die vierte Wahl gilt in Neue Session und in Anpassen", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "lena");
    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId: null, dokumentIds: [], lernzielIds: [], schwerpunkt: "Herzinsuffizienz", abfrageAbstand: "nie" },
    });
    expect(gestartet.status).toBe(201);
    const { id } = sessionSchema.parse(await gestartet.json());
    expect(sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json()).abfrageAbstand).toBe("nie");

    const angepasst = await u.anfrage(`/api/sessions/${id}/einstellungen`, {
      cookie,
      methode: "PATCH",
      body: { fokus: "verstehen", tiefe: "standard", abfrageAbstand: "schritt", regler: startregler("verstehen") },
    });
    expect(sessionSchema.parse(await angepasst.json()).abfrageAbstand).toBe("schritt");
    const wieder = await u.anfrage(`/api/sessions/${id}/einstellungen`, {
      cookie,
      methode: "PATCH",
      body: { fokus: "verstehen", tiefe: "standard", abfrageAbstand: "nie", regler: startregler("verstehen") },
    });
    expect(wieder.status).toBe(200);
    expect(sessionSchema.parse(await wieder.json()).abfrageAbstand).toBe("nie");
  });
});

/** Eine abgeschlossene Lernzielfrage zu `lernziel` im Schritt `schritt` mit dem Stand danach. */
function frage(lernziel: string, schritt = 1, stand: AbfrageVersuch["stand"] = "unaided"): AbfrageVersuch {
  return { art: "lernzielfrage", lernziel, frage: `Frage zu ${lernziel}`, schritt, beantwortet: true, abgeschlossen: true, stand };
}

function abfrage(lernziel: string, stand: AbfrageVersuch["stand"], schritt = 1): AbfrageVersuch {
  return { art: "abfrage", lernziel, frage: `Abfrage zu ${lernziel}`, schritt, beantwortet: true, abgeschlossen: true, stand };
}

function zwischen(lernziel: string, stand: AbfrageVersuch["stand"]): AbfrageVersuch {
  return { art: "zwischenfrage", lernziel, frage: `Zwischenfrage zu ${lernziel}`, schritt: 1, beantwortet: true, abgeschlossen: true, stand };
}

/** Die Abfragefrage im Gespräch, auf die Turny gerade wartet. */
function offeneAbfrage(lernziel: string): AbfrageVersuch {
  return { ...abfrage(lernziel, null), beantwortet: false, abgeschlossen: false };
}

const VERMUTUNG: AbfrageVersuch = { art: "vermutung", lernziel: null, frage: "", schritt: 1, beantwortet: true, abgeschlossen: false, stand: null };

const DREI = [
  { kurznummer: "L1", stand: "unaided" as const },
  { kurznummer: "L2", stand: "unaided" as const },
  { kurznummer: "L3", stand: "open" as const },
];

/** Nach der Lernzielfrage zu L2, als Nächstes käme eine Vermutung. Abstand Denkschritt. */
function lage(versuche: AbfrageVersuch[], mehr: Partial<Abfragelage> = {}): Abfragelage {
  return { abstand: "denkschritt", lernziele: DREI, versuche, offen: "lernzielfrage", vorgesehen: "vermutung", wechsel: null, ...mehr };
}

describe("wann eine Abfrage kommt und welches Lernziel", () => {
  test("Denkschritt: nach der Lernzielfrage zu L2 kommt L1, L2 wartet, bis ein anderes Lernziel dazwischen liegt", () => {
    expect(abfrageZiel(lage([frage("L1"), VERMUTUNG, frage("L2")]))).toBe("L1");
    expect(abfrageZiel(lage([frage("L1"), VERMUTUNG, frage("L2"), abfrage("L1", "unaided")], { offen: "abfrage" }))).toBeNull();
  });

  test("eine leere Abfrage entfällt: nach dem ersten Lernziel ist keines fällig", () => {
    expect(abfrageZiel(lage([frage("L1")]))).toBeNull();
  });

  test("nur bevor Neues kommt: nicht während einer Schleife, nicht nach der Einschätzung", () => {
    const versuche = [frage("L1"), frage("L2")];
    expect(abfrageZiel(lage(versuche, { vorgesehen: "schleife" }))).toBeNull();
    expect(abfrageZiel(lage(versuche, { offen: "einschaetzung" }))).toBeNull();
  });

  test("nie: keine Abfrage, auch keine Zwischenfrage", () => {
    const versuche = [frage("L1"), frage("L2")];
    expect(abfrageZiel(lage(versuche, { abstand: "nie" }))).toBeNull();
    expect(zwischenfrageZiele("nie", DREI, versuche, null)).toEqual([]);
  });

  test("Schritt: nur beim Schrittwechsel, nicht nach dem letzten Schritt", () => {
    const versuche = [frage("L1"), frage("L2")];
    expect(abfrageZiel(lage(versuche, { abstand: "schritt" }))).toBeNull();
    expect(abfrageZiel(lage(versuche, { abstand: "schritt", wechsel: { erledigt: 1, naechster: true } }))).toBe("L1");
    expect(abfrageZiel(lage(versuche, { abstand: "schritt", wechsel: { erledigt: 1, naechster: false } }))).toBeNull();
  });

  test("mehrere Schritte: beim Wechsel nach jedem zweiten erledigten Schritt seit der letzten Abfrage", () => {
    const zwei = [frage("L1", 1), frage("L2", 2)];
    expect(abfrageZiel(lage([frage("L1", 1), frage("L2", 1)], { abstand: "mehrere_schritte", wechsel: { erledigt: 1, naechster: true } }))).toBeNull();
    expect(abfrageZiel(lage(zwei, { abstand: "mehrere_schritte", wechsel: { erledigt: 2, naechster: true } }))).toBe("L1");
    const nachAbfrage = [...zwei, abfrage("L1", "wrong", 2), frage("L3", 3)];
    expect(abfrageZiel(lage(nachAbfrage, { abstand: "mehrere_schritte", wechsel: { erledigt: 3, naechster: true } }))).toBeNull();
    expect(abfrageZiel(lage(nachAbfrage, { abstand: "mehrere_schritte", wechsel: { erledigt: 4, naechster: true } }))).toBe("L1");
  });

  test("die laufende Abfrage geht weiter, bis jedes fällige Lernziel vorkam, auch nach einer falschen Antwort", () => {
    const versuche = [frage("L1"), frage("L2"), frage("L3")];
    expect(abfrageZiel(lage(versuche))).toBe("L1");
    expect(abfrageZiel(lage([...versuche, abfrage("L1", "wrong")], { offen: "abfrage" }))).toBe("L2");
    expect(abfrageZiel(lage([...versuche, abfrage("L1", "wrong"), abfrage("L2", "unaided")], { offen: "abfrage" }))).toBeNull();
  });

  test("Regel C: früher ohne Hilfe richtig ist nicht mehr fällig, früher falsch bleibt fällig", () => {
    const versuche = [frage("L1"), frage("L2"), abfrage("L1", "unaided"), VERMUTUNG, frage("L3")];
    expect(abfrageZiel(lage(versuche))).toBe("L2");
    const falsch = [frage("L1"), frage("L2"), abfrage("L1", "wrong"), VERMUTUNG, frage("L3")];
    expect(abfrageZiel(lage(falsch))).toBe("L1");
  });

  test("selbst abgehakte Lernziele sind nie fällig", () => {
    const lernziele = [{ kurznummer: "L1", stand: "selbst" as const }, ...DREI.slice(1)];
    expect(abfrageZiel(lage([frage("L1"), frage("L2"), frage("L3")], { lernziele }))).toBe("L2");
  });

  test("schon als Zwischenfrage abgefragt: die laufende Abfrage im Gespräch fragt es nicht noch einmal", () => {
    const versuche = [frage("L1"), frage("L3"), frage("L2"), abfrage("L3", "unaided"), zwischen("L1", "wrong")];
    expect(abfrageZiel(lage(versuche, { offen: "abfrage" }))).toBeNull();
    expect(abfrageZiel(lage(versuche.filter((v) => v.art !== "zwischenfrage"), { offen: "abfrage" }))).toBe("L1");
  });

  test("als Zwischenfrage nur, solange die Abfrage im Gespräch läuft, nie zwischen zwei Abfragen (Ticket 154)", () => {
    const versuche = [frage("L1"), frage("L2"), frage("L3")];
    expect(zwischenfrageZiele("schritt", DREI, versuche, null)).toEqual([]);
    const laeuft = [...versuche, offeneAbfrage("L1")];
    expect(zwischenfrageZiele("schritt", DREI, laeuft, "L1")[0]).toBe("L2");
    // Schon in dieser Abfrage im Gespräch: kommt nicht noch einmal als Zwischenfrage.
    expect(zwischenfrageZiele("schritt", DREI, [...versuche, abfrage("L1", "wrong")], null)[0]).toBe("L2");
    expect(zwischenfrageZiele("schritt", DREI, [...laeuft, zwischen("L2", "wrong")], "L1")).toEqual([]);
    // Die Abfrage ist vorbei, Neues kam: keine Abfrage als Zwischenfrage bis zur nächsten.
    expect(zwischenfrageZiele("schritt", DREI, [...versuche, abfrage("L1", "wrong"), abfrage("L2", "wrong"), VERMUTUNG], null)).toEqual([]);
  });

  test("eine selbst bewertete Zwischenfrage, nicht richtig: nicht in derselben Abfrage, aber in der nächsten (Ticket 156)", () => {
    const dieselbe = [frage("L1"), frage("L2"), frage("L3"), abfrage("L1", "unaided"), zwischen("L2", "hinted"), abfrage("L3", "unaided")];
    expect(abfrageZiel(lage(dieselbe, { offen: "abfrage" }))).toBeNull();
    const danach = [...dieselbe, VERMUTUNG, frage("L1", 2)];
    expect(abfrageZiel(lage(danach, { abstand: "schritt", offen: "lernzielfrage", wechsel: { erledigt: 2, naechster: true } }))).toBe("L2");
  });

  test("eine nur gezeigte Zwischenfrage zählt nicht: das Lernziel kommt wieder oder im Gespräch (Ticket 154)", () => {
    const laeuft = [frage("L1"), frage("L2"), frage("L3"), offeneAbfrage("L1")];
    const gezeigt: AbfrageVersuch = { ...zwischen("L2", null), beantwortet: false, abgeschlossen: false };
    expect(zwischenfrageZiele("schritt", DREI, [...laeuft, gezeigt], "L1")[0]).toBe("L2");
    expect(abfrageZiel(lage([frage("L1"), frage("L2"), frage("L3"), abfrage("L1", "wrong"), gezeigt], { offen: "abfrage" }))).toBe("L2");
  });

  test("die Lernzielfrage davor bestimmt, wie nah die neue Frage an der alten liegt", () => {
    expect(lernzielfrageDavor("L1", [frage("L1")])).toEqual({ frage: "Frage zu L1", ohneHilfe: true });
    // Ticket 84: Die Lernzielfrage nach der Erklärung ist ohne Hilfe sofort richtig, die neue Frage ist ein neuer Fall.
    expect(lernzielfrageDavor("L1", [frage("L1", 1, "unaided_now")])).toEqual({ frage: "Frage zu L1", ohneHilfe: true });
    expect(lernzielfrageDavor("L1", [frage("L1", 1, "hinted")])).toEqual({ frage: "Frage zu L1", ohneHilfe: false });
    expect(lernzielfrageDavor("L2", [frage("L1")])).toBeNull();
  });
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** Der Plan aus plan.sse mit L1 und L2 im ersten Schritt. Die Grundlage G1 bleibt im zweiten, der dritte Schritt fällt weg.
 * Ticket 299: G1 ohne Pfeil zu L2, sonst stünde sie im Pfad des Themas vor L2. */
const PLAN_ZWEI_ZIELE_ZUERST: Aufnahme = {
  datei: "plan.sse",
  ersetzen: {
    von: '\\"fuer\\":[\\"L2\\"]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]},{\\"name\\":\\"Wie ACE-Hemmer wirken\\",\\"lernziele\\":[\\"L2\\"],\\"voraussetzungen\\":[1,2]}',
    durch: '\\"fuer\\":[]}],\\"schritte\\":[{\\"name\\":\\"Der Kreislauf\\",\\"lernziele\\":[\\"L1\\",\\"L2\\"],\\"voraussetzungen\\":[]},{\\"name\\":\\"Vorlast und Nachlast\\",\\"lernziele\\":[\\"G1\\"],\\"voraussetzungen\\":[1]}',
  },
};

/** Die Lernzielfrage aus schritt-frage.sse, sie gilt dem Lernziel `lernziel`. */
function frageZu(lernziel: string): Aufnahme {
  return { datei: "schritt-frage.sse", ersetzen: { von: '\\"lernziel\\":\\"L1\\"', durch: `\\"lernziel\\":\\"${lernziel}\\"` } };
}

/** Lena startet eine Session mit L1 und L2 und dem Abfrage-Abstand `abstand`. Turny plant mit der ersten Aufnahme. */
async function session(umgebung: Umgebung, cookie: string, abstand: AbfrageAbstand) {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [SKRIPT, FOLIEN]) {
    const antwort = await hochladen(umgebung, cookie, themaId, datei);
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
  }
  const lernziele = [
    { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember" },
    { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand" },
  ];
  const angelegt = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: lernziele.map((l) => ({ ...l, erkennbarAn: "", grundlagen: [] })) },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds, lernzielIds: angelegt.map((l) => l.id), abfrageAbstand: abstand },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

const RICHTIG = "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.";

/** Einschätzung, Vermutung, Wiedergabe und richtige Antwort zu L1, dann Vermutung, Wiedergabe und Antwort zu L2. */
async function beideLernziele(umgebung: Umgebung, cookie: string, id: string) {
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
  await antworten(umgebung, cookie, id, { text: "Sie fördern die Ausscheidung?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
}

/** Die Aufnahmen bis nach der Bewertung der Antwort zu L2, Anfragen 0 bis 8. */
const BIS_L2 = [
  PLAN_ZWEI_ZIELE_ZUERST,
  "schritt-vermutung.sse",
  "schritt-erklaerung.sse",
  "schritt-frage.sse",
  "bewertung-richtig.sse",
  "schritt-nach-frage.sse",
  "schritt-erklaerung.sse",
  frageZu("L2"),
  "bewertung-richtig.sse",
];

/** <sitzung> einer Anfrage an die API. */
function sitzungVon(umgebung: Umgebung, nr: number): string {
  const a = umgebung.api.anfragen[nr] as { messages: { content: { text: string }[] }[] };
  const zuletzt = a.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
  return /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
}

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

async function gespraech(umgebung: Umgebung, cookie: string, id: string) {
  return gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json());
}

async function planStatus(umgebung: Umgebung, cookie: string, id: string): Promise<string[]> {
  const s = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
  return (s.plan ?? []).map((p) => p.status);
}

describe("Abfrage im Gespräch", () => {
  test("Abstand Schritt: beim Schrittwechsel fragt Turny L1 ohne Hilfe ab, danach folgt die Einschätzung des neuen Schritts", async () => {
    u = await umgebungErstellen([...BIS_L2, frageZu("L1"), "bewertung-richtig.sse", "schritt-erledigt.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "schritt");
    await beideLernziele(u, cookie, id);

    const abfrage = sitzungVon(u, 9);
    expect(abfrage).toContain("Vorgabe: Abfrage zu L1: den Kreislauf beschreiben.");
    expect(abfrage).toContain("Frage davor: Ein Patient nimmt neu einen ACE-Hemmer.");
    expect(abfrage).not.toContain("Lernzielgruppe 1 ist erledigt");
    expect(await planStatus(u, cookie, id)).toEqual(["laeuft", "offen"]);
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("abfrage");

    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    expect(sitzungVon(u, 11)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
    expect((await gespraech(u, cookie, id)).offen?.art).toBe("einschaetzung");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    // Die Abfrage zählt für den Stand wie jede bewertete Antwort: richtig ohne Hilfe ist "ohne Hilfe später" (Ticket 84).
    expect(versuche.filter((v) => v.art === "abfrage")).toMatchObject([{ lernziel: "L1", stand: "unaided", abgeschlossen: true }]);
  });

  test("in der Abfrage folgt auf eine falsche Antwort keine Schleife, sondern das Nächste", async () => {
    u = await umgebungErstellen([...BIS_L2, frageZu("L1"), "bewertung-falsch.sse", "schritt-erledigt.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "schritt");
    await beideLernziele(u, cookie, id);

    await antworten(u, cookie, id, { text: "Das Herz pumpt stärker.", sicherheit: 90 });

    expect(sitzungVon(u, 11)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuche.filter((v) => v.art === "abfrage")).toMatchObject([{ lernziel: "L1", abgeschlossen: true }]);
    expect(versuche.filter((v) => v.art === "schleife")).toHaveLength(0);
  });

  test("Abstand nie: der Schritt endet ohne Abfrage", async () => {
    u = await umgebungErstellen([...BIS_L2, "schritt-erledigt.sse"]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "nie");
    await beideLernziele(u, cookie, id);

    expect(sitzungVon(u, 9)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    expect(await planStatus(u, cookie, id)).toEqual(["erledigt", "laeuft"]);
  });
});

/** Die Antwort von GET /zwischenfrage, null bei 204. */
async function zwischenfrage(umgebung: Umgebung, cookie: string, id: string) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/zwischenfrage`, { cookie });
  return antwort.status === 204 ? null : ((await antwort.json()) as unknown);
}

/** Bis zur Lernzielfrage zu L2: Ab dann ist L1 als Zwischenfrage fällig. Anfragen 0 bis 7. */
async function bisFrageL2(umgebung: Umgebung, cookie: string, id: string) {
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
  await antworten(umgebung, cookie, id, { text: "Sie fördern die Ausscheidung?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
}

describe("Abfrage als Zwischenfrage", () => {
  test("Turny schreibt sie gleich nach der Lernzielfrage voraus, gezeigt wird sie erst in der Abfrage, und das Gespräch nimmt sie (Ticket 154)", async () => {
    const VORAUS = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?";
    u = await umgebungErstellen(
      [
        ...BIS_L2.slice(0, 6),
        frageZu("L1"),
        ...BIS_L2.slice(6),
        "schritt-nach-frage.sse",
        frageZu("L2"),
        "bewertung-richtig.sse",
        "schritt-erledigt.sse",
      ],
      undefined,
      { vorschreiben: true },
    );
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "schritt");
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    await u.vorschreiber?.fertig(id);

    // Anfrage 6 schreibt die Abfrage zu L1 voraus, sobald ihre Lernzielfrage abgeschlossen ist, vor dem Abstand.
    expect(sitzungVon(u, 6)).toContain("Vorgabe: Abfrage als Zwischenfrage zu L1: den Kreislauf beschreiben.");
    // Gezeigt wird sie noch nicht: Die Abfrage im Gespräch läuft nicht.
    await u.anfrage(`/api/sessions/${id}/befinden`, { cookie, body: { energie: 3 } });
    expect(await zwischenfrage(u, cookie, id)).toBeNull();

    await antworten(u, cookie, id, { text: "Sie fördern die Ausscheidung?", sicherheit: 30 });
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    await u.vorschreiber?.fertig(id);

    // Beim Schrittwechsel fragt das Gespräch L1 ab, mit der vorausgeschriebenen Frage statt einer neuen.
    const abfrage = sitzungVon(u, 10);
    expect(abfrage).toContain("Vorgabe: Abfrage zu L1: den Kreislauf beschreiben.");
    expect(abfrage).toContain(VORAUS);
    expect((await gespraech(u, cookie, id)).offen).toMatchObject({ art: "abfrage", text: VORAUS });
    expect(sitzungVon(u, 11)).toContain("Vorgabe: Abfrage als Zwischenfrage zu L2");

    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });

    expect(sitzungVon(u, 13)).toContain("Vorgabe: Lernzielgruppe 1 ist erledigt.");
    const versuche = await versucheLesen(u.db, await personVon(u, cookie), id);
    expect(versuche.filter((v) => v.lernziel === "L1" && v.art === "abfrage")).toMatchObject([
      { art: "abfrage", frage: VORAUS, stand: "unaided" },
    ]);
  });

  test("Selbstbewertung ohne Modell (Ticket 156): nach dem Senden die Punkte als Checkliste, teils abgehakt ist teilweise, ein zweiter Anlauf geht nicht", async () => {
    u = await umgebungErstellen([...BIS_L2.slice(0, 6), frageZu("L1")], undefined, { vorschreiben: true });
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "schritt");
    await antworten(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
    await antworten(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
    await antworten(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
    await antworten(u, cookie, id, { text: RICHTIG, sicherheit: 90 });
    await u.vorschreiber?.fertig(id);
    const personId = await personVon(u, cookie);
    const [voraus] = await alsPerson(u.db, personId, (tx) =>
      tx.select({ id: versuch.id, lernzielId: versuch.lernzielId }).from(versuch).where(and(eq(versuch.sessionId, id), eq(versuch.art, "zwischenfrage"))),
    );
    const anfragen = u.api.anfragen.length;

    const antwort = await u.anfrage(`/api/sessions/${id}/zwischenfrage/antwort`, {
      cookie,
      body: { versuchId: voraus?.id, text: "Er senkt die Nachlast.", sicherheit: 90 },
    });
    expect(await antwort.json()).toEqual({
      versuchId: voraus?.id,
      punkte: ["ACE-Hemmer senken die Nachlast", "Gegen tieferen Druck pumpt das Herz mit weniger Kraft"],
    });
    const zweiter = await u.anfrage(`/api/sessions/${id}/zwischenfrage/antwort`, {
      cookie,
      body: { versuchId: voraus?.id, text: "Nochmal", sicherheit: 90 },
    });
    expect(zweiter.status).toBe(409);

    const bewertet = await u.anfrage(`/api/sessions/${id}/zwischenfrage/bewertung`, { cookie, body: { versuchId: voraus?.id, abgehakt: [1] } });
    expect(await bewertet.json()).toEqual({ ergebnis: "teilweise", wackelig: false });
    const { themaId } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}`, { cookie })).json());
    const lernziele = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId ?? ""}/lernziele`, { cookie })).json());
    expect(lernziele.find((l) => l.id === voraus?.lernzielId)?.stand).toBe("hinted");
    // Kein Modell bewertet. Die Bewertung stösst nur das Vorschreiben der nächsten Abfrage an, das mit dem Modell schreibt.
    await u.vorschreiber?.fertig(id);
    expect(u.api.anfragen.slice(anfragen).filter((a) => JSON.stringify(a).includes("Auftrag: eine Antwort Punkt für Punkt beurteilen"))).toEqual([]);
  });

  test("Abstand nie: Turny schreibt keine Abfrage voraus", async () => {
    u = await umgebungErstellen(BIS_L2.slice(0, -1), undefined, { vorschreiben: true });
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "nie");
    await bisFrageL2(u, cookie, id);
    await u.vorschreiber?.fertig(id);

    expect(u.api.anfragen).toHaveLength(8);
  });
});

describe("Lesezeichen an der Abfragefrage (Ticket 154)", () => {
  test("ein Klick legt genau eine gesperrte Karte an, auch bei zwei schnellen; der zweite Klick nimmt sie zurück, nach einer Wiederholung erst nach der Warnung", async () => {
    u = await umgebungErstellen([...BIS_L2, frageZu("L1")]);
    const cookie = await personAnmelden(u, "lena");
    const id = await session(u, cookie, "schritt");
    await beideLernziele(u, cookie, id);
    const umgebung = u;
    const lesezeichen = (versuchId: string, methode: "POST" | "DELETE", bestaetigt = false) =>
      umgebung.anfrage(`/api/versuche/${versuchId}/lesezeichen${bestaetigt ? "?bestaetigt=1" : ""}`, { cookie, methode });
    const karten = async () => {
      const { themaId } = sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json());
      return karteikarteListeSchema.parse(await (await umgebung.anfrage(`/api/themen/${themaId ?? ""}/karten`, { cookie })).json());
    };

    const offen = (await gespraech(u, cookie, id)).offen;
    expect(offen).toMatchObject({ art: "abfrage", lesezeichen: { gesetzt: false } });
    const versuchId = offen?.lesezeichen?.versuchId ?? "";

    const [eins, zwei] = await Promise.all([lesezeichen(versuchId, "POST"), lesezeichen(versuchId, "POST")]);
    expect([eins.status, zwei.status].sort()).toEqual([200, 201]);
    expect(await karten()).toMatchObject([
      { frage: "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?", gesperrt: true, kurznummer: "L1" },
    ]);
    expect((await gespraech(u, cookie, id)).offen?.lesezeichen?.gesetzt).toBe(true);

    // Unverändert und nie wiederholt: weg ohne Warnung.
    expect((await lesezeichen(versuchId, "DELETE")).status).toBe(204);
    expect(await karten()).toEqual([]);

    expect((await lesezeichen(versuchId, "POST")).ok).toBe(true);
    const [karte] = await karten();
    await u.anfrage(`/api/karten/${karte?.id ?? ""}/wiederholung`, { cookie, body: { ergebnis: "richtig", sicherheit: 90 } });
    const gewarnt = await lesezeichen(versuchId, "DELETE");
    expect(gewarnt.status).toBe(409);
    expect(await gewarnt.json()).toMatchObject({ code: "geaendert" });
    expect(await karten()).toHaveLength(1);
    expect((await lesezeichen(versuchId, "DELETE", true)).status).toBe(204);
    expect(await karten()).toEqual([]);
  });
});
