import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { notiz as notizTabelle } from "../src/server/db/schema";
import { notizFuerTurny } from "../src/server/notizen";
import { notizSchema, skizzeSchema } from "../src/shared/schemas";
import { pngBauen } from "./png";
import { personAnmelden, skizzeFormular, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 102: Skizze in einer eigenen Notiz. Die Skizze liegt in der Tabelle `skizze`, der Block in der Notiz nennt nur
// ihre ID. Im Markdown für Turny steht `![[Skizzentitel]]`.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const SZENE = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} };

async function skizze(cookie: string, titel: string, bild = pngBauen(4, 4)) {
  const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, bild, titel, { unterSkizzen: true }) });
  return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
}

async function notizMit(cookie: string, inhalt: unknown[]) {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel: "Herz", inhalt } });
  expect(antwort.status).toBe(200);
  return id;
}

/** Die Person zu einem Cookie, für Lesen direkt in der Datenbank als sie selbst. */
async function personId(cookie: string) {
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  return sitzung?.user.id ?? "";
}

// Die Spalte markdown hat keinen Weg nach aussen, bis Suche und Turny sie lesen (Tickets 82, 103). Darum direkt gelesen.
async function markdown(cookie: string, id: string) {
  const [zeile] = await alsPerson(u.db, await personId(cookie), (tx) =>
    tx.select({ markdown: notizTabelle.markdown }).from(notizTabelle).where(eq(notizTabelle.id, id)),
  );
  return zeile?.markdown;
}

describe("Skizze in einer Notiz", () => {
  test("im Markdown steht die Skizze als ![[Titel]], im Inhalt nur ihre ID", async () => {
    const cookie = await personAnmelden(u, "lou");
    const skizzeId = await skizze(cookie, "Herzzyklus");

    const id = await notizMit(cookie, [absatz("a", "Systole"), skizzenblock("s", skizzeId)]);

    expect(await markdown(cookie, id)).toBe("Systole\n\n![[Herzzyklus]]");
    const gelesen = notizSchema.parse(await (await u.anfrage(`/api/notizen/${id}`, { cookie })).json());
    expect(gelesen.inhalt[1]).toEqual(skizzenblock("s", skizzeId));
  });

  test("eine Skizze ohne Titel heisst im Markdown Skizze 1, eine fremde fehlt", async () => {
    const eva = await personAnmelden(u, "eva3");
    const tim = await personAnmelden(u, "tim3");
    const ohneTitel = await skizze(tim, "");
    const fremd = await skizze(eva, "Evas Geheimnis");

    const id = await notizMit(tim, [skizzenblock("s", ohneTitel), skizzenblock("f", fremd)]);

    expect(await markdown(tim, id)).toBe("![[Skizze 1]]");
  });

  // Ticket 131: Turny unterscheidet Skizzen nur am Namen. Ohne Titel zählt die Notiz sie durch, gleiche Titel bekommen
  // eine Nummer in Klammern, und kein Name kommt zweimal vor.
  test("Skizzen ohne Titel heissen Skizze 1, Skizze 2 in der Reihenfolge der Notiz, zwei Skizzen nie gleich", async () => {
    const cookie = await personAnmelden(u, "ben");
    const a = await skizze(cookie, "");
    const herz = await skizze(cookie, "Herz");
    const b = await skizze(cookie, "");
    const zweitesHerz = await skizze(cookie, "Herz");
    const c = await skizze(cookie, "");
    const heisstSchon = await skizze(cookie, "Skizze 3");

    const id = await notizMit(cookie, [
      skizzenblock("1", a),
      skizzenblock("2", herz),
      skizzenblock("3", b),
      skizzenblock("4", zweitesHerz),
      skizzenblock("5", c),
      skizzenblock("6", heisstSchon),
      skizzenblock("7", a),
    ]);

    const fuerTurny = await alsPerson(u.db, await personId(cookie), (tx) => notizFuerTurny(tx, id));
    expect(await markdown(cookie, id)).toBe(
      "![[Skizze 1]]\n\n![[Herz]]\n\n![[Skizze 2]]\n\n![[Herz (2)]]\n\n![[Skizze 4]]\n\n![[Skizze 3]]\n\n![[Skizze 1]]",
    );
    expect(fuerTurny?.skizzen.map((s) => s.titel)).toEqual(["Skizze 1", "Herz", "Skizze 2", "Herz (2)", "Skizze 4", "Skizze 3"]);
  });

  // Ticket 131: Eine Skizze in zwei Notizen ist dieselbe Zeile. Bearbeitet die Person sie, gilt die neue Fassung in
  // beiden, auch im Markdown für Suche und Turny.
  test("nach dem Bearbeiten nennt jede Notiz mit der Skizze den neuen Titel und schickt das neue Bild", async () => {
    const cookie = await personAnmelden(u, "ada");
    const id = await skizze(cookie, "Herzzyklus");
    const erste = await notizMit(cookie, [skizzenblock("s", id)]);
    const zweite = await notizMit(cookie, [absatz("a", "Siehe"), skizzenblock("s", id)]);
    const neuesBild = pngBauen(6, 6);

    const geaendert = await u.anfrage(`/api/skizzen/${id}`, { cookie, methode: "PUT", body: skizzeFormular(SZENE, neuesBild, "Wiggers") });

    expect(geaendert.status).toBe(200);
    expect([await markdown(cookie, erste), await markdown(cookie, zweite)]).toEqual(["![[Wiggers]]", "Siehe\n\n![[Wiggers]]"]);
    const fuerTurny = await alsPerson(u.db, await personId(cookie), (tx) => notizFuerTurny(tx, zweite));
    expect(fuerTurny?.skizzen).toEqual([{ titel: "Wiggers", png: neuesBild }]);
  });
});

// Ticket 103 schickt eine Notiz an Turny. Was dabei mitgeht, liefert `notizFuerTurny`: das Markdown und das PNG jeder
// eingebetteten Skizze, damit Turny zu `![[Titel]]` das Bild sieht.
describe("Notiz für Turny", () => {
  test("mit dem Markdown gehen die PNGs der Skizzen mit, in der Reihenfolge der Notiz, jede einmal", async () => {
    const cookie = await personAnmelden(u, "kim");
    const nachlast = pngBauen(30, 10);
    const vorlast = pngBauen(10, 30);
    const a = await skizze(cookie, "Nachlast", nachlast);
    const b = await skizze(cookie, "Vorlast", vorlast);
    const id = await notizMit(cookie, [
      skizzenblock("1", b),
      { ...absatz("2", "Listenpunkt"), type: "bulletListItem", children: [skizzenblock("3", a)] },
      skizzenblock("4", b),
    ]);

    const fuerTurny = await alsPerson(u.db, await personId(cookie), (tx) => notizFuerTurny(tx, id));

    expect(fuerTurny).toEqual({
      titel: "Herz",
      markdown: "![[Vorlast]]\n\n- Listenpunkt\n  ![[Nachlast]]\n\n![[Vorlast]]",
      skizzen: [
        { titel: "Vorlast", png: vorlast },
        { titel: "Nachlast", png: nachlast },
      ],
    });
  });
});

/** Ein Block mit einer Skizze, wie der Editor ihn speichert. */
function skizzenblock(id: string, skizzeId: string) {
  return { id, type: "skizze", props: { skizzeId }, children: [] };
}

/** Ein Absatz, wie BlockNote ihn speichert. */
function absatz(id: string, text: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text, styles: {} }], children: [] };
}
