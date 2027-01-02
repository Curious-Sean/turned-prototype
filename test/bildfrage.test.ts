import { afterEach, expect, test } from "vitest";
import { bildsucheErstellen, type Bildabruf } from "../src/server/bildsuche";
import type { Einordnung } from "../src/server/entscheider";
import { versucheLesen } from "../src/server/versuch";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type Gespraech, type SchrittEingabe } from "../src/shared/schemas";
import type { Aufnahme } from "../scripts/aufnahme";
import { pngBauen } from "./png";
import { ANTWORT_MIT_BEGRUENDUNG, alleEreignisse, hochladen, idAus, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 769: Die Person bittet um ein echtes Bild zur offenen Frage. Messages-API und Bilddienste sind nachgestellt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const BITTE = "Zeig mir bitte ein Foto davon.";
const BILDBITTE: Einordnung = { weiterleitung: "bildfrage", eigenerVersuch: false, diagrammArt: null, lernhandlung: "ki_denkt", art: "material_erstellen_lassen", konfidenz: null };
const OFFEN = "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?";
/** Steht in allem, was die Lösung nennt: Titel, Quelle, Adresse und Beschreibung des Bilds. */
const LOESUNG = "Geheimbefund";

/** Lena startet eine Session zu zwei Lernzielen mit zwei Dokumenten, Turny plant sie mit plan.sse. */
async function sessionMitPlan(umgebung: Umgebung, cookie: string): Promise<string> {
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const datei of [
    { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." },
    { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." },
  ]) {
    const hochgeladen = await hochladen(umgebung, cookie, themaId, datei);
    dokumentIds.push(((await hochgeladen.json()) as { id: string }).id);
  }
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: [
            { wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [0] },
          ],
        },
      })
    ).json(),
  );
  const gestartet = await umgebung.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds, lernzielIds: lernziele.map((l) => l.id) },
  });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return id;
}

async function gespraech(umgebung: Umgebung, cookie: string, id: string): Promise<Gespraech> {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie });
  expect(antwort.status).toBe(200);
  return gespraechSchema.parse(await antwort.json());
}

async function eingeben(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Eine Antwort des Modells in fester Form. */
function sagt(inhalt: unknown): Aufnahme {
  return {
    datei: "websuche-suchtext.sse",
    ersetzen: { von: String.raw`\"digoxin heart failure mortality guideline\"\n`, durch: JSON.stringify(JSON.stringify(inhalt)).slice(1, -1) },
  };
}

const BIS_ZUR_LERNZIELFRAGE = ["plan.sse", "schritt-vermutung.sse", "schritt-erklaerung.sse", "schritt-frage.sse"];

async function bisZurLernzielfrage(aufnahmen: (string | Aufnahme)[], bildabruf: Bildabruf) {
  u = await umgebungErstellen([...BIS_ZUR_LERNZIELFRAGE, ...aufnahmen], undefined, {
    bildabruf,
    entscheider: () => ({ einordnen: (e) => Promise.resolve(e.text === BITTE ? BILDBITTE : ANTWORT_MIT_BEGRUENDUNG) }),
  });
  const cookie = await personAnmelden(u, "lena");
  const id = await sessionMitPlan(u, cookie);
  await eingeben(u, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await eingeben(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await eingeben(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  return { u, cookie, id };
}

const json = (inhalt: unknown) => Promise.resolve({ daten: Buffer.from(JSON.stringify(inhalt)), typ: "application/json" });

/** Die Antwort von Wikimedia mit einem Bild. */
const wikimediaBild = (datei: string) => ({
  query: {
    pages: [
      {
        title: `File:${datei}.jpg`,
        imageinfo: [
          {
            url: `https://upload.wikimedia.org/wikipedia/commons/1/17/${datei}.jpg`,
            descriptionurl: `https://commons.wikimedia.org/wiki/File:${datei}.jpg`,
            extmetadata: { Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Ada">Ada Beispiel</a>' }, LicenseShortName: { value: "CC BY-SA 4.0" } },
          },
        ],
      },
    ],
  },
});

test("Turny öffnet einen Artikel, und die Lösung erreicht die Oberfläche erst nach der Antwort", async () => {
  const adressen: string[] = [];
  const { u, cookie, id } = await bisZurLernzielfrage(
    [
      sagt({ weg: "wikipedia", name: "Left ventricle", bilder: [] }),
      sagt({ wahl: 1, deutlich: true, zeigt: `${LOESUNG} der linken Kammer`, frage: "neu" }),
      // Das Modell nennt die Lösung neben der Frage. Auch dieser Satz darf nicht hinaus.
      { datei: "abweichung-leichter.sse", ersetzen: { von: "<fragedaten>", durch: `Du siehst einen ${LOESUNG}. <fragedaten>` } },
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ],
    (adresse, was) => {
      adressen.push(adresse);
      return was === "bild" ? Promise.resolve({ daten: Buffer.from(pngBauen(300, 200)), typ: "image/png" }) : json(wikimediaBild(LOESUNG));
    },
  );

  const ereignisse = await eingeben(u, cookie, id, { text: BITTE, sicherheit: null });
  expect(ereignisse.at(-1)).toMatchObject({ art: "fertig", nachricht: { text: "Hier ist ein Bild dazu.\n\n<frage>Was senken ACE-Hemmer?</frage>" } });
  const vorher = await gespraech(u, cookie, id);
  expect(vorher.offen).toMatchObject({ art: "lernzielfrage", text: "Was senken ACE-Hemmer?" });
  const skizzeId = vorher.nachrichten.at(-1)?.skizzeId ?? "";
  const bild = await u.anfrage(`/api/skizzen/${skizzeId}/bild`, { cookie });
  expect(bild.headers.get("content-type")).toBe("image/png");
  const skizze = await (await u.anfrage(`/api/skizzen/${skizzeId}`, { cookie })).text();
  const koepfe = JSON.stringify([...bild.headers]);
  expect(JSON.stringify(ereignisse) + JSON.stringify(vorher) + skizze + koepfe).not.toContain(LOESUNG);

  // Hinaus ging nur der Name des Artikels, und das Modell bekam den Text der Person dafür nicht.
  expect(adressen.map((a) => [new URL(a).hostname, new URL(a).searchParams.get("titles")])).toEqual([
    ["en.wikipedia.org", "Left ventricle"],
    ["upload.wikimedia.org", null],
  ]);
  expect(JSON.stringify(u.api.anfragen[4])).not.toContain(BITTE);

  await eingeben(u, cookie, id, { text: "Die Nachlast, das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  const nachher = await gespraech(u, cookie, id);
  expect(nachher.nachrichten.find((n) => n.skizzeId === skizzeId)?.bildangaben).toEqual({
    zeigt: `${LOESUNG} der linken Kammer`,
    quelle: "Wikimedia Commons",
    url: `https://commons.wikimedia.org/wiki/File:${LOESUNG}.jpg`,
    lizenz: "CC BY-SA 4.0",
    urheber: "Ada Beispiel",
    suchbegriff: "Left ventricle",
  });
  const versuche = await versucheLesen(u.db, idAus(cookie), id);
  expect(versuche.map((v) => [v.art, v.frage, v.ergebnis])).toEqual([
    ["vermutung", expect.any(String), null],
    ["lernzielfrage", "Was senken ACE-Hemmer?", "richtig"],
  ]);
});

test("findet Turny kein zuverlässiges Bild, sagt er es, und die offene Frage bleibt ohne Versuch stehen", async () => {
  const { u, cookie, id } = await bisZurLernzielfrage(
    [sagt({ weg: "commons", name: "Left ventricle", bilder: [] }), sagt({ wahl: 0, deutlich: false, zeigt: "", frage: "bleibt" }), sagt({ weg: "keines", name: "", bilder: [] })],
    (_, was) => (was === "bild" ? Promise.resolve({ daten: Buffer.from(pngBauen(300, 200)), typ: "image/png" }) : json(wikimediaBild("Herz"))),
  );

  const ereignisse = await eingeben(u, cookie, id, { text: BITTE, sicherheit: null });
  expect(ereignisse.at(-1)).toMatchObject({ art: "fertig", nachricht: { text: `Ich habe kein Bild gefunden, das zuverlässig zu deiner Frage passt. Deine Frage bleibt stehen.\n\n<frage>${OFFEN}</frage>` } });
  const danach = await gespraech(u, cookie, id);
  expect(danach.offen).toMatchObject({ art: "lernzielfrage", text: OFFEN });
  expect(danach.nachrichten.at(-1)?.skizzeId).toBeUndefined();
  expect((await versucheLesen(u.db, idAus(cookie), id)).at(-1)).toMatchObject({ art: "lernzielfrage", frage: OFFEN, beantwortet: false });
});

/** Die Bildsuche mit Websuche. Das Modell gibt `antworten` der Reihe nach, das Web liefert ein Bild oder fällt aus. */
function sucheMitWeb(antworten: unknown[], web: () => Promise<{ url: string; titel: string }[]>, gesehen: string[] = [], seite = '<img src="/brot.jpg" alt="Brot">') {
  const suche = bildsucheErstellen({
    gateway: { geformt: (_, schema) => Promise.resolve(schema.parse(antworten.shift())), suchtImWeb: () => Promise.resolve(null) },
    websuche: { suchdienst: () => Promise.resolve("tavily"), einzeln: web } as unknown as Parameters<typeof bildsucheErstellen>[0]["websuche"],
    abrufen: (_, was) =>
      was === "bild"
        ? Promise.resolve({ daten: Buffer.from(pngBauen(300, 200)), typ: "image/png" })
        : was === "html"
          ? Promise.resolve({ daten: Buffer.from(seite), typ: "text/html" })
          : json(wikimediaBild("Brot")),
  });
  return suche({ personId: "p", sessionId: "s", sprache: "de", frage: "Was ist das?", punkte: [], ersetzbar: true, gesehen });
}
const WIKIPEDIA = { weg: "wikipedia", name: "Bread", bilder: [] };
const WEB = { weg: "web", name: "bread", bilder: [] };
const UNDEUTLICH = { wahl: 1, deutlich: false, zeigt: "Brot", frage: "bleibt" };
const fundImWeb = () => Promise.resolve([{ url: "https://brot.example/", titel: "Brot" }]);

test("nach einem undeutlichen Bild bei Wikimedia zählt das deutliche aus dem Web, ohne eines das undeutliche", async () => {
  expect((await sucheMitWeb([WIKIPEDIA, UNDEUTLICH, WEB, { ...UNDEUTLICH, deutlich: true }], fundImWeb))?.angaben.quelle).toBe("brot.example");
  expect((await sucheMitWeb([WIKIPEDIA, UNDEUTLICH, WEB, { weg: "keines", name: "", bilder: [] }], () => Promise.resolve([])))?.angaben.quelle).toBe("Wikimedia Commons");
});

test("ein bekanntes Bild von Wikimedia kommt auch in anderer Grösse nicht noch einmal", async () => {
  const gesehen = ["https://thumb.wikimedia.org/wikipedia/commons/thumb/1/17/Brot.jpg/960px-Brot.jpg?utm_source=commons.wikimedia.org"];
  expect((await sucheMitWeb([WIKIPEDIA, WEB, { ...UNDEUTLICH, deutlich: true }], fundImWeb, gesehen))?.angaben.quelle).toBe("brot.example");
});

test("auf einer Webseite verdrängen Logos das gesuchte Bild nicht, auch wenn es nur in noscript steht", async () => {
  const logos = Array.from({ length: 8 }, (_, i) => `<img src="/logo${String(i)}.png" alt="Logo">`).join("");
  const seite = `${logos}<noscript><img src="/brot.jpg" alt="Fresh bread"></noscript>`;
  expect((await sucheMitWeb([WEB, { ...UNDEUTLICH, deutlich: true }], fundImWeb, [], seite))?.angaben.bild).toBe("https://brot.example/brot.jpg");
});
