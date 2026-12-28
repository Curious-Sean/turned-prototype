import type { Page } from "@playwright/test";
import type { Listenkarte, Weitermachen, WiederholSessionEintrag } from "../src/shared/schemas";
import { de, expect, listeVergroessern, test, themaVorbereiten } from "./fixtures";

// Ticket 498: die Liste der Übersicht gross, mit Beispieldaten im Browser. Entwurf `work/prototyp-grosse-ansicht-3.html`.

const BILDER = process.env.TURNED_BILDER_498 ?? "browser/ergebnisse/bilder-498";
const VOR = (tage: number) => new Date(Date.now() - tage * 86_400_000).toISOString();
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LANG = "Zivilprozessrecht: Zuständigkeit, Rechtshängigkeit und Rechtskraft der Klage im ordentlichen Verfahren";

let nr = 100;
const karte = (thema: string | null, frage: string, tage: number, teil: Partial<Listenkarte> = {}): Listenkarte => {
  nr += 1;
  const themen = ["Herz-Kreislauf", LANG, "Niere"];
  return {
    id: ID(nr), lernzielId: ID(nr + 500), themaId: thema === null ? null : ID(10 + themen.indexOf(thema)), thema, kurznummer: "L1", frage, antwort: "A", stand: "hinted", prioritaet: "normal",
    unklar: false, gesperrt: false, booster: false, faellig: VOR(tage), session: { id: ID(90), name: "Schlafapnoe" }, zweck: thema === null ? null : "pruefung", pruefungInTagen: null, zuletzt: VOR(70), erstelltAm: VOR(90), ...teil,
  };
};
const KARTEN: Listenkarte[] = [
  karte("Herz-Kreislauf", "Welche zwei Grössen bestimmen das Herzzeitvolumen?", 65, { stand: "wrong", prioritaet: "hoch", unklar: true }),
  karte("Herz-Kreislauf", "Was besagt der Frank-Starling-Mechanismus und wie verändert er sich bei einer fortgeschrittenen Herzinsuffizienz?", 3, { booster: true }),
  karte("Herz-Kreislauf", "Was ist der Bezold-Jarisch-Reflex?", 0, { stand: "open" }),
  karte("Herz-Kreislauf", "Wie wirkt Digitalis?", -4, { stand: "unaided" }),
  karte(LANG, "Wann ist eine Klage rechtshängig?", 9),
  karte("Niere", "Wo wirkt Aldosteron?", -15),
  karte(null, "Was misst der AHI?", 2),
];
const SESSIONS: Weitermachen = ["Herzzeitvolumen", "Säure-Basen-Haushalt"].map((name, i) => ({
  id: ID(20 + i), themaId: null, name, tiefe: "standard", zweck: null, pruefungInTagen: null, zuletztGelernt: VOR(i), angelegtAm: VOR(9), schritteErledigt: 2 - i, schritte: 3,
}));
const nacherzaehlung = (n: number, name: string, tage: number): WiederholSessionEintrag => ({
  id: ID(n), name, themaId: null, thema: "Pharmakologie", datum: "2026-12-10", angelegtAm: VOR(29), abgeschlossenAm: VOR(28), faellig: VOR(tage), schritte: ["A", "B"],
  nacherzaehlungOffen: false, tiefe: "standard", zweck: "pruefung", pruefungInTagen: 10, zuletztNacherzaehlt: VOR(20),
});

async function fuellen(page: Page) {
  await themaVorbereiten(page, "Kardiologie");
  await page.route("**/api/wiederholen/karten", (route) => route.fulfill({ json: KARTEN }));
  await page.route("**/api/weitermachen", (route) => route.fulfill({ json: SESSIONS }));
  await page.route("**/api/wiederholen/sessions", (route) => route.fulfill({ json: [nacherzaehlung(30, "Reizleitung", 1), nacherzaehlung(31, "Diuretika", -14)] }));
  await page.reload();
}

async function bilder(page: Page, name: string) {
  for (const breite of [390, 1280]) {
    await page.setViewportSize({ width: breite, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(breite);
    await page.screenshot({ path: `${BILDER}/${name}-${String(breite)}.png`, fullPage: true });
  }
}

test("zwei Gruppen mit kurzen Angaben, ein Thema klappt zu seinen Karten auf, der Reiter bleibt beim Verkleinern", async ({ person: { page } }) => {
  await fuellen(page);
  const liste = await listeVergroessern(page);
  const dran = liste.getByRole("list", { name: de["grosse_liste.jetzt"] }).getByRole("listitem");
  const spaeter = liste.getByRole("list", { name: de["grosse_liste.spaeter"] }).getByRole("listitem");
  await expect(dran).toContainText([/Herz-Kreislauf3 fällig/, /Zivilprozessrecht.*1 fällig/, /Schlafapnoe1 fällig/, /Säure-Basen-Haushalt2 offen/, /Reizleitungfällig/, /Herzzeitvolumen1 offen/]);
  await expect(spaeter).toContainText([/Diuretikain 2 Wochen/, /Nierein 2 Wochen/]);
  await bilder(page, "gross");

  await liste.getByRole("button", { name: `Herz-Kreislauf: ${de["grosse_liste.einzelne"]}` }).click();
  await expect(liste.getByText("3 von 4 Karten fällig, die älteste seit 2 Monaten")).toBeVisible();
  await bilder(page, "aufgeklappt");
  await liste.getByRole("button", { name: de["grosse_liste.spalte.faellig"], exact: true }).focus();
  await expect(page.getByRole("tooltip")).toContainText(de["grosse_liste.legende"]);
  await bilder(page, "farbcode");

  await liste.getByRole("button", { name: new RegExp(`^${de["wiederholen.art.karten"]}\\s*\\d`) }).click();
  await expect(dran).toHaveCount(3);
  await liste.getByRole("button", { name: de["start.liste.filtern"] }).click();
  await bilder(page, "filter");
  await liste.getByRole("button", { name: de["leiste.suche.klein"] }).click();
  await listeVergroessern(page);
  await expect(liste.getByRole("button", { name: new RegExp(`^${de["wiederholen.art.karten"]}\\s*\\d`) })).toHaveAttribute("aria-pressed", "true");
});

test("Karten aus mehreren Themen auswählen, danach geht es zurück in die grosse Ansicht", async ({ person: { page } }) => {
  await fuellen(page);
  const liste = await listeVergroessern(page);
  await liste.getByRole("button", { name: `Niere: ${de["start.liste.auswaehlen"]}` }).click();
  await liste.getByRole("button", { name: `Herz-Kreislauf: ${de["grosse_liste.einzelne"]}` }).click();
  await liste.getByRole("row", { name: /Digitalis/ }).getByRole("checkbox").check();
  await expect(liste.getByText(de["grosse_liste.gewaehlt"].replace("{anzahl}", "2"))).toBeVisible();
  // Während der Auswahl steht nur noch ein Knopf da, der für die Auswahl.
  await expect(liste.getByRole("button", { name: new RegExp(`^${de["start.liste.wiederholen"]}`) })).toHaveCount(1);
  await bilder(page, "auswahl");
  await liste.getByRole("button", { name: de["start.liste.wiederholen"], exact: true }).click();
  await expect(page.getByText("Wo wirkt Aldosteron?")).toBeVisible();
  await expect(page.getByRole("heading", { name: / 1 \/ 2$/ })).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.beenden"], exact: true }).click();
  await expect(liste).toBeVisible();
});
