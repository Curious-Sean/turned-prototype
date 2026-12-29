import { readFileSync } from "node:fs";
import { startregler } from "../src/shared/schemas";
import { de, expect, imThemaGross, kartenEinfuegen, leisteOeffnen, test } from "./fixtures";

// Ticket 25: Karten auf der Themenseite. Turny ist im Browser-Test nicht erreichbar: "Karten erstellen" fängt der Test
// ab und legt die Karten selbst in der Datenbank an. Alles danach, Ändern und Export, läuft über den echten Server.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("Karten erstellen, bearbeiten, markieren, entsperren und nach Anki exportieren", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: {
        lernziele: [
          { wortlaut: "die Ursachen der Herzinsuffizienz nennen", denkstufe: "remember", erkennbarAn: "" },
          { wortlaut: "die Wirkung von ACE-Hemmern erklären", denkstufe: "understand", erkennbarAn: "" },
        ],
      },
    })
  ).json()) as { id: string; kurznummer: string }[];
  let anfrage: unknown = null;
  await page.route("**/api/themen/*/karten", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    anfrage = route.request().postDataJSON();
    const karten = await kartenEinfuegen(ziele.slice(1), [
      { frage: "Warum entlastet ein ACE-Hemmer das Herz?", antwort: "Er senkt die Nachlast." },
    ]);
    return route.fulfill({ status: 201, json: karten });
  });
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Herz", exact: true }).click();
  const bereich = page.getByRole("region", { name: de["karten.titel"] });
  await page.getByRole("main").getByRole("button", { name: de["karten.erstellen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["karten.erstellen"] });
  await expect(dialog.getByText(de["karten.grundlage_themen"])).toBeVisible();
  await dialog.getByRole("checkbox", { name: /die Ursachen der Herzinsuffizienz nennen/ }).uncheck();
  await dialog.getByRole("textbox", { name: de["karten.wunsch"] }).fill("kurze Antworten");
  // Ticket 657: Schwerpunkt, Tiefe und Fragearten wie in "Neue Session".
  await dialog.getByRole("textbox", { name: de["neue_session.schwerpunkt"] }).fill("Nachlast");
  await dialog.getByRole("radio", { name: de["neue_session.tiefe.detail"] }).click();
  if (process.env.TURNED_BILDER) await dialog.screenshot({ path: `${process.env.HOME ?? ""}/bilder-657-zu.png` });
  await dialog.getByRole("radio", { name: de["karten.fragearten.selbst"] }).click();
  await dialog.getByRole("radio", { name: new RegExp(de["neue_session.fokus.anwenden"]) }).click();
  if (process.env.TURNED_BILDER) {
    await dialog.screenshot({ path: `${process.env.HOME ?? ""}/bilder-657-offen.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-657-handy.png` });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await dialog.getByRole("button", { name: de["karten.erstellen_anzahl"].replace("{anzahl}", "1"), exact: true }).click();

  await expect(dialog).toBeHidden();
  expect(anfrage).toEqual({
    lernzielIds: [ziele[1]?.id],
    wunsch: "kurze Antworten",
    schwerpunkt: "Nachlast",
    tiefe: "detail",
    regler: startregler("anwenden"),
  });
  const karte = bereich.getByRole("listitem");
  await expect(karte).toHaveCount(1);
  await expect(karte).toContainText("Warum entlastet ein ACE-Hemmer das Herz?");
  await expect(karte).toContainText(`L2 · ${de["karten.faellig_jetzt"]} · ${de["karten.gesperrt"]}`);
  await expect(karte.getByRole("button", { name: de["karten.sperren"] })).toHaveAttribute("aria-pressed", "true");

  await karte.getByRole("button", { name: de["karten.bearbeiten"] }).click();
  await karte.getByRole("textbox", { name: de["karten.antwort"] }).fill('Er senkt die Nachlast,\n"Afterload".');
  await karte.getByRole("button", { name: de["karten.speichern"] }).click();
  await karte.getByRole("button", { name: de["karten.unklar"] }).click();
  await expect(karte.getByRole("button", { name: de["karten.unklar"] })).toHaveAttribute("aria-pressed", "true");
  await karte.getByRole("button", { name: de["karten.booster"] }).click();
  await expect(karte.getByRole("button", { name: de["karten.booster"] })).toHaveAttribute("aria-pressed", "true");
  await karte.getByRole("button", { name: de["karten.sperren"] }).click();
  await expect(karte).not.toContainText(de["karten.gesperrt"]);

  // Nach dem Neuladen zeigt die Seite, was der Server gespeichert hat.
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Herz", exact: true }).click();
  await imThemaGross(page, "karten");
  await expect(karte.getByRole("button", { name: de["karten.unklar"] })).toHaveAttribute("aria-pressed", "true");
  await expect(karte.getByRole("button", { name: de["karten.sperren"] })).toHaveAttribute("aria-pressed", "false");

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    bereich.getByRole("link", { name: de["karten.anki"] }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("Herz - Karteikarten.txt");
  const [gespeichert] = (await (await page.request.get(`/api/themen/${thema.id}/karten`)).json()) as { id: string }[];
  expect(readFileSync(await download.path(), "utf8")).toBe(
    `#separator:tab\n#html:false\n#guid column:1\n#columns:ID\tVorderseite\tRückseite\n${gespeichert?.id ?? ""}\t` +
      'Warum entlastet ein ACE-Hemmer das Herz?\t"Er senkt die Nachlast,\n""Afterload""."\n',
  );
});

test("eine Karte nach Rückfrage löschen, Abbrechen lässt sie stehen", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: {
        lernziele: [
          { wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" },
          { wortlaut: "die Clearance berechnen", denkstufe: "apply", erkennbarAn: "" },
        ],
      },
    })
  ).json()) as { id: string; kurznummer: string }[];
  await kartenEinfuegen(ziele, [
    { frage: "Was treibt die glomeruläre Filtration an?", antwort: "Der effektive Filtrationsdruck." },
    { frage: "Wie berechnest du die Clearance?", antwort: "Urinkonzentration mal Urinfluss durch Plasmakonzentration." },
  ]);
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Niere", exact: true }).click();
  await imThemaGross(page, "karten");
  const bereich = page.getByRole("region", { name: de["karten.titel"] });
  const karte = bereich.getByRole("listitem").filter({ hasText: "Was treibt die glomeruläre Filtration an?" });
  await expect(bereich.getByRole("listitem")).toHaveCount(2);

  await karte.getByRole("button", { name: de["karten.loeschen"] }).click();
  await expect(karte).toContainText(de["karten.loeschen_frage"]);
  await karte.getByRole("button", { name: de["karten.abbrechen"] }).click();
  await expect(karte).not.toContainText(de["karten.loeschen_frage"]);
  await expect(bereich.getByRole("listitem")).toHaveCount(2);

  await karte.getByRole("button", { name: de["karten.loeschen"] }).click();
  await karte.getByRole("button", { name: de["karten.loeschen_ja"], exact: true }).click();
  await expect(bereich.getByRole("listitem")).toHaveCount(1);
  await expect(bereich).not.toContainText("Was treibt die glomeruläre Filtration an?");

  // Nach dem Neuladen fehlt die Karte weiterhin: Der Server hat sie gelöscht.
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Niere", exact: true }).click();
  await imThemaGross(page, "karten");
  await expect(bereich.getByRole("listitem")).toHaveCount(1);
  await expect(bereich).toContainText("Wie berechnest du die Clearance?");
});

// Ticket 72: Eine Fehlermeldung nach der Anmeldung hat den Knopf "Melden". Er öffnet das Feedback-Fenster ohne Kategorien,
// Freitext allein reicht zum Absenden. Das Laden der Karten scheitert im Test absichtlich, die Meldung geht an den echten
// Server.
test("Fehlermeldung mit Knopf Melden: Fenster ohne Kategorien, Absenden mit Text, dann die Bestätigung", async ({
  person: { page },
}) => {
  await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Lunge" } });
  await page.route("**/api/themen/*/karten", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    // Ticket 333: mit Grund, wie der Server ihn jeder Fehlerantwort anhängt.
    return route.fulfill({ status: 404, json: { code: "nicht_gefunden", grund: { herkunft: "eingabe", wortlaut: "nicht_gefunden", id: "ab12cd34" } } });
  });
  let gesendet: unknown = null;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/meldungen") && r.method() === "POST") gesendet = r.postDataJSON();
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Lunge", exact: true }).click();
  await imThemaGross(page, "karten");
  const bereich = page.getByRole("region", { name: de["karten.titel"] });
  const fehler = bereich.getByRole("alert").filter({ hasText: de["fehler.allgemein"] });
  // Ticket 333: unter dem ersten Satz Herkunft mit Wortlaut, was hilft, und die ID.
  await expect(fehler).toContainText(`${de["fehlergrund.von.eingabe"]} nicht_gefunden`);
  await expect(fehler).toContainText(de["fehlergrund.hilft.eingabe"]);
  await expect(fehler).toContainText("ab12cd34");
  await fehler.getByRole("button", { name: de["melden.knopf"] }).click();

  const fenster = page.getByRole("dialog", { name: de["melden.titel.fehler"] });
  await expect(fenster.getByText(de["melden.frage"])).toHaveCount(0);
  await expect(fenster.getByRole("checkbox", { name: de["melden.kontext"] })).toBeChecked();
  await expect(fenster.getByText(de["melden.kontext.fehler"])).toBeVisible();
  const absenden = fenster.getByRole("button", { name: de["melden.absenden"] });
  await expect(absenden).toBeDisabled();
  await fenster.getByRole("textbox", { name: de["melden.freitext"] }).fill("Die Karten laden nicht.");
  await expect(absenden).toBeEnabled();
  await absenden.click();

  await expect(fenster).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: de["melden.danke"] })).toBeVisible();
  expect(gesendet).toMatchObject({
    ort: "fehler",
    fehlertext: de["fehler.allgemein"],
    fehlercode: "404 nicht_gefunden",
    fehlerherkunft: de["fehlergrund.von.eingabe"],
    fehlerwortlaut: "nicht_gefunden",
    fehlerId: "ab12cd34",
  });
});

test("Karte selbst schreiben und dabei ein neues Lernziel anlegen (Ticket 490)", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Schmerz" } })).json()) as { id: string };
  const lernziele = [{ wortlaut: "Schmerzarten unterscheiden", denkstufe: "understand", erkennbarAn: "" }];
  await page.request.post(`/api/themen/${thema.id}/lernziele`, { headers: ORIGIN, data: { lernziele } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Schmerz", exact: true }).click();
  await page.getByRole("main").getByRole("button", { name: de["karten.erstellen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["karten.erstellen"] });
  await dialog.getByRole("button", { name: de["karten.wer.selbst"] }).click();
  const speichern = dialog.getByRole("button", { name: de["karten.selbst_speichern"] });
  await dialog.getByRole("textbox", { name: de["karten.frage"] }).fill("Was hemmt Aspirin?");
  await dialog.getByRole("textbox", { name: de["karten.antwort"] }).fill("Die COX, irreversibel.");
  await expect(speichern).toBeDisabled();
  await dialog.getByRole("radio", { name: de["karten.neues_lernziel"] }).check();
  await dialog.getByRole("textbox", { name: new RegExp(de["karten.neues_lernziel"]) }).fill("die Wirkung von Aspirin erklären");
  await speichern.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: de["karten.titel"] }).getByRole("listitem")).toContainText("Was hemmt Aspirin?");
  // Das neue Lernziel steht ohne Neuladen in der Liste des Themas.
  await page.getByRole("button", { name: de["leiste.suche.klein"] }).click();
  await expect(page.getByText("die Wirkung von Aspirin erklären").first()).toBeVisible();
});

// Ticket 673: Der Import läuft ohne Modell, also ganz über den echten Server.
test("Karten aus Anki übernehmen, mit Vorschau und Meldung bei falscher Datei", async ({ person: { page } }) => {
  await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } });
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Herz", exact: true }).click();
  await page.getByRole("main").getByRole("button", { name: de["karten.erstellen"] }).click();
  const dialog = page.getByRole("dialog", { name: de["karten.erstellen"] });
  await dialog.getByRole("button", { name: de["karten.wer.anki"] }).click();
  const feld = dialog.locator('input[type="file"]');
  await feld.setInputFiles({ name: "Herz.apkg", mimeType: "application/zip", buffer: Buffer.from("PK\u0003\u0004\0") });
  await expect(dialog.getByText(de["karten.anki.fehler.format"])).toBeVisible();
  const text = '#separator:tab\n#html:true\n#deck column:1\nKreislauf\tWas ist Nachlast?\tWiderstand<br>beim Auswurf\nKreislauf\t"<img src=""a.png"">"\tBild\n';
  await feld.setInputFiles({ name: "Notizen.txt", mimeType: "text/plain", buffer: Buffer.from(text) });
  await expect(dialog.getByText(de["karten.anki.anzahl"].replace("{anzahl}", "1"))).toBeVisible();
  await expect(dialog.getByText(de["karten.anki.ohneText"].replace("{anzahl}", "1"))).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: de["karten.anki.name"] })).toHaveValue("Kreislauf");
  if (process.env.TURNED_BILDER) {
    await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-673.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${process.env.HOME ?? ""}/bilder-673-handy.png` });
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  await dialog.getByRole("button", { name: de["karten.anki.uebernehmen"].replace("{anzahl}", "1"), exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("region", { name: de["karten.titel"] }).getByRole("listitem")).toContainText("Was ist Nachlast?");
});
