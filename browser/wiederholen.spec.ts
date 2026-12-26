import type { Locator, Page } from "@playwright/test";
import { de, expect, kartenEinfuegen, listeVergroessern, test } from "./fixtures";

// Ticket 32: Karten über die grosse Ansicht der Liste abfragen (Ticket 498). Die Karte ist gesperrt, ihre Frage kommt wörtlich ohne Turny. Die
// Selbstbewertung geht an den echten Server, der danach die Fälligkeit nach FSRS setzt.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

/** Öffnet die grosse Ansicht, zeigt nur die markierten Karten und klappt das Thema auf. */
async function markierteZeigen(page: Page, thema: string): Promise<Locator> {
  const liste = await listeVergroessern(page);
  await liste.getByRole("button", { name: de["start.liste.filtern"] }).click();
  await liste.getByRole("button", { name: de["wiederholen.markiert"], exact: true }).click();
  await liste.getByRole("button", { name: `${thema}: ${de["grosse_liste.einzelne"]}` }).click();
  return liste;
}

test("eine markierte Karte aus der grossen Ansicht abfragen und selbst bewerten", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Niere" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "die Filtration erklären", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const [karte] = (await kartenEinfuegen(ziele, [
    { frage: "Was treibt die glomeruläre Filtration an?", antwort: "Der effektive Filtrationsdruck." },
  ])) as { id: string }[];
  if (!karte) throw new Error("Karte fehlt");
  await page.request.patch(`/api/karten/${karte.id}`, { headers: ORIGIN, data: { unklar: true, gesperrt: true } });

  await page.reload();
  const liste = await markierteZeigen(page, "Niere");
  await expect(liste.getByRole("row", { name: /glomeruläre Filtration/ })).toBeVisible();
  await liste.getByRole("button", { name: `${de["start.liste.wiederholen"]}: Niere` }).click();

  await expect(page.getByRole("heading", { name: `${de["wiederholen.markiert"]} · 1 / 1` })).toBeVisible();
  await expect(page.getByText("Was treibt die glomeruläre Filtration an?")).toBeVisible();
  const senden = page.getByRole("button", { name: de["wiederholen.senden"] });
  await expect(senden).toBeDisabled();
  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Der onkotische Druck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("100");
  await senden.click();

  await expect(page.getByText("Der effektive Filtrationsdruck.")).toBeVisible();
  // Ticket 156: Die Selbstbewertung geht mit Sicherheit und Antwort an den Server, der den Stand setzt.
  const bewertung = page.waitForRequest((r) => r.url().endsWith(`/api/karten/${karte.id}/wiederholung`));
  await page.getByRole("button", { name: de["wiederholen.ergebnis.falsch"] }).click();
  expect((await bewertung).postDataJSON()).toEqual({ ergebnis: "falsch", sicherheit: 100, antwort: "Der onkotische Druck" });
  await expect(page.getByText(de["wiederholen.fehlvorstellung"])).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.weiter"], exact: true }).click();

  await expect(page.getByRole("heading", { name: de["wiederholen.fertig"] })).toBeVisible();
  await expect(page.getByText(/Falsch: 1/)).toBeVisible();
  await page.getByRole("button", { name: de["wiederholen.zurueck"], exact: true }).click();
  // Ticket 498: Alle Karten gehörten zu einem Thema, darum geht es auf dessen Seite.
  await expect(page.getByRole("heading", { name: "Niere", level: 1 })).toBeVisible();

  const auswahl = (await (await page.request.get("/api/wiederholen?tiefe=standard&folge=faellig&markiert=1&zeit=30")).json()) as {
    karten: { faellig: string }[];
  };
  expect(new Date(auswahl.karten[0]?.faellig ?? 0).getTime()).toBeGreaterThan(Date.now());
  const lernziele = (await (await page.request.get(`/api/themen/${thema.id}/lernziele`)).json()) as { stand: string }[];
  expect(lernziele.map((l) => l.stand)).toEqual(["wrong"]);
});

// Ticket 142: eigene Auswahl per Checkbox, wie im Mockup die Spalte vor "#". Nur die angekreuzten Karten kommen dran.
test("nur die angekreuzten Karten abfragen", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Leber" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: {
        lernziele: ["Ikterus", "Pfortader", "Galle"].map((w) => ({ wortlaut: w, denkstufe: "understand", erkennbarAn: "" })),
      },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const karten = (await kartenEinfuegen(ziele, [
    { frage: "Frage Ikterus?", antwort: "A" },
    { frage: "Frage Pfortader?", antwort: "B" },
    { frage: "Frage Galle?", antwort: "C" },
  ])) as { id: string }[];
  for (const k of karten) {
    await page.request.patch(`/api/karten/${k.id}`, { headers: ORIGIN, data: { unklar: true, gesperrt: true } });
  }

  await page.reload();
  const liste = await markierteZeigen(page, "Leber");
  for (const frage of ["Frage Ikterus?", "Frage Galle?"]) {
    await liste.getByRole("row", { name: new RegExp(frage.replace("?", "\\?")) }).getByRole("checkbox").check();
  }
  await expect(liste.getByText(de["grosse_liste.gewaehlt"].replace("{anzahl}", "2"))).toBeVisible();
  await liste.getByRole("button", { name: de["start.liste.wiederholen"], exact: true }).click();

  await expect(page.getByRole("heading", { name: `${de["wiederholen.markiert"]} · 1 / 2` })).toBeVisible();
  await expect(page.getByText("Frage Ikterus?")).toBeVisible();
});

// Ticket 142: Die Spalte "Wichtig" schaltet die Priorität des Lernziels wie auf der Themenseite zur nächsten Stufe.
test("Priorität in der Spalte Wichtig per Klick ändern", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Milz" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "die Milz beschreiben", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const [karte] = (await kartenEinfuegen(ziele, [{ frage: "Wo liegt die Milz?", antwort: "Links oben." }])) as { id: string }[];
  if (!karte) throw new Error("Karte fehlt");
  await page.request.patch(`/api/karten/${karte.id}`, { headers: ORIGIN, data: { unklar: true } });

  await page.reload();
  const liste = await markierteZeigen(page, "Milz");
  const zeile = liste.getByRole("row", { name: /Wo liegt die Milz/ });
  await zeile.getByRole("button", { name: `${de["lernziele.wichtig"]}: ${de["prioritaet.normal"]}` }).click();
  await expect(zeile.getByRole("button", { name: `${de["lernziele.wichtig"]}: ${de["prioritaet.hoch"]}` })).toBeVisible();

  const lernziele = (await (await page.request.get(`/api/themen/${thema.id}/lernziele`)).json()) as { prioritaet: string }[];
  expect(lernziele[0]?.prioritaet).toBe("hoch");
});

// Ticket 142, Entscheid vom 16.12.2026 wie im Mockup (pToggleEdit): Bei gesperrter Karte meldet der Stift das Schloss,
// sonst bearbeitet er nur die Frage. Die neue Frage gilt sofort.
test("die Karte im Durchgang bearbeiten", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: { lernziele: [{ wortlaut: "den Sinusknoten erklären", denkstufe: "understand", erkennbarAn: "" }] },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const [karte] = (await kartenEinfuegen(ziele, [{ frage: "Wo sitzt der Sinusknoten?", antwort: "Rechter Vorhof." }])) as {
    id: string;
  }[];
  if (!karte) throw new Error("Karte fehlt");
  await page.request.patch(`/api/karten/${karte.id}`, { headers: ORIGIN, data: { unklar: true, gesperrt: true } });

  await page.reload();
  const liste = await markierteZeigen(page, "Herz");
  await liste.getByRole("button", { name: `${de["start.liste.wiederholen"]}: Herz` }).click();
  await expect(page.getByText("Wo sitzt der Sinusknoten?")).toBeVisible();

  await page.getByRole("button", { name: de["karten.bearbeiten"] }).click();
  await expect(page.getByText(de["wiederholen.gesperrt_bearbeiten"])).toBeVisible();
  await expect(page.getByRole("textbox", { name: de["karten.frage"] })).toHaveCount(0);

  await page.getByRole("button", { name: de["karten.sperren"] }).click();
  // Das Entsperren geht erst nach der Antwort des Servers durch. Davor meldet der Stift noch das Schloss.
  await expect(page.getByRole("button", { name: de["karten.sperren"] })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: de["karten.bearbeiten"] }).click();
  await expect(page.getByRole("textbox", { name: de["karten.antwort"], exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: de["karten.frage"] }).fill("Wo liegt der Sinusknoten genau?");
  await page.getByRole("button", { name: de["karten.speichern"] }).click();
  await expect(page.getByText("Wo liegt der Sinusknoten genau?")).toBeVisible();

  const karten = (await (await page.request.get(`/api/themen/${thema.id}/karten`)).json()) as { frage: string }[];
  expect(karten[0]?.frage).toBe("Wo liegt der Sinusknoten genau?");
});
