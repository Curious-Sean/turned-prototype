import { z } from "zod";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { dokumentSchema, lernzielListeSchema, mitschriftSchema, notizSchema, ordnerSchema, sessionSchema, skizzeSchema } from "../src/shared/schemas";
import { papierkorbAufraeumen } from "../src/server/papierkorb";
import { pngBauen } from "./png";
import { hochladen, personAnmelden, skizzeFormular, themaAnlegen, umgebungErstellen, type Umgebung } from "./umgebung";
import { zipLesen } from "./zip";

// Ticket 40: "Daten herunterladen" in den Einstellungen liefert ein ZIP mit allen Tabellen der Person als JSON,
// Mitschriften als Markdown, den hochgeladenen Dateien (04-oberflaeche.md, "Einstellungen") und jeder eigenen Notiz im
// Format "Als MD und PNG" aus Ticket 107. Seit Ticket 98 liegen die Notizen unter "Notizen/" in ihrer Ordnerstruktur, die
// unter "Nicht zugeordnet" direkt darin; gleichnamige Dateien im selben Ordner bekommen eine Nummer.

let u: Umgebung;
beforeAll(async () => {
  u = await umgebungErstellen();
});
afterAll(async () => {
  await u.schliessen();
});

const SZENE = { elements: [{ id: "r1", type: "rectangle", x: 0, y: 0, width: 100, height: 50 }], files: {} };
const text = (daten: Uint8Array | undefined) => new TextDecoder().decode(daten);

async function herunterladen(cookie: string) {
  return u.anfrage("/api/export", { cookie });
}

async function exportLesen(cookie: string) {
  const antwort = await herunterladen(cookie);
  expect(antwort.status).toBe(200);
  return zipLesen(new Uint8Array(await antwort.arrayBuffer()));
}

async function skizze(cookie: string, titel: string, bild = pngBauen(4, 4)) {
  const antwort = await u.anfrage("/api/skizzen", { cookie, body: skizzeFormular(SZENE, bild, titel, { unterSkizzen: true }) });
  return skizzeSchema.pick({ id: true }).parse(await antwort.json()).id;
}

async function notizMit(cookie: string, titel: string, inhalt: unknown[]) {
  const { id } = notizSchema.parse(await (await u.anfrage("/api/notizen", { cookie, body: {} })).json());
  const antwort = await u.anfrage(`/api/notizen/${id}`, { cookie, methode: "PATCH", body: { titel, inhalt } });
  expect(antwort.status).toBe(200);
  return id;
}

function pfadeUnter(dateien: Map<string, Uint8Array>, ordner: string) {
  return [...dateien.keys()].filter((p) => p.startsWith(ordner)).sort();
}

describe("Daten herunterladen", () => {
  test("liefert ein ZIP mit dem Datum im Namen", async () => {
    const cookie = await personAnmelden(u, "ida");

    const antwort = await herunterladen(cookie);

    expect(antwort.status).toBe(200);
    expect(antwort.headers.get("content-type")).toBe("application/zip");
    expect(antwort.headers.get("content-disposition")).toMatch(/^attachment; filename="turned-daten-\d{4}-\d{2}-\d{2}\.zip"$/);
  });

  test("die eigenen Notizen liegen in ihrer Ordnerstruktur, jede genau wie 'Als MD und PNG' sie liefert", async () => {
    const cookie = await personAnmelden(u, "lou");
    const bild = pngBauen(8, 5);
    const skizzeId = await skizze(cookie, "Herzzyklus", bild);
    const herz = await notizMit(cookie, "Herz", [absatz("a", "Systole"), skizzenblock("s", skizzeId)]);
    await notizMit(cookie, "Herz", [absatz("a", "Diastole")]);
    await notizMit(cookie, "Lunge", [absatz("a", "Alveolen")]);
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Kardiologie" } })).json());
    const ekg = await notizMit(cookie, "EKG", [absatz("a", "Einthoven")]);
    expect((await u.anfrage(`/api/notizen/${ekg}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } })).status).toBe(200);
    const fremd = await personAnmelden(u, "tim");
    await notizMit(fremd, "Fremd", [absatz("a", "Geheim")]);
    const einzeln = zipLesen(new Uint8Array(await (await u.anfrage(`/api/notizen/${herz}/obsidian`, { cookie })).arrayBuffer()));

    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Notizen/")).toEqual([
      "Notizen/Herz 2.md",
      "Notizen/Herz.md",
      "Notizen/Herzzyklus.png",
      "Notizen/Kardiologie/EKG.md",
      "Notizen/Lunge.md",
    ]);
    expect(text(dateien.get("Notizen/Herz.md"))).toBe(text(einzeln.get("Herz.md")));
    expect(text(dateien.get("Notizen/Herz 2.md"))).toBe("Diastole\n");
    expect(dateien.get("Notizen/Herzzyklus.png")).toEqual(bild);
  });

  test("jede Tabelle mit Daten der Person liegt als JSON bei, nur mit ihren Zeilen und ohne Geheimnisse", async () => {
    const cookie = await personAnmelden(u, "mara");
    const andere = await personAnmelden(u, "ben");
    await themaAnlegen(u, cookie, "Kardiologie");
    await themaAnlegen(u, andere, "Pharmakologie");

    const dateien = await exportLesen(cookie);

    const json = (name: string) => JSON.parse(text(dateien.get(`Tabellen/${name}.json`))) as Record<string, unknown>[];
    expect(json("thema").map((z) => z.name)).toEqual(["Kardiologie"]);
    expect(json("person")).toEqual([expect.objectContaining({ username: "mara", hintergrund: "" })]);
    expect(json("einwilligung").length).toBeGreaterThan(0);
    const zugang = json("zugang");
    expect(zugang).toHaveLength(1);
    expect(Object.keys(zugang[0] ?? {})).not.toContain("password");
    expect(dateien.has("Tabellen/sitzung.json")).toBe(false);
    expect(text(dateien.get("Tabellen/thema.json"))).not.toContain("Pharmakologie");
  });

  test("enthält keine Freunde und keine Challenges (Ticket 39)", async () => {
    const cookie = await personAnmelden(u, "frida");
    const freund = await personAnmelden(u, "gero");
    const einladung = await u.anfrage("/api/freunde/einladungen", { cookie, methode: "POST" });
    const { token } = z.object({ token: z.string() }).parse(await einladung.json());
    expect((await u.anfrage(`/api/einladung/${token}`, { cookie: freund, methode: "POST" })).status).toBe(204);
    expect((await u.anfrage("/api/challenges", { cookie, methode: "POST", body: { zielXp: 100, ende: "2099-12-31" } })).status).toBe(201);

    const dateien = await exportLesen(cookie);

    expect([...dateien.keys()].filter((p) => /freund|challenge/.test(p))).toEqual([]);
    for (const daten of dateien.values()) expect(text(daten)).not.toContain("gero");
  });

  test("jede hochgeladene Datei liegt unter ihrem Namen bei, gleiche Namen mit Zahl", async () => {
    const cookie = await personAnmelden(u, "ada");
    const themaId = await themaAnlegen(u, cookie, "Kardiologie");
    await hochladen(u, cookie, themaId, { name: "skript.txt", daten: "Erste Fassung" });
    await hochladen(u, cookie, null, { name: "Skript.txt", daten: "Zweite Fassung" });

    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Dokumente/")).toEqual(["Dokumente/Skript 2.txt", "Dokumente/skript.txt"]);
    expect(text(dateien.get("Dokumente/skript.txt"))).toBe("Erste Fassung");
    expect(text(dateien.get("Dokumente/Skript 2.txt"))).toBe("Zweite Fassung");
  });

  test("jede Mitschrift liegt als Markdown bei, benannt nach ihrer Session", async () => {
    const cookie = await personAnmelden(u, "noa");
    const sessionId = await sessionStarten(cookie);
    const markdown = "## Konzepte\n\nNachlast senken";
    const geaendert = await u.anfrage(`/api/sessions/${sessionId}/mitschrift`, { cookie, methode: "PATCH", body: { markdown } });
    const mitschrift = mitschriftSchema.parse(await geaendert.json());
    const { name } = sessionSchema.parse(await (await u.anfrage(`/api/sessions/${sessionId}`, { cookie })).json());

    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Mitschriften/")).toEqual([`Mitschriften/${name}.md`]);
    expect(text(dateien.get(`Mitschriften/${name}.md`))).toBe(`${mitschrift.markdown}\n`);
    expect(mitschrift.markdown).toContain("Nachlast senken");
  });
});

// Ticket 193: "Daten herunterladen" enthält den Papierkorb (entschieden am 15.12.2026 vom Gründer). Unter "Papierkorb/"
// liegt jeder Eintrag im selben Format wie ausserhalb, "Papierkorb/Papierkorb.json" nennt je Eintrag das Datum des
// Löschens und die Dateien. Was endgültig gelöscht ist, fehlt.
describe("Daten herunterladen mit Papierkorb", () => {
  const liste = (dateien: Map<string, Uint8Array>) =>
    JSON.parse(text(dateien.get("Papierkorb/Papierkorb.json"))) as { art: string; titel: string; geloescht_am: string; dateien: string[] }[];

  test("eine Notiz im Papierkorb liegt unter Papierkorb/Notizen, mit Datum in der Liste, nach dem Leeren nicht mehr", async () => {
    const cookie = await personAnmelden(u, "pia");
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Kardiologie" } })).json());
    const ekg = await notizMit(cookie, "EKG", [absatz("a", "Einthoven")]);
    expect((await u.anfrage(`/api/notizen/${ekg}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } })).status).toBe(200);
    await notizMit(cookie, "Lunge", [absatz("a", "Alveolen")]);
    expect((await u.anfrage(`/api/notizen/${ekg}`, { cookie, methode: "DELETE" })).status).toBe(204);

    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Notizen/")).toEqual(["Notizen/Lunge.md"]);
    expect(pfadeUnter(dateien, "Papierkorb/Notizen/")).toEqual(["Papierkorb/Notizen/Kardiologie/EKG.md"]);
    expect(text(dateien.get("Papierkorb/Notizen/Kardiologie/EKG.md"))).toBe("Einthoven\n");
    expect(JSON.parse(text(dateien.get("Papierkorb/Tabellen/notiz.json")))).toEqual([expect.objectContaining({ titel: "EKG" })]);
    expect(liste(dateien)).toEqual([
      { art: "notiz", id: ekg, titel: "EKG", geloescht_am: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string, dateien: ["Papierkorb/Notizen/Kardiologie/EKG.md"] },
    ]);

    expect((await u.anfrage("/api/papierkorb", { cookie, methode: "DELETE" })).status).toBe(204);
    const danach = await exportLesen(cookie);

    expect(pfadeUnter(danach, "Papierkorb/")).toEqual(["Papierkorb/Papierkorb.json"]);
    expect(liste(danach)).toEqual([]);
  });

  /** Eine Session ohne Thema mit Mitschrift und einem Dokument, das ihr gehört (Ticket 198). Gibt ID und Namen zurück. */
  async function sessionOhneThema(cookie: string, dateiname: string) {
    const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, null, { name: dateiname, daten: "Vorlast" })).json()).id;
    const gestartet = await u.anfrage("/api/sessions", { cookie, body: { themaId: null, schwerpunkt: "Nachlast", dokumentIds: [dokument] } });
    const { id, name } = sessionSchema.parse(await gestartet.json());
    await u.anfrage(`/api/sessions/${id}/mitschrift`, { cookie, methode: "PATCH", body: { markdown: "## Konzepte\n\n### Nachlast\n- Druck" } });
    return { id, name };
  }

  test("eine Session liegt mit dem, was mitging, unter Papierkorb/, die Liste nennt ihre Dateien", async () => {
    const cookie = await personAnmelden(u, "rosa");
    const { id, name } = await sessionOhneThema(cookie, "folien.txt");

    expect((await u.anfrage(`/api/sessions/${id}`, { cookie, methode: "DELETE", body: { mitschrift: true, dokumente: true } })).status).toBe(204);
    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Mitschriften/")).toEqual([]);
    expect(pfadeUnter(dateien, "Dokumente/")).toEqual([]);
    expect(text(dateien.get(`Papierkorb/Mitschriften/${name}.md`))).toContain("Nachlast");
    expect(text(dateien.get("Papierkorb/Dokumente/folien.txt"))).toBe("Vorlast");
    expect(JSON.parse(text(dateien.get("Papierkorb/Tabellen/session.json")))).toEqual([expect.objectContaining({ id, name })]);
    expect(liste(dateien)).toEqual([
      expect.objectContaining({ art: "session", id, dateien: [`Papierkorb/Mitschriften/${name}.md`, "Papierkorb/Dokumente/folien.txt"] }),
    ]);
  });

  test("eine Mitschrift, die beim Löschen der Session blieb, steht im normalen Export, auch nach dem Aufräumen", async () => {
    const cookie = await personAnmelden(u, "sina");
    const { id, name } = await sessionOhneThema(cookie, "folien.txt");

    expect((await u.anfrage(`/api/sessions/${id}`, { cookie, methode: "DELETE", body: {} })).status).toBe(204);
    const vorher = await exportLesen(cookie);

    expect(pfadeUnter(vorher, "Mitschriften/")).toEqual([`Mitschriften/${name}.md`]);
    expect(pfadeUnter(vorher, "Papierkorb/Mitschriften/")).toEqual([]);

    await papierkorbAufraeumen({ db: u.db, ablage: u.ablage, jetzt: new Date(Date.now() + 31 * 24 * 60 * 60 * 1000) });
    const nachher = await exportLesen(cookie);

    expect(text(nachher.get(`Mitschriften/${name}.md`))).toContain("Nachlast");
    expect(pfadeUnter(nachher, "Papierkorb/")).toEqual(["Papierkorb/Papierkorb.json"]);
  });

  test("ein aus dem Text gelöschtes Bild liegt neben dem Ort seiner Notiz, mit deren Namen", async () => {
    const cookie = await personAnmelden(u, "tara");
    const ordner = ordnerSchema.parse(await (await u.anfrage("/api/ordner", { cookie, body: { name: "Kardiologie" } })).json());
    const herz = await notizMit(cookie, "Herz", [absatz("a", "Systole")]);
    expect((await u.anfrage(`/api/notizen/${herz}`, { cookie, methode: "PATCH", body: { ordnerId: ordner.id } })).status).toBe(200);
    const bild = pngBauen(3, 3);
    const formular = new FormData();
    formular.set("datei", new File([bild], "bild.png", { type: "image/png" }));
    const { url } = z.object({ url: z.string() }).parse(await (await u.anfrage(`/api/notizen/${herz}/bilder`, { cookie, body: formular })).json());
    const bildblock = { id: "b", type: "image", props: { url }, content: [], children: [] };
    expect((await u.anfrage(`/api/notizen/${herz}`, { cookie, methode: "PATCH", body: { inhalt: [absatz("a", "Systole"), bildblock] } })).status).toBe(200);
    expect((await u.anfrage(`/api/notizen/${herz}`, { cookie, methode: "PATCH", body: { inhalt: [absatz("a", "Systole")] } })).status).toBe(200);

    const dateien = await exportLesen(cookie);

    expect(pfadeUnter(dateien, "Notizen/")).toEqual(["Notizen/Kardiologie/Herz.md"]);
    expect(pfadeUnter(dateien, "Papierkorb/Notizen/")).toEqual(["Papierkorb/Notizen/Kardiologie/Herz Bild 1.png"]);
    expect(dateien.get("Papierkorb/Notizen/Kardiologie/Herz Bild 1.png")).toEqual(bild);
    expect(liste(dateien)).toEqual([expect.objectContaining({ art: "bild", titel: "Herz", dateien: ["Papierkorb/Notizen/Kardiologie/Herz Bild 1.png"] })]);
  });
});

/** Startet eine Session zu einem Lernziel mit einem Dokument, ohne Plan. */
async function sessionStarten(cookie: string) {
  const themaId = await themaAnlegen(u, cookie, "Herzinsuffizienz");
  const dokument = dokumentSchema.parse(await (await hochladen(u, cookie, themaId, { name: "skript.txt", daten: "ACE-Hemmer senken die Nachlast." })).json());
  const lernziele = lernzielListeSchema.parse(
    await (
      await u.anfrage(`/api/themen/${themaId}/lernziele`, {
        cookie,
        body: { lernziele: [{ wortlaut: "erklären, wie ACE-Hemmer wirken", denkstufe: "understand", erkennbarAn: "", grundlagen: [] }] },
      })
    ).json(),
  );
  const gestartet = await u.anfrage("/api/sessions", {
    cookie,
    body: { themaId, dokumentIds: [dokument.id], lernzielIds: lernziele.map((l) => l.id) },
  });
  return sessionSchema.parse(await gestartet.json()).id;
}

/** Ein Block mit einer Skizze, wie der Editor ihn speichert. */
function skizzenblock(id: string, skizzeId: string) {
  return { id, type: "skizze", props: { skizzeId }, children: [] };
}

/** Ein Absatz, wie BlockNote ihn speichert. */
function absatz(id: string, inhalt: string) {
  return { id, type: "paragraph", props: {}, content: [{ type: "text", text: inhalt, styles: {} }], children: [] };
}
