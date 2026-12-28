import { afterEach, describe, expect, test } from "vitest";
import { papierkorbEintragSchema, planungSchema, terminErledigtSchema, terminSchema } from "../src/shared/schemas";
import { cohereAttrappe } from "./cohere-attrappe";
import { personAnmelden, personMitPasswort, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 583, Planung (04-oberflaeche.md, "Planung"; 05-transparenz-datenschutz.md).

const MONTAG = new Date("2027-01-04T09:10:00+01:00");
let u: Umgebung;
let jetzt = MONTAG;
const cohere = cohereAttrappe();
afterEach(async () => {
  jetzt = MONTAG;
  await u.schliessen();
});

async function starten(aufnahmen: string[] = []) {
  u = await umgebungErstellen(aufnahmen, undefined, { cohere, jetzt: () => jetzt });
}
async function plan(cookie: string) {
  return planungSchema.parse(await (await u.anfrage("/api/planung", { cookie })).json());
}
async function termine(cookie: string) {
  return terminSchema.array().parse(await (await u.anfrage("/api/termine", { cookie })).json());
}
async function papierkorb(cookie: string) {
  return papierkorbEintragSchema.array().parse(await (await u.anfrage("/api/papierkorb", { cookie })).json());
}
async function planen(cookie: string, name: string, stunden: number) {
  const themaId = await themaAnlegen(u, cookie, name);
  const p = planungSchema.parse(await (await u.anfrage("/api/planung/themen", { cookie, body: { themaId } })).json());
  const id = p.teile.find((x) => x.themaId === themaId)?.id ?? "";
  expect((await u.anfrage(`/api/planung/themen/${id}`, { cookie, methode: "PATCH", body: { stunden, zielErkennbar: `Ziel ${name}` } })).status).toBe(204);
  return { themaId, id };
}
async function terminEintragen(cookie: string, themaId: string, datum: string, art = "pruefung") {
  await u.anfrage("/api/termine", { cookie, body: { themaId, name: "Prüfung", art, datum } });
}
async function zeit(cookie: string, aenderung: object) {
  expect((await u.anfrage("/api/planung/zeit", { cookie, methode: "PATCH", body: aenderung })).status).toBe(204);
}
/** Frei von 8 bis 22 Uhr. */
const NACHTS = Array.from({ length: 168 }, (_, i) => i).filter((i) => i % 24 < 8 || i % 24 >= 22);
const lerntermin = (themaId: string, datum: string, uhrzeit = "10:00", endeUhrzeit = "11:00") => ({ themaId, name: "Lernen", datum, uhrzeit, endeUhrzeit });
async function bestaetigen(cookie: string, lerntermine: object[]) {
  return (await u.anfrage("/api/planung/lerntermine", { cookie, methode: "PUT", body: { lerntermine } })).status;
}

test("nur \"Ziel genauer machen\" fragt den KI-Anbieter, mit Antwort, Thema und Termin", async () => {
  await starten(["ziel-genauer.sse"]);
  const cookie = await personAnmelden(u, "nora");
  const { themaId, id } = await planen(cookie, "Brotbacken", 4);
  await terminEintragen(cookie, themaId, "2027-01-20");
  await u.anfrage(`/api/planung/themen/${id}`, { cookie, methode: "PATCH", body: { zielWichtig: "Zitronenfalter", hindernisse: "Zitronenfalter" } });
  await zeit(cookie, { maxStunden: 3, gesperrt: NACHTS });
  expect(await bestaetigen(cookie, [lerntermin(themaId, "2027-01-05")])).toBe(204);
  await plan(cookie);
  const vorher = cohere.anfragen.length;
  expect(u.api.anfragen).toHaveLength(0);

  const antwort = await u.anfrage(`/api/planung/themen/${id}/ziel-genauer`, { cookie, body: { antwort: "Ein gutes Brot backen" } });
  expect(antwort.status).toBe(200);
  expect(await antwort.json()).toEqual({ rueckfrage: "Welches Brot?", vorschlag: "Ich backe allein ein Sauerteigbrot." });
  expect(u.api.anfragen).toHaveLength(1);
  const gesendet = JSON.stringify(u.api.anfragen);
  for (const text of ["Ein gutes Brot backen", "Brotbacken", "2027-01-20"]) expect(gesendet).toContain(text);
  expect(gesendet).not.toContain("Zitronenfalter");
  expect(cohere.anfragen).toHaveLength(vorher);
});

describe("Papierkorb nach dem letzten Termin", () => {
  test("nur die Planung dieses Themas geht, mit ihren künftigen Lernterminen; das Thema bleibt, sie lässt sich wiederherstellen", async () => {
    await starten();
    const cookie = await personAnmelden(u, "ida");
    const brot = await planen(cookie, "Brotbacken", 4);
    const herz = await planen(cookie, "Kardiologie", 6);
    await zeit(cookie, { gesperrt: NACHTS });
    await terminEintragen(cookie, brot.themaId, "2027-01-07");
    await terminEintragen(cookie, brot.themaId, "2027-01-10");
    expect(
      await bestaetigen(cookie, [lerntermin(brot.themaId, "2027-01-05"), lerntermin(brot.themaId, "2027-01-20"), lerntermin(herz.themaId, "2027-01-21")]),
    ).toBe(204);

    // Am Tag des letzten Termins ist noch alles da.
    jetzt = new Date("2027-01-10T23:30:00+01:00");
    expect((await plan(cookie)).teile).toHaveLength(2);

    jetzt = new Date("2027-01-11T00:30:00+01:00");
    // Schon das Lesen der Termine räumt auf, nicht erst das Öffnen der Planung.
    const lern = (await termine(cookie)).filter((x) => x.art === "lerntermin");
    expect(lern.map((x) => x.datum).sort()).toEqual(["2027-01-05", "2027-01-21"]);
    expect((await plan(cookie)).teile.map((x) => x.themaName)).toEqual(["Kardiologie"]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["planung", "Brotbacken"]]);
    expect((await u.anfrage(`/api/themen/${brot.themaId}`, { cookie })).status).toBe(200);

    expect((await u.anfrage(`/api/papierkorb/planung/${brot.id}/wiederherstellen`, { cookie, methode: "POST" })).status).toBe(204);
    const zurueck = (await plan(cookie)).teile.find((x) => x.id === brot.id);
    expect(zurueck).toMatchObject({ stunden: 4, zielErkennbar: "Ziel Brotbacken" });
    expect((await termine(cookie)).filter((x) => x.art === "lerntermin")).toHaveLength(3);

    // Er bleibt, bis ein neuer Termin vorbei ist.
    jetzt = new Date("2027-01-15T12:00:00+01:00");
    expect((await plan(cookie)).teile).toHaveLength(2);
    await terminEintragen(cookie, brot.themaId, "2027-01-16");
    jetzt = new Date("2027-01-17T12:00:00+01:00");
    expect((await plan(cookie)).teile.map((x) => x.themaName)).toEqual(["Kardiologie"]);
  });

  test("das Ende ist der letzte Termin jeder Art ausser Lerntermin, sonst das gewählte Bis, ohne beides keines", async () => {
    await starten();
    const cookie = await personAnmelden(u, "ada");
    const namen = async () => (await plan(cookie)).teile.map((x) => x.themaName).sort();
    const kurs = await planen(cookie, "Mit Kurs", 4);
    const ohne = await planen(cookie, "Ohne Termin", 4);
    await terminEintragen(cookie, kurs.themaId, "2027-01-07");
    await terminEintragen(cookie, kurs.themaId, "2027-01-10", "uebrige");
    // Ein Lerntermin ist kein Ende.
    await terminEintragen(cookie, ohne.themaId, "2027-01-06", "lerntermin");

    jetzt = new Date("2027-01-10T12:00:00+01:00");
    expect(await namen()).toEqual(["Mit Kurs", "Ohne Termin"]);
    jetzt = new Date("2027-01-11T12:00:00+01:00");
    expect(await namen()).toEqual(["Ohne Termin"]);
    // Ohne Termin und ohne Bis bleibt der Teil.
    jetzt = new Date("2027-06-01T12:00:00+02:00");
    expect(await namen()).toEqual(["Ohne Termin"]);

    // Mit Bis endet nur das Thema ohne Termin.
    await zeit(cookie, { bis: "2027-06-05" });
    const pruefung = await planen(cookie, "Mit Prüfung", 4);
    await terminEintragen(cookie, pruefung.themaId, "2027-06-20");
    jetzt = new Date("2027-06-05T12:00:00+02:00");
    expect(await namen()).toEqual(["Mit Prüfung", "Ohne Termin"]);
    jetzt = new Date("2027-06-06T12:00:00+02:00");
    expect(await namen()).toEqual(["Mit Prüfung"]);
    expect((await u.anfrage(`/api/themen/${ohne.themaId}`, { cookie })).status).toBe(200);
  });
});

describe("\"Erledigt\" an einem Endtermin, Ticket 595", () => {
  async function eintragen(cookie: string, themaId: string, datum: string, art = "pruefung") {
    return terminSchema.parse(await (await u.anfrage("/api/termine", { cookie, body: { themaId, name: "Prüfung", art, datum } })).json()).id;
  }
  async function erledigen(cookie: string, id: string) {
    return terminErledigtSchema.parse(await (await u.anfrage(`/api/termine/${id}/erledigt`, { cookie, methode: "POST" })).json()).planungEndet;
  }
  const namen = async (cookie: string) => (await plan(cookie)).teile.map((x) => x.themaName).sort();

  test("die Planung bleibt an diesem Tag, liegt am nächsten im Papierkorb und kommt wegen desselben Erledigt nicht wieder dorthin", async () => {
    await starten();
    const cookie = await personAnmelden(u, "ida");
    const brot = await planen(cookie, "Brotbacken", 4);
    await planen(cookie, "Kardiologie", 6);
    expect(await erledigen(cookie, await eintragen(cookie, brot.themaId, "2027-01-20"))).toBe(true);
    expect(await termine(cookie)).toHaveLength(0);
    expect(await namen(cookie)).toEqual(["Brotbacken", "Kardiologie"]);

    jetzt = new Date("2027-01-05T09:00:00+01:00");
    expect(await namen(cookie)).toEqual(["Kardiologie"]);
    expect((await papierkorb(cookie)).map((e) => [e.art, e.titel])).toEqual([["planung", "Brotbacken"]]);
    expect((await u.anfrage(`/api/themen/${brot.themaId}`, { cookie })).status).toBe(200);

    expect((await u.anfrage(`/api/papierkorb/planung/${brot.id}/wiederherstellen`, { cookie, methode: "POST" })).status).toBe(204);
    jetzt = new Date("2027-01-09T09:00:00+01:00");
    expect(await namen(cookie)).toEqual(["Brotbacken", "Kardiologie"]);
  });

  test("ein anderer Endtermin bestimmt das Ende, auch ein am selben Tag neu eingetragener; Entfernen beendet nichts", async () => {
    await starten();
    const cookie = await personAnmelden(u, "ada");
    const andere = await planen(cookie, "Anderer", 4);
    const neue = await planen(cookie, "Neuer", 4);
    const entfernt = await planen(cookie, "Entfernt", 4);
    const lern = await planen(cookie, "Lerntermin", 4);
    const erster = await eintragen(cookie, andere.themaId, "2027-01-05");
    await eintragen(cookie, andere.themaId, "2027-01-08", "uebrige");
    expect(await erledigen(cookie, erster)).toBe(false);
    expect(await erledigen(cookie, await eintragen(cookie, neue.themaId, "2027-01-05"))).toBe(true);
    const spaeter = await eintragen(cookie, neue.themaId, "2027-01-20");
    await u.anfrage(`/api/termine/${await eintragen(cookie, entfernt.themaId, "2027-01-05")}`, { cookie, methode: "DELETE" });
    expect(await erledigen(cookie, await eintragen(cookie, lern.themaId, "2027-01-05", "lerntermin"))).toBe(false);

    jetzt = new Date("2027-01-08T12:00:00+01:00");
    expect(await namen(cookie)).toEqual(["Anderer", "Entfernt", "Lerntermin", "Neuer"]);
    jetzt = new Date("2027-01-09T12:00:00+01:00");
    expect(await namen(cookie)).toEqual(["Entfernt", "Lerntermin", "Neuer"]);
    // Fällt der neue Endtermin später weg, wirkt das alte "Erledigt" nicht nach.
    await u.anfrage(`/api/termine/${spaeter}`, { cookie, methode: "DELETE" });
    jetzt = new Date("2027-01-12T12:00:00+01:00");
    expect(await namen(cookie)).toEqual(["Entfernt", "Lerntermin", "Neuer"]);
  });
});

test("Abbrechen legt alle Teile mit ihren künftigen Lernterminen in den Papierkorb, Wiederherstellen geht je Thema (Ticket 600)", async () => {
  await starten();
  const cookie = await personAnmelden(u, "mara");
  const brot = await planen(cookie, "Brotbacken", 4);
  const herz = await planen(cookie, "Kardiologie", 6);
  await zeit(cookie, { maxStunden: 3 });
  await terminEintragen(cookie, brot.themaId, "2027-01-20");
  await terminEintragen(cookie, herz.themaId, "2027-01-12", "lerntermin");
  await bestaetigen(cookie, [lerntermin(brot.themaId, "2027-01-05"), lerntermin(brot.themaId, "2027-01-10"), lerntermin(herz.themaId, "2027-01-11")]);
  // Der erste Lerntermin ist vorbei und bleibt.
  jetzt = new Date("2027-01-06T09:00:00+01:00");

  expect((await u.anfrage("/api/planung", { cookie, methode: "DELETE" })).status).toBe(204);
  expect(await plan(cookie)).toMatchObject({ teile: [], lerntermine: [], zeit: { maxStunden: 3 } });
  expect((await papierkorb(cookie)).map((e) => [e.art, e.titel]).sort()).toEqual([["planung", "Brotbacken"], ["planung", "Kardiologie"]]);
  const daten = async () => (await termine(cookie)).map((x) => x.datum).sort();
  expect(await daten()).toEqual(["2027-01-05", "2027-01-12", "2027-01-20"]);
  for (const { themaId } of [brot, herz]) expect((await u.anfrage(`/api/themen/${themaId}`, { cookie })).status).toBe(200);

  expect((await u.anfrage(`/api/papierkorb/planung/${brot.id}/wiederherstellen`, { cookie, methode: "POST" })).status).toBe(204);
  expect((await plan(cookie)).teile.map((x) => [x.themaName, x.stunden])).toEqual([["Brotbacken", 4]]);
  expect(await daten()).toEqual(["2027-01-05", "2027-01-10", "2027-01-12", "2027-01-20"]);
});

test("die Reserve bleibt ausgeschaltet, bis eine neue Planung beginnt (Ticket 598)", async () => {
  await starten();
  const cookie = await personAnmelden(u, "ida");
  const { id } = await planen(cookie, "Kardiologie", 6);
  await zeit(cookie, { maxStunden: 3 });
  expect((await plan(cookie)).zeit?.reserve).toBe(true);
  await zeit(cookie, { reserve: false });
  await planen(cookie, "Brotbacken", 4);
  expect(await plan(cookie)).toMatchObject({ zeit: { reserve: false, maxStunden: 3 } });
  await u.anfrage("/api/planung", { cookie, methode: "DELETE" });
  await u.anfrage(`/api/papierkorb/planung/${id}/wiederherstellen`, { cookie, methode: "POST" });
  expect((await plan(cookie)).zeit?.reserve).toBe(false);
  await u.anfrage("/api/planung", { cookie, methode: "DELETE" });
  await planen(cookie, "Neurologie", 4);
  expect(await plan(cookie)).toMatchObject({ zeit: { reserve: true, maxStunden: 3 } });
});

test("Lerntermine in gesperrter Zeit nimmt der Server nicht an, ein neuer Vorschlag ersetzt nur die künftigen der Planung", async () => {
  await starten();
  const cookie = await personAnmelden(u, "lena");
  const { themaId } = await planen(cookie, "Kardiologie", 6);
  await zeit(cookie, { gesperrt: NACHTS });
  await u.anfrage("/api/termine", { cookie, body: { themaId, name: "Selbst", art: "lerntermin", datum: "2027-01-06" } });
  expect(await bestaetigen(cookie, [lerntermin(themaId, "2027-01-05", "06:30", "07:30")])).toBe(400);
  expect(await termine(cookie)).toHaveLength(1);

  await bestaetigen(cookie, [lerntermin(themaId, "2027-01-05"), lerntermin(themaId, "2027-01-08")]);
  jetzt = new Date("2027-01-06T09:00:00+01:00");
  await bestaetigen(cookie, [lerntermin(themaId, "2027-01-09")]);
  expect((await termine(cookie)).map((x) => [x.name, x.datum]).sort()).toEqual([
    ["Lernen", "2027-01-05"],
    ["Lernen", "2027-01-09"],
    ["Selbst", "2027-01-06"],
  ]);
});

test("der Datenexport enthält die Planung, auch die im Papierkorb, und Konto löschen löscht sie", async () => {
  await starten();
  const { cookie, passwort } = await personMitPasswort(u, "kim");
  await planen(cookie, "Kardiologie", 6);
  const { id } = await planen(cookie, "Brotbacken", 4);
  await u.anfrage("/api/planung/zeit", { cookie, methode: "PATCH", body: { maxStunden: 3.5 } });
  await u.anfrage(`/api/planung/themen/${id}`, { cookie, methode: "DELETE" });

  const dateien = zipLesen(new Uint8Array(await (await u.anfrage("/api/export", { cookie })).arrayBuffer()));
  const lesen = (pfad: string) => new TextDecoder().decode(dateien.get(pfad));
  expect(lesen("Tabellen/planung.json")).toContain("3.5");
  expect(lesen("Tabellen/planung_thema.json")).toContain("Ziel Kardiologie");
  expect(lesen("Papierkorb/Tabellen/planung_thema.json")).toContain("Ziel Brotbacken");

  expect((await u.anfrage("/api/konto", { cookie, methode: "DELETE", body: { passwort } })).status).toBeLessThan(300);
  // Scheitert, falls noch eine Zeile da ist: 1 / 0.
  await u.alsVerwaltung("SELECT 1 / (CASE WHEN (SELECT count(*) FROM planung) + (SELECT count(*) FROM planung_thema) = 0 THEN 1 ELSE 0 END)");
});
