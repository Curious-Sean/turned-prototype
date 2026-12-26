import type { Page } from "@playwright/test";
import { kontextSchema, notizSchema } from "../src/shared/schemas";
import { pdfBauen } from "../test/pdf";
import {
  de,
  hochladenBisBereit,
  expect,
  imViewerOeffnen,
  sessionMitAntwort,
  test,
  zurSessionHolen,
} from "./fixtures";

// Ticket 413: Ein Link auf eine Dokumentseite oder Markierung in einer Notiz im Viewer der Session öffnet das Dokument im
// Viewer an dieser Seite. Gehört es noch nicht zur Session, nimmt der Klick es eingeschaltet auf.

const ursprung = { origin: process.env.TURNED_BROWSER_URL ?? "" };
const SKRIPT = pdfBauen([
  { zeilen: ["Herz"] },
  { zeilen: ["Niere"] },
  { zeilen: ["Lunge"] },
]);

async function skriptHochladen(page: Page) {
  const thema = (await (
    await page.request.post("/api/themen", {
      headers: ursprung,
      data: { name: "Kardiologie" },
    })
  ).json()) as { id: string };
  const id = await hochladenBisBereit(page, `/api/themen/${thema.id}/dokumente`, { name: "skript.pdf", buffer: SKRIPT });
  const markierung = (await (
    await page.request.post(`/api/dokumente/${id}/markierungen`, {
      headers: ursprung,
      data: {
        seite: 2,
        rechtecke: [{ left: 72, top: 90, width: 40, height: 12 }],
        text: "Niere",
        notiz: "",
        farbe: "gruen",
      },
    })
  ).json()) as { id: string };
  return { dokumentId: id, markierungId: markierung.id };
}

function absatzMit(
  id: string,
  props: { art: string; zielId: string; seite: number },
) {
  return {
    id,
    type: "paragraph",
    props: {},
    content: [{ type: "zielLink", props }],
    children: [],
  };
}

/** Legt die Notiz "Lernplan" mit den Links an, startet eine Session und holt die Notiz in den Viewer. Gibt die Session-Id zurück. */
async function sessionMitNotiz(
  page: Page,
  links: ReturnType<typeof absatzMit>[],
  vorViewer?: (sessionId: string) => Promise<void>,
): Promise<() => string> {
  const notiz = notizSchema.parse(
    await (
      await page.request.post("/api/notizen", { headers: ursprung, data: {} })
    ).json(),
  );
  expect(
    (
      await page.request.patch(`/api/notizen/${notiz.id}`, {
        headers: ursprung,
        data: { titel: "Lernplan", inhalt: links },
      })
    ).ok(),
  ).toBe(true);
  let sessionId = "";
  page.on("request", (r) => {
    const treffer = /\/api\/sessions\/([^/]+)\/kontext/.exec(r.url());
    if (treffer?.[1]) sessionId = treffer[1];
  });
  await sessionMitAntwort(page, "Die Nachlast ist der Widerstand.");
  if (vorViewer) {
    await expect.poll(() => sessionId).not.toBe("");
    await vorViewer(sessionId);
  }
  await zurSessionHolen(page, "Lernplan");
  return () => sessionId;
}

async function kontextLesen(page: Page, sessionId: string) {
  return kontextSchema.parse(
    await (await page.request.get(`/api/sessions/${sessionId}/kontext`)).json(),
  );
}

test("der Link auf eine Dokumentseite in einer Notiz der Session öffnet das Dokument an der Seite und nimmt es eingeschaltet auf; ein Link auf eine Markierung öffnet deren Seite", async ({
  person: { page },
}) => {
  const { dokumentId, markierungId } = await skriptHochladen(page);
  const sessionId = await sessionMitNotiz(page, [
    absatzMit("a", { art: "dokumentseite", zielId: dokumentId, seite: 3 }),
    absatzMit("b", { art: "markierung", zielId: markierungId, seite: 0 }),
  ]);
  const viewer = await imViewerOeffnen(page, "Lernplan");
  expect((await kontextLesen(page, sessionId())).dokumente).toEqual([]);

  await viewer.getByRole("link", { name: "skript.pdf, S. 3" }).click();
  await expect(
    viewer.getByRole("heading", { name: "skript.pdf", exact: true }),
  ).toBeVisible();
  await expect(viewer).toContainText("S. 3 / 3");
  await expect(viewer.getByRole("status")).toHaveText(
    de["viewer.link.aufgenommen"].replace("{datei}", "skript.pdf"),
  );
  const kontext = await kontextLesen(page, sessionId());
  expect(kontext.dokumente.map((d) => [d.id, d.an])).toEqual([
    [dokumentId, true],
  ]);

  await viewer
    .getByRole("button", { name: de["viewer.zur_uebersicht"] })
    .click();
  await expect(
    viewer.getByRole("button", { name: "skript.pdf", exact: true }),
  ).toBeVisible();

  await viewer
    .getByRole("button", { name: "Lernplan", exact: true })
    .first()
    .click();
  await viewer.getByRole("link", { name: /Niere/ }).click();
  await expect(viewer).toContainText("S. 2 / 3");
  await expect(viewer.getByRole("status")).toHaveCount(0);
});

test("ein Dokument, das schon in der Session liegt und ausgeschaltet ist, öffnet sich und bleibt ausgeschaltet", async ({
  person: { page },
}) => {
  const { dokumentId } = await skriptHochladen(page);
  const sessionId = await sessionMitNotiz(
    page,
    [absatzMit("a", { art: "dokumentseite", zielId: dokumentId, seite: 3 })],
    async (id) => {
      for (const zustand of ["an", "aus"]) {
        const antwort = await page.request.put(`/api/sessions/${id}/kontext`, {
          headers: ursprung,
          data: { art: "dokument", id: dokumentId, zustand },
        });
        expect(antwort.ok()).toBe(true);
      }
    },
  );
  const viewer = await imViewerOeffnen(page, "Lernplan");

  await viewer.getByRole("link", { name: "skript.pdf, S. 3" }).click();
  await expect(viewer).toContainText("S. 3 / 3");
  await expect(viewer.getByRole("status")).toHaveCount(0);
  expect(
    (await kontextLesen(page, sessionId())).dokumente.map((d) => [d.id, d.an]),
  ).toEqual([[dokumentId, false]]);
});
