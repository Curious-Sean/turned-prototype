import type { Page } from "@playwright/test";
import { pdfBauen } from "../test/pdf";
import { de, hochladenBisBereit, expect, leisteOeffnen, test, themaVorbereiten } from "./fixtures";

// Ticket 09: PDF im Viewer Lector, Suche nach Wortlaut im Browser (S12 Nr. 1), Transkript als Textansicht.

/** Drei Seiten, "Herzinsuffizienz" erst auf der letzten. So muss ein Klick auf den Treffer wirklich springen. */
const SKRIPT = pdfBauen([
  { zeilen: ["Einleitung", "Kreislauf und Herz"] },
  { zeilen: ["Therapie", "Diuretika und ACE-Hemmer"] },
  { zeilen: ["Krankheitsbilder", "Die Herzinsuffizienz ist eine Pumpschwaeche des Herzens."] },
]);

/** Gelb der Fundstellen im Mockup (#FDF0B8). Kräftig für den aktuellen Treffer. */
const GELB = "rgb(253, 240, 184)";
/** Dasselbe Gelb halb durchsichtig, für alle übrigen Treffer. */
const HELLGELB = "rgba(253, 240, 184, 0.5)";

/** Eine Seite, auf der "Herz" dreimal vorkommt, je in einer eigenen Zeile. */
const HERZ = pdfBauen([
  { zeilen: ["Das Herz pumpt Blut.", "Kreislauf und Lunge", "Die Herzinsuffizienz ist eine Pumpschwaeche.", "Diuretika", "Ein Herzfehler ist angeboren."] },
]);

/** Lädt eine Datei über die API ins Thema und wartet, bis der Worker sie eingelesen hat. Gibt die Id zurück. */
async function dokumentVorbereiten(
  page: Page,
  themaName: string,
  datei: { name: string; mimeType: string; buffer: Buffer },
): Promise<string> {
  const themen = (await (await page.request.get("/api/themen")).json()) as { themen: { id: string; name: string }[] };
  const thema = themen.themen.find((t) => t.name === themaName);
  if (!thema) throw new Error(`Thema ${themaName} fehlt`);
  return hochladenBisBereit(page, `/api/themen/${thema.id}/dokumente`, datei);
}

/** Thema mit einem Dokument anlegen, Themenseite öffnen und das Dokument anklicken. */
async function dokumentOeffnen(page: Page, datei: { name: string; mimeType: string; buffer: Buffer }) {
  await themaVorbereiten(page, "Kardiologie");
  await dokumentVorbereiten(page, "Kardiologie", datei);
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name: datei.name }).click();
  await expect(page.getByRole("heading", { level: 1, name: datei.name })).toBeVisible();
}

test("Suche nach Wortlaut: insuffizienz findet Herzinsuffizienz und markiert den Treffer gelb (S12 Nr. 1)", async ({
  person: { page },
}) => {
  await dokumentOeffnen(page, { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) });

  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("insuffizienz");

  const treffer = page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toContainText("S. 3");
  await expect(treffer).toContainText("Krankheitsbilder Die Herzinsuffizienz ist");
  const markiert = treffer.locator("mark");
  await expect(markiert).toHaveText("insuffizienz");
  await expect(markiert).toHaveCSS("background-color", GELB);
});

test("Klick auf eine Fundstelle öffnet die Seite und markiert die Stelle gelb", async ({ person: { page } }) => {
  // Datenschutz: Der Viewer lädt nichts von fremden Servern, auch keine Schriften von PDF.js.
  const fremde: string[] = [];
  page.on("request", (anfrage) => {
    const ziel = new URL(anfrage.url());
    if (ziel.protocol.startsWith("http") && ziel.origin !== new URL(page.url()).origin) fremde.push(anfrage.url());
  });
  await dokumentOeffnen(page, { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) });
  await expect(page.getByText("skript.pdf · S. 1 / 3")).toBeVisible();

  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("insuffizienz");
  await page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button").click();

  await expect(page.getByText("skript.pdf · S. 3 / 3")).toBeVisible();
  const fundstelle = page.locator(".fundstelle");
  await expect(fundstelle).toHaveCount(1);
  await expect(fundstelle).toBeInViewport();
  await expect(fundstelle).toHaveCSS("background-color", GELB);
  // Die Markierung liegt auf der Zeile mit dem Wort, nicht irgendwo auf der Seite.
  const zeile = page.locator(".textLayer span", { hasText: "Herzinsuffizienz" });
  const z = await zeile.boundingBox();
  const f = await fundstelle.boundingBox();
  if (!z || !f) throw new Error("Zeile oder Fundstelle ohne Fläche");
  expect(f.y).toBeGreaterThanOrEqual(z.y - 4);
  expect(f.y + f.height).toBeLessThanOrEqual(z.y + z.height + 4);
  expect(f.x).toBeGreaterThan(z.x);
  expect(f.x + f.width).toBeLessThan(z.x + z.width);
  expect(fremde).toEqual([]);
});

// Ticket 14 und 49: Ein Treffer der Suche auf dem Server kommt mit Seite und Zeichenbereich im Seitentext. Der Seitentext
// hat an jedem Zeilenende ein "\n", Lector nicht. Ein Klick auf den Treffer markiert im Viewer trotzdem dieselbe Stelle.

/** Vier Zeilen, das Ziel in der letzten. Ohne Umrechnung läge die Markierung drei Zeichen zu weit rechts. */
const ZEILEN = pdfBauen([{ zeilen: ["Die Herzinsuffizienz ist", "eine Erkrankung", "des Herzens", "mit Pumpschwaeche"] }]);

test("ein Treffer der Suche in der Seitenleiste öffnet den Viewer und markiert die Stelle gelb (S12 Nr. 3)", async ({
  person: { page },
}) => {
  await themaVorbereiten(page, "Kardiologie");
  await dokumentVorbereiten(page, "Kardiologie", { name: "zeilen.pdf", mimeType: "application/pdf", buffer: Buffer.from(ZEILEN) });

  const nav = await leisteOeffnen(page);
  await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("Pumpschwaeche");
  const treffer = nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toContainText("zeilen.pdf");
  await expect(treffer).toContainText("Pumpschwaeche");
  await treffer.click();

  await expect(page.getByRole("heading", { level: 1, name: "zeilen.pdf" })).toBeVisible();
  const fundstelle = page.locator(".fundstelle");
  await expect(fundstelle).toHaveCount(1);
  await expect(fundstelle).toHaveCSS("background-color", GELB);
  // Wo das Wort im Text-Layer steht, misst der Browser selbst: ein Range über "Pumpschwaeche" in seiner Zeile.
  const wort = await page.locator(".textLayer span", { hasText: "mit Pumpschwaeche" }).evaluate((zeile) => {
    const knoten = zeile.firstChild;
    if (!knoten) throw new Error("Zeile ohne Text");
    const bereich = document.createRange();
    bereich.setStart(knoten, "mit ".length);
    bereich.setEnd(knoten, "mit Pumpschwaeche".length);
    const r = bereich.getBoundingClientRect();
    return { links: r.left, rechts: r.right, oben: r.top, unten: r.bottom };
  });
  const f = await fundstelle.boundingBox();
  if (!f) throw new Error("Fundstelle ohne Fläche");
  expect(Math.abs(f.x - wort.links)).toBeLessThanOrEqual(2);
  expect(Math.abs(f.x + f.width - wort.rechts)).toBeLessThanOrEqual(2);
  expect(f.y).toBeGreaterThanOrEqual(wort.oben - 4);
  expect(f.y + f.height).toBeLessThanOrEqual(wort.unten + 4);
});

// Ticket 517: Lector passt die Seiten beim Öffnen an die Breite an und setzt dabei die Rollhöhe neu. Kam das erst nach dem
// Sprung, brach es das weiche Rollen ab, und der Viewer blieb auf Seite 1. Der Test ändert die Breite genau dann.
for (const [wie, vorher, nachher] of [
  ["schmaler", "100%", "50%"],
  ["breiter", "35%", "100%"],
] as const) {
  test(`die Fundstelle steht im Bild, auch wenn der Viewer gleich nach dem Sprung ${wie} wird`, async ({ person: { page } }) => {
    await themaVorbereiten(page, "Kardiologie");
    await dokumentVorbereiten(page, "Kardiologie", { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) });
    const nav = await leisteOeffnen(page);
    await nav.getByRole("searchbox", { name: de["leiste.suche"] }).fill("Pumpschwaeche");
    await page.addStyleTag({ content: `.viewer-seiten { flex: none !important; width: ${vorher}; }` });
    await page.evaluate((breite) => {
      const rollen = Reflect.get(Element.prototype, "scrollTo") as (this: Element, ziel?: ScrollToOptions) => void;
      Element.prototype.scrollTo = function (this: Element, ziel?: ScrollToOptions) {
        rollen.call(this, ziel);
        const seiten = this.closest<HTMLElement>(".viewer-seiten");
        if (!seiten || !ziel?.top || seiten.style.width !== "") return;
        seiten.style.width = breite;
        document.body.dataset.breiteGeaendert = "ja";
      } as typeof Element.prototype.scrollTo;
    }, nachher);
    await nav.getByRole("list", { name: de["leiste.suche.treffer"] }).getByRole("button").click();

    await expect(page.locator("body[data-breite-geaendert]")).toHaveCount(1);
    await expect(page.getByText("skript.pdf · S. 3 / 3")).toBeVisible();
    await expect(page.locator(".fundstelle")).toBeInViewport();
  });
}

// Ticket 124: Suchfeld und Trefferliste der Seitenleiste wie im Mockup. Die Werte stehen dort als Inline-Stil am Suchfeld
// mit dem Platzhalter des Suchfelds und an der Liste unter hasResults und noResults.

test("Suchfeld und Trefferliste der Seitenleiste sehen aus wie im Mockup", async ({ person: { page } }) => {
  await themaVorbereiten(page, "Kardiologie");
  await dokumentVorbereiten(page, "Kardiologie", { name: "zeilen.pdf", mimeType: "application/pdf", buffer: Buffer.from(ZEILEN) });
  const nav = await leisteOeffnen(page);

  // Ticket 448: Das Suchfeld heisst "Suche in Stichworten".
  const suchfeld = nav.getByRole("searchbox", { name: de["leiste.suche"] });
  await expect(suchfeld).toHaveAttribute("placeholder", de["leiste.suche"]);
  await expect(suchfeld).toHaveCSS("font-size", "13px");
  await expect(suchfeld).toHaveCSS("padding", "9px 0px");
  await expect(suchfeld).toHaveCSS("color", "rgb(31, 29, 24)");
  const rahmen = suchfeld.locator("..");
  await expect(rahmen).toHaveCSS("border", "1px solid rgb(210, 204, 189)");
  await expect(rahmen).toHaveCSS("border-radius", "5px");
  await expect(rahmen).toHaveCSS("padding", "0px 6px 0px 10px");
  await expect(rahmen).toHaveCSS("background-color", "rgb(255, 255, 255)");
  // Ticket 339: ein Grau für Nebentext und 13 px statt 11,5 px, Variante C, entschieden am 21.12.2026 vom Gründer.
  const lupe = rahmen.locator("svg").first();
  await expect(lupe).toHaveCSS("font-size", "18px");
  await expect(lupe).toHaveCSS("color", "rgb(107, 102, 90)");
  await expect(rahmen.locator("..")).toHaveCSS("padding", "12px 14px 8px");

  await suchfeld.fill("Pumpschwaeche");
  const leeren = nav.getByRole("button", { name: "Leeren" });
  await expect(leeren).toHaveAttribute("title", "Leeren");
  await expect(leeren).toHaveCSS("color", "rgb(107, 102, 90)");
  await expect(leeren).toHaveCSS("padding", "3px");
  await expect(leeren).toHaveCSS("font-size", "17px");

  const liste = nav.getByRole("list", { name: de["leiste.suche.treffer"] });
  await expect(liste.locator("..")).toHaveCSS("padding", "4px 10px 20px");
  const treffer = liste.getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toHaveCSS("padding", "8px 6px");
  await expect(treffer.locator("..")).toHaveCSS("border-bottom", "1px solid rgb(228, 223, 211)");
  const [titel, unter] = [treffer.locator(".treffer-titel"), treffer.locator(".treffer-unter")];
  // Ticket 320: Die Art steht rechts als grünes Symbol, das Wort nur in title und aria-label.
  const art = treffer.getByRole("img", { name: "Dokument" });
  await expect(art).toHaveAttribute("title", "Dokument");
  await expect(art).toHaveCSS("color", "rgb(0, 108, 75)");
  await expect(titel).toHaveText("zeilen.pdf");
  await expect(titel).toHaveCSS("font-size", "13px");
  await expect(titel).toHaveCSS("color", "rgb(31, 29, 24)");
  await expect(unter).toContainText("Pumpschwaeche");
  await expect(unter).toHaveCSS("font-size", "13px");
  await expect(unter).toHaveCSS("color", "rgb(107, 102, 90)");
  await expect(unter).toHaveCSS("white-space", "nowrap");
  // Die Zeile darunter ist im Mockup schlichter Text, ohne gelbe Hervorhebung.
  await expect(unter.locator("mark")).toHaveCount(0);

  await suchfeld.fill("Gibtesnicht");
  const nichts = nav.getByText("Nichts gefunden.", { exact: true });
  await expect(nichts).toBeVisible();
  await expect(nichts).toHaveCSS("font-size", "13px");
  await expect(nichts).toHaveCSS("color", "rgb(107, 102, 90)");
  await expect(nichts).toHaveCSS("padding", "10px");

  await leeren.click();
  await expect(suchfeld).toHaveValue("");
  await expect(leeren).toBeHidden();
});

/** Die Hintergrundfarben aller Fundstellen im PDF, von oben nach unten. */
async function fundstellenFarben(page: Page): Promise<string[]> {
  return page
    .locator(".fundstelle")
    .evaluateAll((elemente) =>
      elemente
        .map((e) => ({ y: e.getBoundingClientRect().top, farbe: getComputedStyle(e).backgroundColor }))
        .sort((a, b) => a.y - b.y)
        .map((e) => e.farbe),
    );
}

test("alle Treffer im PDF sind hellgelb und halb durchsichtig, solange keiner angeklickt ist", async ({ person: { page } }) => {
  await dokumentOeffnen(page, { name: "herz.pdf", mimeType: "application/pdf", buffer: Buffer.from(HERZ) });

  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("Herz");

  await expect(page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button")).toHaveCount(3);
  await expect.poll(() => fundstellenFarben(page)).toEqual([HELLGELB, HELLGELB, HELLGELB]);
});

test("Klick in der Liste macht diesen Treffer kräftig gelb, die übrigen bleiben hell", async ({ person: { page } }) => {
  await dokumentOeffnen(page, { name: "herz.pdf", mimeType: "application/pdf", buffer: Buffer.from(HERZ) });
  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("Herz");
  const liste = page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button");

  await liste.nth(1).click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([HELLGELB, GELB, HELLGELB]);

  await liste.nth(2).click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([HELLGELB, HELLGELB, GELB]);
});

test("mit ‹ › wechselt der kräftige Treffer, die übrigen bleiben hell", async ({ person: { page } }) => {
  await dokumentOeffnen(page, { name: "herz.pdf", mimeType: "application/pdf", buffer: Buffer.from(HERZ) });
  await page.getByRole("searchbox", { name: de["dokument.suche"] }).fill("Herz");
  await expect(page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button")).toHaveCount(3);
  const naechster = page.getByRole("button", { name: de["dokument.suche.naechster"] });
  const vorheriger = page.getByRole("button", { name: de["dokument.suche.vorheriger"] });

  await naechster.click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([GELB, HELLGELB, HELLGELB]);
  await expect(page.getByText("1 / 3")).toBeVisible();

  await naechster.click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([HELLGELB, GELB, HELLGELB]);
  await expect(page.getByText("2 / 3")).toBeVisible();

  await vorheriger.click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([GELB, HELLGELB, HELLGELB]);

  // Vor dem ersten Treffer kommt der letzte.
  await vorheriger.click();
  await expect.poll(() => fundstellenFarben(page)).toEqual([HELLGELB, HELLGELB, GELB]);
  await expect(page.getByText("3 / 3")).toBeVisible();
});

test("das PDF ist 75 % des Fensters hoch", async ({ person: { page } }) => {
  await dokumentOeffnen(page, { name: "herz.pdf", mimeType: "application/pdf", buffer: Buffer.from(HERZ) });
  const fenster = page.viewportSize();
  const viewer = await page.locator(".viewer-seiten").boundingBox();
  if (!fenster || !viewer) throw new Error("Fenster oder Viewer ohne Fläche");

  // Dazu kommt oben und unten je 1 px Rahmen.
  expect(Math.abs(viewer.height - fenster.height * 0.75)).toBeLessThanOrEqual(2);
});

// Ticket 124, geändert mit Ticket 396: Der zweite Reiter sucht in allen Dokumenten und zeigt die Treffer im Viewer.

test("eine Anfrage unter Alle Dokumente listet die Treffer im Viewer, ein Klick öffnet die Stelle gelb im selben Viewer", async ({
  person: { page },
}) => {
  await dokumentOeffnen(page, { name: "herz.pdf", mimeType: "application/pdf", buffer: Buffer.from(HERZ) });
  await dokumentVorbereiten(page, "Kardiologie", { name: "zeilen.pdf", mimeType: "application/pdf", buffer: Buffer.from(ZEILEN) });
  const reiter = page.getByRole("tablist", { name: de["dokument.suche.art"] });
  await expect(reiter.getByRole("tab")).toHaveText(["Wortlaut", "Alle Dokumente"]);
  await expect(reiter.getByRole("tab", { name: "Wortlaut" })).toHaveAttribute("aria-selected", "true");

  await reiter.getByRole("tab", { name: "Alle Dokumente" }).click();
  const suchfeld = page.getByRole("searchbox", { name: de["dokument.suche"] });
  await suchfeld.fill("Erkrankung");
  await suchfeld.press("Enter");

  // Der Viewer bleibt offen, die Treffer stehen in seiner Liste, die Seitenleiste bleibt zu.
  await expect(page.getByRole("heading", { level: 1, name: "herz.pdf" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: de["leiste.suche"] })).toBeHidden();
  const treffer = page.getByRole("list", { name: de["dokument.suche.treffer_liste"] }).getByRole("button");
  await expect(treffer).toHaveCount(1);
  await expect(treffer).toContainText("zeilen.pdf");
  await treffer.click();

  await expect(page.getByRole("heading", { level: 1, name: "zeilen.pdf" })).toBeVisible();
  const fundstelle = page.locator(".fundstelle");
  await expect(fundstelle).toHaveCount(1);
  await expect(fundstelle).toHaveCSS("background-color", GELB);
  await expect(page.getByRole("searchbox", { name: de["leiste.suche"] })).toBeHidden();
});

test("ein Transkript erscheint als Text mit Zeitmarken", async ({ person: { page } }) => {
  const vtt = ["WEBVTT", "", "00:00:01.000 --> 00:00:05.000", "Heute geht es um das Herz."].join("\n");
  await dokumentOeffnen(page, { name: "vorlesung.vtt", mimeType: "text/vtt", buffer: Buffer.from(vtt) });

  const abschnitt = page.getByRole("article");
  await expect(abschnitt).toContainText("00:00:01.000");
  await expect(abschnitt).toContainText("Heute geht es um das Herz.");
});

// Ticket 10: Markierungen und Notizen. Das PDF bleibt unverändert, Seite, Rechtecke und Text liegen in der Datenbank.

/** Markiert die Zeile des Text-Layers mit genau diesem Text, wie die Person mit der Maus. */
async function zeileMarkieren(page: Page, text: string) {
  const zeile = page.locator(".textLayer span", { hasText: text });
  await zeile.scrollIntoViewIfNeeded();
  const z = await zeile.boundingBox();
  if (!z) throw new Error(`Zeile ${text} ohne Fläche`);
  await page.mouse.move(z.x + 1, z.y + z.height / 2);
  await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2, z.y + z.height / 2, { steps: 5 });
  await page.mouse.move(z.x + z.width - 1, z.y + z.height / 2, { steps: 5 });
  await page.mouse.up();
}

/** Eine Fläche einer Markierung: die Zeilen darunter, dazu Abstand und Grösse relativ zur ersten dieser Zeilen. */
interface Lage {
  zeilen: (string | null)[];
  links: number;
  oben: number;
  breite: number;
  hoehe: number;
  farbe: string;
}

/**
 * Wo die Markierung Nr. `nr` der Liste im PDF liegt. Ein Klick in der Liste springt hin. Gewartet wird, bis jede
 * Fläche auf Text liegt, denn der Text-Layer einer Seite erscheint erst nach dem Sprung.
 */
async function markierungLage(page: Page, nr: number): Promise<Lage[]> {
  await page.getByRole("list", { name: de["markierung.liste"] }).getByRole("button", { name: /^S\. / }).nth(nr).click();
  const flaechen = page.locator(`.markierung[data-nr="${String(nr)}"]`);
  await expect(flaechen.first()).toBeInViewport();
  let lage: Lage[] = [];
  await expect
    .poll(async () => {
      lage = await flaechen.evaluateAll((elemente) =>
        elemente.map((e) => {
          const f = e.getBoundingClientRect();
          const zeilen = Array.from(document.querySelectorAll(".textLayer span")).filter((s) => {
            const r = s.getBoundingClientRect();
            return r.width > 0 && r.top < f.bottom && r.bottom > f.top && r.left < f.right && r.right > f.left;
          });
          const zeile = zeilen[0]?.getBoundingClientRect();
          return {
            zeilen: zeilen.map((s) => s.textContent),
            links: Math.round(f.left - (zeile?.left ?? 0)),
            oben: Math.round(f.top - (zeile?.top ?? 0)),
            breite: Math.round(f.width),
            hoehe: Math.round(f.height),
            farbe: getComputedStyle(e).backgroundColor,
          };
        }),
      );
      return lage.length > 0 && lage.every((l) => l.zeilen.length > 0);
    })
    .toBe(true);
  return lage;
}

/** Lädt die Seite neu und öffnet das Dokument wieder über die Seitenleiste und die Themenseite. */
async function neuLadenUndOeffnen(page: Page, name: string) {
  await page.reload();
  const nav = await leisteOeffnen(page);
  await nav.getByRole("button", { name: "Kardiologie", exact: true }).click();
  await page.getByRole("region", { name: de["dokumente.titel"] }).getByRole("button", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("Markierungen mit Notiz auf zwei Seiten liegen nach neuem Laden auf demselben Text (S12 Nr. 5)", async ({
  person: { page },
}) => {
  await dokumentOeffnen(page, { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) });
  const menue = page.getByRole("toolbar", { name: de["markierung.menue"] });

  // Seite 1: blau, mit Notiz.
  await zeileMarkieren(page, "Kreislauf und Herz");
  await menue.getByRole("button", { name: de["markierung.notiz"] }).click();
  await menue.getByRole("textbox", { name: de["markierung.notiz"] }).fill("Kommt in der Prüfung");
  await menue.getByRole("button", { name: de["markierung.farbe.blau"] }).click();
  await menue.getByRole("button", { name: de["markierung.speichern"] }).click();
  await expect(menue).toBeHidden();

  // Seite 3: grün, ohne Notiz.
  await page.getByRole("button", { name: de["dokument.naechste"] }).click();
  await expect(page.getByText("skript.pdf · S. 2 / 3")).toBeVisible();
  await page.getByRole("button", { name: de["dokument.naechste"] }).click();
  await expect(page.getByText("skript.pdf · S. 3 / 3")).toBeVisible();
  await zeileMarkieren(page, "Die Herzinsuffizienz ist");
  await menue.getByRole("button", { name: de["markierung.farbe.gruen"] }).click();
  await expect(menue).toBeHidden();

  const liste = page.getByRole("list", { name: de["markierung.liste"] });
  await expect(liste.getByRole("listitem")).toHaveCount(2);
  const vorher = [await markierungLage(page, 0), await markierungLage(page, 1)];
  expect(vorher[0]?.flatMap((f) => f.zeilen)).toContain("Kreislauf und Herz");
  expect(vorher[1]?.flatMap((f) => f.zeilen)).toContain("Die Herzinsuffizienz ist eine Pumpschwaeche des Herzens.");

  await neuLadenUndOeffnen(page, "skript.pdf");

  await expect(liste.getByRole("listitem")).toHaveCount(2);
  await expect(liste.getByRole("listitem").nth(0)).toContainText("Kommt in der Prüfung");
  const nachher = [await markierungLage(page, 0), await markierungLage(page, 1)];
  expect(nachher).toEqual(vorher);
});

test("in der Liste neben dem PDF lässt sich die Notiz ändern und die Markierung löschen", async ({ person: { page } }) => {
  await dokumentOeffnen(page, { name: "skript.pdf", mimeType: "application/pdf", buffer: Buffer.from(SKRIPT) });
  await zeileMarkieren(page, "Kreislauf und Herz");
  await page.getByRole("toolbar", { name: de["markierung.menue"] }).getByRole("button", { name: de["markierung.farbe.rot"] }).click();
  const eintrag = page.getByRole("list", { name: de["markierung.liste"] }).getByRole("listitem");
  await expect(eintrag).toHaveCount(1);
  await expect(page.locator(".markierung")).toHaveCount(1);

  await eintrag.getByRole("button", { name: de["markierung.notiz_bearbeiten"] }).click();
  await eintrag.getByRole("textbox", { name: de["markierung.notiz"] }).fill("Vorlast und Nachlast");
  await eintrag.getByRole("button", { name: de["markierung.speichern"] }).click();
  await expect(eintrag).toContainText("Vorlast und Nachlast");

  await eintrag.getByRole("button", { name: de["markierung.loeschen"] }).click();
  await expect(eintrag).toHaveCount(0);
  await expect(page.locator(".markierung")).toHaveCount(0);

  // Auch nach neuem Laden bleibt die Markierung gelöscht.
  await neuLadenUndOeffnen(page, "skript.pdf");
  await expect(page.getByText(de["markierung.leer"])).toBeVisible();
  await expect(eintrag).toHaveCount(0);
});
