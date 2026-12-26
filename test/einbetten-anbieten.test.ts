import pg from "pg";
import { afterEach, expect, test } from "vitest";
import { administratorMachen } from "../src/server/konto";
import { verbrauchLesen } from "../src/server/gateway";
import { dokumentSchema, modellseiteSchema, type Modellseite } from "../src/shared/schemas";
import { cohereAttrappe } from "./cohere-attrappe";
import { pdfBauen } from "./pdf";
import { hochladen, personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 279: Trägt der Administrator den Cohere-Schlüssel ein und gibt es Dokumente ohne Embeddings, fragt die Seite
// "Modelle", ob auch diese eingebettet werden sollen. Erst die Zustimmung schickt ihren Text an Cohere.

let u: Umgebung;
afterEach(async () => {
  await u.schliessen();
});

async function seite(cookie: string): Promise<Modellseite> {
  const antwort = await u.anfrage("/api/admin/modelle", { cookie });
  expect(antwort.status).toBe(200);
  return modellseiteSchema.parse(await antwort.json());
}

/** Ein Dokument, eingelesen solange turned keinen Cohere-Schlüssel hat, also ohne Embeddings. */
async function altesDokument(cookie: string): Promise<string> {
  const antwort = await hochladen(u, cookie, await themaAnlegen(u, cookie), {
    name: "skript.pdf",
    daten: pdfBauen([{ zeilen: ["Die Herzinsuffizienz ist eine Pumpstörung."] }]),
  });
  expect(antwort.status).toBe(201);
  return dokumentSchema.parse(await antwort.json()).id;
}

test("nach dem Eintragen nennt die Seite die alten Dokumente; erst die Zustimmung schickt sie an Cohere, der Verbrauch zählt bei der Besitzerin", async () => {
  const cohere = cohereAttrappe();
  u = await umgebungErstellen([], undefined, { cohere, dienstUmgebung: {} });
  const lena = await personAnmelden(u, "lena");
  const dokumentId = await altesDokument(lena);
  const ada = await personAnmelden(u, "ada");
  await administratorMachen(u.auth, "ada");
  // Ohne Schlüssel gibt es nichts anzubieten.
  expect((await seite(ada)).einbetten).toEqual({ offen: 0, laeuft: false, eingebettet: 0 });

  const gespeichert = await u.anfrage("/api/admin/dienste/cohere", { cookie: ada, methode: "PUT", body: { schluessel: "co-admin-1234" } });

  expect(gespeichert.status).toBe(200);
  expect(modellseiteSchema.parse(await gespeichert.json()).einbetten).toEqual({ offen: 1, laeuft: false, eingebettet: 0 });
  // Nur der Prüfaufruf ging hinaus, kein Text aus dem Dokument.
  expect(cohere.anfragen.map((a) => a.koerper.texts)).toEqual([["Prüfaufruf von turned."]]);
  // Die Frage bleibt stehen, solange niemand zustimmt.
  expect((await seite(ada)).einbetten.offen).toBe(1);
  expect(cohere.anfragen).toHaveLength(1);

  const gestartet = await u.anfrage("/api/admin/einbetten", { cookie: ada, methode: "POST" });

  expect(gestartet.status).toBe(202);
  await expect.poll(async () => (await seite(ada)).einbetten).toEqual({ offen: 0, laeuft: false, eingebettet: 1 });
  expect(cohere.anfragen.flatMap((a) => a.koerper.texts ?? []).join(" ")).toContain("Herzinsuffizienz");
  const verwaltung = new pg.Client({ connectionString: u.verwaltungUrl });
  await verwaltung.connect();
  const { rows } = await verwaltung.query<{ person_id: string }>("SELECT person_id FROM dokument WHERE id = $1", [dokumentId]);
  await verwaltung.end();
  const lenaId = rows[0]?.person_id ?? "";
  expect((await verbrauchLesen(u.db, lenaId)).some((v) => v.anbieter === "cohere")).toBe(true);
});

test("nur ein Administrator kann das Einbetten auslösen", async () => {
  const cohere = cohereAttrappe();
  u = await umgebungErstellen([], undefined, { cohere, dienstUmgebung: { COHERE_API_KEY: "co-test" } });
  const nils = await personAnmelden(u, "nils");

  const antwort = await u.anfrage("/api/admin/einbetten", { cookie: nils, methode: "POST" });

  expect(antwort.status).toBe(403);
});
