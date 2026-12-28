import type { Abschluss, ThemenSession, WiederholSessionEintrag } from "../src/shared/schemas";
import { de, expect, imThemaGross, leisteOeffnen, listeVergroessern, test, themaVorbereiten } from "./fixtures";

// Ticket 33: Eine abgeschlossene Session beim Wiederholen nacherzählen. Turny ist im Browser-Test nicht erreichbar,
// darum kommen die Liste der Sessions und Turnys Bewertung abgefangen. Die Wege dahinter prüft test/nacherzaehlen.test.ts.

const SESSION: WiederholSessionEintrag = {
  id: "00000000-0000-4000-8000-000000000033",
  name: "Herzinsuffizienz verstehen",
  themaId: "00000000-0000-4000-8000-000000000034",
  thema: "Kardiologie",
  datum: "2026-12-10",
  abgeschlossenAm: "2026-12-10T10:00:00.000Z",
  angelegtAm: "2026-12-10T08:00:00.000Z",
  faellig: "2026-12-13T10:00:00.000Z",
  schritte: ["Der Kreislauf", "Wie ACE-Hemmer wirken"],
  nacherzaehlungOffen: false,
  tiefe: "standard",
  zweck: "pruefung",
  pruefungInTagen: 10,
  zuletztNacherzaehlt: null,
};

const BEWERTET: Abschluss = {
  phase: "fertig",
  ausgelassen: [2],
  rueckmeldung: [
    { nr: 1, name: "Der Kreislauf", kam: "Vorlast und Nachlast.", fehlte: "Nichts." },
    { nr: 2, name: "Wie ACE-Hemmer wirken", kam: "Sie senken die Nachlast.", fehlte: "Warum das Herz weniger Kraft braucht." },
  ],
  nacherzaehlung: { text: "Vorlast, Nachlast, ACE-Hemmer senken die Nachlast.", skizzeId: null },
  nacherzaehlungOffen: false,
};

test("eine abgeschlossene Session aus der grossen Ansicht nacherzählen, Turny bewertet pro Schritt", async ({ person: { page } }) => {
  let gesendet: unknown = null;
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: [SESSION] }));
  await page.route(`**/api/sessions/${SESSION.id}/nacherzaehlung`, async (route) => {
    gesendet = route.request().postDataJSON();
    await route.fulfill({ json: BEWERTET });
  });

  await themaVorbereiten(page, "Kardiologie");
  const liste = await listeVergroessern(page);
  await expect(liste.getByRole("list", { name: de["grosse_liste.jetzt"] }).getByRole("listitem")).toHaveText([/Herzinsuffizienz verstehen/]);
  await liste.getByRole("button", { name: `${de["start.nacherzaehlen"]}: ${SESSION.name}` }).click();

  await expect(page.getByText(/Nacherzählung „Herzinsuffizienz verstehen“/)).toBeVisible();
  await page.getByRole("textbox", { name: de["abschluss.nacherzaehlung"] }).fill("Vorlast, Nachlast, ACE-Hemmer senken die Nachlast.");
  await page.getByRole("button", { name: de["abschluss.senden"] }).click();

  expect(gesendet).toEqual({ text: "Vorlast, Nachlast, ACE-Hemmer senken die Nachlast." });
  const rueckmeldung = page.getByRole("region", { name: de["abschluss.rueckmeldung"] });
  await expect(rueckmeldung.getByText("Sie senken die Nachlast.")).toBeVisible();
  // Schritt 2 war in der Session ausgelassen, er erscheint hier als offen.
  await expect(rueckmeldung.getByText(de["wiederholen.session.offen"])).toHaveCount(1);
  await page.getByRole("button", { name: de["wiederholen.zurueck"], exact: true }).click();
  await expect(liste).toBeVisible();
});

test("eine fällige Nacherzählung steht auf der Übersicht, der Filter blendet eine ohne Prüfung aus (Ticket 482)", async ({ person: { page } }) => {
  const ohneThema: WiederholSessionEintrag = { ...SESSION, id: "00000000-0000-4000-8000-000000000035", name: "Freie Session", themaId: null, thema: null, zweck: null, pruefungInTagen: null };
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: [SESSION, ohneThema] }));
  await themaVorbereiten(page, "Kardiologie");
  const start = page.getByRole("region", { name: de["start.weitermachen"] });
  await expect(start.getByRole("listitem")).toHaveCount(2);
  await start.getByRole("button", { name: de["start.liste.filtern"] }).click();
  await start.getByRole("group", { name: de["wiederholen.fokus"] }).getByRole("button", { name: de["wiederholen.fokus.pruefung"] }).click();
  await expect(start.getByRole("listitem")).toHaveText([/Herzinsuffizienz verstehen/]);
  await start.getByRole("button", { name: de["start.liste.ausgeblendet"].replace("{anzahl}", "1") }).click();
  await expect(start.getByRole("listitem")).toHaveText([/Herzinsuffizienz verstehen/, /Freie Session/]);

  await start.getByRole("button", { name: `${de["start.nacherzaehlen"]}: ${SESSION.name}` }).click();
  await expect(page.getByText(/Nacherzählung „Herzinsuffizienz verstehen“/)).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.beenden"], exact: true }).click();
  await expect(start).toBeVisible();
});

test("die Themenseite hat je abgeschlossene Session einen Knopf Nacherzählen (Ticket 164)", async ({ person: { page } }) => {
  const thema = (await (
    await page.request.post("/api/themen", { headers: { origin: process.env.TURNED_BROWSER_URL ?? "" }, data: { name: "Kardiologie" } })
  ).json()) as { id: string };
  // Ticket 167: Die Themenseite liest ihre Sessions über /api/themen/:id/sessions.
  const imThema: ThemenSession = {
    id: SESSION.id,
    name: SESSION.name,
    datum: SESSION.datum,
    minuten: 0,
    schritteErledigt: 0,
    schritte: SESSION.schritte,
    staende: {},
    offen: false,
    nacherzaehlungOffen: true,
  };
  await page.route(`**/api/themen/${thema.id}/sessions`, (route) => route.fulfill({ json: [imThema] }));
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await imThemaGross(page, "sessions");
  const sessions = page.getByRole("region", { name: de["thema.sessions"] });
  await expect(sessions.getByText(SESSION.name)).toBeVisible();
  await expect(sessions.getByText(de["wiederholen.session.offen_nacherzaehlung"])).toBeVisible();
  await sessions.getByRole("button", { name: de["thema.nacherzaehlen"], exact: true }).click();

  await expect(page.getByText(/Nacherzählung „Herzinsuffizienz verstehen“/)).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.beenden"], exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kardiologie" })).toBeVisible();
});
