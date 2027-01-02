import pg from "pg";
import { lernzielListeSchema, sessionSchema, themaSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 591: der Reiter "Plan" neben dem Viewer trägt die Farben des Netzes, springt zu einem Lernziel, meldet fehlende
// Grundlagen und lässt sich durch Ziehen ordnen, alles ohne das Netz zu öffnen.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const BILDER = process.env.TURNED_BILDER_591 ?? "browser/ergebnisse/bilder-591";

test("Farben, Sprung mit Meldung und Ziehen im Reiter Plan", async ({ person: { page } }) => {
  const thema = themaSchema.parse(await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json());
  const namen = ["Kreislauf", "Nachlast", "Hemmer", "Rhythmus"];
  const ids = lernzielListeSchema
    .parse(
      await (
        await page.request.post(`/api/themen/${thema.id}/lernziele`, {
          headers: ursprung,
          data: {
            lernziele: namen.map((n, i) => ({ wortlaut: `${n} erklären`, denkstufe: "understand", erkennbarAn: "", grundlagen: i === 2 ? [1] : [] })),
          },
        })
      ).json(),
    )
    .map((l) => l.id);
  const plan = await page.request.put(`/api/themen/${thema.id}/lernzielplan`, {
    headers: ursprung,
    data: {
      schritte: Object.fromEntries(ids.map((id, i) => [id, i + 1])),
      pfeile: [{ von: ids[1], nach: ids[2] }],
      gruppen: ids.map((id, i) => ({ id: crypto.randomUUID(), name: namen[i], lernziele: [id] })),
    },
  });
  expect(plan.ok()).toBe(true);
  const { gruppen } = (await plan.json()) as { gruppen: { id: string }[] };
  const session = sessionSchema.parse(
    await (await page.request.post("/api/sessions", { headers: ursprung, data: { themaId: thema.id, dokumentIds: [], lernzielIds: ids } })).json(),
  );
  const client = new pg.Client({ connectionString: process.env.TURNED_BROWSER_DATENBANK });
  await client.connect();
  try {
    for (const [i, name] of namen.entries()) {
      await client.query(
        `WITH s AS (
           INSERT INTO schritt (person_id, session_id, nr, name, status, gruppe_id)
           SELECT person_id, id, $2::int, $3, $4, $6::uuid FROM session WHERE id = $1 RETURNING id, person_id
         )
         INSERT INTO schritt_lernziel (person_id, schritt_id, lernziel_id) SELECT person_id, id, $5 FROM s`,
        [session.id, i + 1, name, i === 0 ? "laeuft" : "offen", ids[i], gruppen[i]?.id],
      );
    }
  } finally {
    await client.end();
  }
  await page.reload();
  const leiste = await leisteOeffnen(page);
  await leiste.getByRole("button", { name: de["leiste.sessions_zeigen"], exact: true }).click();
  await leiste.getByRole("button", { name: session.name, exact: true }).click();
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).click();
  await page.route("**/api/sessions/*/als-naechstes", (route) => route.fulfill({ status: 500, json: { code: "turny_fehler" } }));
  const zeilen = page.locator(".plan-pfad > li");
  await expect(zeilen).toHaveText(namen.map((n) => new RegExp(n)));
  await expect(page.locator(".plan-pfad > li.farbig")).toHaveCount(4);

  // Fehlt eine Grundlage, steht erst die Meldung da.
  const hemmer = zeilen.filter({ hasText: "Hemmer" });
  await expect(hemmer.locator(".plan-sprung")).toHaveCSS("opacity", "0");
  await hemmer.hover();
  await expect(hemmer.locator(".plan-sprung")).toHaveCSS("opacity", "1");
  await page.screenshot({ path: `${BILDER}/1-zeiger.png` });
  await hemmer.locator(".plan-sprung").click();
  await expect(hemmer.getByRole("alert")).toContainText("L2 Nachlast erklären");
  await page.screenshot({ path: `${BILDER}/2-meldung.png` });
  await hemmer.getByRole("button", { name: "Trotzdem zu L3" }).click();
  // Ticket 593: Turny beginnt sofort, die Person sieht ihn neben dem Reiter mit der Frage. Hier scheitert er.
  await expect(page.getByText(de["turny.sprung_gescheitert"])).toBeVisible();
  await page.getByRole("tab", { name: de["schritt.reiter.plan"], exact: true }).click();

  // Ziehen ordnet den Lernpfad. Vor den laufenden Schritt kommt nichts.
  await zeilen.filter({ hasText: "Rhythmus" }).dragTo(zeilen.filter({ hasText: "Kreislauf" }), { targetPosition: { x: 40, y: 2 } });
  await expect(zeilen).toHaveText([/Kreislauf/, /Rhythmus/, /Nachlast/, /Hemmer/]);
  await hemmer.getByRole("button", { name: "Hemmer", exact: true }).press("ArrowUp");
  await expect(zeilen).toHaveText([/Kreislauf/, /Rhythmus/, /Hemmer.*L3 kommt vor seiner Grundlage L2/, /Nachlast/]);
  await page.screenshot({ path: `${BILDER}/3-geordnet.png` });

  await page.getByRole("button", { name: de["session.plan_vergroessern"], exact: true }).click();
  await expect(page.locator(".netz-gruppe")).toHaveCount(4);
  await page.screenshot({ path: `${BILDER}/4-netz.png` });

  // Ticket 756: Hinter dem grossen Plan rollt nichts, wo auch immer der Zeiger steht.
  const hintergrund = () => page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => !e.closest(".netz")).map((e) => e.scrollTop).join());
  const vorher = await hintergrund();
  for (const stelle of [".netz-leiste", ".netz-tafel", ".netz-rolle"]) {
    await page.locator(stelle).hover();
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(200);
    expect(await hintergrund()).toBe(vorher);
  }
});
