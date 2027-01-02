import type { Page } from "@playwright/test";
import type { Evidenz } from "../src/shared/schemas";
import { de, expect, test } from "./fixtures";

// Ticket 709: "Dokument hinzufügen" mit dem Reiter "Aus dem Web". Die Suche beim Anbieter spielt der Browser nach. Das
// Hinzufügen läuft über den echten Server, die Adresse gibt es nicht, also kommt nur der Auszug an.

const AUFTRAG = "Schreib einen Überblick zu Vorhofflimmern";
const FUNDE: Evidenz = {
  teilfragen: [{ frage: "Wer braucht eine Antikoagulation?", begriffe: ["CHA2DS2-VA"], belegt: true }, { frage: "Wann hilft eine Ablation?", begriffe: [], belegt: false }],
  quellen: [
    { titel: "Leitlinie Vorhofflimmern", url: "https://leitlinie.invalid/vhf", auszug: "Antikoagulation nach Risiko.", art: "Leitlinie", jahr: 2024, umfang: "auszug", seiten: null },
    { titel: "Rhythmuskontrolle im Vergleich", url: "https://www.studie.invalid/rhythmus", auszug: "Früh behandeln.", art: "Übersichtsarbeit", jahr: 2023, umfang: "ganz", seiten: 12 },
    // Ticket 722: weder ganzer Text noch Auszug, also nur ein Link ohne Knopf.
    { titel: "Amway Schweiz", url: "https://www.amway.invalid/", auszug: "", art: "Website", jahr: null, umfang: "auszug", seiten: null },
    // Ticket 725: Turned kann die Seite nicht lesen, das Modell hat sie wiedergegeben.
    { titel: "Kardiologie-Blog", url: "https://blog.invalid/vhf", auszug: "Laut dem Blog hilft Frühbehandlung.", art: "Website", jahr: null, umfang: "ki", seiten: null },
  ],
  bericht: {
    titel: "Überblick zu Vorhofflimmern",
    text: "# Überblick zu Vorhofflimmern\n\nVorhofflimmern ist die **häufigste** anhaltende Rhythmusstörung [1].\n\n## Quellen\n\n[1] Leitlinie Vorhofflimmern: https://leitlinie.invalid/vhf",
  },
};
const PLUS = new RegExp(`^${de["evidenz.hinzufuegen"]}: `);

/** Ein Zugang kann suchen. Jede Suche wartet, bis der Test sie durchlässt. */
async function mitZugang(page: Page, funde: Evidenz = FUNDE) {
  const offen: (() => void)[] = [];
  const abbrueche: string[] = [];
  await page.route("**/api/evidenz", (route) => route.fulfill({ json: { weg: "claudeCode" } }));
  await page.route("**/api/evidenz/suche", async (route) => {
    await new Promise<void>((weiter) => offen.push(weiter));
    await route.fulfill({ json: funde }).catch(() => undefined);
  });
  await page.route("**/api/vorgaenge?weg=*", async (route) => {
    if (route.request().method() === "DELETE") abbrueche.push(route.request().url());
    await route.fallback();
  });
  await page.reload();
  return { offen, abbrueche };
}

const bild = async (page: Page, name: string) => {
  if (process.env.TURNED_BILDER) await page.screenshot({ path: `${process.env.TURNED_BILDER}/709-${name}.png` });
};
const dokumentHinzufuegen = async (page: Page, name: string) => {
  await page.getByRole("button", { name: de["start.erstellen"], exact: true }).click();
  await page.getByRole("menuitem", { name }).click();
};
const neu = async (page: Page, was: string) => {
  await page.getByRole("button", { name: de["kopf.neu"] }).click();
  await page.getByRole("menuitem", { name: was }).click();
};

test("Übersicht: ohne Zugang kein Reiter, mit Zugang suchen, schliessen, wieder öffnen, hinzufügen und abbrechen", async ({ person: { page } }) => {
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dokumentHinzufuegen(page, de["start.erstellen.dokument"]);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("tab")).toHaveCount(0);
  await bild(page, "ohne-zugang");

  const { offen, abbrueche } = await mitZugang(page);
  await dokumentHinzufuegen(page, de["upload.titel"]);
  await bild(page, "uebersicht-geraet");
  await dialog.getByRole("tab", { name: de["evidenz.reiter.web"] }).click();
  const feld = dialog.getByRole("textbox", { name: de["evidenz.auftrag"] });
  await feld.fill("www.awmf.org/leitlinien");
  await expect(dialog.getByText(de["evidenz.website_erkannt"])).toBeVisible();
  await feld.fill(AUFTRAG);
  await bild(page, "uebersicht-web");
  await feld.press("Enter");
  await expect.poll(() => offen.length).toBe(1);
  await expect(dialog.getByText(de["evidenz.sucht"])).toBeVisible();
  await bild(page, "uebersicht-sucht");

  // Schliessen bricht nichts ab. Ein neues Fenster zeigt die laufende Suche mit ihrem Auftrag.
  await dialog.getByRole("button", { name: de["evidenz.fertig"] }).click();
  await expect(dialog).toBeHidden();
  const anzeige = page.locator("button.hintergrundarbeit");
  await anzeige.click();
  await page.getByRole("dialog", { name: de["hintergrund.arbeit.titel"] }).getByRole("button", { name: de["hintergrund.arbeit.evidenz"] }).click();
  await expect(dialog.getByText(de["evidenz.sucht"])).toBeVisible();
  await expect(feld).toHaveValue(AUFTRAG);
  await dialog.getByRole("button", { name: de["evidenz.fertig"] }).click();
  offen[0]?.();
  await expect(page.getByText(de["hintergrund.evidenz_da"])).toBeVisible();
  await dokumentHinzufuegen(page, de["upload.titel"]);

  const liste = dialog.getByRole("list", { name: de["evidenz.gefunden"] });
  await expect(liste.getByRole("listitem")).toHaveCount(5);
  await expect(liste.getByText(de["evidenz.ki_erzeugt"])).toBeVisible();
  await expect(liste.getByText(de["evidenz.nicht_lesbar"])).toBeVisible();
  await expect(liste.getByText(de["evidenz.nur_auszug"])).toHaveCount(1);
  await expect(liste.getByText(de["evidenz.ganzer_text_seiten"].replace("{n}", "12"))).toBeVisible();
  await expect(liste.getByText(de["evidenz.bericht.von_turny"])).toBeVisible();
  await expect(liste.getByRole("link", { name: "Leitlinie Vorhofflimmern" })).toHaveAttribute("href", "https://leitlinie.invalid/vhf");
  await expect(dialog.getByRole("list", { name: de["evidenz.teilfragen"] }).getByRole("listitem").nth(1)).toContainText(de["evidenz.teilfrage.offen"]);
  await bild(page, "uebersicht-funde");
  await liste.getByText(de["evidenz.bericht.lesen"]).click();
  await expect(liste.getByRole("link", { name: "https://leitlinie.invalid/vhf" })).toBeVisible();
  await bild(page, "uebersicht-bericht");
  for (const rest of [4, 3, 2, 1]) {
    await liste.getByRole("button", { name: PLUS }).first().click();
    await expect(liste.getByRole("listitem")).toHaveCount(rest);
  }
  await expect(liste.getByRole("link", { name: "Amway Schweiz" })).toBeVisible();
  await expect(liste.getByRole("button", { name: PLUS })).toHaveCount(0);
  const abgelegt = (await (await page.request.get("/api/dokumente")).json()) as { id: string; dateiname: string }[];
  expect(abgelegt.map((d) => d.dateiname).sort()).toEqual(["Kardiologie-Blog", "Leitlinie Vorhofflimmern", "Rhythmuskontrolle im Vergleich", "Überblick zu Vorhofflimmern.md"]);
  const blog = abgelegt.find((d) => d.dateiname === "Kardiologie-Blog");
  expect(await (await page.request.get(`/api/dokumente/${blog?.id ?? ""}/datei`)).text()).toContain("nicht der Wortlaut der Seite");

  await dialog.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect.poll(() => offen.length).toBe(2);
  await dialog.getByRole("button", { name: de["hintergrund.abbrechen"], exact: true }).click();
  await expect(dialog.getByText(de["evidenz.hilfe"])).toBeVisible();
  await expect(feld).toHaveValue(AUFTRAG);
  await expect.poll(() => abbrueche.length).toBe(1);
  await expect(anzeige).toHaveCount(0);
});

test("Neues Thema und Neue Session: Funde kommen dorthin, wo ein Upload landet", async ({ person: { page } }) => {
  const { offen } = await mitZugang(page);
  await neu(page, de["kopf.neu.thema"]);
  const thema = page.getByRole("dialog", { name: de["neues_thema.titel"] });
  await thema.getByRole("textbox", { name: de["neues_thema.name"], exact: true }).fill("Rhythmus");
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await thema.getByRole("tab", { name: de["evidenz.reiter.web"] }).click();
  await thema.getByRole("textbox", { name: de["evidenz.auftrag"] }).fill(AUFTRAG);
  await thema.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect.poll(() => offen.length).toBe(1);
  offen[0]?.();
  await thema.getByRole("button", { name: `${de["evidenz.hinzufuegen"]}: Leitlinie Vorhofflimmern` }).click();
  await thema.getByRole("button", { name: `${de["evidenz.hinzufuegen"]}: Überblick zu Vorhofflimmern` }).click();
  await expect(thema.getByRole("list", { name: de["evidenz.ausgewaehlt"] }).getByRole("listitem")).toHaveCount(2);
  await bild(page, "neues-thema");
  // Entfernt steht der Fund wieder in der Liste.
  await thema.getByRole("button", { name: `${de["evidenz.entfernen"]}: Überblick zu Vorhofflimmern` }).click();
  await expect(thema.getByRole("button", { name: `${de["evidenz.hinzufuegen"]}: Überblick zu Vorhofflimmern` })).toBeVisible();
  await thema.getByRole("button", { name: de["neues_thema.weiter"] }).click();
  await expect(thema.getByRole("button", { name: de["neues_thema.anlegen"] })).toBeVisible();
  const { themen } = (await (await page.request.get("/api/themen")).json()) as { themen: { id: string }[] };
  const drin = async () => ((await (await page.request.get(`/api/themen/${themen[0]?.id ?? ""}/dokumente`)).json()) as { dateiname: string }[]).map((d) => d.dateiname);
  expect(await drin()).toEqual(["Leitlinie Vorhofflimmern"]);

  await page.reload();
  await neu(page, de["kopf.neu.session"]);
  const session = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await session.getByRole("combobox", { name: de["neue_session.thema"] }).selectOption({ label: "Rhythmus" });
  await session.getByRole("button", { name: de["upload.titel"] }).click();
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByRole("tab", { name: de["evidenz.reiter.web"] }).click();
  await dialog.getByRole("textbox", { name: de["evidenz.auftrag"] }).fill(AUFTRAG);
  await dialog.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect.poll(() => offen.length).toBe(2);
  offen[1]?.();
  await dialog.getByRole("button", { name: `${de["evidenz.hinzufuegen"]}: Rhythmuskontrolle im Vergleich` }).click();
  await expect(dialog.getByRole("list", { name: de["evidenz.gefunden"] }).getByRole("listitem")).toHaveCount(4);
  await bild(page, "neue-session");
  await dialog.getByRole("button", { name: de["evidenz.fertig"] }).click();
  await expect(session.getByRole("button", { name: /Rhythmuskontrolle im Vergleich/ })).toBeVisible();
  await bild(page, "neue-session-danach");
  expect((await drin()).sort()).toEqual(["Leitlinie Vorhofflimmern", "Rhythmuskontrolle im Vergleich"]);
});

// Ticket 734: Jede Quelle lässt sich wegklicken. Eine weggeklickte Quelle geht nicht in den Recherchebericht, ein
// KI-erzeugtes Dokument geht als solches hinein.
test("eine weggeklickte Quelle fehlt in der Liste und im Auftrag für die Zusammenfassung", async ({ person: { page } }) => {
  const { offen } = await mitZugang(page, { ...FUNDE, bericht: null });
  const anfragen: unknown[] = [];
  await page.route("**/api/evidenz/bericht", async (route) => {
    anfragen.push(route.request().postDataJSON());
    await route.fulfill({ json: { titel: "Zusammenfassung", text: "Früh behandeln (https://www.studie.invalid/rhythmus)." } });
  });
  await dokumentHinzufuegen(page, de["upload.titel"]);
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByRole("tab", { name: de["evidenz.reiter.web"] }).click();
  await dialog.getByRole("textbox", { name: de["evidenz.auftrag"] }).fill("Vorhofflimmern");
  await dialog.getByRole("button", { name: de["evidenz.suchen"] }).click();
  await expect.poll(() => offen.length).toBe(1);
  offen[0]?.();
  const liste = dialog.getByRole("list", { name: de["evidenz.gefunden"] });
  await expect(liste.getByRole("listitem")).toHaveCount(4);

  await liste.getByRole("button", { name: `${de["evidenz.wegklicken"]}: Leitlinie Vorhofflimmern` }).click();
  await liste.getByRole("button", { name: `${de["evidenz.wegklicken"]}: Amway Schweiz` }).click();
  await expect(liste.getByRole("listitem")).toHaveCount(2);
  await bild(page, "weggeklickt");
  await dialog.getByRole("button", { name: de["evidenz.bericht.schreiben"] }).click();

  await expect(liste.getByText("Zusammenfassung", { exact: true })).toBeVisible();
  expect(anfragen).toEqual([
    {
      auftrag: "Vorhofflimmern",
      teilfragen: FUNDE.teilfragen.map(({ frage, begriffe }) => ({ frage, begriffe })),
      quellen: [
        { titel: "Rhythmuskontrolle im Vergleich", url: "https://www.studie.invalid/rhythmus", auszug: "Früh behandeln." },
        { titel: "Kardiologie-Blog", url: "https://blog.invalid/vhf", auszug: "Laut dem Blog hilft Frühbehandlung.", ki: true },
      ],
    },
  ]);
});

// Ticket 772: Ein mehrdeutiger Auftrag führt zuerst zu Rückfragen, auch nach dem Schliessen des Fensters.
test("Rückfragen vor der Suche: die Empfehlung ist gewählt, die Antworten gehen in die Suche, die Teilfragen stehen währenddessen da", async ({ person: { page } }) => {
  const { offen } = await mitZugang(page);
  const plaene: { antworten?: unknown }[] = [];
  await page.route("**/api/evidenz/plan", async (route) => {
    const anfrage = route.request().postDataJSON() as { antworten?: unknown };
    plaene.push(anfrage);
    const rueckfragen = anfrage.antworten ? [] : [{ frage: "Welche Blutung?", antworten: ["nach der Geburt", "nach einem Unfall"] }, { frage: "Für wen?", antworten: ["Erwachsene", "Kinder"] }];
    await route.fulfill({ json: { teilfragen: ["Senkt Tranexamsäure die Sterblichkeit?"], rueckfragen } });
  });
  await dokumentHinzufuegen(page, de["upload.titel"]);
  const dialog = page.getByRole("dialog", { name: de["upload.titel"] });
  await dialog.getByRole("tab", { name: de["evidenz.reiter.web"] }).click();
  await dialog.getByRole("textbox", { name: de["evidenz.auftrag"] }).fill("Tranexamsäure bei Blutung");
  await dialog.getByRole("button", { name: de["evidenz.suchen"], exact: true }).click();

  const welche = dialog.getByRole("group", { name: "Welche Blutung?" });
  await expect(welche.getByRole("button", { name: "nach der Geburt" })).toHaveAttribute("aria-pressed", "true");
  await welche.getByRole("button", { name: "nach einem Unfall" }).click();
  await bild(page, "rueckfragen");
  expect(offen).toHaveLength(0);
  await dialog.getByRole("button", { name: de["evidenz.rueckfragen.suchen"] }).click();

  await expect(dialog.getByRole("list", { name: de["evidenz.teilfragen"] })).toContainText("Senkt Tranexamsäure die Sterblichkeit?");
  await bild(page, "teilfragen");
  await expect.poll(() => offen.length).toBe(1);
  expect(plaene[1]?.antworten).toEqual([{ frage: "Welche Blutung?", antwort: "nach einem Unfall" }, { frage: "Für wen?", antwort: "Erwachsene" }]);
  offen[0]?.();
  await expect(dialog.getByRole("list", { name: de["evidenz.gefunden"] })).toBeVisible();
});
