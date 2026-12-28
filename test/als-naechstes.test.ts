import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { versucheLesen } from "../src/server/versuch";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type Session } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Tickets 553 und 593: "Als Nächstes lernen" an einem Lernziel im Plan der Session. Turny wechselt sofort, die laufende
// Frage geht verloren. Das unterbrochene Lernziel bleibt offen und folgt nach dem gewählten.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** plan-zwei-schritte.sse mit L2 und L3 im zweiten Schritt. */
const PLAN: Aufnahme = {
  datei: "plan-zwei-schritte.sse",
  ersetzen: { von: String.raw`\"lernziele\":[\"L2\"]`, durch: String.raw`\"lernziele\":[\"L2\",\"L3\"]` },
};

const FEHLER: Aufnahme = { datei: "anbieter-fehler.json", status: 400 };

async function personVon(umgebung: Umgebung, cookie: string): Promise<string> {
  const sitzung = await umgebung.auth.api.getSession({ headers: new Headers({ cookie }) });
  if (!sitzung) throw new Error("Keine Sitzung");
  return sitzung.user.id;
}

/** Session mit den Stücken "Der Kreislauf" (L1, läuft) und "Wie ACE-Hemmer wirken" (L2, L3). */
async function sessionStarten(aufnahmen: (string | Aufnahme)[]) {
  u = await umgebungErstellen([PLAN, ...aufnahmen]);
  const umgebung = u;
  const cookie = await personAnmelden(umgebung, "lena");
  const themaId = await themaAnlegen(umgebung, cookie, "Herzinsuffizienz");
  const dokumentIds: string[] = [];
  for (const daten of ["ACE-Hemmer senken die Nachlast.", "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft."]) {
    const antwort = await hochladen(umgebung, cookie, themaId, { name: `${String(dokumentIds.length)}.txt`, daten });
    dokumentIds.push(((await antwort.json()) as { id: string }).id);
  }
  const lernziele = lernzielListeSchema.parse(
    await (
      await umgebung.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: {
          lernziele: ["den Kreislauf beschreiben", "erklären, wie ACE-Hemmer wirken", "Nebenwirkungen nennen"].map((wortlaut) => ({
            wortlaut,
            denkstufe: "remember",
            erkennbarAn: "",
            grundlagen: [],
          })),
        },
      })
    ).json(),
  );
  const [l1, l2, l3] = lernziele.map((l) => l.id) as [string, string, string];
  const gestartet = await umgebung.anfrage("/api/sessions", { cookie, body: { themaId, dokumentIds, lernzielIds: [l1, l2, l3] } });
  const { id } = sessionSchema.parse(await gestartet.json());
  await umgebung.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" });
  return {
    l1,
    l2,
    l3,
    springen: async (lernziel: string) => {
      const antwort = await umgebung.anfrage(`/api/sessions/${id}/als-naechstes`, { cookie, body: { lernziel } });
      return antwort.status === 200 ? alleEreignisse(antwort) : antwort.status;
    },
    alsAufgabe: (lernziel: string) => umgebung.anfrage(`/api/lernziele/${lernziel}`, { methode: "PATCH", cookie, body: { aufgabe: true } }),
    versuche: async () => (await versucheLesen(umgebung.db, await personVon(umgebung, cookie), id)).map((v) => [v.art, v.lernziel, v.beantwortet, v.ergebnis]),
    pfadSetzen: async (folge: string[], stand: number) =>
      (await umgebung.anfrage(`/api/sessions/${id}/pfad`, { methode: "PUT", cookie, body: { folge, stand } })).status,
    antworten: async (text: string, sicherheit: number | null) => {
      const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: { text, sicherheit } });
      expect(antwort.status).toBe(200);
      return alleEreignisse(antwort);
    },
    session: async () => sessionSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}`, { cookie })).json()),
    gespraech: async () => gespraechSchema.parse(await (await umgebung.anfrage(`/api/sessions/${id}/gespraech`, { cookie })).json()),
    sitzung: (nr: number) => /<sitzung>([^]*?)<\/sitzung>/.exec(JSON.stringify(umgebung.api.anfragen.at(nr)))?.[1] ?? "",
  };
}

const stuecke = (s: Session) => (s.plan ?? []).map((p) => [p.name, p.status, p.lernziele.map((l) => l.kurznummer).join(" ")]);

describe("Als Nächstes lernen", () => {
  test("mitten in der Schleife beginnt das gewählte Lernziel sofort, die offene Frage hinterlässt keinen Versuch, das unterbrochene kommt danach", async () => {
    const s = await sessionStarten([
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-frage.sse",
      "bewertung-teilweise.sse",
      "schritt-schleife-eingrenzen.sse",
      FEHLER,
      "schritt-erledigt.sse",
      "schritt-vermutung.sse",
    ]);
    await s.antworten("Weiss nicht", null);
    await s.antworten("Weniger Druck?", 50);
    await s.antworten("Der Druck sinkt.", 50);
    await s.antworten("Die Nachlast sinkt.", 50);
    const vorher = { plan: stuecke(await s.session()), offen: (await s.gespraech()).offen, versuche: await s.versuche() };
    expect(vorher.offen?.art).toBe("schleife");
    expect(vorher.versuche.map(([art, , beantwortet]) => [art, beantwortet])).toEqual([["vermutung", true], ["lernzielfrage", true], ["schleife", false]]);

    // Scheitert das Modell, steht die alte Frage noch offen, und der Sprung geht noch einmal.
    expect(await s.springen(s.l3)).toContainEqual(expect.objectContaining({ art: "fehler" }));
    expect({ plan: stuecke(await s.session()), offen: (await s.gespraech()).offen, versuche: await s.versuche() }).toEqual(vorher);

    expect(await s.springen(s.l3)).toContainEqual(expect.objectContaining({ art: "fertig" }));
    expect(s.sitzung(-1)).toContain("Die Person hat L3 als Nächstes gewählt.");
    expect(await s.versuche()).toEqual(vorher.versuche.slice(0, 2));
    expect(stuecke(await s.session())).toEqual([
      ["Wie ACE-Hemmer wirken", "laeuft", "L3"],
      ["Der Kreislauf", "offen", "L1"],
      ["Wie ACE-Hemmer wirken", "offen", "L2"],
    ]);
    expect((await s.gespraech()).offen).toMatchObject({ art: "einschaetzung", text: expect.stringContaining("Wie ACE-Hemmer wirken") as unknown });

    // Zurück zum unterbrochenen: Turny beginnt mit der Vermutung, das Gespräch davor steht noch da.
    await s.springen(s.l1);
    expect(stuecke(await s.session())).toEqual([
      ["Der Kreislauf", "laeuft", "L1"],
      ["Wie ACE-Hemmer wirken", "offen", "L3 L2"],
    ]);
    const g = await s.gespraech();
    expect(g.offen?.art).toBe("vermutung");
    expect(g.nachrichten.filter((n) => n.rolle === "person").map((n) => n.text)).toEqual(["Weiss nicht", "Weniger Druck?", "Der Druck sinkt.", "Die Nachlast sinkt."]);

    // Fällt ein Stück mit Gespräch weg, bleibt das Gespräch.
    expect(await s.pfadSetzen([s.l1], (await s.session()).planStand)).toBe(200);
    expect(stuecke(await s.session())).toEqual([["Der Kreislauf", "laeuft", "L1"]]);
    expect((await s.gespraech()).nachrichten.map((n) => n.text)).toEqual(g.nachrichten.map((n) => n.text));
  });

  test("in einer Aufgabe zählt die beantwortete Etappe weiter, die offene und die übrigen entfallen, die Aufgabe bleibt offen", async () => {
    const s = await sessionStarten([
      "schritt-vermutung.sse",
      "schritt-erklaerung.sse",
      "schritt-aufgabe.sse",
      "bewertung-richtig.sse",
      "schritt-nach-frage.sse",
      "schritt-erledigt.sse",
      "schritt-vermutung.sse",
    ]);
    await s.alsAufgabe(s.l1);
    await s.antworten("Weiss nicht", null);
    await s.antworten("Weniger Druck?", 50);
    await s.antworten("Der Druck sinkt.", 50);
    await s.antworten("Er senkt die Nachlast, das Herz pumpt mit weniger Kraft.", 70);
    const vorher = await s.versuche();
    expect(vorher.map(([art, , beantwortet]) => [art, beantwortet])).toEqual([["vermutung", true], ["aufgabe", true], ["aufgabe", false]]);

    await s.springen(s.l3);
    expect(await s.versuche()).toEqual(vorher.slice(0, 2));
    expect(stuecke(await s.session()).slice(0, 2)).toEqual([
      ["Wie ACE-Hemmer wirken", "laeuft", "L3"],
      ["Der Kreislauf", "offen", "L1"],
    ]);
    // Die nächste Antwort gilt der neuen Frage, nicht der nächsten Etappe.
    await s.antworten("Weiss nicht", null);
    expect((await s.gespraech()).offen?.art).toBe("vermutung");
  });

  test("im selben Stück rückt das Lernziel vor, ohne neue Einstiegsfrage", async () => {
    const s = await sessionStarten(["schritt-erledigt.sse", "schritt-erledigt.sse", "schritt-vermutung.sse", "schritt-vermutung.sse"]);
    expect(await s.springen(s.l1)).toBe(409);
    expect(await s.springen(crypto.randomUUID())).toBe(409);
    await s.springen(s.l2);
    // Steht die Einstiegsfrage noch aus, kommt sie zuerst: Sie gilt der ganzen Lernzielgruppe.
    await s.springen(s.l3);
    expect((await s.gespraech()).offen?.art).toBe("einschaetzung");
    await s.antworten("Weiss nicht", null);
    await s.springen(s.l2);
    expect(stuecke(await s.session())[0]).toEqual(["Wie ACE-Hemmer wirken", "laeuft", "L2 L3"]);
    expect((await s.gespraech()).offen?.art).toBe("vermutung");
    expect(await s.versuche()).toHaveLength(1);
  });
});
