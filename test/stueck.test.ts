import { afterEach, describe, expect, test } from "vitest";
import type { Aufnahme } from "../scripts/aufnahme";
import { einschaetzungAus } from "../src/server/zug";
import { plangruppen } from "../src/shared/plangruppen";
import { gespraechSchema, lernzielListeSchema, sessionSchema, type PlanSchritt, type SchrittEingabe } from "../src/shared/schemas";
import { alleEreignisse, hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 299: Ein Schritt der Session ist ein Stück des Pfads. Die Einschätzung kommt einmal, beim ersten Stück einer
// Lernzielgruppe, und gilt für ihre späteren Stücke. Liegt sie 5 oder mehr Lernziele im Pfad zurück, kommt eine neue.
// Entschieden am 21.12.2026 vom Nutzer. Die Messages-API ist durch Aufnahmen ersetzt.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Ein Stück mit `n` Lernzielen in der Gruppe `gruppe`. */
function stueck(nr: number, gruppe: string | null, n: number): PlanSchritt {
  const lernziele = Array.from({ length: n }, (_, i) => ({ id: crypto.randomUUID(), kurznummer: `L${String(nr * 10 + i)}`, wortlaut: "", grundlage: false }));
  return { nr, name: gruppe ?? "ohne", status: "offen", voraussetzungen: [], gruppe, lernziele };
}

describe("Welche Einschätzung für ein Stück gilt", () => {
  const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];

  test("das Beispiel des Nutzers: L1 und L2 in A, L6 in B, L3 in A", () => {
    const plan = [stueck(1, a, 2), stueck(2, b, 1), stueck(3, a, 1)];
    expect(plan.map((s) => einschaetzungAus(plan, s.nr))).toEqual([1, 2, 1]);
  });

  test("liegen 5 Lernziele dazwischen, kommt eine neue Einschätzung, bei 4 nicht", () => {
    const fuenf = [stueck(1, a, 2), stueck(2, b, 5), stueck(3, a, 1)];
    const vier = [stueck(1, a, 2), stueck(2, b, 4), stueck(3, a, 1)];
    expect(einschaetzungAus(fuenf, 3)).toBe(3);
    expect(einschaetzungAus(vier, 3)).toBe(1);
  });

  test("ein Stück ohne Gruppe ist eine Gruppe für sich", () => {
    const plan = [stueck(1, null, 1), stueck(2, null, 1)];
    expect(plan.map((s) => einschaetzungAus(plan, s.nr))).toEqual([1, 2]);
  });
});

const SKRIPT = { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." };
const FOLIEN = { name: "folien.md", daten: "Gegen einen tieferen Druck pumpt das Herz mit weniger Kraft." };

/** plan.sse mit L3 im Plan und G1 ohne Pfeil: G1 wird L4 und kommt ans Ende des Pfads. */
const ALT = String.raw`\"fuer\":[\"L2\"]}],\"schritte\":[{\"name\":\"Der Kreislauf\",\"lernziele\":[\"L1\"],\"voraussetzungen\":[]},{\"name\":\"Vorlast und Nachlast\",\"lernziele\":[\"G1\"],\"voraussetzungen\":[1]},{\"name\":\"Wie ACE-Hemmer wirken\",\"lernziele\":[\"L2\"]`;
const PLAN: Aufnahme = {
  datei: "plan.sse",
  ersetzen: { von: ALT, durch: ALT.replace(String.raw`[\"L2\"]}]`, "[]}]").replace(String.raw`[\"L2\"]`, String.raw`[\"L2\",\"L3\"]`) },
};

function frageZu(lernziel: string): Aufnahme {
  return { datei: "schritt-frage.sse", ersetzen: { von: '\\"lernziel\\":\\"L1\\"', durch: `\\"lernziel\\":\\"${lernziel}\\"` } };
}

async function antworten(umgebung: Umgebung, cookie: string, id: string, eingabe: SchrittEingabe) {
  const antwort = await umgebung.anfrage(`/api/sessions/${id}/turny`, { cookie, body: eingabe });
  expect(antwort.status).toBe(200);
  return alleEreignisse(antwort);
}

/** <sitzung> der letzten Anfrage an die API. */
function letzteSitzung(umgebung: Umgebung): string {
  const a = umgebung.api.anfragen.at(-1) as { messages: { content: { text: string }[] }[] };
  const zuletzt = a.messages.at(-1)?.content.map((t) => t.text).join("") ?? "";
  return /<sitzung>([^]*)<\/sitzung>/.exec(zuletzt)?.[1] ?? "";
}

const RICHTIG = "Die Nachlast sinkt, das Herz pumpt gegen weniger Druck mit weniger Kraft.";

/** Einschätzung "Weiss nicht", Vermutung, Wiedergabe und richtige Antwort: ein Stück mit einem Lernziel. */
async function einStueck(umgebung: Umgebung, cookie: string, id: string) {
  await antworten(umgebung, cookie, id, { text: "Weiss nicht", sicherheit: null });
  await antworten(umgebung, cookie, id, { text: "Weil es weniger drücken muss?", sicherheit: 30 });
  await antworten(umgebung, cookie, id, { text: "Das Herz pumpt gegen weniger Druck.", sicherheit: 70 });
  await antworten(umgebung, cookie, id, { text: RICHTIG, sicherheit: 90 });
}

describe("Stücke im Gespräch", () => {
  test("das zweite Stück einer Gruppe beginnt ohne Einschätzung, mit der Vermutung und der Einschätzung von vorher", async () => {
    // Pro Stück: Vermutung, Erklärung, Frage, Bewertung, dann der Wechsel mit Überleitung.
    const stueckAufnahmen = (l: string) => ["schritt-vermutung.sse", "schritt-erklaerung.sse", frageZu(l), "bewertung-richtig.sse", "schritt-erledigt.sse"];
    u = await umgebungErstellen([PLAN, ...stueckAufnahmen("L1"), ...stueckAufnahmen("L2")]);
    const cookie = await personAnmelden(u, "lena");
    const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
    const dokumentIds: string[] = [];
    for (const datei of [SKRIPT, FOLIEN]) dokumentIds.push(((await (await hochladen(u, cookie, themaId, datei)).json()) as { id: string }).id);
    const angelegt = lernzielListeSchema.parse(
      await (
        await u.anfrage(`/api/themen/${themaId}/lernziele`, {
          cookie,
          body: {
            lernziele: ["den Kreislauf beschreiben", "erklären, wie ACE-Hemmer wirken", "eine Therapie wählen"].map((wortlaut) => ({
              wortlaut,
              denkstufe: "remember",
              erkennbarAn: "",
              grundlagen: [],
            })),
          },
        })
      ).json(),
    );
    const [a, b, c] = angelegt.map((l) => l.id) as [string, string, string];
    // Pfad L1, L2, L3. L1 und L3 sind eine Gruppe, L2 eine andere.
    await u.anfrage(`/api/themen/${themaId}/lernzielplan`, {
      methode: "PUT",
      cookie,
      body: {
        schritte: { [a]: 1, [b]: 2, [c]: 3 },
        pfeile: [],
        gruppen: [
          { id: crypto.randomUUID(), name: "Herz", lernziele: [a, c] },
          { id: crypto.randomUUID(), name: "Hemmer", lernziele: [b] },
        ],
      },
    });
    const gestartet = await u.anfrage("/api/sessions", {
      cookie,
      body: { themaId, dokumentIds, lernzielIds: [a, b, c], abfrageAbstand: "nie" },
    });
    const { id } = sessionSchema.parse(await gestartet.json());
    const { plan } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${id}/plan`, { cookie, methode: "POST" })).json());
    expect(plan?.map((s) => [s.name, s.lernziele.map((l) => l.kurznummer)])).toEqual([
      ["Herz", ["L1"]],
      ["Hemmer", ["L2"]],
      ["Herz", ["L3"]],
      ["Vorlast und Nachlast", ["L4"]],
    ]);

    await einStueck(u, cookie, id);
    const gespraech = async () => gespraechSchema.parse(await (await u?.anfrage(`/api/sessions/${id}/gespraech`, { cookie }))?.json());
    expect((await gespraech()).offen?.art).toBe("einschaetzung");
    await einStueck(u, cookie, id);

    expect((await gespraech()).offen?.art).toBe("vermutung");
    const sitzung = letzteSitzung(u);
    expect(sitzung).toContain("Aktuelle Lernzielgruppe: 3. Herz");
    expect(sitzung).toContain("Antwort auf die Einstiegsfrage: Weiss nicht");
    expect(sitzung).toContain("Bitte danach um eine Vermutung zum nächsten Denkschritt.");
  });
});

describe("Lernzielgruppen eines Plans aus Stücken", () => {
  test("zwei Stücke derselben Gruppe sind eine Gruppe mit der Nummer ihres ersten Stücks", () => {
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    const plan = [stueck(1, a, 2), stueck(2, b, 1), stueck(3, a, 1), stueck(4, null, 1)];
    expect(plangruppen(plan).map((g) => [g.nr, g.name, g.stuecke, g.lernziele.length])).toEqual([
      [1, a, [1, 3], 3],
      [2, b, [2], 1],
      [4, "ohne", [4], 1],
    ]);
  });
});
