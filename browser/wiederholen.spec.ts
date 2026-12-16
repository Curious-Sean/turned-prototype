import { de, expect, kartenEinfuegen, setAnlegen, test } from "./fixtures";

// Ticket 32: Karten über "Auswahl" abfragen. Die Karte ist gesperrt, ihre Frage kommt wörtlich ohne Turny. Die
// Selbstbewertung geht an den echten Server, der danach die Fälligkeit nach FSRS setzt.

const ORIGIN = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("eine markierte Karte über die Auswahl abfragen und selbst bewerten", async ({ person: { page } }) => {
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
  await page.getByRole("button", { name: de["kopf.auswahl"], exact: true }).click();
  await expect(page.getByRole("heading", { name: de["wiederholen.titel"] })).toBeVisible();
  await page.getByRole("button", { name: new RegExp(`^${de["wiederholen.ansicht.markiert"]}`) }).click();
  await expect(page.getByRole("row", { name: /glomeruläre Filtration/ })).toBeVisible();
  await page.getByTitle(de["wiederholen.alle"].replace("{anzahl}", "1")).click();

  await expect(page.getByRole("heading", { name: `${de["wiederholen.ansicht.markiert"]} · 1 / 1` })).toBeVisible();
  await expect(page.getByText("Was treibt die glomeruläre Filtration an?")).toBeVisible();
  const senden = page.getByRole("button", { name: de["wiederholen.senden"] });
  await expect(senden).toBeDisabled();
  await page.getByRole("textbox", { name: de["wiederholen.antwort"] }).fill("Der onkotische Druck");
  await page.getByRole("slider", { name: de["schritt.sicherheit"] }).fill("6");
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
  await expect(page.getByRole("heading", { name: de["wiederholen.titel"] })).toBeVisible();

  const auswahl = (await (await page.request.get("/api/wiederholen?ansicht=markiert&zeit=30")).json()) as {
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
  await page.getByRole("button", { name: de["kopf.auswahl"], exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${de["wiederholen.ansicht.markiert"]}`) }).click();
  for (const frage of ["Frage Ikterus?", "Frage Galle?"]) {
    await page.getByRole("row", { name: new RegExp(frage.replace("?", "\\?")) }).getByRole("checkbox").check();
  }
  await page.getByTitle(de["wiederholen.auswahl_abfragen"].replace("{anzahl}", "2")).click();

  await expect(page.getByRole("heading", { name: `${de["wiederholen.ansicht.markiert"]} · 1 / 2` })).toBeVisible();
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
  await page.getByRole("button", { name: de["kopf.auswahl"], exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${de["wiederholen.ansicht.markiert"]}`) }).click();
  const zeile = page.getByRole("row", { name: /Wo liegt die Milz/ });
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
  await page.getByRole("button", { name: de["kopf.auswahl"], exact: true }).click();
  await page.getByRole("button", { name: new RegExp(`^${de["wiederholen.ansicht.markiert"]}`) }).click();
  await page.getByTitle(de["wiederholen.alle"].replace("{anzahl}", "1")).click();
  await expect(page.getByText("Wo sitzt der Sinusknoten?")).toBeVisible();

  await page.getByRole("button", { name: de["karten.bearbeiten"] }).click();
  await expect(page.getByText(de["wiederholen.gesperrt_bearbeiten"])).toBeVisible();
  await expect(page.getByRole("textbox", { name: de["karten.frage"] })).toHaveCount(0);

  await page.getByRole("button", { name: de["karten.sperren"] }).click();
  await page.getByRole("button", { name: de["karten.bearbeiten"] }).click();
  await expect(page.getByRole("textbox", { name: de["karten.antwort"], exact: true })).toHaveCount(0);
  await page.getByRole("textbox", { name: de["karten.frage"] }).fill("Wo liegt der Sinusknoten genau?");
  await page.getByRole("button", { name: de["karten.speichern"] }).click();
  await expect(page.getByText("Wo liegt der Sinusknoten genau?")).toBeVisible();

  const karten = (await (await page.request.get(`/api/themen/${thema.id}/karten`)).json()) as { frage: string }[];
  expect(karten[0]?.frage).toBe("Wo liegt der Sinusknoten genau?");
});

// Ticket 142, Entscheid vom 16.12.2026: Auf "Heute" hat jede Session mit Karten eine Checkbox wie die Sets im Mockup.
// Die angekreuzten Sets kommen zusammen dran.
test("auf Heute ein Set ankreuzen und nur seine Karten abfragen", async ({ person: { page } }) => {
  const thema = (await (await page.request.post("/api/themen", { headers: ORIGIN, data: { name: "Herz" } })).json()) as {
    id: string;
  };
  const ziele = (await (
    await page.request.post(`/api/themen/${thema.id}/lernziele`, {
      headers: ORIGIN,
      data: {
        lernziele: ["Systole", "Diastole", "P-Welle"].map((w) => ({ wortlaut: w, denkstufe: "understand", erkennbarAn: "" })),
      },
    })
  ).json()) as { id: string; kurznummer: string }[];
  const karten = (await kartenEinfuegen(ziele, [
    { frage: "Was geschieht in der Systole?", antwort: "A" },
    { frage: "Was geschieht in der Diastole?", antwort: "B" },
    { frage: "Was zeigt die P-Welle?", antwort: "C" },
  ])) as { id: string }[];
  for (const k of karten) {
    await page.request.patch(`/api/karten/${k.id}`, { headers: ORIGIN, data: { unklar: true } });
  }
  await setAnlegen("Herzzyklus", karten.slice(0, 2).map((k) => k.id));
  await setAnlegen("EKG", karten.slice(2).map((k) => k.id));

  await page.reload();
  const heute = page.getByRole("region", { name: de["wiederholen.heute"] });
  await heute.getByRole("button", { expanded: false }).click();
  await heute.getByRole("button", { name: new RegExp(`^${de["wiederholen.ansicht.markiert"]}`) }).click();
  await heute.getByRole("checkbox", { name: /Herzzyklus/ }).click();
  await expect(heute.getByRole("checkbox", { name: /EKG/ })).not.toBeChecked();
  await heute.getByTitle(de["wiederholen.auswahl_abfragen"].replace("{anzahl}", "2")).click();

  await expect(page.getByRole("heading", { name: `${de["wiederholen.ansicht.markiert"]} · 1 / 2` })).toBeVisible();
  await expect(page.getByText("Was geschieht in der Systole?")).toBeVisible();
});
