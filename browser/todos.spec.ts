import { de, expect, leisteOeffnen, test } from "./fixtures";

// Ticket 108: Todos unter Inhalte, Rubrik "Todos". Ein Klick auf den Ring schaltet den Zustand weiter, ein Todo mit
// Datum steht im Kalender.

/** Das Datum in `tage` Tagen als JJJJ-MM-TT, in Ortszeit wie im Browser. */
function inTagen(tage: number): string {
  const d = new Date();
  d.setDate(d.getDate() + tage);
  const zwei = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getFullYear())}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
}

test("Todo anlegen, weiterschalten und im Kalender finden", async ({ person: { page } }) => {
  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.todos"]}`) }).click();
  const seite = page.getByRole("main");
  await expect(seite.getByRole("heading", { level: 1, name: de["leiste.inhalte.todos"] })).toBeVisible();

  await seite.getByRole("button", { name: de["todo.neu"] }).click();
  await seite.getByRole("textbox", { name: de["todo.titel"] }).fill("Skript drucken");
  await seite.getByRole("radio", { name: de["todo.prioritaet.hoch"] }).click();
  // Ticket 461: Eingeplant nach der Fälligkeit lässt sich nicht speichern.
  await seite.getByLabel(de["todo.anfang"]).fill(inTagen(2));
  await seite.getByLabel(de["todo.anfang_uhrzeit"]).fill("15:00");
  await seite.getByLabel(de["todo.ende_uhrzeit"]).fill("16:00");
  await seite.getByLabel(de["todo.faellig"], { exact: true }).fill(inTagen(1));
  await seite.getByRole("button", { name: de["todo.speichern"] }).click();
  await expect(seite.getByText(de["todo.eingeplant_nach_faellig"])).toBeVisible();
  if (process.env.TURNED_BILDER_461) await page.screenshot({ path: `${process.env.TURNED_BILDER_461}/formular.png` });
  await seite.getByLabel(de["todo.anfang"]).fill(inTagen(1));
  await seite.getByRole("button", { name: de["todo.speichern"] }).click();

  const liste = seite.getByRole("list", { name: de["leiste.inhalte.todos"] });
  await expect(liste.getByText("Skript drucken")).toBeVisible();
  await expect(liste.getByRole("img", { name: /Hoch/ })).toBeVisible();
  await liste.getByRole("button", { name: new RegExp(`^${de["todo.zustand.offen"]}`) }).click();
  await expect(liste.getByRole("button", { name: new RegExp(`^${de["todo.zustand.in_bearbeitung"]}`) })).toBeVisible();

  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke.hoch") }).click();
  await expect(kalender.locator(".kalender-liste").getByText("15:00–16:00 Skript drucken")).toBeVisible();
  if (process.env.TURNED_BILDER_461) await page.screenshot({ path: `${process.env.TURNED_BILDER_461}/kalender.png` });
  // Ticket 601: Ein Klick auf das Todo zeigt die Symbole. "Ändern" öffnet das Formular im Popup.
  await kalender.locator(".kalender-todo button.termin-text").click();
  if (process.env.TURNED_BILDER_461) await page.screenshot({ path: `${process.env.TURNED_BILDER_461}/kalender-symbole.png` });
  await kalender.getByRole("button", { name: de["termin.aendern"] }).click();
  const popup = page.getByRole("dialog", { name: de["todo.titel_aendern"] });
  await popup.getByLabel(de["todo.titel"]).fill("Skript binden");
  await popup.getByRole("button", { name: de["todo.speichern"] }).click();
  await expect(popup).toBeHidden();
  await expect(kalender.locator(".kalender-liste").getByText("15:00–16:00 Skript binden")).toBeVisible();
  await kalender.getByRole("button", { name: de["termin.erledigt"], exact: true }).last().click();
  await expect(kalender.getByRole("button", { name: new RegExp(`^${de["todo.zustand.erledigt"]}`) })).toBeVisible();
});

/** Ticket 286: Bilder der Ränder, nur wenn `TURNED_BILDER_286` gesetzt ist. */
const BILDER_286 = process.env.TURNED_BILDER_286 ?? "browser/ergebnisse/bilder-286";

test("der linke Rand eines Todos trägt die Farbe seiner Priorität: in der Liste, in der Übersicht und im Kalender (Ticket 286)", async ({
  person: { page },
}) => {
  // Farben aus TaskNotes wie beim Punkt der Priorität (Ticket 108), hier als Literale, unabhängig vom Code.
  const stufen = [
    { titel: "Anmeldung abschicken", todoPrioritaet: "hoch", name: "Priorität Hoch", farbe: "rgb(255, 0, 0)" },
    { titel: "Skript drucken", todoPrioritaet: "normal", name: "Priorität Normal", farbe: "rgb(255, 170, 0)" },
    { titel: "Ordner beschriften", todoPrioritaet: "niedrig", name: "Priorität Niedrig", farbe: "rgb(0, 170, 0)" },
    { titel: "Kopierkarte aufladen", todoPrioritaet: "keine", name: "Priorität Keine", farbe: "rgb(204, 204, 204)" },
  ];
  const origin = new URL(page.url()).origin;
  for (const { titel, todoPrioritaet } of stufen) {
    const antwort = await page.request.post("/api/todos", { headers: { origin }, data: { titel, todoPrioritaet, faellig: inTagen(1) } });
    expect(antwort.ok()).toBe(true);
  }
  await page.reload();

  const uebersicht = page.getByRole("region", { name: de["leiste.inhalte.todos"] });
  for (const { titel, name, farbe } of stufen) {
    const zeile = uebersicht.getByRole("listitem").filter({ hasText: titel });
    await expect(zeile).toHaveCSS("border-left-color", farbe);
    await expect(zeile).toHaveAttribute("title", name);
    // Nur der Rand trägt die Farbe, die Zeile ist nicht gefüllt.
    await expect(zeile).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await uebersicht.scrollIntoViewIfNeeded();
  await uebersicht.screenshot({ path: `${BILDER_286}/uebersicht.png` });

  await page.getByRole("button", { name: de["kalender.titel"], exact: true }).click();
  const kalender = page.getByRole("dialog", { name: de["kalender.titel"] });
  await kalender.locator(".kalender-tag").filter({ has: page.locator(".kalender-marke.hoch") }).click();
  // Ticket 601: je Priorität ein Punkt in ihrer Farbe, die höchste zuerst.
  const punkte = kalender.locator(".kalender-tag.gewaehlt .kalender-marke");
  await expect(punkte).toHaveCount(4);
  for (const [i, { farbe }] of stufen.entries()) await expect(punkte.nth(i)).toHaveCSS("background-color", farbe);
  for (const { titel, name, farbe } of stufen) {
    const zeile = kalender.locator(".kalender-todo").filter({ hasText: titel });
    await expect(zeile).toHaveCSS("border-left-color", farbe);
    await expect(zeile).toHaveAttribute("title", name);
  }
  await kalender.screenshot({ path: `${BILDER_286}/kalender.png` });
  await page.keyboard.press("Escape");
  await page.reload();

  const nav = await leisteOeffnen(page);
  await nav.getByRole("tab", { name: de["leiste.reiter.inhalte"] }).click();
  await nav.getByRole("button", { name: new RegExp(`^${de["leiste.inhalte.todos"]}`) }).click();
  const liste = page.getByRole("main").getByRole("list", { name: de["leiste.inhalte.todos"] });
  for (const { titel, name, farbe } of stufen) {
    const zeile = liste.getByRole("listitem").filter({ hasText: titel });
    await expect(zeile).toHaveCSS("border-left-color", farbe);
    await expect(zeile).toHaveAttribute("title", name);
    await expect(zeile).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  }
  await liste.screenshot({ path: `${BILDER_286}/liste.png` });
});
