import { afterEach, expect, test } from "vitest";
import type { Einordnung } from "../src/server/entscheider";
import { ueberspringenLesen, versucheLesen } from "../src/server/versuch";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type Gespraech, type SchrittEingabe } from "../src/shared/schemas";
import { ANTWORT_MIT_BEGRUENDUNG, alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Feinfrage und Reaktion nach der Grobfrage, Ticket 110. Siehe 03-lernablauf.md, "Abweichung". Die Messages-API ist
// durch Aufnahmen ersetzt, der Entscheider durch eine feste Einordnung.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

const MOTIVATIONAL: Einordnung = {
  weiterleitung: "abweichung",
  eigenerVersuch: false,
  diagrammArt: null,
  lernhandlung: "kein_lernanliegen",
  art: "organisatorisches",
  konfidenz: null,
};
const WOZU = "Wozu brauch ich das überhaupt?";
const EINSCHAETZUNG = "Wie gut kannst du „Der Kreislauf“ schon? Welche Unterthemen sitzen besser, welche schlechter?";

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

/** Die Person wählt in der Grobfrage eine Gruppe, Turny stellt die Feinfrage als Stream. */
async function gruppeWaehlen(umgebung: Umgebung, cookie: string, id: string, nachrichtId: string, gruppe: string) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/grobfragen/${nachrichtId}`, { cookie, body: { gruppe } });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** Die Anfrage an die API als Text, um darin zu suchen. */
function anfrage(umgebung: Umgebung, nr: number): string {
  return JSON.stringify(umgebung.api.anfragen[nr]);
}

test("Feinfrage mit Vermutungen, Zurück, Klick mit dem Ablauf der Gruppe, eigene Worte ohne feste Regel, zurück zur offenen Frage", async () => {
  u = await umgebungErstellen(
    ["plan.sse", "abweichung-feinfrage.sse", "abweichung-feinfrage.sse", "abweichung-gespraech.sse", "abweichung-zurueck.sse"],
    undefined,
    { entscheider: MOTIVATIONAL },
  );
  const cookie = await personAnmelden(u, "lena");
  const id = await sessionMitPlan(u, cookie);
  const [ereignis] = await eingeben(u, cookie, id, { text: WOZU, sicherheit: null });
  const nachrichtId = ereignis?.art === "grobfrage" ? ereignis.nachrichtId : "";

  // Grobfrage: eine Wahl. Turny fragt in dieser Gruppe nach, die Vermutungen sieht die Person als Knöpfe, nicht im Text.
  const fein = await gruppeWaehlen(u, cookie, id, nachrichtId, "sinnlos");
  expect(anfrage(u, 1)).toContain("Vorgabe: Feinfrage nach einer Abweichung. Gruppe „Fühlt sich sinnlos an“.");
  expect(JSON.stringify(fein)).not.toContain("vermutung");
  const feinfrage = {
    text: "Danke. Ich vermute eins davon, was passt am ehesten?",
    vermutungen: ["Ich habe Angst, Fehler zu machen", "Es muss perfekt sitzen"],
  };
  expect((await gespraech(u, cookie, id)).grobfragen).toEqual([{ nachrichtId, gewaehlt: "sinnlos", feinfrage, laeuft: false }]);

  // Die Wahl gilt, bis die Person "Zurück" drückt: Eine zweite Wahl daneben weist der Code ab.
  const nochmal = await u.anfrage(`/api/sessions/${id}/grobfragen/${nachrichtId}`, { cookie, body: { gruppe: "prozess" } });
  expect(nochmal.status).toBe(409);

  // "Zurück" zeigt die Grobfrage wieder, die neue Wahl ersetzt die erste.
  const zurueck = await u.anfrage(`/api/sessions/${id}/grobfragen/${nachrichtId}/zurueck`, { cookie, methode: "POST" });
  expect(zurueck.status).toBe(204);
  expect((await gespraech(u, cookie, id)).grobfragen).toEqual([{ nachrichtId, gewaehlt: null, feinfrage: null, laeuft: false }]);
  await gruppeWaehlen(u, cookie, id, nachrichtId, "angst");
  expect(anfrage(u, 2)).toContain("Vorgabe: Feinfrage nach einer Abweichung. Gruppe „Angst und Anspannung“.");
  expect((await gespraech(u, cookie, id)).grobfragen).toEqual([{ nachrichtId, gewaehlt: "angst", feinfrage, laeuft: false }]);

  // Klick auf eine Vermutung: Der Code gibt Turny den Ablauf der Gruppe vor. Die offene Frage bleibt, ohne Bewertung.
  const klick = await eingeben(u, cookie, id, { text: "Es muss perfekt sitzen", sicherheit: null, vermutung: 1 });
  expect(klick.at(-1)).toMatchObject({ art: "fertig" });
  expect(anfrage(u, 3)).toContain("Vorgabe: Reaktion nach einer Abweichung. Die Person hat deine Vermutung angeklickt. Folge dem Ablauf der Gruppe „Angst und Anspannung“");
  const nachKlick = await gespraech(u, cookie, id);
  expect(nachKlick.nachrichten.slice(-3).map((n) => [n.rolle, n.text])).toEqual([
    ["turny", feinfrage.text],
    ["person", "Es muss perfekt sitzen"],
    ["turny", "Du hast Angst, Fehler zu machen. Hier darfst du Fehler machen, niemand vergleicht. Woher kommt die Anspannung gerade?"],
  ]);
  expect(nachKlick.grobfragen).toEqual([{ nachrichtId, gewaehlt: "angst", feinfrage: null, laeuft: true }]);
  expect(nachKlick.offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
  expect(nachKlick.bewertungen).toEqual([]);

  // Eigene Worte: keine feste Regel mehr, und kein Entscheider, der daraus eine neue Grobfrage machte. Turny kehrt zur
  // offenen Frage zurück, damit endet das Gespräch zur Abweichung.
  const eigene = await eingeben(u, cookie, id, { text: "Atmen hilft mir meistens.", sicherheit: null });
  expect(eigene.at(-1)).toMatchObject({ art: "fertig" });
  expect(anfrage(u, 4)).toContain("Vorgabe: Gespräch nach einer Abweichung. Die Person antwortet in eigenen Worten. Du wählst selbst, wie du reagierst.");
  expect(anfrage(u, 4)).not.toContain("angeklickt. Folge");
  const ende = await gespraech(u, cookie, id);
  expect(ende.nachrichten.at(-1)).toMatchObject({ rolle: "turny", text: `Atmen ist ein guter Anker. Dann zurück zur Frage von vorhin.\n\n<frage>${EINSCHAETZUNG}</frage>` });
  expect(ende.grobfragen).toEqual([{ nachrichtId, gewaehlt: "angst", feinfrage: null, laeuft: false }]);
  expect(ende.offen).toEqual({ art: "einschaetzung", text: EINSCHAETZUNG });
  expect(u.api.anfragen).toHaveLength(5);
});

test("eine leichtere Frage ersetzt die offene Lernzielfrage und wird bewertet, die ersetzte zählt weder als Versuch noch als übersprungen", async () => {
  u = await umgebungErstellen(
    [
      "plan.sse",
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "abweichung-feinfrage.sse",
      "abweichung-leichter.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
    ],
    undefined,
    { entscheider: () => ({ einordnen: (e) => Promise.resolve(e.text === WOZU ? MOTIVATIONAL : ANTWORT_MIT_BEGRUENDUNG) }) },
  );
  const cookie = await personAnmelden(u, "lena");
  const id = await sessionMitPlan(u, cookie);
  await eingeben(u, cookie, id, { text: "Neu für mich", sicherheit: null, neuFuerMich: true });
  await eingeben(u, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await eingeben(u, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  const vorher = await gespraech(u, cookie, id);
  expect(vorher.offen).toMatchObject({ art: "lernzielfrage", text: "Ein Patient nimmt neu einen ACE-Hemmer. Was ändert sich für sein Herz, und warum?" });

  const [ereignis] = await eingeben(u, cookie, id, { text: WOZU, sicherheit: null });
  const nachrichtId = ereignis?.art === "grobfrage" ? ereignis.nachrichtId : "";
  await gruppeWaehlen(u, cookie, id, nachrichtId, "prozess");
  await eingeben(u, cookie, id, { text: "Ich will einfach nur fertig werden.", sicherheit: null });
  // Die Vorgabe nennt Turny die offene Frage und das Lernziel, zu dem die leichtere Frage Bewertungspunkte braucht.
  expect(anfrage(u, 5)).toContain("Leichtere Frage: mit <fragedaten> zu L1.");

  const ersetzt = await gespraech(u, cookie, id);
  expect(ersetzt.offen).toEqual({ art: "lernzielfrage", text: "Was senken ACE-Hemmer?", eigenschaften: [] });
  expect(ersetzt.grobfragen).toEqual([{ nachrichtId, gewaehlt: "prozess", feinfrage: null, laeuft: false }]);
  expect(ersetzt.bewertungen).toEqual([]);

  // Die Antwort gilt der leichteren Frage und wird an ihren Bewertungspunkten bewertet.
  await eingeben(u, cookie, id, { text: "Die Nachlast, das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  const personId = sitzung?.user.id ?? "";
  const versuche = await versucheLesen(u.db, personId, id);
  expect(versuche.map((v) => [v.art, v.frage, v.beantwortet])).toEqual([
    ["vermutung", expect.any(String), true],
    ["lernzielfrage", "Was senken ACE-Hemmer?", true],
  ]);
  expect(versuche[1]).toMatchObject({ antwort: "Die Nachlast, das Herz pumpt gegen weniger Druck.", ergebnis: "richtig" });
  expect(versuche[1]?.punkte.map((p) => [p.wortlaut, p.urteil])).toEqual([
    ["ACE-Hemmer senken die Nachlast", "vorhanden"],
    ["Das Herz pumpt gegen einen tieferen Druck", "vorhanden"],
  ]);
  expect(await ueberspringenLesen(u.db, personId, id)).toEqual([]);
  expect((await gespraech(u, cookie, id)).bewertungen).toHaveLength(1);
});
