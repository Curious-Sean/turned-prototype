import { afterEach, expect, test } from "vitest";
import { alsPerson } from "../src/server/db/client";
import { gefestigtNachfuehren } from "../src/server/gefestigt";
import { lernzielListeSchema } from "../src/shared/schemas";
import { personAnmelden, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";

// Ticket 271, Stand "gefestigt" (03-lernablauf.md, "Gefestigt"): zwei richtige Belege ohne Hilfe mit mindestens 24
// Stunden Abstand, der erste "ohne Hilfe später". Multiple Choice und Karteikarten zählen nicht. Der Code leitet den
// Stand aus der Tabelle `versuch` ab, sobald sich Stand, Versuche oder "Meine Fehler" eines Lernziels ändern.

let u: Umgebung | null = null;
afterEach(async () => {
  await u?.schliessen();
  u = null;
});

/** Ein abgeschlossener Versuch zum Lernziel mit Kurznummer `nr`, beantwortet `stunden` Stunden vor jetzt. */
function beleg(nr: number, stunden: number, stand: string, art = "abfrage", format = "free_recall"): string {
  return `INSERT INTO versuch (person_id, art, frage, lernziel_id, gestellt_am, beantwortet_am, ergebnis, stand_danach, xp, abgeschlossen, format)
    SELECT person_id, '${art}', 'Frage', id, now() - interval '${String(stunden)} hours', now() - interval '${String(stunden)} hours',
      'richtig', '${stand}', 10, true, '${format}'
    FROM lernziel WHERE nr = ${String(nr)};`;
}

test("ein Lernziel mit zwei Belegen ohne Hilfe an verschiedenen Tagen ist gefestigt", async () => {
  u = await umgebungErstellen();
  const cookie = await personAnmelden(u, "lena");
  const themaId = await themaAnlegen(u, cookie);
  const ziel = (wortlaut: string) => ({ wortlaut, denkstufe: "remember", erkennbarAn: "", grundlagen: [] });
  await u.anfrage(`/api/themen/${themaId}/lernziele`, {
    cookie,
    body: { lernziele: ["zwei Tage", "gleicher Tag", "erst sofort", "Multiple Choice", "Karteikarte"].map(ziel) },
  });
  await u.alsVerwaltung(`
    ${beleg(1, 50, "unaided")} ${beleg(1, 2, "unaided")}
    ${beleg(2, 5, "unaided")} ${beleg(2, 2, "unaided")}
    ${beleg(3, 50, "unaided_now")} ${beleg(3, 2, "unaided")}
    ${beleg(4, 50, "unaided", "abfrage", "multiple_choice")} ${beleg(4, 2, "unaided")}
    ${beleg(5, 50, "unaided", "karteikarte")} ${beleg(5, 2, "unaided")}
    UPDATE lernziel SET stand = 'unaided';
  `);

  const vorher = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  const sitzung = await u.auth.api.getSession({ headers: new Headers({ cookie }) });
  await alsPerson(u.db, sitzung?.user.id ?? "", async (tx) => {
    for (const l of vorher) await gefestigtNachfuehren(tx, l.id);
  });

  const liste = lernzielListeSchema.parse(await (await u.anfrage(`/api/themen/${themaId}/lernziele`, { cookie })).json());
  expect(liste.map((l) => [l.kurznummer, l.stand])).toEqual([
    ["L1", "retained"],
    ["L2", "unaided"],
    ["L3", "unaided"],
    ["L4", "unaided"],
    ["L5", "unaided"],
  ]);
});
