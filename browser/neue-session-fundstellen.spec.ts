import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 705: "Neue Session" mit Thema schlägt Lernziele vor und wählt die Dokumente vor, aus denen die Lernziele stammen.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("Vorschlag im Thema, Vorwahl nach Fundstelle, die Lernziele kommen ins Thema und in die Session", async ({ person: { page } }) => {
  const bild = async (name: string) => {
    if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/705-${name}.png` });
  };
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } })).json()) as { id: string };
  const ids: Record<string, string> = {};
  for (const name of ["klappen.txt", "nerven.txt"]) {
    const antwort = await page.request.post(`/api/themen/${thema.id}/dokumente`, {
      headers: ORIGIN,
      multipart: { datei: { name, mimeType: "text/plain", buffer: Buffer.from(`Inhalt von ${name}`) }, nichtVertraulich: "true" },
    });
    expect(antwort.ok(), await antwort.text()).toBe(true);
    ids[name] = ((await antwort.json()) as { id: string }).id;
  }
  const ziel = (wortlaut: string, fundstelle: string) => ({ wortlaut, denkstufe: "remember", erkennbarAn: "", fundstelle, dokument: 0, dokumentId: ids["klappen.txt"], grundlagen: [] });
  await page.route("**/lernziele/vorschlag", (route) =>
    route.request().method() === "POST" ? route.fulfill({ json: [ziel("die Herzklappen benennen", "S. 12"), ziel("die Segel zählen", "S. 3")] }) : route.fallback(),
  );
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Herz", exact: true }).click();
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: de["kopf.neu.session"] }).click();
  const dialog = page.getByRole("dialog", { name: de["neue_session.titel"] });
  const klappen = dialog.getByRole("button", { name: /klappen\.txt/ });
  const nerven = dialog.getByRole("button", { name: /nerven\.txt/ });
  // Ohne Lernziele sind alle Dokumente gewählt.
  await expect(klappen).toHaveAttribute("aria-pressed", "true");
  await expect(nerven).toHaveAttribute("aria-pressed", "true");

  await dialog.getByRole("button", { name: de["neue_session.vorschlagen"] }).click();
  await expect(dialog.getByRole("checkbox", { name: "die Herzklappen benennen" })).toBeChecked();
  await expect(klappen).toHaveAttribute("aria-pressed", "true");
  await expect(klappen).toContainText("S. 3, 12");
  await expect(nerven).toHaveAttribute("aria-pressed", "false");
  await expect(nerven).toHaveClass("nebensache");
  await dialog.getByRole("checkbox", { name: "die Segel zählen" }).uncheck();
  await expect(klappen).not.toContainText("S. 3");
  await bild("vorwahl");

  // Ein eigenes Lernziel hat kein Dokument und wählt keines vor. Weil es andere brauchen kann, ist keines mehr grau.
  const eigenes = dialog.getByLabel(de["lernziele.eigenes_platzhalter"]);
  await eigenes.fill("den Puls messen");
  await eigenes.press("Enter");
  await expect(nerven).not.toHaveClass("nebensache");
  await expect(nerven).toHaveAttribute("aria-pressed", "false");
  await expect(klappen).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("checkbox", { name: "die Herzklappen benennen" }).uncheck();
  await expect(klappen).toHaveAttribute("aria-pressed", "false");
  await dialog.getByRole("checkbox", { name: "die Herzklappen benennen" }).check();
  await dialog.getByRole("checkbox", { name: /den Puls messen/ }).uncheck();
  await nerven.click();
  await expect(nerven).toHaveAttribute("aria-pressed", "true");
  await nerven.click();

  await dialog.getByRole("button", { name: de["neue_session.weiter"] }).click();
  const start = page.waitForRequest((r) => r.url().endsWith("/api/sessions") && r.method() === "POST");
  await dialog.getByRole("button", { name: de["neue_session.plan_erstellen"] }).click();
  await page.getByRole("button", { name: de["ablenkung.trotzdem"] }).click();
  const eingabe = (await start).postDataJSON() as { dokumentIds: string[]; lernzielIds: string[] };
  expect(eingabe.dokumentIds).toEqual([ids["klappen.txt"]]);
  const imThema = (await (await page.request.get(`/api/themen/${thema.id}/lernziele`)).json()) as { id: string; wortlaut: string; fundstelle?: string }[];
  expect(imThema.map((l) => [l.id, l.wortlaut, l.fundstelle])).toEqual([[eingabe.lernzielIds[0], "die Herzklappen benennen", "S. 12"]]);
});
