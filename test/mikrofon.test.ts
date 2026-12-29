import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_MODELS, modelFile } from "@handy-computer/models";
import { afterEach, describe, expect, test, vi } from "vitest";
import { verbrauchLesen } from "../src/server/gateway";
import { lokaleUmschriftErstellen, UmschriftFehler, wavLesen, type LokaleUmschrift } from "../src/server/umschrift-lokal";
import { fehlerSchema, mikrofonSchema, umschriftSchema, type MikrofonAendern } from "../src/shared/schemas";
import { testordnerAnlegen } from "../scripts/testablage";
import { personAnmelden, TESTPREIS, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 662: Die Person wählt, worüber das Mikrofon umschreibt. Das Modell auf diesem Computer ist hier ein
// nachgestelltes Programm, Hugging Face eine Attrappe.

/** WAV mit 16 kHz, Mono, 16 Bit und den Abtastwerten `werte`. */
function wav(werte: number[], rate = 16_000): Uint8Array<ArrayBuffer> {
  const v = new DataView(new ArrayBuffer(44 + werte.length * 2));
  const text = (stelle: number, t: string) => { new TextEncoder().encode(t).forEach((z, i) => { v.setUint8(stelle + i, z); }); };
  text(0, "RIFF"); v.setUint32(4, 36 + werte.length * 2, true); text(8, "WAVEfmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, "data"); v.setUint32(40, werte.length * 2, true);
  werte.forEach((w, i) => { v.setInt16(44 + i * 2, w, true); });
  return new Uint8Array(v.buffer);
}
const TON = { daten: wav([0, 16_384, -32_768]), mediaType: "audio/wav" };

let u: Umgebung | null = null;
let lokal: LokaleUmschrift | null = null;
afterEach(async () => {
  lokal?.beenden();
  lokal = null;
  await u?.schliessen();
  u = null;
});

/** Eine lokale Umschrift, deren Programm `antwort` ausführt, wenn eine Aufnahme ankommt. */
function rechner({ antwort = "process.send({ nr, text: [ton.length, sprache, process.pid, process.env.GEHEIM ?? 'ohne'].join(' ') });", fetch, ruheMs }: { antwort?: string; fetch?: typeof globalThis.fetch; ruheMs?: number } = {}) {
  const ordner = testordnerAnlegen("turned-test-umschrift-");
  const programm = join(ordner, "programm.mjs");
  writeFileSync(programm, `process.once("disconnect", () => process.exit(0)); process.on("message", ({ nr, ton, sprache }) => { ${antwort} });`);
  const modelle = join(ordner, "modelle");
  mkdirSync(modelle);
  lokal = lokaleUmschriftErstellen({ ordner: modelle, programm, ...(fetch ? { fetch } : {}), ...(ruheMs ? { ruheMs } : {}) });
  const l = lokal;
  const empfohlen = l.modelle("de").find((m) => m.rollen.includes("best"));
  if (!empfohlen) throw new Error("kein empfohlenes Modell");
  const datei = (id: string) => {
    const m = ALL_MODELS.find((k) => k.id === id);
    if (!m) throw new Error("Modell fehlt");
    return join(modelle, modelFile(m).filename);
  };
  return { l, modelle, empfohlen, ablegen: (id: string) => { writeFileSync(datei(id), "gewichte"); } };
}

describe("die Modelle zur Wahl", () => {
  test("nur solche mit freier Lizenz, für Deutsch ist eines empfohlen, für Rätoromanisch gibt es keines", () => {
    const { l } = rechner();
    const deutsch = l.modelle("de");
    expect(deutsch.filter((m) => m.rollen.includes("best"))).toHaveLength(1);
    expect(deutsch.filter((m) => !["apache-2.0", "mit", "bsd-2-clause", "cc-by-4.0"].includes(m.lizenz))).toEqual([]);
    expect(deutsch.every((m) => !m.geladen)).toBe(true);
    expect(l.sprachen).toContain("de");
    expect(l.sprachen).not.toContain("rm");
  });
});

describe("die Aufnahme", () => {
  test("wird zu Abtastwerten von -1 bis 1, ein anderes Format lehnt Turned ab", () => {
    expect([...wavLesen(TON.daten)]).toEqual([0, 0.5, -1]);
    expect(() => wavLesen(wav([0], 44_100))).toThrow(UmschriftFehler);
    expect(() => wavLesen(new Uint8Array(100))).toThrow(UmschriftFehler);
  });
});

describe("Umschreiben auf diesem Computer", () => {
  test("ein Prozess für mehrere Aufnahmen, ohne die Schlüssel des Servers, nach der Ruhezeit ein neuer", async () => {
    vi.stubEnv("GEHEIM", "schluessel");
    const { l, empfohlen, ablegen } = rechner({ ruheMs: 300 });
    ablegen(empfohlen.id);
    const [eins, zwei] = await Promise.all([l.umschreiben(TON, empfohlen.id, "de"), l.umschreiben(TON, empfohlen.id, "de")]);
    vi.unstubAllEnvs();
    expect(eins).toMatch(/^3 de \d+ ohne$/);
    expect(zwei).toBe(eins);
    await new Promise((fertig) => setTimeout(fertig, 900));
    expect(await l.umschreiben(TON, empfohlen.id, "de")).not.toBe(eins);
  });

  test("ohne geladenes Modell, bei einem Fehler und bei einem Absturz erfährt die Person den Grund", async () => {
    const ohne = rechner();
    await expect(ohne.l.umschreiben(TON, ohne.empfohlen.id, "de")).rejects.toThrow("noch kein Modell geladen");
    const fehler = rechner({ antwort: "process.send({ nr, fehler: 'Datei kaputt' });" });
    fehler.ablegen(fehler.empfohlen.id);
    await expect(fehler.l.umschreiben(TON, fehler.empfohlen.id, "de")).rejects.toThrow("Datei kaputt");
    const absturz = rechner({ antwort: "process.exit(3);" });
    absturz.ablegen(absturz.empfohlen.id);
    await expect(absturz.l.umschreiben(TON, absturz.empfohlen.id, "de")).rejects.toThrow("abgestürzt");
  });
});

describe("Herunterladen", () => {
  const strom = (inhalt: string, ende: boolean) => new ReadableStream<Uint8Array>({ start: (s) => { s.enqueue(new TextEncoder().encode(inhalt)); if (ende) s.close(); } });

  test("eine Datei mit falscher Prüfsumme bleibt nicht liegen, der Grund steht im Vorgang", async () => {
    const adressen: string[] = [];
    const { l, modelle, empfohlen } = rechner({ fetch: (adresse) => { adressen.push(adresse instanceof Request ? adresse.url : String(adresse)); return Promise.resolve(new Response(strom("falsch", true))); } });
    expect(l.herunterladen("gibt-es-nicht")).toBe(false);
    expect(l.herunterladen(empfohlen.id)).toBe(true);
    await expect.poll(() => l.vorgang()?.fehler).toContain("Prüfsumme");
    expect(adressen[0]).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}\//);
    expect(readdirSync(modelle)).toEqual([]);
    expect(l.modelle("de").some((m) => m.geladen)).toBe(false);
  });

  test("eines zugleich, Abbrechen räumt auf und meldet keinen Fehler", async () => {
    // Wie das echte fetch: Ein Abbruch beendet den Strom.
    const { l, modelle, empfohlen } = rechner({
      fetch: (_, init) => Promise.resolve(new Response(strom("anfang", false).pipeThrough(new TransformStream(), init?.signal ? { signal: init.signal } : {}))),
    });
    expect(l.herunterladen(empfohlen.id)).toBe(true);
    await expect.poll(() => l.vorgang()?.geladen).toBe(6);
    expect(l.herunterladen(empfohlen.id)).toBe(false);
    l.abbrechen();
    await expect.poll(() => l.vorgang()).toBeNull();
    expect(readdirSync(modelle)).toEqual([]);
  });

  test("Löschen entfernt die Datei, auch während ein Prozess sie offen hält", async () => {
    const { l, modelle, empfohlen, ablegen } = rechner();
    ablegen(empfohlen.id);
    await l.umschreiben(TON, empfohlen.id, "de");
    await l.loeschen(empfohlen.id);
    expect(readdirSync(modelle)).toEqual([]);
  });
});

describe("die Wahl der Person", () => {
  const umgebung = () => { if (!u) throw new Error("Umgebung fehlt"); return u; };
  const stand = async (cookie: string) => mikrofonSchema.parse(await (await umgebung().anfrage("/api/mikrofon", { cookie })).json());
  const aendern = (cookie: string, body: MikrofonAendern) => umgebung().anfrage("/api/mikrofon", { cookie, methode: "PATCH", body });
  const umschreiben = (cookie: string) => {
    const formular = new FormData();
    formular.set("ton", new File([TON.daten], "aufnahme.wav", { type: "audio/wav" }));
    return umgebung().anfrage("/api/umschrift", { cookie, body: formular });
  };

  test("ohne Wahl Deepgram; läuft Turned nicht lokal, steht dieser Computer nicht zur Wahl", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "mia");
    expect(await stand(cookie)).toEqual({ weg: "deepgram", modell: null, rechner: null });
    expect((await aendern(cookie, { weg: "rechner" })).status).toBe(400);
  });

  test("das angebundene Modell bekommt den Ton, der Verbrauch zählt als Umschrift", async () => {
    u = await umgebungErstellen(["google/umschrift.sse"], { anbieter: "google", modell: "gemini-flash-latest" }, { katalog: { preis: () => ({ ...TESTPREIS, eingabeTon: 8 }) } });
    const cookie = await personAnmelden(u, "mia");
    expect((await stand(cookie)).modell).not.toBeNull();
    expect((await aendern(cookie, { weg: "modell" })).status).toBe(200);

    const antwort = await umschreiben(cookie);

    expect(umschriftSchema.parse(await antwort.json())).toEqual({ text: "Die Vorlast dehnt die Kammer, dann steigt das Schlagvolumen." });
    expect(JSON.stringify(u.api.anfragen[0])).toContain('"mimeType":"audio/wav"');
    const personId = (await u.auth.api.getSession({ headers: new Headers({ cookie }) }))?.user.id ?? "";
    expect((await verbrauchLesen(u.db, personId))[0]).toMatchObject({ zweck: "umschrift" });
  });

  test("versteht das angebundene Modell keinen Ton, sagt Turned das und ruft niemanden", async () => {
    u = await umgebungErstellen([]);
    const cookie = await personAnmelden(u, "mia");
    await aendern(cookie, { weg: "modell" });
    const antwort = await umschreiben(cookie);
    expect(antwort.status).toBe(422);
    expect(fehlerSchema.parse(await antwort.json()).code).toBe("kein_audio");
    expect(u.api.anfragen).toEqual([]);
  });

  test("auf diesem Computer: Sprache der Oberfläche und empfohlenes Modell vorgewählt, ohne Modell der Grund, danach der Text", async () => {
    const { l, empfohlen, ablegen } = rechner();
    u = await umgebungErstellen([], undefined, { lokaleUmschrift: l });
    const cookie = await personAnmelden(u, "mia");
    await aendern(cookie, { weg: "rechner" });
    expect((await stand(cookie)).rechner).toMatchObject({ sprache: "de", modell: empfohlen.id });

    const ohne = await umschreiben(cookie);
    expect(ohne.status).toBe(502);
    expect(fehlerSchema.parse(await ohne.json()).grund?.wortlaut).toContain("noch kein Modell geladen");

    ablegen(empfohlen.id);
    expect(umschriftSchema.parse(await (await umschreiben(cookie)).json()).text).toMatch(/^3 de /);
    expect(u.api.anfragen).toEqual([]);

    // Versteht das gewählte Modell die neue Sprache nicht, gilt dort das empfohlene.
    await aendern(cookie, { sprache: "en" });
    const englisch = (await stand(cookie)).rechner;
    expect(englisch?.modelle.find((m) => m.id === englisch.modell)?.rollen).toContain("best");
    expect((await aendern(cookie, { sprache: "rm" })).status).toBe(400);
  });
});
