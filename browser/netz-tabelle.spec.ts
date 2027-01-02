import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 756: Viele Lernzielgruppen mit langen Lernzielen. Die Tabelle bleibt im Plan und rollt selbst, auch im Vollbild.
const BILD = process.env.TURNED_BILD_756 ?? "browser/ergebnisse/bilder-756";
const GRUPPEN = 12;
const JE_GRUPPE = 8;

test("Zuordnung mit vielen langen Lernzielen rollt in sich, der Hintergrund bleibt stehen", async ({ person: { page }, baseURL }) => {
  const headers = { origin: baseURL ?? "" };
  const { id } = (await (await page.request.post("/api/themen", { headers, data: { name: "Kardiologie" } })).json()) as { id: string };
  const lernziele = Array.from({ length: GRUPPEN * JE_GRUPPE }, (_, i) => ({
    wortlaut: `Nummer ${String(i + 1)}: die Pathophysiologie der Herzinsuffizienz mit Renin-Angiotensin-Aldosteron-System, Sympathikusaktivierung und kardialem Umbau erklären`,
    denkstufe: "understand",
    erkennbarAn: "",
    grundlagen: [],
  }));
  for (let g = 0; g < GRUPPEN; g++) {
    const antwort = await page.request.post(`/api/themen/${id}/lernziele`, { headers, data: { lernziele: lernziele.slice(g * JE_GRUPPE, (g + 1) * JE_GRUPPE) } });
    expect(antwort.ok()).toBe(true);
  }
  const ids = ((await (await page.request.get(`/api/themen/${id}/lernziele`)).json()) as { id: string }[]).map((l) => l.id);
  const gruppen = Array.from({ length: GRUPPEN }, (_, g) => ({
    id: crypto.randomUUID(),
    name: `Herzinsuffizienzbehandlung und Elektrolytstörungen ${String(g + 1)}`,
    lernziele: ids.slice(g * JE_GRUPPE, (g + 1) * JE_GRUPPE),
  }));
  const antwort = await page.request.put(`/api/themen/${id}/lernzielplan`, { headers, data: { schritte: Object.fromEntries(ids.map((z, i) => [z, i + 1])), pfeile: [], gruppen } });
  expect(antwort.ok()).toBe(true);
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("button", { name: de["lernziele.plan"] }).click();
  const plan = page.locator(".netz");
  await plan.getByRole("group", { name: de["netz.gruppen"] }).getByRole("button").first().click();

  const tafel = plan.locator(".netz-tafel");
  const pruefen = async () => {
    const t = await tafel.boundingBox();
    const p = await plan.boundingBox();
    if (!t || !p) throw new Error("Tabelle fehlt");
    expect(t.x + t.width).toBeLessThanOrEqual(p.x + p.width + 1);
    expect(t.y + t.height).toBeLessThanOrEqual(p.y + p.height + 1);
    await tafel.evaluate((e) => {
      e.scrollTo(0, 0);
    });
    const hintergrund = () => page.evaluate(() => [...document.querySelectorAll("*")].filter((e) => !e.closest(".netz-tafel")).map((e) => e.scrollTop).join());
    await tafel.hover();
    const vorher = await hintergrund();
    // Weit über das Ende hinaus: Auch dann rollt der Hintergrund nicht mit.
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 1500);
    await expect.poll(() => tafel.evaluate((e) => Math.round(e.scrollHeight - e.clientHeight - e.scrollTop))).toBeLessThanOrEqual(1);
    expect(await hintergrund()).toBe(vorher);
    // Der letzte Eintrag ist erreichbar, und jede Gruppe steht über ihrer Spalte.
    await plan.locator(`[data-eintrag="${ids.at(-1) ?? ""}"]`).scrollIntoViewIfNeeded();
    await expect(plan.locator(`[data-eintrag="${ids.at(-1) ?? ""}"]`)).toBeInViewport();
    const versatz = await tafel.evaluate((e) => {
      const links = (sel: string) => [...e.querySelectorAll(sel)].map((k) => k.getBoundingClientRect().left);
      const spalten = links(".netz-spalte");
      return Math.max(...links(".netz-gruppe").map((x, i) => Math.abs(x - (spalten[i] ?? NaN))));
    });
    expect(versatz).toBeLessThanOrEqual(1);
  };
  await pruefen();
  await page.screenshot({ path: `${BILD}/normal.png` });
  await plan.getByRole("button", { name: de["netz.vergroessern"] }).click();
  await pruefen();
  await page.screenshot({ path: `${BILD}/vollbild.png` });
});
