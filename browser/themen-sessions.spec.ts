import type { Page } from "@playwright/test";
import { sessionSchema, type Gespraech, type PlanSchritt, type ThemenSession } from "../src/shared/schemas";
import { de, expect, kartenEinfuegen, leisteOeffnen, test } from "./fixtures";

// Ticket 167: Abschnitt "Sessions" der Themenseite wie im Mockup, mit Umschalter "Karten | Sessions". Die Liste der
// Sessions kommt abgefangen, so stehen Minuten und Stände fest. Die Wege dahinter prüft test/themen-sessions.test.ts.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Turny ist im Browser-Test nicht erreichbar: Plan und Gespräch der geöffneten Session kommen abgefangen. */
async function planUndGespraechAbfangen(page: Page) {
  await page.route("**/api/sessions/*/plan", async (route) => {
    const gelesen = sessionSchema.parse(
      await (await route.fetch({ method: "GET", url: route.request().url().replace(/\/plan$/, "") })).json(),
    );
    const plan: PlanSchritt[] = [{ nr: 1, name: "Ursachen", status: "laeuft", voraussetzungen: [], gruppe: null, lernziele: [] }];
    await route.fulfill({ status: 201, json: { ...gelesen, plan } });
  });
  await page.route("**/api/sessions/*/gespraech", async (route) => {
    const gespraech: Gespraech = { nachrichten: [], offen: null, dokumente: [], bewertungen: [], grobfragen: [], hinweise: [] };
    await route.fulfill({ json: gespraech });
  });
}

/** Ein Thema mit einem Lernziel und einer laufenden Session darin. */
async function themaMitSession(page: Page, name: string) {
  const thema = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name } })).json()) as { id: string };
  const lernziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ursprung,
      data: { lernziele: [{ wortlaut: "den Kreislauf beschreiben", denkstufe: "remember", erkennbarAn: "", grundlagen: [] }] },
    })
  ).json()) as { id: string }[];
  const session = sessionSchema.parse(
    await (
      await page.request.post("/api/sessions", {
        headers: ursprung,
        data: { themaId: thema.id, lernzielIds: lernziele.map((l) => l.id), schwerpunkt: "Kreislauf" },
      })
    ).json(),
  );
  return { themaId: thema.id, sessionId: session.id };
}

test("je Session Name, Leiste der Stände, Datum, Minuten und Schritte; Mitschrift, Fortsetzen und Nacherzählen", async ({
  person: { page },
}) => {
  const { themaId, sessionId } = await themaMitSession(page, "Kardiologie");
  const abgeschlossen: ThemenSession = {
    id: sessionId,
    name: "Herzinsuffizienz verstehen",
    datum: "2026-12-10",
    minuten: 25,
    schritteErledigt: 1,
    schritte: ["Der Kreislauf", "Wie ACE-Hemmer wirken"],
    staende: { unaided: 1, wrong: 1 },
    offen: false,
    nacherzaehlungOffen: true,
  };
  const laufend: ThemenSession = {
    ...abgeschlossen,
    name: "Kreislauf",
    datum: "2026-12-12",
    minuten: 0,
    schritteErledigt: 0,
    staende: { open: 1 },
    offen: true,
    nacherzaehlungOffen: false,
  };
  await page.route(`**/api/themen/${themaId}/sessions`, (route) => route.fulfill({ json: [abgeschlossen, laufend] }));
  await planUndGespraechAbfangen(page);
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();

  const abschnitt = page.getByRole("region", { name: de["thema.sessions"] });
  const zeilen = abschnitt.getByRole("listitem");
  await expect(zeilen).toHaveCount(2);
  await expect(zeilen.nth(0)).toContainText("Herzinsuffizienz verstehen");
  await expect(zeilen.nth(0)).toContainText("10.12. · 25 Min · 1/2 Lernzielgruppen");
  await expect(zeilen.nth(0).getByRole("img", { name: `1 ${de["stand.unaided"]}, 1 ${de["stand.wrong"]}` })).toBeVisible();
  await expect(zeilen.nth(0)).toContainText(de["wiederholen.session.offen_nacherzaehlung"]);
  await expect(zeilen.nth(0).getByRole("button", { name: de["thema.fortsetzen"] })).toHaveCount(0);
  // Ohne gezählte Minute fehlt die Angabe, statt "0 Min" zu zeigen.
  await expect(zeilen.nth(1)).toContainText("12.12. · 0/2 Lernzielgruppen");
  await expect(zeilen.nth(1).getByRole("button", { name: de["thema.nacherzaehlen"] })).toHaveCount(0);

  await zeilen.nth(0).getByRole("button", { name: de["thema.mitschrift"] }).click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"], selected: true })).toBeVisible();
  await expect(page.getByRole("tabpanel").getByRole("heading", { name: de["viewer.mitschrift_eintrag"] })).toBeVisible();

  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["thema.sessions"] }).getByRole("button", { name: de["thema.fortsetzen"] }).click();
  await expect(page.getByRole("tab", { name: de["schritt.reiter.viewer"] })).toBeVisible();
});

test("ohne Session der grüne Hinweis mit Erste Session starten, der Umschalter zeigt die Karten wie bisher", async ({
  person: { page },
}) => {
  await page.request.post("/api/themen", { headers: ursprung, data: { name: "Nephrologie" } });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Nephrologie", exact: true }).click();

  const abschnitt = page.getByRole("region", { name: de["thema.sessions"] });
  await expect(abschnitt.getByText(de["thema.sessions.keine"])).toBeVisible();
  await expect(page.getByRole("region", { name: de["karten.titel"] })).toHaveCount(0);

  await abschnitt.getByRole("button", { name: de["wiederholen.art.karten"], exact: true }).click();
  const karten = page.getByRole("region", { name: de["karten.titel"] });
  await expect(karten.getByText(de["karten.keine"])).toBeVisible();
  await expect(page.getByRole("region", { name: de["thema.sessions"] })).toHaveCount(0);
  await karten.getByRole("button", { name: de["wiederholen.art.sessions"], exact: true }).click();

  await page.getByRole("region", { name: de["thema.sessions"] }).getByRole("button", { name: de["thema.sessions.erste"] }).click();
  await expect(page.getByRole("dialog", { name: de["neue_session.titel"] })).toBeVisible();
});

// Ticket 249: "Karten erstellen" und "Neue Session" stehen wie im Mockup im Kopf, auch wenn schon eine Session besteht.
test("aus dem Kopf: Neue Session mit diesem Thema, Karten erstellen zeigt danach die neuen Karten", async ({
  person: { page },
}) => {
  const { themaId } = await themaMitSession(page, "Kardiologie");
  const ziele = (await (await page.request.get(`/api/themen/${themaId}/lernziele`)).json()) as { id: string; kurznummer: string }[];
  await page.route("**/api/themen/*/karten", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    const karten = await kartenEinfuegen(ziele, [{ frage: "Was treibt den Kreislauf an?", antwort: "Das Herz." }]);
    return route.fulfill({ status: 201, json: karten });
  });
  await page.reload();
  await (await leisteOeffnen(page)).getByRole("button", { name: "Kardiologie", exact: true }).click();
  await expect(page.getByRole("region", { name: de["thema.sessions"] }).getByRole("listitem")).toHaveCount(1);

  await page.getByRole("button", { name: de["neue_session.titel"], exact: true }).click();
  const session = page.getByRole("dialog", { name: de["neue_session.titel"] });
  await expect(session.getByText("den Kreislauf beschreiben")).toBeVisible();
  await session.getByRole("button", { name: de["neue_session.abbrechen"] }).click();

  // Zweimal: erst aus der Ansicht "Sessions", dann steht die Liste der Karten schon da und zeigt die neue dazu.
  for (const anzahl of [1, 2]) {
    await page.getByRole("button", { name: de["karten.erstellen"], exact: true }).click();
    const dialog = page.getByRole("dialog", { name: de["karten.erstellen"] });
    await dialog.getByRole("button", { name: de["karten.erstellen_anzahl"].replace("{anzahl}", "1"), exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("region", { name: de["karten.titel"] }).getByRole("listitem")).toHaveCount(anzahl);
  }
});
