import pg from "pg";
import { lernzielListeSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 293, ADR 0011: Eine Session ohne Thema zeigt ihre eigenen Lernziele mit Kurznummer im Plan. Noch legt kein Weg
// der Oberfläche solche Lernziele an, und Turny ist im Browser-Test nicht erreichbar. Darum zieht der Test Session und
// Lernziele in der Datenbank aus ihrem Thema und schreibt den Plan dort hinein, so wie der Server ihn speichert.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER_293 ?? "browser/ergebnisse/bilder-293";

async function sql(text: string, werte: unknown[]): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.TURNED_BROWSER_DATENBANK });
  await client.connect();
  try {
    await client.query(text, werte);
  } finally {
    await client.end();
  }
}

test("eine Session ohne Thema zeigt ihre Lernziele im Plan", async ({ person: { page } }) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json());
  const [l1, l2] = lernzielListeSchema.parse(
    await (
      await page.request.post(`/api/themen/${thema.id}/lernziele`, {
        headers: ursprung,
        data: {
          lernziele: [
            { wortlaut: "Klappenfehler einteilen", denkstufe: "understand", erkennbarAn: "", grundlagen: [] },
            { wortlaut: "eine Stenose im Echo erkennen", denkstufe: "apply", erkennbarAn: "", grundlagen: [] },
          ],
        },
      })
    ).json(),
  );
  const session = sessionSchema.parse(
    await (
      await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: thema.id, dokumentIds: [], lernzielIds: [l1?.id, l2?.id] } })
    ).json(),
  );
  await sql("UPDATE session SET thema_id = NULL, name = 'Klappenfehler' WHERE id = $1", [session.id]);
  await sql("UPDATE lernziel SET thema_id = NULL, session_id = $2 WHERE id = ANY($1)", [[l1?.id, l2?.id], session.id]);
  await sql("DELETE FROM thema WHERE id = $1", [thema.id]);
  await sql(
    `WITH s AS (
       INSERT INTO schritt (person_id, session_id, nr, name, status, voraussetzungen)
       SELECT person_id, id, 1, 'Einteilung', 'laeuft', '{}' FROM session WHERE id = $1 RETURNING id, person_id
     )
     INSERT INTO schritt_lernziel (person_id, schritt_id, lernziel_id) SELECT person_id, id, $2 FROM s`,
    [session.id, l1?.id],
  );
  await sql(
    `WITH s AS (
       INSERT INTO schritt (person_id, session_id, nr, name, status, voraussetzungen)
       SELECT person_id, id, 2, 'Im Echo', 'offen', '{1}' FROM session WHERE id = $1 RETURNING id, person_id
     )
     INSERT INTO schritt_lernziel (person_id, schritt_id, lernziel_id) SELECT person_id, id, $2 FROM s`,
    [session.id, l2?.id],
  );
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Klappenfehler", exact: true }).click();
  await expect(page.getByRole("combobox", { name: de["session.thema"] })).toHaveValue("");
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).click();
  await page.getByRole("button", { name: de["session.plan_vergroessern"] }).click();
  // Ticket 302: Der Plan ist das Netz, ohne Thema mit einer Gruppe je Stück und ohne Pfeile.
  const netz = page.getByRole("group", { name: de["lernziele.plan"], exact: true });
  await expect(netz.locator(".netz-ziel.laeuft")).toContainText("L1");
  await expect(netz).toContainText("L2");
  await expect(page.getByRole("group", { name: de["netz.gruppen"] })).toContainText("Einteilung");
  await page.screenshot({ path: `${BILDER}/1-plan-ohne-thema.png` });

  // Ticket 550: Reiter, vergrösserter Plan und Verbinden gehen auch unter 760 px.
  await page.keyboard.press("Escape");
  await expect(netz).toHaveCount(0);
  await page.screenshot({ path: `${BILDER}/2-reiter.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${BILDER}/3-reiter-handy.png` });
  await page.getByRole("tabpanel").getByRole("button", { name: "Im Echo", exact: true }).click();
  await page.screenshot({ path: `${BILDER}/4-plan-handy.png` });
  // Ticket 605: ohne Stift, der Punkt steht am gewählten Lernziel.
  await netz.locator("[data-lz]").filter({ hasText: "L1" }).click();
  await netz.locator("[data-lz]").filter({ hasText: "L1" }).locator("[data-punkt]").click();
  await netz.locator("[data-lz]").filter({ hasText: "L2" }).click();
  await expect(netz.getByRole("button", { name: /L1 → L2/ })).toHaveCount(1);
  await page.screenshot({ path: `${BILDER}/5-verbunden-handy.png` });
});
