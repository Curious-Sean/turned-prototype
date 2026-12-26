import { sessionSchema } from "../src/shared/schemas";
import { de, expect, leisteOeffnen, menuePunkt, sessionMitAntwort, sessionstatusSetzen, test } from "./fixtures";

/** Ticket 516: Bilder für die Sichtprüfung, nur wenn `TURNED_BILDER_516` gesetzt ist. */
const BILDER = process.env.TURNED_BILDER_516;

test("die Person löscht die offene Session über das Menü der Seitenleiste, die Laufschrift bewegt nur den Text (Ticket 516)", async ({ person: { page } }) => {
  await sessionMitAntwort(page, "Was ist die Nachlast?");
  await page.getByRole("button", { name: de["session.umbenennen"] }).click();
  const feld = page.getByRole("textbox", { name: de["session.name"] });
  await feld.fill("Nachlast und Vorlast beim Herzen, lange Fassung 12");
  await feld.press("Enter");

  const nav = await leisteOeffnen(page);
  const zeile = nav.locator(".leiste-session").filter({ hasText: "Nachlast und Vorlast" });
  const name = zeile.locator(".session-name .text");
  await expect(name).toHaveClass(/abgeschnitten/);
  await name.hover();
  await expect(name).toHaveClass(/laeuft/);
  // Bild für Bild: Der Text läuft nur nach links, Name und Pfeil stehen still.
  const bilder = await zeile.evaluate(async (el) => {
    const links: number[] = [];
    const rest = new Set<string>();
    const lage = (wahl: string) => {
      const r = el.querySelector(wahl)?.getBoundingClientRect();
      return `${String(r?.left)}/${String(r?.width)}`;
    };
    const bis = performance.now() + 2500;
    while (performance.now() < bis) {
      links.push(el.querySelector(".lauf")?.getBoundingClientRect().left ?? 0);
      rest.add(`${lage(".session-name .text")} ${lage(".pfeil")}`);
      await new Promise(requestAnimationFrame);
    }
    return { links, rest: [...rest] };
  });
  expect(bilder.rest).toHaveLength(1);
  expect(bilder.links.at(-1)).toBeLessThan(bilder.links[0] ?? 0);
  expect(bilder.links.every((x, i) => i === 0 || x <= (bilder.links[i - 1] ?? 0) + 0.01)).toBe(true);
  if (BILDER) await page.screenshot({ path: `${BILDER}/laufschrift.png` });

  await menuePunkt(zeile, de["leiste.session_loeschen"]);
  const frage = zeile.getByRole("alertdialog", { name: de["loeschen"] });
  await expect(frage).toContainText(de["session.loeschen_frage"]);
  if (BILDER) await page.screenshot({ path: `${BILDER}/rueckfrage.png` });
  await frage.getByRole("button", { name: de["loeschen.abbrechen"] }).click();
  await expect(frage).toHaveCount(0);

  await menuePunkt(zeile, de["leiste.session_loeschen"]);
  await frage.getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(zeile).toHaveCount(0);
  await nav.getByRole("button", { name: de["leiste.schliessen"] }).click();
  await expect(page.getByRole("region", { name: de["start.weitermachen"] })).toBeVisible();
});

test("eine auf der Übersicht über die Seitenleiste gelöschte Session verschwindet auch unter Weitermachen (Ticket 516)", async ({ person: { page } }) => {
  const antwort = await page.request.post("/api/sessions", {
    headers: { origin: new URL(page.url()).origin },
    data: { themaId: null, schwerpunkt: "Nachlast", dokumentIds: [] },
  });
  await sessionstatusSetzen(sessionSchema.parse(await antwort.json()).id, "unterbrochen");
  await page.reload();
  const start = page.getByRole("region", { name: de["start.weitermachen"] });
  await expect(start).toContainText("Nachlast");
  const nav = await leisteOeffnen(page);
  const zeile = nav.locator(".leiste-session").filter({ hasText: "Nachlast" });
  await menuePunkt(zeile, de["leiste.session_loeschen"]);
  await zeile.getByRole("alertdialog").getByRole("button", { name: de["loeschen"], exact: true }).click();
  await expect(zeile).toHaveCount(0);
  await expect(start).not.toContainText("Nachlast");
});
