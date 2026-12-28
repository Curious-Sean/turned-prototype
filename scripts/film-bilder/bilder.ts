// Die Bilder des Erklärfilms (Ticket 579): je Bild der Weg dorthin, wie eine Person ihn klickt, und die Stellen, auf die
// der Film zeigt. Ein weiterer Film nimmt weitere Einträge in diese Liste auf.
import type { Locator, Page } from "@playwright/test";
import { uebersetzen, type Schluessel } from "../../src/shared/woerterbuch";
import { TEXTE, type Beispiel, type Moment } from "./beispiel";

export interface Bild {
  /** Dateiname ohne Endung und Schlüssel in stellen.json. */
  name: string;
  /** Führt die leere Seite zur Ansicht. Die Rückgabe nennt die Stellen, die der Film rahmt oder vergrössert. Trifft eine
   *  Angabe mehrere Teile, gilt das Rechteck um alle. */
  zeigen: (page: Page, b: Beispiel) => Promise<Record<string, Locator>>;
}

const wort = (b: Beispiel, schluessel: Schluessel) => uebersetzen(b.sprache, schluessel);
const knopf = (page: Page, b: Beispiel, schluessel: Schluessel) => page.getByRole("button", { name: wort(b, schluessel), exact: true }).first();
/** Der Kasten einer Seite mit dieser Überschrift. */
const kasten = (page: Page, titel: string) => page.locator("section").filter({ has: page.getByRole("heading", { name: titel, exact: true }) }).last();
/** Der Bereich neben dem Gespräch mit den Reitern "Frage", "Viewer" und "Plan". */
const seite = (page: Page) => page.locator(".schritt-seite");
const gespraech = (page: Page, b: Beispiel) => page.getByRole("region", { name: wort(b, "schritt.gespraech"), exact: true });

/** Der sichtbare Kasten um ein Eingabefeld, samt Lupe und Rand. */
const feldkasten = (feld: Locator) => feld.locator("..");

/** Die beiden Absätze von Turnys Hinweis. */
const turnysHinweis = (page: Page, b: Beispiel) => {
  const [erster = "", zweiter = ""] = TEXTE[b.sprache].hinweis.split("\n\n");
  return gespraech(page, b).getByText(erster).or(gespraech(page, b).getByText(zweiter.slice(0, 25)));
};

async function uebersicht(page: Page): Promise<void> {
  await page.goto("/");
  await page.getByRole("heading", { level: 1 }).waitFor();
  await page.waitForLoadState("networkidle");
}

async function session(page: Page, b: Beispiel, moment: Moment): Promise<void> {
  await page.route(`**/api/sessions/${b.laufend.id}/gespraech`, (route) => route.fulfill({ json: b.gespraech(moment) }));
  await uebersicht(page);
  await page.getByRole("button", { name: wort(b, "start.fortsetzen_name").replace("{name}", b.laufend.name) }).first().click();
  await seite(page).waitFor();
  await page.waitForTimeout(2000);
}

async function planOeffnen(page: Page, b: Beispiel): Promise<void> {
  await session(page, b, "frage");
  await page.getByRole("tab", { name: wort(b, "schritt.reiter.plan"), exact: true }).click();
}

async function karteOeffnen(page: Page, b: Beispiel): Promise<Locator> {
  await uebersicht(page);
  await page.getByRole("button", { name: wort(b, "start.liste.wiederholen") }).last().click();
  await page.getByRole("textbox", { name: wort(b, "wiederholen.antwort") }).fill(TEXTE[b.sprache].kartenantwort);
  return page.locator(".wieder-karte");
}

/** Ticket 580: "Neues Thema", bis zum genannten Schritt ausgefüllt. */
async function neuesThema(page: Page, b: Beispiel, schritt: number): Promise<Locator> {
  await uebersicht(page);
  // Turnys Vorschlag zu diesem PDF, wie ihn der Server zu den Beispiel-PDFs liefert.
  await page.route("**/lernziele/vorschlag", (route) => route.fulfill({ json: b.vorschlag }));
  await knopf(page, b, "kopf.neu").click();
  await page.getByRole("menuitem", { name: wort(b, "kopf.neu.thema") }).click();
  const dialog = page.getByRole("dialog");
  const weiter = async () => {
    await page.waitForTimeout(600);
    await dialog.getByRole("button", { name: wort(b, "neues_thema.weiter"), exact: true }).click();
  };
  await dialog.getByRole("textbox").first().fill(b.themaName);
  await dialog.locator('input[type="date"]').fill(new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10));
  if (schritt > 0) await weiter();
  if (schritt > 0) await dialog.getByRole("textbox").nth(1).fill(TEXTE[b.sprache].hintergrund);
  if (schritt > 1) await weiter();
  if (schritt > 1) {
    await dialog.locator('input[type="file"]').first().setInputFiles("src/server/probe-pdfs/brot-backen.pdf");
    await dialog.getByRole("checkbox").last().check();
  }
  if (schritt > 2) {
    await weiter();
    await dialog.getByRole("button", { name: wort(b, "neues_thema.anlegen"), exact: true }).waitFor();
    await page.waitForTimeout(2500);
  }
  return dialog;
}
const weiterKnopf = (dialog: Locator, b: Beispiel) => dialog.getByRole("button", { name: wort(b, "neues_thema.weiter"), exact: true });

/** Legt das Thema aus "Neues Thema" an. Danach steht seine Seite da. */
async function themaAnlegen(page: Page, b: Beispiel): Promise<void> {
  const dialog = await neuesThema(page, b, 3);
  await dialog.getByRole("button", { name: wort(b, "neues_thema.anlegen"), exact: true }).click();
  await kasten(page, wort(b, "lernziele.titel")).getByRole("checkbox").last().waitFor();
  await page.waitForTimeout(1500);
}
async function themaOeffnen(page: Page, b: Beispiel): Promise<void> {
  await uebersicht(page);
  await page.getByRole("region", { name: wort(b, "start.themen") }).getByRole("button", { name: new RegExp(`^${b.themaName}`) }).first().click();
  await kasten(page, wort(b, "dokumente.titel")).waitFor();
}
/** Rollt die Seite, bis der Kasten oben steht. */
async function nachOben(lernziele: Locator): Promise<void> {
  await lernziele.getByRole("checkbox").last().waitFor();
  await lernziele.evaluate((el) => {
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 70);
  });
}
/** Der Plan des Themas, gross wie nach dem Klick auf "Plan". */
async function themaplan(page: Page, b: Beispiel): Promise<void> {
  await themaOeffnen(page, b);
  await planZeigen(page, b);
}
async function planZeigen(page: Page, b: Beispiel): Promise<void> {
  await page.locator('[data-tour="plan"]').first().click();
  await page.locator(".netz-ziel").first().waitFor();
  await knopf(page, b, "netz.vergroessern").click();
  await page.waitForTimeout(1000);
}

/** Schiebt das erste Lernziel zum Lagern in der offenen Pfadliste an den Anfang, mit den Pfeiltasten. */
async function planUmstellen(page: Page): Promise<void> {
  const reihen = page.locator(".netz-liste .netz-reihe");
  await reihen.first().waitFor();
  const lagern = reihen.filter({ hasText: "L8" });
  const zuoberst = reihen.first().filter({ hasText: "L8" });
  // Während die Liste speichert, geht ein Tastendruck verloren. Darum so oft, bis das Lernziel oben steht.
  for (let n = 0; n < 40 && !(await zuoberst.isVisible()); n++) {
    await lagern.press("ArrowUp");
    await page.waitForTimeout(400);
  }
  await zuoberst.waitFor();
  await page.waitForTimeout(500);
}

/** Der Dialog "Neue Session" mit vier Lernzielen, wie in der Session des Beispiels. */
async function neueSessionWaehlen(page: Page, b: Beispiel): Promise<Locator> {
  await uebersicht(page);
  await knopf(page, b, "kopf.neu").click();
  await page.getByRole("menuitem", { name: wort(b, "kopf.neu.session") }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").first().selectOption({ label: b.themaName });
  const haken = dialog.getByRole("checkbox");
  await haken.first().waitFor();
  for (let n = 0; n < 10; n++) await haken.nth(n).setChecked([4, 6, 7, 8].includes(n));
  await haken.nth(8).scrollIntoViewIfNeeded();
  return dialog;
}

/** Stellt die Termine auf drei Tage vor der Prüfung, der Brunch ist vorbei. */
async function dreiTageVorher(page: Page): Promise<void> {
  await page.route("**/api/termine", async (route) => {
    const liste = (await (await route.fetch()).json()) as { art: string; datum: string }[];
    await route.fulfill({ json: liste.filter((x) => x.art === "pruefung").map((x) => ({ ...x, datum: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10) })) });
  });
}
async function kurzVorDerPruefung(page: Page, b: Beispiel): Promise<{ termine: Locator; lernziele: Locator }> {
  await dreiTageVorher(page);
  await themaOeffnen(page, b);
  return { termine: kasten(page, wort(b, "termine.titel")), lernziele: kasten(page, wort(b, "lernziele.titel")) };
}

/** Die Seitenleiste mit "Meine Fehler". Zurück kommt der erste Fehler, er führt zur Seite. */
async function fehlerInDerLeiste(page: Page, b: Beispiel): Promise<Locator> {
  await dreiTageVorher(page);
  await page.route("**/api/fehler", (route) => route.fulfill({ json: b.fehler }));
  await uebersicht(page);
  await knopf(page, b, "kopf.menue").click();
  const erster = page.locator(".leiste-fehler-eintrag").first();
  await erster.waitFor();
  return erster;
}
async function fehlerOeffnen(page: Page, b: Beispiel): Promise<void> {
  await (await fehlerInDerLeiste(page, b)).click();
  await page.locator(".fehlerseite").waitFor();
}

/** Die grosse Suche nach dem Klick auf "Dokument hinzufügen" in der laufenden Session, mit dem Stichwort. */
async function sucheInSession(page: Page, b: Beispiel): Promise<{ zeile: (titel: string) => Locator; hinzu: Locator }> {
  await session(page, b, "hinweis");
  await page.locator(".quellen-knopf").click();
  await page.locator(".quellen-plus").click();
  await page.getByRole("searchbox", { name: wort(b, "leiste.suche") }).fill(TEXTE[b.sprache].stichwort);
  await page.waitForTimeout(2500);
  const zeile = (titel: string) => page.locator("li").filter({ has: page.locator(".treffer-oeffnen"), hasText: titel }).first();
  return { zeile, hinzu: zeile(TEXTE[b.sprache].notiz).locator(".treffer-hinzu, .treffer-drin") };
}

export const BILDER: Bild[] = [
  {
    name: "uebersicht",
    zeigen: async (page, b) => {
      await uebersicht(page);
      return {
        liste: page.getByRole("region", { name: wort(b, "start.weitermachen") }),
        nacherzaehlen: page.locator("li").filter({ has: page.getByRole("button", { name: wort(b, "start.nacherzaehlen") }) }),
        karten: page.locator("li").filter({ has: page.getByRole("button", { name: wort(b, "start.liste.wiederholen") }) }),
        menue: knopf(page, b, "kopf.menue"),
        lupe: knopf(page, b, "kopf.suche"),
        suchfeld: feldkasten(page.getByRole("textbox", { name: wort(b, "lernsuche.feld") }).or(page.getByRole("searchbox", { name: wort(b, "lernsuche.feld") }))),
        wiederholen: page.getByRole("button", { name: wort(b, "start.liste.wiederholen") }).last(),
        nacherzaehlenKnopf: page.getByRole("button", { name: wort(b, "start.nacherzaehlen") }).first(),
        rad: page.locator(".rad-knopf"),
        thema: page.getByRole("region", { name: wort(b, "start.themen") }).getByRole("button", { name: new RegExp(`^${b.themaName}`) }).first(),
      };
    },
  },
  {
    name: "neu",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await knopf(page, b, "kopf.neu").click();
      return {
        plus: knopf(page, b, "kopf.neu"),
        thema: page.getByRole("menuitem", { name: wort(b, "kopf.neu.thema") }),
        session: page.getByRole("menuitem", { name: wort(b, "kopf.neu.session") }),
      };
    },
  },
  {
    name: "thema",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await page.getByRole("region", { name: wort(b, "start.themen") }).getByRole("button", { name: new RegExp(`^${b.themaName}`) }).first().click();
      await kasten(page, wort(b, "dokumente.titel")).waitFor();
      return {
        sessions: page.getByRole("region", { name: wort(b, "start.weitermachen") }),
        lernziele: kasten(page, wort(b, "lernziele.titel")),
        termine: kasten(page, wort(b, "termine.titel")),
        dokumente: kasten(page, wort(b, "dokumente.titel")),
      };
    },
  },
  {
    name: "neue-session",
    zeigen: async (page, b) => {
      const dialog = await neueSessionWaehlen(page, b);
      return { dialog, lernziele: dialog.locator(".ziel-wahl") };
    },
  },
  {
    name: "neue-session-start",
    zeigen: async (page, b) => {
      const dialog = await neueSessionWaehlen(page, b);
      const starten = dialog.locator(".dialog-fuss .haupt");
      await starten.scrollIntoViewIfNeeded();
      return { dialog, lernziele: dialog.locator(".ziel-wahl"), starten };
    },
  },
  {
    name: "neue-session-art",
    zeigen: async (page, b) => {
      const dialog = await neueSessionWaehlen(page, b);
      await dialog.locator(".dialog-fuss .haupt").click();
      await page.waitForTimeout(500);
      const erstellen = dialog.getByRole("button", { name: wort(b, "neue_session.plan_erstellen") });
      await erstellen.scrollIntoViewIfNeeded();
      return { dialog, erstellen };
    },
  },
  {
    name: "ablenkungen",
    zeigen: async (page, b) => {
      const dialog = await neueSessionWaehlen(page, b);
      await dialog.locator(".dialog-fuss .haupt").click();
      await dialog.getByRole("button", { name: wort(b, "neue_session.plan_erstellen") }).click();
      const fenster = page.getByRole("dialog", { name: wort(b, "ablenkung.titel") });
      // Alles erledigt, "Nicht mehr fragen" bleibt frei.
      for (const n of [0, 1, 2]) await fenster.getByRole("checkbox").nth(n).check();
      return { fenster, los: fenster.getByRole("button", { name: wort(b, "ablenkung.los") }) };
    },
  },
  {
    name: "plan",
    zeigen: async (page, b) => {
      await planOeffnen(page, b);
      return { reiter: page.getByRole("tab", { name: wort(b, "schritt.reiter.plan"), exact: true }), plan: seite(page), gruppen: page.locator(".plan-pfad") };
    },
  },
  {
    name: "plan-gross",
    zeigen: async (page, b) => {
      await planOeffnen(page, b);
      await knopf(page, b, "session.plan_vergroessern").click();
      await page.waitForTimeout(1000);
      return { ziele: page.locator(".netz-ziel"), hinweis: page.locator(".netz-hinweis") };
    },
  },
  {
    name: "session",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      return { gespraech: gespraech(page, b), hinweis: turnysHinweis(page, b), beleg: gespraech(page, b).locator(".beleg").first(), frage: seite(page), kontext: page.locator(".quellen-knopf") };
    },
  },
  {
    name: "session-zuerst",
    zeigen: async (page, b) => {
      await session(page, b, "frage");
      await seite(page).getByRole("textbox").first().fill(TEXTE[b.sprache].antwort);
      return { frage: seite(page), pomodoro: page.locator(".pomodoro-kopf"), mikrofon: knopf(page, b, "mikrofon.knopf"), weissNicht: knopf(page, b, "schritt.weiss_nicht") };
    },
  },
  {
    name: "beleg",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      await gespraech(page, b).locator(".beleg").first().click();
      const wortlaut = page.locator(".beleg-ausschnitt");
      await wortlaut.waitFor();
      return { gespraech: gespraech(page, b), wortlaut };
    },
  },
  {
    name: "fundstelle",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      const marke = gespraech(page, b).getByText(/^\S+ 5$/).first();
      // Der erste Klick klappt den Wortlaut auf, der zweite öffnet die Seite im Viewer.
      await marke.click();
      await page.locator(".beleg-ausschnitt").click();
      await page.waitForTimeout(4000);
      return { viewer: seite(page), wortlaut: page.locator(".beleg-stelle, .beleg-ausschnitt").or(turnysHinweis(page, b)) };
    },
  },
  {
    name: "nacherzaehlen",
    zeigen: async (page, b) => {
      await session(page, b, "nacherzaehlen");
      await seite(page).getByRole("textbox").first().fill(TEXTE[b.sprache].nacherzaehlung);
      return { frage: seite(page) };
    },
  },
  {
    name: "rueckmeldung",
    zeigen: async (page, b) => {
      await session(page, b, "rueckmeldung");
      return { karte: page.getByRole("region", { name: wort(b, "abschluss.rueckmeldung") }) };
    },
  },
  { name: "karte-frage", zeigen: async (page, b) => ({ karte: await karteOeffnen(page, b), senden: knopf(page, b, "wiederholen.senden") }) },
  {
    name: "karte-antwort",
    zeigen: async (page, b) => {
      const karte = await karteOeffnen(page, b);
      await karte.getByRole("slider").press("ArrowRight");
      await knopf(page, b, "wiederholen.senden").click();
      return { karte, gut: page.getByRole("group", { name: wort(b, "wiederholen.selbst") }).getByRole("button").first(), bewerten: page.getByRole("group", { name: wort(b, "wiederholen.selbst") }) };
    },
  },
  {
    name: "suche-uebersicht",
    zeigen: async (page, b) => {
      await page.route("**/api/lernsuche?*", (route) => route.fulfill({ json: b.lernsuche }));
      await uebersicht(page);
      const name = wort(b, "lernsuche.feld");
      const feld = page.getByRole("textbox", { name }).or(page.getByRole("searchbox", { name }));
      await feld.fill(TEXTE[b.sprache].wunsch);
      await feld.press("Enter");
      const treffer = page.locator(".lernsuche");
      return { feld: feldkasten(feld), treffer, erster: treffer.getByRole("button").first() };
    },
  },
  {
    name: "suche-leiste",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await knopf(page, b, "kopf.menue").click();
      const leiste = page.getByRole("navigation").first();
      const feld = leiste.getByRole("searchbox", { name: wort(b, "leiste.suche") });
      await feld.fill(TEXTE[b.sprache].stichwort);
      await page.waitForTimeout(2500);
      return { feld: feldkasten(feld), leiste, pdf: leiste.locator(".treffer-oeffnen").filter({ hasText: ".pdf" }).first() };
    },
  },
  {
    name: "suche-gross",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await knopf(page, b, "kopf.suche").click();
      const feld = page.getByRole("searchbox", { name: wort(b, "leiste.suche") });
      await feld.fill(TEXTE[b.sprache].stichwort);
      await page.waitForTimeout(2500);
      const { notiz, karten } = TEXTE[b.sprache];
      const zeile = (titel: string) => page.locator("li").filter({ hasText: titel }).last();
      return { feld: feldkasten(feld), notiz: zeile(notiz), karte: zeile(karten[1][1]) };
    },
  },
  {
    name: "nebenfrage-menue",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      await knopf(page, b, "turny_fragen.knopf").click();
      const menue = page.getByRole("menu", { name: wort(b, "turny_fragen.soll") });
      return { menue, eintrag: menue.getByRole("menuitem").last(), knopf: knopf(page, b, "turny_fragen.knopf") };
    },
  },
  {
    name: "nebenfrage",
    zeigen: async (page, b) => {
      await session(page, b, "nebenfrage");
      await knopf(page, b, "turny_fragen.knopf").click();
      await page.getByRole("menuitem", { name: wort(b, "turny_fragen.nebenfrage") }).click();
      await page.waitForTimeout(1000);
      return { fenster: page.locator(".nebenkarte") };
    },
  },
  // Ticket 580: die Bilder der Abläufe, dazu die von oben.
  {
    name: "nt-thema",
    zeigen: async (page, b) => {
      const dialog = await neuesThema(page, b, 0);
      return { dialog, name: dialog.getByRole("textbox").first(), termin: dialog.locator(".termin-wahl"), weiter: weiterKnopf(dialog, b) };
    },
  },
  {
    name: "nt-rahmen",
    zeigen: async (page, b) => {
      const dialog = await neuesThema(page, b, 1);
      return { dialog, weiter: weiterKnopf(dialog, b) };
    },
  },
  {
    name: "nt-material",
    zeigen: async (page, b) => {
      const dialog = await neuesThema(page, b, 2);
      return { dialog, haken: dialog.locator("label").filter({ has: page.getByRole("checkbox") }).last(), weiter: weiterKnopf(dialog, b) };
    },
  },
  {
    name: "nt-lernziele",
    zeigen: async (page, b) => {
      const dialog = await neuesThema(page, b, 3);
      return { dialog, ziele: dialog.locator("ul.lernziele"), eigenes: dialog.locator(".eigenes-ziel"), anlegen: dialog.getByRole("button", { name: wort(b, "neues_thema.anlegen"), exact: true }) };
    },
  },
  {
    name: "nt-fertig",
    zeigen: async (page, b) => {
      await themaAnlegen(page, b);
      return { seite: page.locator("main"), plan: page.locator('[data-tour="plan"]').first(), lernziele: kasten(page, wort(b, "lernziele.titel")) };
    },
  },
  {
    name: "nt-plan",
    zeigen: async (page, b) => {
      await themaAnlegen(page, b);
      await planZeigen(page, b);
      return { ziele: page.locator(".netz-ziel") };
    },
  },
  {
    name: "thema-plan",
    zeigen: async (page, b) => {
      await themaOeffnen(page, b);
      const lernziele = kasten(page, wort(b, "lernziele.titel"));
      await nachOben(lernziele);
      return { lernziele, plan: page.locator('[data-tour="plan"]').first() };
    },
  },
  {
    name: "themaplan",
    zeigen: async (page, b) => {
      await themaplan(page, b);
      return { ziele: page.locator(".netz-ziel"), zahl: page.locator(".netz-ziel").first().getByRole("button").first() };
    },
  },
  {
    name: "themaplan-liste",
    zeigen: async (page, b) => {
      await themaplan(page, b);
      // Ticket 605: Ohne Stift öffnet der Klick auf eine Zahl die Liste sofort.
      await page.locator(".netz-ziel").first().getByRole("button").first().click();
      const liste = page.locator(".netz-liste");
      await liste.waitFor();
      return { liste, lagern: liste.locator(".netz-reihe").nth(7), oben: liste.locator(".netz-reihe").first() };
    },
  },
  {
    name: "themaplan-neu",
    zeigen: async (page, b) => {
      await themaplan(page, b);
      await page.locator(".netz-ziel").first().getByRole("button").first().click();
      await planUmstellen(page);
      return { liste: page.locator(".netz-liste"), lagern: page.locator(".netz-liste .netz-reihe").first(), zurueck: page.locator(".netz-zurueck") };
    },
  },
  {
    name: "session-plan-neu",
    zeigen: async (page, b) => {
      await themaplan(page, b);
      await page.locator(".netz-ziel").first().getByRole("button").first().click();
      await planUmstellen(page);
      await page.waitForTimeout(1500);
      const neu = await b.neueSession();
      await page.route(`**/api/sessions/${neu.id}/gespraech`, (route) => route.fulfill({ json: b.gespraech("frage") }));
      await uebersicht(page);
      await page.getByRole("button", { name: wort(b, "start.fortsetzen_name").replace("{name}", neu.name) }).first().click();
      await page.getByRole("tab", { name: wort(b, "schritt.reiter.plan"), exact: true }).click();
      await knopf(page, b, "session.plan_vergroessern").click();
      await page.waitForTimeout(1000);
      return { ziele: page.locator(".netz-ziel"), lagern: page.locator(".netz-ziel").filter({ hasText: "L8" }) };
    },
  },
  {
    name: "pomodoro",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      await page.locator(".pomodoro-kopf").click();
      await page.waitForTimeout(500);
      return { kopf: page.locator(".pomodoro"), fenster: page.locator(".pomodoro-fenster"), abschliessen: page.locator(".pomodoro-fenster .pomodoro-abschliessen") };
    },
  },
  {
    name: "rad",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await page.locator(".rad-knopf").click();
      const karte = page.getByRole("dialog", { name: wort(b, "gluecksrad.titel") });
      await karte.locator(".feld").first().waitFor();
      return { karte, drehen: karte.getByRole("button", { name: new RegExp(`^${wort(b, "gluecksrad.drehen")}`) }) };
    },
  },
  {
    name: "rad-ergebnis",
    zeigen: async (page, b) => {
      await page.route("**/api/gluecksrad", (route) => route.fulfill({ json: { ergebnis: 0, sockenImBesitz: 1 } }));
      await uebersicht(page);
      await page.locator(".rad-knopf").click();
      const karte = page.getByRole("dialog", { name: wort(b, "gluecksrad.titel") });
      await karte.getByRole("button", { name: new RegExp(`^${wort(b, "gluecksrad.drehen")}`) }).click();
      const oeffnen = karte.getByRole("button", { name: wort(b, "gluecksrad.oeffnen"), exact: true });
      await oeffnen.waitFor();
      return { karte, oeffnen };
    },
  },
  {
    name: "bewertung",
    zeigen: async (page, b) => {
      await session(page, b, "bewertung");
      const karte = page.getByRole("group", { name: wort(b, "bewertung.titel") });
      return { gespraech: gespraech(page, b), karte, beleg: karte.locator(".beleg").first(), melden: knopf(page, b, "bewertung.melden") };
    },
  },
  {
    name: "bewertung-beleg",
    zeigen: async (page, b) => {
      await session(page, b, "bewertung");
      const karte = page.getByRole("group", { name: wort(b, "bewertung.titel") });
      await karte.locator(".beleg").first().click();
      await page.locator(".beleg-ausschnitt").waitFor();
      return { karte, wortlaut: page.locator(".beleg-ausschnitt") };
    },
  },
  {
    name: "bewertung-pdf",
    zeigen: async (page, b) => {
      await session(page, b, "bewertung");
      await page.getByRole("group", { name: wort(b, "bewertung.titel") }).locator(".beleg").first().click();
      await page.locator(".beleg-ausschnitt").click();
      await page.waitForTimeout(4000);
      // Die ganze Tabelle, nicht nur ihr Anfang.
      await seite(page).getByText(/^170/).first().evaluate((el) => {
        el.scrollIntoView({ block: "end" });
      });
      await page.waitForTimeout(1500);
      return { viewer: seite(page) };
    },
  },
  {
    name: "widerspruch",
    zeigen: async (page, b) => {
      await session(page, b, "widerspruch");
      return { gespraech: gespraech(page, b), karte: gespraech(page, b).getByRole("note", { name: wort(b, "schritt.widerspruch") }), stellen: page.locator(".widerspruch-stelle"), evidenz: page.locator(".widerspruch-evidenz") };
    },
  },
  {
    name: "melden",
    zeigen: async (page, b) => {
      await session(page, b, "bewertung");
      await knopf(page, b, "bewertung.melden").click();
      const dialog = page.locator(".meldefenster");
      await dialog.waitFor();
      await dialog.locator(".meldefenster-kategorien button").first().click();
      return { dialog, grund: dialog.locator(".meldefenster-kategorien"), absenden: dialog.getByRole("button", { name: wort(b, "melden.absenden") }) };
    },
  },
  {
    name: "nacherzaehlen-spaeter",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await page.getByRole("button", { name: wort(b, "start.nacherzaehlen") }).first().click();
      const feld = page.getByRole("textbox").first();
      await feld.waitFor();
      return { karte: page.locator("main"), feld };
    },
  },
  {
    name: "suche-pdf",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await knopf(page, b, "kopf.menue").click();
      const leiste = page.getByRole("navigation").first();
      await leiste.getByRole("searchbox", { name: wort(b, "leiste.suche") }).fill(TEXTE[b.sprache].stichwort);
      await leiste.locator(".treffer-oeffnen").filter({ hasText: ".pdf" }).first().click();
      await page.waitForTimeout(4000);
      return { seite: page.locator(".pdf-seite, canvas").first() };
    },
  },
  {
    name: "kontext",
    zeigen: async (page, b) => {
      await session(page, b, "hinweis");
      await page.locator(".quellen-knopf").click();
      return { liste: page.locator(".quellen-liste"), hinzu: page.locator(".quellen-plus") };
    },
  },
  {
    name: "suche-session",
    zeigen: async (page, b) => {
      const { zeile, hinzu } = await sucheInSession(page, b);
      return { feld: feldkasten(page.getByRole("searchbox", { name: wort(b, "leiste.suche") })), notiz: zeile(TEXTE[b.sprache].notiz), hinzu };
    },
  },
  {
    name: "stand-uebersicht",
    zeigen: async (page, b) => {
      await dreiTageVorher(page);
      await uebersicht(page);
      return { thema: page.getByRole("region", { name: wort(b, "start.themen") }).getByRole("button", { name: new RegExp(`^${b.themaName}`) }).first() };
    },
  },
  {
    name: "stand",
    zeigen: (page, b) => kurzVorDerPruefung(page, b),
  },
  {
    name: "stand-ziele",
    zeigen: async (page, b) => {
      const { lernziele } = await kurzVorDerPruefung(page, b);
      await nachOben(lernziele);
      return { lernziele };
    },
  },
  {
    name: "leiste-fehler",
    zeigen: async (page, b) => ({ fehler: await fehlerInDerLeiste(page, b), abschnitt: page.locator(".leiste-fehler") }),
  },
  {
    name: "fehler",
    zeigen: async (page, b) => {
      await fehlerOeffnen(page, b);
      return { liste: page.locator(".fehler-liste"), erster: page.locator(".fehler-karte").first(), ueben: page.locator(".fehler-karte").first().locator(".haupt") };
    },
  },
  {
    name: "fehler-ueben",
    zeigen: async (page, b) => {
      await page.route("**/api/fehler/*/karte", (route) => route.fulfill({ json: b.fehlerkarte }));
      await fehlerOeffnen(page, b);
      await page.locator(".fehler-karte").first().locator(".haupt").click();
      const karte = page.locator(".wieder-karte");
      await karte.waitFor();
      return { karte };
    },
  },
  // Diese beiden ändern das Beispiel und stehen darum am Schluss: Die Notiz bleibt in der Session, die Karten sind geübt.
  {
    name: "suche-dazu",
    zeigen: async (page, b) => {
      const { zeile, hinzu } = await sucheInSession(page, b);
      await hinzu.click();
      await page.waitForTimeout(800);
      return { notiz: zeile(TEXTE[b.sprache].notiz), hinzu };
    },
  },
  {
    name: "wieder-fertig",
    zeigen: async (page, b) => {
      await uebersicht(page);
      await page.getByRole("button", { name: wort(b, "start.liste.wiederholen") }).last().click();
      const fertig = page.getByRole("heading", { name: wort(b, "wiederholen.fertig") });
      for (let n = 0; n < 9 && !(await fertig.isVisible()); n++) {
        await page.getByRole("textbox", { name: wort(b, "wiederholen.antwort") }).fill(TEXTE[b.sprache].kartenantwort);
        await page.getByRole("slider").press("ArrowRight");
        await knopf(page, b, "wiederholen.senden").click();
        await page.getByRole("group", { name: wort(b, "wiederholen.selbst") }).getByRole("button").first().click();
        await knopf(page, b, "wiederholen.weiter").click();
        await page.waitForTimeout(500);
      }
      return { karte: page.locator(".wieder-karte") };
    },
  },
];
