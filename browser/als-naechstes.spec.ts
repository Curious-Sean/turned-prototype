import pg from "pg";
import { lernzielListeSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Tickets 553 und 593: "Als Nächstes lernen" am gewählten Lernziel im Plan der Session. Fehlt eine Grundlage, nennt eine
// Zeile sie und bietet an, sie zuerst zu lernen. Turny wechselt sofort, schreibt er gerade, nach dieser Antwort. Den Plan
// schreibt der Test in die Datenbank, Turnys Antworten fängt er ab.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER_553 ?? "browser/ergebnisse/bilder-553";

test("ein Klick wechselt sofort, der Text im Feld bleibt, während Turny schreibt, wartet der Sprung und lässt sich zurücknehmen", async ({ person: { page } }) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json());
  const ziel = (wortlaut: string, grundlagen: number[]) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "", grundlagen });
  const lernziele = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: { lernziele: [ziel("den Kreislauf beschreiben", []), ziel("die Nachlast erklären", []), ziel("ACE-Hemmer erklären", [1])] },
      })
    ).json(),
  );
  const ids = lernziele.map((l) => l.id);
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: thema.id, dokumentIds: [], lernzielIds: ids } })).json(),
  );
  const client = new pg.Client({ connectionString: process.env.TURNED_BROWSER_DATENBANK });
  await client.connect();
  try {
    for (const [i, name] of ["Kreislauf", "Nachlast", "Hemmer"].entries()) {
      await client.query(
        `WITH s AS (
           INSERT INTO schritt (person_id, session_id, nr, name, status)
           SELECT person_id, id, $2::int, $3, $4 FROM session WHERE id = $1 RETURNING id, person_id
         )
         INSERT INTO schritt_lernziel (person_id, schritt_id, lernziel_id) SELECT person_id, id, $5 FROM s`,
        [session.id, i + 1, name, i === 0 ? "laeuft" : "offen", ids[i]],
      );
    }
  } finally {
    await client.end();
  }
  const spruenge: unknown[] = [];
  await page.route("**/api/sessions/*/als-naechstes", async (route) => {
    spruenge.push(route.request().postDataJSON());
    await route.fulfill({ status: 500, json: { code: "turny_fehler" } });
  });
  let turnyFertig = () => {};
  const fertig = new Promise<void>((los) => (turnyFertig = los));
  await page.route("**/api/sessions/*/turny", async (route) => {
    await fertig;
    const nachricht = { id: crypto.randomUUID(), rolle: "turny", text: "Danke.", zeitpunkt: new Date().toISOString() };
    await route.fulfill({ headers: { "content-type": "text/event-stream" }, body: `event: fertig\ndata: ${JSON.stringify({ art: "fertig", nachricht })}\n\n` });
  });
  await page.reload();
  const leiste = await leisteOeffnen(page);
  await leiste.getByRole("button", { name: de["leiste.sessions_zeigen"], exact: true }).click();
  await leiste.getByRole("button", { name: session.name, exact: true }).click();
  await page.getByRole("tabpanel").getByRole("textbox", { name: de["schritt.eingabe"] }).fill("Den Kreislauf grob.");
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).click();
  await page.getByRole("button", { name: "Hemmer", exact: true }).click();

  const gewaehlt = page.getByRole("group", { name: de["netz.gewaehlt"], exact: true });
  await expect(gewaehlt).toContainText("L3");
  await expect(gewaehlt.locator(".netz-warnung")).toContainText("L2 die Nachlast erklären");
  await page.screenshot({ path: `${BILDER}/1-warnung.png` });

  await expect(gewaehlt.getByRole("button", { name: "Zuerst L2 lernen" })).toBeVisible();
  const knopf = gewaehlt.getByRole("button", { name: de["netz.als_naechstes"] });
  await expect(knopf).toHaveAttribute("title", /Die laufende Frage geht verloren/);

  // Turny scheitert: Das Gespräch steht nicht fest, und der Text im Feld ist noch da.
  await knopf.click();
  await expect(page.locator(".netz.gross")).toHaveCount(0);
  const zug = page.getByRole("tabpanel");
  await expect(zug.getByText(de["turny.sprung_gescheitert"])).toBeVisible();
  const feld = zug.getByRole("textbox", { name: de["schritt.eingabe"] });
  await expect(feld).toHaveValue("Den Kreislauf grob.");
  await page.screenshot({ path: `${BILDER}/2-gescheitert.png` });

  // Turny schreibt: Der Sprung wartet und lässt sich so lange zurücknehmen.
  await zug.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("70");
  await zug.getByRole("button", { name: de["schritt.senden"] }).click();
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).click();
  const nachlast = page.locator(".plan-pfad > li").filter({ hasText: "Nachlast" });
  await nachlast.hover();
  await nachlast.locator(".plan-sprung").click();
  await expect(nachlast.getByRole("status")).toContainText(de["netz.kommt_danach"]);
  await page.screenshot({ path: `${BILDER}/3-wartet.png` });
  await nachlast.getByRole("button", { name: de["netz.wahl_zuruecknehmen"] }).click();
  await expect(nachlast.getByRole("status")).toHaveCount(0);
  await nachlast.hover();
  await nachlast.locator(".plan-sprung").click();
  expect(spruenge).toEqual([{ lernziel: ids[2] }]);
  turnyFertig();
  await expect.poll(() => spruenge).toEqual([{ lernziel: ids[2] }, { lernziel: ids[1] }]);
  await expect(page.getByRole("tab", { name: de["schritt.reiter.antwort"], exact: true })).toHaveAttribute("aria-selected", "true");
});
