import { sessionSchema, type MeinFehler, type WiederholKarte } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import { de, expect, kartenEinfuegen, leisteOeffnen, test } from "./fixtures";

// Ticket 33: "Meine Fehler" aus der Seitenleiste. Die Liste und die Karte zum Fehler kommen abgefangen, denn ein Fehler
// entsteht nur mit Turnys Bewertung. Die Karte selbst liegt echt in der Datenbank, die Wiederholung läuft am Server.
// Die Wege dahinter prüft test/fehler.test.ts.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Drei Seiten, die Fundstelle zeigt auf die letzte. So muss der Viewer wirklich an die Seite springen. */
const SKRIPT = pdfBauen([
  { zeilen: ["Niere", "Aufbau des Nephrons"] },
  { zeilen: ["Glomerulum", "Kapillaren und Kapsel"] },
  { zeilen: ["Filtration", "Der effektive Filtrationsdruck senkt sich nie."] },
]);

function fehler(id: string, art: MeinFehler["art"], status: MeinFehler["status"], frage: string, tage = 4): MeinFehler {
  return {
    id,
    art,
    status,
    frage,
    antwort: "Der onkotische Druck",
    sicherheit: art === "fehlvorstellung" ? 90 : 30,
    ursache: art === "fehlvorstellung" ? "Verwechslung von onkotischem und hydrostatischem Druck" : null,
    punkte: ["Der effektive Filtrationsdruck"],
    fundstelle: null,
    themaId: null,
    thema: "Niere",
    session: "Filtration verstehen",
    sessionId: "00000000-0000-4000-8000-0000000000aa",
    kurznummer: "L1",
    datum: new Date(Date.now() - tage * 86_400_000).toISOString(),
    versuche: 2,
    kannUeben: true,
    alsKarte: false,
  };
}

test("Meine Fehler zeigt den neuesten Fehler zuoberst, Nochmal üben fragt die Frage ab", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const [karte] = (await kartenEinfuegen(ziele, [
    { frage: "Was treibt die glomeruläre Filtration an?", antwort: "1. Der effektive Filtrationsdruck" },
  ])) as { id: string; faellig: string }[];
  if (!karte) throw new Error("Karte fehlt");
  const ziel = ziele[0];
  if (!ziel) throw new Error("Lernziel fehlt");
  const wiederholKarte: WiederholKarte = {
    id: karte.id,
    lernzielId: ziel.id,
    themaId: thema.id,
    thema: "Niere",
    kurznummer: "L1",
    frage: "Was treibt die glomeruläre Filtration an?",
    antwort: "1. Der effektive Filtrationsdruck",
    stand: "open",
    prioritaet: "normal",
    unklar: false,
    gesperrt: true,
    booster: false,
    faellig: karte.faellig,
  };
  const liste = [
    // Ticket 164: Der Server liefert den neuesten Fehler zuerst, die Seite behält die Reihenfolge, auch vor Fehlvorstellungen.
    fehler("00000000-0000-4000-8000-000000000001", "luecke", "offen", "Wo entsteht der Primärharn?", 1),
    fehler("00000000-0000-4000-8000-000000000002", "fehlvorstellung", "offen", "Was treibt die glomeruläre Filtration an?"),
    fehler("00000000-0000-4000-8000-000000000003", "luecke", "behoben", "Was misst die Kreatinin-Clearance?"),
  ];
  await page.route("**/api/fehler", (route) => route.fulfill({ json: liste }));
  await page.route("**/api/fehler/*/karte", (route) => route.fulfill({ json: wiederholKarte }));

  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.fehler"]} \\d+$`) }).click();

  await expect(page.getByRole("heading", { name: de["fehler_seite.titel"] })).toBeVisible();
  await expect(page.getByText(de["fehler_seite.intro"].replace("{anzahl}", "1"))).toBeVisible();
  const karten = page.getByRole("listitem").filter({ has: page.locator(".fehler-frage") });
  await expect(karten).toHaveCount(2);
  await expect(karten.first()).toContainText("Wo entsteht der Primärharn?");
  const erste = karten.nth(1);
  await expect(erste).toContainText("Was treibt die glomeruläre Filtration an?");
  await expect(erste).toContainText("Niere · Filtration verstehen · L1 · vor 4 T · 2 Versuche");
  await expect(erste).toContainText("90 % sicher");

  await erste.getByRole("button", { name: new RegExp(de["fehler_seite.loesung"]) }).click();
  await expect(erste.getByText("Verwechslung von onkotischem und hydrostatischem Druck")).toBeVisible();

  await page.getByRole("tab", { name: `${de["fehler_seite.reiter.behoben"]} · 1` }).click();
  await expect(karten).toHaveCount(1);
  await expect(karten.first().getByRole("button", { name: de["fehler_seite.pruefen"] })).toBeVisible();
  await page.getByRole("tab", { name: `${de["fehler_seite.reiter.fehlvorstellung"]} · 1` }).click();

  // Ticket 488: "Als Karteikarte speichern" startet keine Wiederholung und bleibt nach einem Wechsel des Reiters gesetzt.
  const speichern = karten.first().getByRole("button", { name: de["lesezeichen.setzen"] });
  await speichern.click();
  await expect(speichern).toHaveAttribute("aria-pressed", "true");
  await expect(speichern).toContainText(de["lesezeichen.ist_gesetzt"]);
  await page.getByRole("tab", { name: `${de["fehler_seite.reiter.luecke"]} · 1` }).click();
  await page.getByRole("tab", { name: `${de["fehler_seite.reiter.fehlvorstellung"]} · 1` }).click();
  await expect(speichern).toHaveAttribute("aria-pressed", "true");

  await karten.first().getByRole("button", { name: de["fehler_seite.ueben"] }).click();
  await expect(page.getByText("Was treibt die glomeruläre Filtration an?")).toBeVisible();
  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Der effektive Filtrationsdruck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("100");
  await page.getByRole("button", { name: de["wiederholen.senden"] }).click();
  await page.getByRole("button", { name: de["wiederholen.ergebnis.richtig"] }).click();
  await page.getByRole("button", { name: de["wiederholen.weiter"], exact: true }).click();
  await expect(page.getByRole("heading", { name: de["wiederholen.fertig"] })).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.zurueck"], exact: true }).click();
  await expect(page.getByRole("heading", { name: de["fehler_seite.titel"] })).toBeVisible();
});

test("In der Session öffnen führt zur Session, in der der Fehler passiert ist (Ticket 164)", async ({ person: { page } }) => {
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ORIGIN, data: { themaId: null, schwerpunkt: "Filtration" } })).json(),
  );
  const liste = [{ ...fehler("00000000-0000-4000-8000-000000000001", "luecke", "offen", "Wo entsteht der Primärharn?"), sessionId: session.id }];
  await page.route("**/api/fehler", (route) => route.fulfill({ json: liste }));

  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.fehler"]} \\d+$`) }).click();
  await page.getByRole("button", { name: de["fehler_seite.in_session"] }).click();

  await expect(page.getByRole("heading", { name: session.name })).toBeVisible();
});

test("die Fundstelle eines Fehlers öffnet das Dokument wie ein Beleg im Gespräch (Ticket 164)", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as { id: string };
  const upload = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
    headers: ORIGIN,
    multipart: { datei: { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) }, nichtVertraulich: "true" },
  });
  const { id } = (await upload.json()) as { id: string };
  await expect
    .poll(async () => ((await (await page.request.get(`/api/dokumente/${id}`)).json()) as { dokument: { status: string } }).dokument.status, {
      timeout: 15_000,
    })
    .toBe("bereit");
  const liste: MeinFehler[] = [
    {
      ...fehler("00000000-0000-4000-8000-000000000001", "luecke", "offen", "Was treibt die glomeruläre Filtration an?"),
      fundstelle: {
        dokument: { kurz: "D1", id, dateiname: "skript.pdf", art: "pdf" },
        beleg: { dokument: "D1", seite: 3, zeitmarke: null },
        aussage: "Der effektive Filtrationsdruck",
      },
    },
  ];
  await page.route("**/api/fehler", (route) => route.fulfill({ json: liste }));

  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.fehler"]} \\d+$`) }).click();

  // Derselbe Beleg wie im Gespräch: Ein Klick klappt Dokumentname und Ausschnitt auf, der Ausschnitt öffnet das Dokument.
  const karte = page.getByRole("listitem").filter({ has: page.locator(".fehler-frage") });
  const beleg = karte.getByRole("button", { name: "Fundstelle S. 3", exact: true });
  await expect(beleg).toHaveAttribute("aria-expanded", "false");
  await beleg.click();
  await expect(karte.getByText("skript", { exact: true })).toBeVisible();
  await karte.getByTitle(de["schritt.beleg.ausschnitt"]).click();

  const quelle = page.getByRole("complementary", { name: de["schritt.reiter.dokumente"], exact: true });
  await expect(quelle.getByText("skript.pdf · S. 3 / 3 · Fundstellen gelb")).toBeVisible({ timeout: 15_000 });
  await expect(quelle.getByText("Der effektive Filtrationsdruck senkt sich nie.")).toBeInViewport();
  // Die Liste bleibt daneben stehen.
  await expect(karte).toBeVisible();
});

test("die Seitenleiste zeigt die drei neuesten offenen Fehler, ein Klick öffnet ihn aufgeklappt (Ticket 164)", async ({ person: { page } }) => {
  const liste: MeinFehler[] = [
    fehler("00000000-0000-4000-8000-000000000001", "luecke", "behoben", "Was misst die Kreatinin-Clearance?", 0),
    fehler("00000000-0000-4000-8000-000000000002", "luecke", "offen", "Wo entsteht der Primärharn?", 1),
    fehler("00000000-0000-4000-8000-000000000003", "fehlvorstellung", "offen", "Was treibt die glomeruläre Filtration an?", 2),
    fehler("00000000-0000-4000-8000-000000000004", "luecke", "offen", "Wo wirkt Aldosteron?", 3),
    fehler("00000000-0000-4000-8000-000000000005", "fehlvorstellung", "offen", "Was misst der Hämatokrit?", 4),
  ];
  await page.route("**/api/fehler", (route) => route.fulfill({ json: liste }));

  const nav = await leisteOeffnen(page);
  const abschnitt = nav.getByRole("region", { name: de["leiste.fehler.titel"] });
  await expect(abschnitt).toContainText(`${de["leiste.fehler.titel"]}4`);
  const eintraege = abschnitt.getByRole("listitem");
  await expect(eintraege).toHaveCount(3);
  await expect(eintraege.nth(0)).toContainText("Wo entsteht der Primärharn?");
  await expect(eintraege.nth(0)).toContainText("Lücke · L1");
  await expect(eintraege.nth(1)).toContainText("Was treibt die glomeruläre Filtration an?");
  await expect(eintraege.nth(1)).toContainText("Fehlvorstellung · L1");
  await expect(eintraege.nth(2)).toContainText("Wo wirkt Aldosteron?");
  await expect(abschnitt.getByRole("button", { name: de["leiste.fehler.alle"].replace("{anzahl}", "4") })).toBeVisible();

  await eintraege.nth(1).getByRole("button").click();
  await expect(page.getByRole("heading", { name: de["fehler_seite.titel"] })).toBeVisible();
  const karte = page.getByRole("listitem").filter({ has: page.locator(".fehler-frage", { hasText: "Was treibt die glomeruläre Filtration an?" }) });
  await expect(karte.getByRole("button", { name: new RegExp(de["fehler_seite.loesung"]) })).toHaveAttribute("aria-expanded", "true");
  await expect(karte.getByText("Verwechslung von onkotischem und hydrostatischem Druck")).toBeVisible();
  const andere = page.getByRole("listitem").filter({ has: page.locator(".fehler-frage", { hasText: "Wo entsteht der Primärharn?" }) });
  await expect(andere.getByRole("button", { name: new RegExp(de["fehler_seite.loesung"]) })).toHaveAttribute("aria-expanded", "false");
});
