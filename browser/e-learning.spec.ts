import { de, expect, kartenEinfuegen, setAnlegen, test } from "./fixtures";

// Ticket 42: E-Learning erstellen und über den angeklickten Link öffnen (03-lernablauf.md, "E-Learning erstellen",
// Zeilen "Link, Passwort", "Öffnen" und "Löschen").

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };

test("E-Learning mit Passwort erstellen, Link öffnen gibt ein eigenes Thema, Löschen nach Rückfrage", async ({ person, zweitePerson }) => {
  const a = person;
  const b = await zweitePerson();
  const thema = await a.page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } });
  const { id: themaId } = (await thema.json()) as { id: string };
  const lernziele = ["Kreislauf beschreiben", "Herztöne zuordnen"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" }));
  expect((await a.page.request.post(`/api/themen/${themaId}/lernziele`, { headers: ursprung, data: { lernziele } })).status()).toBe(201);
  // Ticket 483: Material kommt aus der Suche, auch aus einem anderen Thema.
  const lunge = await a.page.request.post("/api/themen", { headers: ursprung, data: { name: "Lunge" } });
  const { id: lungeId } = (await lunge.json()) as { id: string };
  const notiz = await a.page.request.post("/api/notizen", { headers: ursprung, data: {} });
  const { id: notizId } = (await notiz.json()) as { id: string };
  const inhalt = [{ id: "a", type: "paragraph", props: {}, content: [{ type: "text", text: "Atemwege", styles: {} }], children: [] }];
  expect((await a.page.request.patch(`/api/notizen/${notizId}`, { headers: ursprung, data: { titel: "Merkblatt Lunge", inhalt, themaId: lungeId } })).status()).toBe(200);

  await a.page.reload();
  await a.page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  await a.page.getByRole("region", { name: de["e_learning.titel"] }).getByRole("button", { name: de["e_learning.erstellen"] }).click();
  await a.page.getByRole("textbox", { name: de["e_learning.feld_titel"] }).fill("Herz für Einsteiger");
  await a.page.getByRole("checkbox", { name: "Herztöne zuordnen" }).uncheck();
  await expect(a.page.getByText("1 Lernziele in dieser Reihenfolge")).toBeVisible();
  await a.page.getByRole("button", { name: de["e_learning.aus_der_suche"] }).click();
  await a.page.getByRole("searchbox").fill("Merkblatt");
  const hinzu = a.page.getByRole("button", { name: `${de["leiste.suche.zum_e_learning"]}: Merkblatt Lunge` });
  await hinzu.click();
  await expect(hinzu).toHaveAttribute("aria-pressed", "true");
  await expect(a.page.getByText(de["leiste.suche.ausgewaehlt"].replace("{n}", "1"))).toBeVisible();
  await a.page.getByRole("button", { name: de["kontext.auswahl.fertig"] }).click();
  await expect(a.page.getByRole("button", { name: `${de["e_learning.material_entfernen"]}: Merkblatt Lunge` })).toBeVisible();
  await a.page.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await a.page.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await a.page.getByRole("button", { name: de["e_learning.erzeugen"] }).click();
  const passwort = await a.page.getByRole("textbox", { name: de["e_learning.passwort"] }).inputValue();
  expect(passwort).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
  await expect(a.page.getByText(de["e_learning.ohne_karten"])).toBeVisible();
  await a.page.getByRole("button", { name: de["e_learning.link_erstellen"] }).click();
  const link = await a.page.locator(".e-learning-adresse").innerText();
  expect(link).toContain("/e/");

  await b.page.goto(new URL(link).pathname);
  const dialog = b.page.getByRole("dialog", { name: de["e_learning.link_oeffnen"] });
  await expect(dialog.getByRole("textbox", { name: de["e_learning.link"] })).toHaveValue(link);
  await expect(b.page).toHaveURL(/\/$/);
  await dialog.getByRole("textbox", { name: de["e_learning.passwort"] }).fill("falsch");
  await dialog.getByRole("button", { name: de["e_learning.oeffnen"] }).click();
  await expect(dialog.getByText(de["e_learning.falsches_passwort"])).toBeVisible();
  await dialog.getByRole("textbox", { name: de["e_learning.passwort"] }).fill(passwort);
  await dialog.getByRole("button", { name: de["e_learning.oeffnen"] }).click();
  await expect(b.page.getByText("Kreislauf beschreiben")).toBeVisible();
  // Ticket 487: Die lernende Person entscheidet selbst, ob sie mit Turny lernt.
  await expect(b.page.getByRole("main").getByRole("button", { name: de["neue_session.titel"] })).toBeVisible();
  await expect(b.page.getByRole("group", { name: de["thema.umschalter"] })).toBeVisible();

  await a.page.getByRole("button", { name: de["e_learning.fertig"] }).click();
  const karte = a.page.getByRole("region", { name: de["e_learning.titel"] });
  await expect(karte.getByText("Herz für Einsteiger")).toBeVisible();
  await karte.getByRole("button", { name: de["e_learning.loeschen"] }).click();
  await karte.getByRole("alert").getByRole("button", { name: de["e_learning.loeschen"] }).click();
  await expect(karte.getByText("Herz für Einsteiger")).toHaveCount(0);
});

test("Karteikarten sind einzeln wählbar, und eine gewählte Session fragt nach ihren Dokumenten und Karten (Ticket 489)", async ({ person: { page } }) => {
  const { id: themaId } = (await (await page.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json()) as { id: string };
  const wortlaute = ["Kreislauf beschreiben", "Herztöne zuordnen"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" }));
  const lernziele = (await (await page.request.post(`/api/themen/${themaId}/lernziele`, { headers: ursprung, data: { lernziele: wortlaute } })).json()) as {
    id: string;
    kurznummer: string;
  }[];
  const karten = (await kartenEinfuegen(lernziele, [
    { frage: "Was pumpt das Herz?", antwort: "Blut" },
    { frage: "Wann hört man den ersten Herzton?", antwort: "Beim Schluss der Segelklappen" },
  ])) as { id: string }[];
  const dok = await page.request.post(`/api/themen/${themaId}/dokumente`, {
    headers: ursprung,
    multipart: { datei: { name: "herz.txt", mimeType: "text/plain", buffer: Buffer.from("Das Herz pumpt Blut.") }, nichtVertraulich: "true" },
  });
  const { id: dokumentId } = (await dok.json()) as { id: string };
  await setAnlegen("Herz, erste Session", [karten[0]?.id ?? ""], { themaId, dokumentId });

  await page.reload();
  await page.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  await page.getByRole("region", { name: de["e_learning.titel"] }).getByRole("button", { name: de["e_learning.erstellen"] }).click();
  await page.getByRole("textbox", { name: de["e_learning.feld_titel"] }).fill("Herz");
  const liste = page.getByRole("group", { name: de["e_learning.karten"], exact: true });
  const inListe = liste.getByRole("checkbox", { name: "Was pumpt das Herz?" });
  await expect(liste.getByRole("checkbox")).toHaveCount(2);
  await expect(inListe).not.toBeChecked();

  // Die Frage kommt erst, wenn etwas aus der Session gewählt ist.
  await page.getByText("Herz, erste Session").click();
  const frage = page.getByRole("group", { name: de["e_learning.mitgeben_frage"] });
  await expect(frage).toHaveCount(0);
  await page.getByRole("checkbox", { name: de["e_learning.teil.konzepte"] }).check();
  await expect(frage.getByRole("checkbox")).toHaveCount(2);
  await frage.getByRole("button", { name: de["e_learning.mitgeben_alle"] }).click();
  await expect(inListe).toBeChecked();
  await expect(liste.getByText("1 von 2 gewählt")).toBeVisible();
  await expect(page.getByRole("button", { name: `${de["e_learning.material_entfernen"]}: herz.txt` })).toBeVisible();
  await expect(page.getByText(de["zustimmung.material_weitergeben.text"])).toBeVisible();

  // Abwählen in der Session wirkt auch oben, und ohne das Lernziel fehlt die Karte.
  await frage.getByRole("checkbox", { name: "herz.txt" }).uncheck();
  await expect(page.getByRole("button", { name: `${de["e_learning.material_entfernen"]}: herz.txt` })).toHaveCount(0);
  await liste.getByRole("button", { name: de["e_learning.karten_alle"] }).click();
  await expect(liste.getByText("2 von 2 gewählt")).toBeVisible();
  await page.getByRole("checkbox", { name: "Herztöne zuordnen" }).uncheck();
  await expect(liste.getByRole("checkbox")).toHaveCount(1);

  await page.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await page.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await expect(page.getByText(de["e_learning.ohne_karten"])).toHaveCount(0);
  await expect(page.getByText("1 Lernziele · 0 Materialien · 1 Karteikarten · 1 Sessions")).toBeVisible();
});

test("Neue Fassung: Auswahl ändern unter demselben Link, die lernende Person übernimmt die Änderungen (Ticket 155)", async ({ person, zweitePerson }) => {
  const a = person.page;
  const b = (await zweitePerson()).page;
  const { id: themaId } = (await (await a.request.post("/api/themen", { headers: ursprung, data: { name: "Herz" } })).json()) as { id: string };
  const wortlaute = ["Kreislauf beschreiben", "Herztöne zuordnen"].map((wortlaut) => ({ wortlaut, denkstufe: "understand", erkennbarAn: "" }));
  const lernziele = (await (await a.request.post(`/api/themen/${themaId}/lernziele`, { headers: ursprung, data: { lernziele: wortlaute } })).json()) as {
    id: string;
    kurznummer: string;
  }[];
  const karten = (await kartenEinfuegen(lernziele, [
    { frage: "Was pumpt das Herz?", antwort: "Blut" },
    { frage: "Wann hört man den ersten Herzton?", antwort: "Beim Schluss der Segelklappen" },
  ])) as { id: string }[];
  const auswahl = { titel: "Herz für Einsteiger", themaId, lernziele: [lernziele[0]?.id], karten: [karten[0]?.id], passwort: null };
  const { token } = (await (await a.request.post("/api/e-learnings", { headers: ursprung, data: auswahl })).json()) as { token: string };
  expect((await b.request.post("/api/e-learnings/oeffnen", { headers: ursprung, data: { token, passwort: "" } })).status()).toBe(201);

  // Der Assistent zeigt die gespeicherte Auswahl.
  await a.request.patch(`/api/karten/${karten[0]?.id ?? ""}`, { headers: ursprung, data: { antwort: "Blut in zwei Kreisläufe" } });
  await a.reload();
  await a.getByRole("button", { name: de["gemeinsam.oeffnen"] }).click();
  const karte = a.getByRole("region", { name: de["e_learning.titel"] });
  await karte.getByRole("button", { name: de["e_learning.aendern"] }).click();
  await expect(a.getByRole("heading", { name: de["e_learning.aendern_titel"] })).toBeVisible();
  await expect(a.getByRole("textbox", { name: de["e_learning.feld_titel"] })).toHaveValue("Herz für Einsteiger");
  await expect(a.getByRole("checkbox", { name: "Kreislauf beschreiben" })).toBeChecked();
  await expect(a.getByRole("checkbox", { name: "Herztöne zuordnen" })).not.toBeChecked();
  await expect(a.getByRole("checkbox", { name: "Was pumpt das Herz?" })).toBeChecked();
  await a.getByRole("checkbox", { name: "Herztöne zuordnen" }).check();
  await a.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await a.getByRole("button", { name: de["e_learning.weiter"] }).click();
  await expect(a.getByText(de["e_learning.link_bleibt"])).toBeVisible();
  await a.getByRole("button", { name: de["e_learning.fassung_speichern"] }).click();
  await expect(a.getByText(de["e_learning.fassung_gespeichert"])).toBeVisible();
  await expect(karte.getByText("Herz für Einsteiger")).toBeVisible();

  await b.reload();
  // Der Name steht auch unter "Karten wiederholen", dort wählt ein Klick nur den Stapel ab.
  const themaKnopf = b.getByRole("region", { name: de["start.themen"] }).getByRole("button", { name: "Herz für Einsteiger" });
  await themaKnopf.click();
  const hinweis = b.getByRole("region", { name: de["neue_fassung.titel"] });
  await expect(hinweis.getByRole("listitem").filter({ hasText: "Herztöne zuordnen" })).toBeVisible();
  await expect(hinweis.getByRole("listitem").filter({ hasText: "Was pumpt das Herz?" })).toBeVisible();
  await hinweis.getByRole("button", { name: de["neue_fassung.uebernehmen"] }).click();
  await expect(hinweis).toHaveCount(0);
  await expect(b.getByText("Herztöne zuordnen")).toBeVisible();
  await b.reload();
  await themaKnopf.click();
  await expect(b.getByText("Herztöne zuordnen")).toBeVisible();
  await expect(hinweis).toHaveCount(0);
});
